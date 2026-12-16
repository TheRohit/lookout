-- dns_provider: detect and switch the router's upstream DNS provider (plain or encrypted)
-- across stock OpenWrt (dnsmasq UCI or Lookout-managed AdGuard Home) and vendor hooks (e.g.
-- vendor/airtel/dns.lua). Unmanaged AdGuard Home and access points stay read-only.
--
-- Public:
--   PRESETS, VALID
--   classify(servers, noresolv) -> "google" | "cloudflare" | "isp" | "custom"
--   adguard_dns_config(provider, port) -> /control/dns_config payload
--   dnsmasq_uci_cmds(ref, provider, existing_servers) -> { "uci ...", ... }
--   read(cfg) -> { provider = ..., editable = bool } | nil
--   apply(ctx, provider) -> { ok = true, provider = ... } | nil, why
local sys = require "lookout.sys"
local A = require "lookout.probes.adguard"
local U = require "lookout.probes.putil"
local DM = require "lookout.probes.dnsmasq_uci"

local M = {
  DNSMASQ_PORT = 54,
  -- VALID is also used by the dnsmasq restore and vendor paths. Keep it plain-only.
  ENCRYPTED = {
    cloudflare_doh = "https://cloudflare-dns.com/dns-query",
    google_doh = "https://dns.google/dns-query",
    adguard_doq = "quic://dns.adguard-dns.com",
  },
  VALID = { google = true, cloudflare = true, isp = true },
  PRESETS = {
    google = {
      servers = { "8.8.8.8", "8.8.4.4", "2001:4860:4860::8888", "2001:4860:4860::8844" },
      fallback = { "1.1.1.1", "1.0.0.1" },
    },
    cloudflare = {
      servers = { "1.1.1.1", "1.0.0.1", "2606:4700:4700::1111", "2606:4700:4700::1001" },
      fallback = { "8.8.8.8", "8.8.4.4" },
    },
    isp = { servers = {}, fallback = {} },
  },
}

local GOOGLE = {
  ["8.8.8.8"] = true, ["8.8.4.4"] = true,
  ["2001:4860:4860::8888"] = true, ["2001:4860:4860::8844"] = true,
  ["dns.google"] = true, ["https://dns.google/dns-query"] = true, ["tls://dns.google"] = true,
}
local CLOUDFLARE = {
  ["1.1.1.1"] = true, ["1.0.0.1"] = true,
  ["2606:4700:4700::1111"] = true, ["2606:4700:4700::1001"] = true,
  ["one.one.one.one"] = true, ["1dot1dot1dot1.cloudflare-dns.com"] = true,
  ["cloudflare-dns.com"] = true, ["https://cloudflare-dns.com/dns-query"] = true,
  ["https://1.1.1.1/dns-query"] = true, ["tls://1.1.1.1"] = true, ["tls://one.one.one.one"] = true,
}

local function q(v) return "'" .. tostring(v):gsub("'", "'\\''") .. "'" end
local function ok_exec(c) local r = sys.exec(c); return r == 0 or r == true end

local function norm_server(s)
  if type(s) ~= "string" then return nil end
  s = s:match("^%s*(.-)%s*$"):lower()
  if s == "" or s:sub(1, 1) == "#" then return nil end
  if s:match("^%[/.-/%]") or s:match("^/.-/") then return nil, "conditional" end
  s = s:gsub("@[%w%._%-]+$", "")
  -- strip :port on IPv4 or bracketed IPv6, keeping bare IPv6 intact
  local v6 = s:match("^%[([%x:]+)%]:?%d*$")
  if v6 then s = v6
  elseif s:match("^%d+%.%d+%.%d+%.%d+:%d+$") then s = s:match("^(%d+%.%d+%.%d+%.%d+):%d+$") end
  if s == "127.0.0.1" or s == "::1" or s == "localhost" then return nil, "loopback" end
  return s
end

-- Pure classification of an upstream server list.
function M.classify(servers, noresolv)
  local ext, loop = {}, false
  for _, raw in ipairs(servers or {}) do
    local s, kind = norm_server(raw)
    if s then ext[#ext + 1] = s
    elseif kind == "loopback" then loop = true end
  end
  if loop then return nil, "loopback" end
  if #ext == 0 then
    return noresolv and "custom" or "isp"
  end
  local all_g, all_cf = true, true
  for _, s in ipairs(ext) do
    if not GOOGLE[s] then all_g = false end
    if not CLOUDFLARE[s] then all_cf = false end
  end
  if all_g then return "google" end
  if all_cf then return "cloudflare" end
  return "custom"
end

local function local_dns(port, domain)
  port = port or M.DNSMASQ_PORT
  domain = (type(domain) == "string" and domain:match("^[%w%.%-]+$")) and domain or "lan"
  local lp = "127.0.0.1:" .. tostring(port)
  return lp, "[/" .. domain .. "/]" .. lp
end

function M.adguard_dns_config(provider, port, domain)
  local lp, route = local_dns(port, domain)
  local p = M.PRESETS[provider]
  local up, fb
  if p and #p.servers > 0 then
    up = { route }
    for _, s in ipairs(p.servers) do up[#up + 1] = s end
    fb = {}
    for _, s in ipairs(p.fallback) do fb[#fb + 1] = s end
  else
    up = { lp }
    fb = {}
  end
  return {
    ratelimit = 0,
    cache_optimistic = true,
    edns_cs_enabled = true,
    dnssec_enabled = false,
    upstream_mode = "load_balance",
    upstream_dns = up,
    fallback_dns = fb,
    local_ptr_upstreams = { lp },
    use_private_ptr_resolvers = true,
    resolve_clients = true,
  }
end

-- Build UCI commands to set dnsmasq's upstream servers while keeping conditional `/domain/ip` rules.
function M.dnsmasq_uci_cmds(ref, provider, existing_servers)
  ref = (ref and ref:match("^dhcp%.[%w_@%[%]]+$")) and ref or "dhcp.@dnsmasq[0]"
  local c = {}
  if existing_servers and #existing_servers > 0 then c[1] = "uci -q delete " .. ref .. ".server" end
  for _, raw in ipairs(existing_servers or {}) do
    if type(raw) == "string" and raw:match("^/.-/") then
      c[#c + 1] = "uci add_list " .. ref .. ".server=" .. q(raw)
    end
  end
  local p = M.PRESETS[provider]
  if p and #p.servers > 0 then
    c[#c + 1] = "uci set " .. ref .. ".noresolv='1'"
    for _, s in ipairs(p.servers) do c[#c + 1] = "uci add_list " .. ref .. ".server=" .. q(s) end
  else
    c[#c + 1] = "uci set " .. ref .. ".noresolv='0'"
  end
  return c
end

local function vendor_call(cfg, fn, ...)
  for _, m in ipairs((cfg and cfg.vendor) or {}) do
    local ok, v = pcall(require, m)
    if ok and type(v) == "table" and v[fn] then
      local a, b = v[fn](...)
      if a ~= nil or b ~= nil then return a, b end
    end
  end
end

local function dnsmasq_inst()
  local show = sys.run("uci -q show dhcp 2>/dev/null") or ""
  if show == "" then return {}, nil end
  local secs = U.uci(show)
  local dom
  for _, s in ipairs(secs) do if s.type == "dnsmasq" and type(s.o.domain) == "string" then dom = s.o.domain; break end end
  local first = U.find(secs, "dnsmasq")
  return DM.instances(secs), dom, first and first.o.noresolv
end

function M.read_dnsmasq()
  local inst, dom, raw = dnsmasq_inst()
  local i = inst[1]
  if not i then return nil end
  local prov = M.classify(i.servers, i.noresolv) or "custom"
  return { provider = prov, editable = (#inst == 1 and i.port == 53), inst = i, count = #inst, domain = dom, raw_noresolv = raw }
end

local function managed(cfg)
  return cfg and cfg.adguard_managed == true and A.conf(cfg).url == A.DEFAULT_URL
end

local function same_list(a, b)
  if type(a) ~= "table" or type(b) ~= "table" or #a ~= #b then return false end
  for k, v in pairs(a) do if b[k] ~= v then return false end end
  return true
end

-- Only replace upstream lists we recognize. File-backed and split DNS, custom
-- fallbacks, and non-local conditional routes belong to the administrator.
local function current(info, dm)
  if not info or (info.upstream_dns_file or "") ~= "" then return nil end
  local up, fb = info.upstream_dns, info.fallback_dns
  if type(up) ~= "table" or type(fb) ~= "table" then return nil end
  local port = dm and dm.inst.port or M.DNSMASQ_PORT
  local lp, route = local_dns(port, dm and dm.domain)
  if same_list(up, { lp }) and not next(fb) then
    return dm and M.VALID[dm.provider] and dm.provider or nil
  end
  local first = up[1] == route and 2 or 1
  if not up[first] then return nil end
  for id, url in pairs(M.ENCRYPTED) do
    if up[first] == url and #up == first and not next(fb) then return id end
  end
  for id, preset in pairs(M.PRESETS) do
    local matches = not next(fb) or same_list(fb, preset.fallback)
    for i = first, #up do
      if up[i] ~= preset.servers[i - first + 1] then matches = false end
    end
    if matches then return id end
  end
end

function M.read_adguard(cfg)
  local info = A.get(cfg, "/control/dns_info")
  if not info or type(info.upstream_dns) ~= "table" then return nil end
  local dm = M.read_dnsmasq()
  local prov = current(info, dm)
  return { provider = prov or "custom", editable = not not (prov and managed(cfg) and dm and M.VALID[dm.provider] and dm.count == 1 and dm.inst.port == M.DNSMASQ_PORT) }
end

function M.read(cfg)
  cfg = cfg or {}
  if cfg.topology == "ap" or cfg.role == "feeder" then return nil end
  local forward = require "lookout.dns_forward"
  if forward.present() then return forward.status(cfg) end
  if cfg.adguard_managed == true then return M.read_adguard(cfg) end
  local vr = vendor_call(cfg, "dns_read", cfg)
  if vr then return vr end
  if cfg.dns_source == "adguard" then
    return M.read_adguard(cfg) or {provider="custom", editable=false}
  end
  local dm = M.read_dnsmasq()
  if dm then
    if not dm.editable then
      -- dnsmasq off port 53: an unmanaged AdGuard Home may own DNS
      local ag = M.read_adguard(cfg)
      if ag then return ag end
    end
    if forward.external() or dm.provider == "custom" then return { provider="custom", editable=false } end
    local eligible = dm.editable and forward.eligible(cfg)
    return { provider = dm.provider, editable = dm.editable, encrypted = eligible and true or nil }
  end
  return nil
end

-- Shared with client overrides. Probe the actual server's upstream transport,
-- not a ping to the provider or a request from the dashboard browser.
function M.test_encrypted(cfg, provider, info)
  local url = M.ENCRYPTED[provider]
  if not url or not managed(cfg) then return nil, "dns_adguard_readonly" end
  if sys.time() <= 1704067200 then return nil, "dns_clock" end
  info = info or A.get(cfg, "/control/dns_info")
  local boot = info and info.bootstrap_dns
  if type(boot) ~= "table" or #boot == 0 then return nil, "dns_test" end
  local out = A.send(cfg, "POST", "/control/test_upstream_dns", { upstream_dns = { url }, bootstrap_dns = boot }, 10)
  local ok, result = pcall(sys.json.parse, out or "")
  if not ok or type(result) ~= "table" or result[url] ~= "OK" then return nil, "dns_test" end
  return true
end

local reload = "/etc/init.d/dnsmasq reload >/dev/null 2>&1"

-- Stage privately so an interrupted command chain cannot leave shared deltas.
-- Never revert the package: another editor may have staged unrelated changes.
local function commit(cmds)
  cmds[#cmds + 1] = 'pending=$(command uci -q changes dhcp)'
  cmds[#cmds + 1] = '[ -z "$pending" ]'
  cmds[#cmds + 1] = "uci commit dhcp"
  return ok_exec([[
d=$(mktemp -d /tmp/lookout-dns.XXXXXX) || exit 1
trap 'rm -rf "$d"' EXIT
uci() { command uci -t "$d" "$@"; }
]] .. table.concat(cmds, " && "))
end

local function unchanged(dm, servers, noresolv)
  local now = M.read_dnsmasq()
  return now and now.count == 1 and now.inst.section == dm.inst.section
    and now.inst.port == dm.inst.port and now.domain == dm.domain
    and now.raw_noresolv == noresolv and same_list(now.inst.servers, servers)
    and sys.sh("uci -q changes dhcp") == ""
end

local function same_config(a, b, compare_bootstrap)
  return a and (a.upstream_dns_file or "") == "" and same_list(a.upstream_dns, b.upstream_dns)
    and same_list(a.fallback_dns, b.fallback_dns)
    and (not compare_bootstrap or (a.bootstrap_dns == nil and b.bootstrap_dns == nil)
      or same_list(a.bootstrap_dns, b.bootstrap_dns))
end

local function switch_managed(cfg, provider)
  local url = M.ENCRYPTED[provider]
  local dm = M.read_dnsmasq()
  if not dm or dm.count ~= 1 or dm.inst.port ~= M.DNSMASQ_PORT or not M.VALID[dm.provider] then return nil, "dns_unsupported" end
  local info = A.get(cfg, "/control/dns_info")
  if not current(info, dm) then return nil, "dns_unsupported" end
  local i = dm.inst
  if not i.section:match("^dhcp%.[%w_@%[%]]+$") or type(dm.raw_noresolv) == "table" then return nil, "dns_unsupported" end
  local servers, noresolv = i.servers, dm.raw_noresolv
  local function recover(reason)
    if url then return nil, reason end
    if not unchanged(dm, servers, noresolv) then return nil, "dns_partial" end
    local cmds = {}
    if #servers > 0 then cmds[1] = "uci -q delete " .. i.section .. ".server" end
    for _, s in ipairs(i.servers) do cmds[#cmds + 1] = "uci add_list " .. i.section .. ".server=" .. q(s) end
    cmds[#cmds + 1] = dm.raw_noresolv and ("uci set " .. i.section .. ".noresolv=" .. q(dm.raw_noresolv))
      or ("uci -q delete " .. i.section .. ".noresolv")
    if not commit(cmds) or not ok_exec(reload) or not unchanged(dm, i.servers, dm.raw_noresolv) then
      return nil, "dns_partial"
    end
    return nil, reason
  end

  if not unchanged(dm, servers, noresolv) then return nil, "dns_conflict" end
  local patch = {}
  if url then
    local ok, reason = M.test_encrypted(cfg, provider, info)
    if not ok then return nil, reason end
    local _, route = local_dns(i.port, dm.domain)
    patch.upstream_dns, patch.fallback_dns = { route, url }, {}
  else
    local preset = M.adguard_dns_config(provider, i.port, dm.domain)
    patch.upstream_dns, patch.fallback_dns = preset.upstream_dns, preset.fallback_dns
    servers, noresolv = {}, provider == "isp" and "0" or "1"
    for _, s in ipairs(i.servers) do if s:match("^/.-/") then servers[#servers + 1] = s end end
    for _, s in ipairs(M.PRESETS[provider].servers) do servers[#servers + 1] = s end
    if not commit(M.dnsmasq_uci_cmds(i.section, provider, i.servers)) then
      if unchanged(dm, i.servers, dm.raw_noresolv) then return nil, "dns_write" end
      return recover("dns_write")
    end
    if not ok_exec(reload) then return recover("dns_write") end
  end

  -- Both the upstream test and the reload leave time for an administrator edit.
  local fresh = A.get(cfg, "/control/dns_info")
  if not same_config(fresh, info, true) then return recover("dns_unsupported") end
  if not unchanged(dm, servers, noresolv) then return recover("dns_conflict") end

  -- Never replay a POST. A timeout can hide success; a definite HTTP error
  -- can leave the new lists in memory even though the DNS restart failed.
  local reply, why = A.send(cfg, "POST", "/control/dns_config", patch, 10)
  local after = A.get(cfg, "/control/dns_info")
  if not same_config(after, patch) then
    if same_config(after, info, true) then return recover("dns_unverified") end
    return nil, url and "dns_unverified" or "dns_partial"
  end
  local status = A.get(cfg, "/control/status") -- bypass the probe's status cache
  if not status or status.running ~= true or (not reply and (why == "auth" or tostring(why):match("^http_")))
    or (url and not same_list(after.bootstrap_dns, info.bootstrap_dns))
    or not unchanged(dm, servers, noresolv) then return nil, "dns_partial" end
  return { ok = true, provider = provider }
end

function M.apply(ctx, provider, request)
  ctx = ctx or {}
  local cfg = ctx.cfg or {}
  local forward = require "lookout.dns_forward"
  if not M.VALID[provider] and not forward.PROVIDERS[provider] and provider ~= "restore" then return nil, "provider" end
  if cfg.topology == "ap" or cfg.role == "feeder" or sys.replay then return nil, "ap_mode" end
  if provider == "restore" then return forward.restore() end
  if forward.present() then return nil, "dns_conflict" end
  if managed(cfg) then
    if not M.VALID[provider] and not M.ENCRYPTED[provider] then return nil, "dns_unsupported" end
    return switch_managed(cfg, provider)
  end
  if cfg.adguard_managed then return nil, "dns_adguard_readonly" end
  if forward.PROVIDERS[provider] then
    if cfg.dns_source == "adguard" then return nil, "dns_adguard_readonly" end
    return forward.enable(cfg, request or {provider=provider})
  end
  local vr, vwhy = vendor_call(cfg, "dns_apply", ctx, provider)
  if vr ~= nil or vwhy ~= nil then return vr, vwhy end

  local dm = M.read_dnsmasq()
  if cfg.dns_source == "adguard" or (dm and not dm.editable and A.status(cfg)) then
    return nil, "dns_adguard_readonly"
  end
  if not dm or not dm.editable then return nil, "dns_unsupported" end
  if forward.external() or dm.provider == "custom" or sys.sh("uci -q changes dhcp") ~= "" then return nil, "dns_conflict" end

  local cmds = M.dnsmasq_uci_cmds(dm.inst.section, provider, dm.inst.servers)
  cmds[#cmds + 1] = "uci commit dhcp"
  if not ok_exec(table.concat(cmds, " && ")) then return nil, "dns_write" end
  sys.exec("/etc/init.d/dnsmasq reload >/dev/null 2>&1")
  return { ok = true, provider = provider }
end

return M
