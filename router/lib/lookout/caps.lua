-- caps: probe selection and the runtime `caps` object (plan sections 2, 4 and 16.3).
--
-- select(ctx) runs detect(ctx) of every candidate probe, domain by domain in DOMAINS order
-- (later domains see the probes already chosen in ctx.probes), and keeps the highest score.
-- A profile pin (profile.probes[domain]) or a config pin (cfg["probe_" .. domain]) is used
-- whatever its score. When nothing scores above 0 the FALLBACK module is used anyway, so the
-- analytics always have an object to call, and the doctor reports the domain unavailable.
-- Candidates that are not installed yet (phase 5 and 8 probes) are skipped quietly: dropping
-- a new probes/<name>.lua into the tree is enough for it to be considered.
--
-- reduce(report) turns a doctor report (doctor.lua) into the `caps` object of schema v2:
-- per feature { ok, src, why } plus a few feature-specific fields. Nothing else decides caps,
-- so the doctor report, Settings → Health and the dashboard can never disagree.
--
-- Public: DOMAINS, CANDIDATES, COMPANIONS, FALLBACK, FEATURES, select(ctx) -> chosen, detections,
--         reduce(report) -> caps
local M = {}

M.DOMAINS = { "system", "net", "wifi", "hosts", "flows", "dns", "adblock", "fw", "crash" }

-- first choice first; equal scores keep this order
M.CANDIDATES = {
  system  = { "system_ubus", "system_proc" },
  net     = { "net_ubus", "net_proc" },
  wifi    = { "wifi_hostapd", "wifi_iwinfo", "wifi_iw" },
  hosts   = { "hosts_neigh" },
  flows   = { "flows_procfs" },
  dns     = { "dns_adguard", "dns_dnsmasq", "dns_none" },
  adblock = { "adblock_adguard", "adblock_hosts" },
  fw      = { "fw_nft", "fw_iptables" },
  crash   = { "crash_pstore" },
}
-- extra probes merged into the chosen one: hosts leases (DHCP) and ports (bridge FDB)
M.COMPANIONS = { hosts = { "hosts_leases", "hosts_fdb" } }
M.FALLBACK = { system = "system_proc", net = "net_proc", wifi = "wifi_iw", hosts = "hosts_neigh", flows = "flows_procfs",
               dns = "dns_none", adblock = "adblock_hosts", fw = "fw_iptables", crash = "crash_pstore" }

local function load(name)
  local ok, mod = pcall(require, "lookout.probes." .. name)
  if ok and type(mod) == "table" and mod.detect and mod.new then return mod end
  return nil
end
M.load = load

local function detect(mod, ctx)
  local ok, score, why = pcall(mod.detect, ctx)
  if not ok then return 0, "detect_error" end
  return tonumber(score) or 0, why
end

-- hosts: the chosen probe, with leases() and ports() merged from its companions
local function compose(primary, comps)
  if #comps == 0 then return primary end
  local o = setmetatable({}, { __index = primary })
  function o.leases(_)
    local out = {}
    for _, p in ipairs({ primary, unpack(comps) }) do
      if p.leases then local ok, l = pcall(p.leases, p); if ok and type(l) == "table" then for _, x in ipairs(l) do out[#out + 1] = x end end end
    end
    return out
  end
  function o.ports(_)
    for _, p in ipairs(comps) do
      if p.ports then local ok, r = pcall(p.ports, p); if ok and r then return r end end
    end
    return primary:ports()
  end
  return o
end

-- ctx: { cfg, sys, vcall, base, scriptenv }. Returns
--   chosen      domain -> probe object (ctx.probes is filled as it goes)
--   detections  { { domain, name, score, why, pinned, chosen } } in the order they ran
function M.select(ctx)
  local cfg = ctx.cfg
  local pins = (cfg.P and cfg.P.probes) or {}
  ctx.probes = ctx.probes or {}
  local chosen, det, names = {}, {}, {}
  for _, dom in ipairs(M.DOMAINS) do
    local pin = cfg["probe_" .. dom] or pins[dom]
    local list = pin and { pin } or M.CANDIDATES[dom]
    local best, bestmod, bestscore
    for _, name in ipairs(list) do
      local mod = load(name)
      if mod then
        local score, why = detect(mod, ctx)
        local d = { domain = dom, name = name, score = score, why = why, pinned = pin ~= nil }
        det[#det + 1] = d
        if (pin or score > 0) and (not bestscore or score > bestscore) then best, bestmod, bestscore = d, mod, score end
      end
    end
    if not bestmod then   -- nothing usable: the fallback, keeping its own reason when it was tried
      bestmod = load(M.FALLBACK[dom])
      for _, d in ipairs(det) do if d.domain == dom and d.name == M.FALLBACK[dom] then best = d end end
      if not best then best = { domain = dom, name = M.FALLBACK[dom], score = 0, why = "fallback" }; det[#det + 1] = best end
    end
    best.chosen = true
    local ok, obj = pcall(bestmod.new, ctx)
    if ok and obj then
      obj.SRC, obj.DOMAIN, obj.NAME, obj.SCORE, obj.WHY = bestmod.SRC, dom, best.name, best.score, best.why
      obj.RETRIES = bestmod.RETRIES
      local comps = {}
      for _, cn in ipairs(M.COMPANIONS[dom] or {}) do
        local cm = load(cn)
        if cm then
          local score, why = detect(cm, ctx)
          det[#det + 1] = { domain = dom, name = cn, score = score, why = why, companion = true }
          if score > 0 then local ok2, co = pcall(cm.new, ctx); if ok2 and co then co.SRC = cm.SRC; comps[#comps + 1] = co end end
        end
      end
      obj = compose(obj, comps)
      chosen[dom] = obj; ctx.probes[dom] = obj; names[dom] = best.name
    end
  end
  return chosen, det, names
end

------------------------------------------------------------------ caps
-- feature -> the doctor check it is read from
M.FEATURES = {
  { "wifi", "wifi.stations" }, { "wifi_retries", "wifi.stations" }, { "wired_hosts", "hosts.neigh" },
  { "host_rates" }, { "flows", "flows.table" }, { "flow_bytes", "flows.offload" },
  { "dns", "dns.source" }, { "dns_blocked" }, { "adblock", "adblock.engine" }, { "block", "fw.block" },
  { "capture", "capture.tool" }, { "crash", "crash.pstore" }, { "mdns", "mdns.socket" }, { "geo", "geo.db" },
  { "sync", "sync.config" }, { "ipv6", "net.ipv6" },
}

local function ok(c) return c ~= nil and c.status ~= "unavailable" end

function M.reduce(report)
  local by = {}
  for _, c in ipairs(report.checks or {}) do by[c.id] = c end
  local function cap(id)
    local c = by[id]
    if not c then return { ok = false, why = "not_checked" } end
    return { ok = ok(c), src = c.src, why = (not ok(c) or c.status == "degraded") and c.why or nil }
  end
  local caps = { profile = report.router and report.router.profile and report.router.profile.id or nil }
  caps.wifi = cap("wifi.stations")
  local ws = by["wifi.stations"]
  caps.wifi_retries = (ok(ws) and ws.retries) and { ok = true, src = ws.src } or { ok = false, why = ok(ws) and "not_reported" or (ws and ws.why) or "not_checked" }
  caps.wired_hosts = cap("hosts.neigh")
  local ports = by["hosts.ports"]
  caps.host_rates = { ok = ok(ws) or ok(ports), src = (ok(ws) and ok(ports)) and "station,port" or ok(ws) and "station" or ok(ports) and "port" or nil,
                      wired = ok(ports) and "port" or nil, why = not (ok(ws) or ok(ports)) and "no_rate_source" or nil }
  caps.flows = cap("flows.table")
  local fo = by["flows.offload"]
  caps.flow_bytes = { ok = false, why = (not ok(by["flows.table"]) and "no_flows") or (fo and fo.why) or "not_measured",
                      coverage_pct = nil, offload = (fo and fo.offload and next(fo.offload) ~= nil) and fo.offload or nil }
  caps.dns = cap("dns.source")
  if by["dns.source"] then caps.dns.all_clients = by["dns.source"].all_clients end
  caps.adblock = cap("adblock.engine")
  if caps.adblock.ok then caps.adblock.managed = by["adblock.engine"].managed ~= false end
  caps.dns_blocked = (caps.dns.ok and caps.adblock.ok) and { ok = true } or { ok = false, why = not caps.dns.ok and "no_dns" or "no_adblock" }
  caps.block = cap("fw.block")
  caps.capture = cap("capture.tool")
  caps.crash = cap("crash.pstore")
  caps.mdns = cap("mdns.socket")
  caps.geo = cap("geo.db")
  caps.sync = cap("sync.config")
  caps.ipv6 = cap("net.ipv6")
  caps.vendor = report.vendor or {}
  return caps
end

return M
