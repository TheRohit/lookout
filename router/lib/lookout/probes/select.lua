-- probes/select: choose one probe per domain by capability detection (plan section 4: "caps.lua
-- picks the highest score per domain unless the config pins one"). Phase 3's caps.lua / doctor.lua
-- call this; it does no I/O itself beyond each probe's detect().
--
--   choose(ctx, opts) -> probes, report
--     ctx  = { cfg = cfg, sys = sys, probes = {} }   probes is filled as domains are chosen, so a later
--            domain's detect()/new() can use an earlier one (hosts_fdb asks ctx.probes.net for bridges)
--     opts = { domains = { ... } (default ORDER), pins = { [domain] = id } (default cfg.probes, then
--              the profile's probes), candidates = { [domain] = { id, ... } } (default CANDIDATES),
--              require = function(modname) (tests) }
--     probes = { [domain] = probe object (from new(ctx)) }       only domains that got one
--     report = { [domain] = { chosen = id | nil, pinned = bool, why = reason | nil,
--                             candidates = { { id, score, reason }, ... } } }   in candidate order
--   Rules: candidates are tried in list order (ubus/UCI first, /proc and CLI fallbacks after); the
--   highest score > 0 wins, ties go to the earlier one. A pinned id wins whatever its score, if its
--   module loads and new() succeeds. A module without detect()/new() (phase 2 shape) scores 0.
--   detect()/new() errors are caught and reported, never raised. If new() fails the next best is tried.
--   hosts(probes) -> hosts_p   one object with neighbours() / leases() / ports() from the "hosts",
--                              "leases" and "ports" domains (plan section 4 has them on one hosts_p)
local M = {}

M.ORDER = { "system", "net", "wifi", "hosts", "leases", "ports", "fw", "flows", "dns_setup", "dns", "adblock", "crash", "storage" }

M.CANDIDATES = {
  system    = { "system_ubus", "system_proc" },
  net       = { "net_ubus", "net_proc" },
  wifi      = { "wifi_hostapd", "wifi_iwinfo", "wifi_iw" },
  hosts     = { "hosts_neigh" },
  leases    = { "hosts_leases" },
  ports     = { "hosts_fdb" },
  fw        = { "fw_nft", "fw_iptables" },
  flows     = { "flows_procfs", "flows_nlbwmon" },
  dns_setup = { "dnsmasq_uci" },
  dns       = { "dns_adguard", "dns_dnsmasq", "dns_none" },
  adblock   = { "adblock_adguard", "adblock_hosts" },
  crash     = { "crash_ramoops", "crash_pstore" },
  storage   = { "storage" },
}

local function loader(opts)
  local req = opts and opts.require or require
  return function(id)
    local ok, m = pcall(req, "lookout.probes." .. id)
    if not ok then return nil, "not available" end
    if type(m) ~= "table" then return nil, "not a probe module" end
    return m
  end
end

local function pins_of(ctx, opts)
  if opts and opts.pins then return opts.pins end
  local cfg = ctx and ctx.cfg or {}
  if type(cfg.probes) == "table" then return cfg.probes end
  if type(cfg.P) == "table" and type(cfg.P.probes) == "table" then return cfg.P.probes end
  return {}
end

function M.choose(ctx, opts)
  opts = opts or {}
  ctx = ctx or {}
  ctx.probes = ctx.probes or {}
  local load = loader(opts)
  local cands = opts.candidates or M.CANDIDATES
  local pins = pins_of(ctx, opts)
  local report = {}
  for _, domain in ipairs(opts.domains or M.ORDER) do
    local list = {}
    local pinned = pins[domain]
    if pinned then list[1] = pinned end
    for _, id in ipairs(cands[domain] or {}) do if id ~= pinned then list[#list + 1] = id end end
    local rep = { candidates = {}, pinned = false }
    local ranked = {}
    for n, id in ipairs(list) do
      local m, why = load(id)
      local score, reason = 0, why
      if m then
        if type(m.detect) ~= "function" or type(m.new) ~= "function" then
          reason = "no detect()/new()"
        else
          local ok, s, r = pcall(m.detect, ctx)
          if ok then score, reason = tonumber(s) or 0, r else score, reason = 0, "detect failed: " .. tostring(s) end
        end
      end
      rep.candidates[#rep.candidates + 1] = { id = id, score = score, reason = reason }
      if m and type(m.new) == "function" and (score > 0 or (id == pinned)) then
        ranked[#ranked + 1] = { id = id, m = m, score = score, n = n, pin = id == pinned }
      end
    end
    table.sort(ranked, function(a, b)
      if a.pin ~= b.pin then return a.pin end
      if a.score ~= b.score then return a.score > b.score end
      return a.n < b.n
    end)
    for _, r in ipairs(ranked) do
      local ok, obj, err = pcall(r.m.new, ctx)
      if ok and type(obj) == "table" then
        ctx.probes[domain] = obj
        rep.chosen, rep.pinned = r.id, r.pin
        break
      end
      rep.why = (rep.why and rep.why .. "; " or "") .. r.id .. ": new() failed: " .. tostring(ok and err or obj)
    end
    if not rep.chosen then rep.why = rep.why or (pinned and "pinned probe " .. pinned .. " unavailable" or "no usable probe") end
    report[domain] = rep
  end
  return ctx.probes, report
end

-- one hosts_p over the three host domains
function M.hosts(probes)
  probes = probes or {}
  local o = {}
  local function call(domain, method)
    local p = probes[domain]
    if not p or type(p[method]) ~= "function" then return nil, domain .. " unavailable" end
    local ok, a, b = pcall(p[method], p)
    if not ok then return nil, tostring(a) end
    return a, b
  end
  function o:neighbours() return call("hosts", "neighbours") end
  function o:leases() return call("leases", "leases") end
  function o:ports() return call("ports", "ports") end
  return o
end

return M
