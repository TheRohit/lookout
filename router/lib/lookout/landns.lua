-- landns: the optional local DNS name for this router's dashboard (Settings › Router). On stock
-- OpenWrt it adds one named `config domain` section to /etc/config/dhcp:
--
--   config domain 'lookout_lan'
--   	option name 'lookout.lan'
--   	option ip '192.0.2.1'
--   	option lookout_ip '192.0.2.1'
--
-- OpenWrt adds that section to dnsmasq's local hosts, so clients that ask this
-- router for DNS find the dashboard at lookout.lan[:port]. Nothing else changes: not the
-- router's hostname, not the firewall, not TLS, not which DNS server is authoritative. The
-- section is the opt-in and the persistence (UCI survives reboots and sysupgrade); turning it
-- off deletes only that section, and only while it still holds what lookout wrote.
--
-- The name is not universally visible: devices using Private DNS, iCloud Private Relay or a
-- browser's own secure DNS resolve it elsewhere, and .lan is a local convention (RFC 8375
-- reserves .home.arpa, not .lan). See docs-site/content/docs/dashboard.mdx.
--
--   NAME, SECTION, CONFIG             lookout.lan, the UCI section name, dhcp
--   url(name, port) -> "http://..."   port 80 is left out; a missing/odd port reads as 8080
--   own(secs) -> section | nil        the section named SECTION (settings.parse result)
--   own_ok(sec) -> bool               it is a `domain` for NAME with one plain name
--   claimants(secs) -> list           every other section that claims NAME ({ key, type, name, ip })
--   hosts_claim(text) -> bool         /etc/hosts names it too
--   status_from(secs, o) -> view      o = { ip, port, running, hosts, ts, why }
--   plan(secs, o) -> plan | nil, why  o = { on, ip, port, hosts }; changes + revert are uci lines
--   status(sys, cfg) -> view          reads /etc/config/dhcp, /etc/hosts and pidof
--   set(sys, cfg, on) -> view | nil, why
--       writes with uci and restarts dnsmasq; a failed write or restart is put back, and the
--       section is only touched while it is lookout's own
--   view(sys, cfg, run) -> view       what api.lua op=lan_name answers: <run>/lan_name.json (the
--                                     collector publishes it; the web user is not given /etc/config)
--   cleanup(sys, cfg) -> bool         for `lookout _uninstall`: off, while it is still ours
local M = { NAME = "lookout.lan", SECTION = "lookout_lan", CONFIG = "dhcp", PORT = 8080,
            RESTART = "/etc/init.d/dnsmasq restart >/dev/null 2>&1" }

local function same(a, b)
  if type(a) ~= "string" then return false end
  a = a:lower():gsub("%.$", "")
  return a == b
end

local function portnum(v)
  v = tonumber(v)
  if v and v >= 1 and v <= 65535 and v == math.floor(v) then return v end
  return M.PORT
end

function M.url(name, port)
  port = portnum(port)
  if port == 80 then return "http://" .. name .. "/" end
  return "http://" .. name .. ":" .. tostring(port) .. "/"
end

local function ip4(v)
  if type(v) ~= "string" then return nil end
  local a, b, c, d = v:match("^(%d+)%.(%d+)%.(%d+)%.(%d+)$")
  if not a then return nil end
  for _, o in ipairs({ a, b, c, d }) do
    local n = tonumber(o)
    if n > 255 or (#o > 1 and o:sub(1, 1) == "0") then return nil end
  end
  return v
end

-- the sections that name NAME: DHCP hostnames (domain, host, cname) and a dnsmasq address/server
-- line such as `/lookout.lan/192.0.2.1` or `#` (which turns name resolution off)
local function names(s)
  local o = s.o or {}
  local out = {}
  local function add(v)
    if type(v) == "table" then for _, x in ipairs(v) do add(x) end
    elseif type(v) == "string" then for w in v:gmatch("%S+") do out[#out + 1] = w end end
  end
  if s.type == "domain" or s.type == "host" then add(o.name)
  elseif s.type == "cname" then add(o.cname); add(o.name) end
  if s.type == "dnsmasq" then
    for _, k in ipairs({ "address", "server" }) do
      local v = o[k]
      for _, x in ipairs(type(v) == "table" and v or { v }) do
        if type(x) == "string" then
          for n in x:gmatch("/([^/]+)") do out[#out + 1] = n end
        end
      end
    end
  end
  return out
end

function M.own(secs)
  for _, s in ipairs(secs or {}) do if s.name == M.SECTION then return s end end
end

function M.own_ok(sec)
  if not sec or sec.type ~= "domain" then return false end
  local o = sec.o or {}
  -- A section name is not proof of ownership. Leave pre-existing or edited records alone,
  -- including ones whose address or extra options we could not safely restore.
  if o.name ~= M.NAME or not ip4(o.ip) or o.lookout_ip ~= o.ip then return false end
  for k in pairs(o) do if k ~= "name" and k ~= "ip" and k ~= "lookout_ip" then return false end end
  return true
end

function M.claimants(secs)
  local out = {}
  for _, s in ipairs(secs or {}) do
    if s.name ~= M.SECTION then
      for _, n in ipairs(names(s)) do
        if same(n, M.NAME) or (s.type == "host" and same(n, "lookout")) then
          out[#out + 1] = { key = s.key, name = n, ip = ip4(s.o and s.o.ip), type = s.type }
          break
        end
      end
    end
  end
  return out
end

-- /etc/hosts: "192.0.2.1 lookout.lan other.lan" (comments and blank lines ignored)
function M.hosts_claim(text)
  for line in (text or ""):gmatch("[^\n]+") do
    line = line:gsub("#.*$", "")
    local names_ = line:match("^%s*%S+%s+(.+)$")
    if names_ then for n in names_:gmatch("%S+") do if same(n, M.NAME) or same(n, "lookout") then return true end end end
  end
  return false
end

local function has_dnsmasq(secs)
  for _, s in ipairs(secs or {}) do if s.type == "dnsmasq" then return true end end
  return false
end

-- DNS off (port 0) in every dnsmasq section: nothing on this router would answer the name
local function dns_off(secs)
  local found = false
  for _, s in ipairs(secs or {}) do
    if s.type == "dnsmasq" then
      found = true
      if (tonumber(s.o and s.o.port) or 53) ~= 0 then return false end
    end
  end
  return found
end

-- the view the dashboard reads and the command answers. Pure: no sys.
function M.status_from(secs, o)
  o = o or {}
  local p = portnum(o.port)
  local v = { name = M.NAME, port = p, url = M.url(M.NAME, p), ip_now = ip4(o.ip),
              ts = o.ts, running = o.running and true or nil }
  if o.why then v.supported = false; v.why = o.why; v.on = false; return v end
  v.supported = true
  local own = M.own(secs)
  v.on = M.own_ok(own)
  if own and not v.on then v.taken = true end
  if v.on then
    v.ip = ip4(own.o.ip)
    v.stale = v.ip ~= nil and v.ip_now ~= nil and v.ip ~= v.ip_now or nil
  end
  local c = M.claimants(secs)
  if M.hosts_claim(o.hosts) then c[#c + 1] = { name = M.NAME, type = "hosts" } end
  if #c > 0 then v.conflict = c[1]; v.conflicts = #c end
  v.dns_off = dns_off(secs) or nil
  if not has_dnsmasq(secs) then v.supported = false; v.why = "dnslan_unsupported"; v.on = false end
  return v
end

local function uci_set(sec, opt, val)
  return "uci set " .. M.CONFIG .. "." .. sec .. "." .. opt .. "='" .. val .. "'"
end
local function commit() return "uci commit " .. M.CONFIG end
local function del() return "uci delete " .. M.CONFIG .. "." .. M.SECTION end
local function create(ip)
  return { "uci set " .. M.CONFIG .. "." .. M.SECTION .. "=domain",
           uci_set(M.SECTION, "name", M.NAME), uci_set(M.SECTION, "ip", ip),
           uci_set(M.SECTION, "lookout_ip", ip), commit() }
end

-- what turning it on or off would do. Never considers a section that is not ours a thing to edit.
function M.plan(secs, o)
  o = o or {}
  local ip = ip4(o.ip)
  if o.on and not ip then return nil, "dnslan_no_ip" end
  local own = M.own(secs)
  if own and not M.own_ok(own) then return nil, "dnslan_taken" end
  local c = M.claimants(secs)
  if o.hosts and M.hosts_claim(o.hosts) then c[#c + 1] = { name = M.NAME, type = "hosts" } end
  local base = { on = o.on and true or false, name = M.NAME, ip = ip, port = portnum(o.port),
                 url = M.url(M.NAME, o.port) }
  if o.on then
    if #c > 0 then return nil, "dnslan_conflict" end
    if own and ip4(own.o and own.o.ip) == ip then base.changed = false; return base end
    base.changed = true
    base.changes = create(ip)
    base.revert = own and create(own.o.ip) or { del(), commit() }
    return base
  end
  if not own then base.changed = false; return base end
  base.changed = true
  base.changes = { del(), commit() }
  -- put the very section back if the restart fails: it was ours and held these values
  base.revert = create(own.o.ip)
  return base
end

local function ok(r) return r == 0 or r == true end

local function pids(sys)
  return require("lookout.probes.dnsmasq_uci").daemons(sys.sh("pidof dnsmasq"), sys.readf)
end

-- procd can return before the new process is running. Like setup, ignore old pids, jail
-- wrappers, helper processes and daemons that exit immediately.
local function restart(sys, previous)
  local seen = {}
  for _, p in ipairs(previous) do seen[p] = true end
  if not ok(sys.exec(M.RESTART)) then return false end
  for _ = 1, 12 do
    sys.sleep(0.25)
    for _, p in ipairs(pids(sys)) do
      if not seen[p] then
        sys.sleep(0.5)
        for _, q in ipairs(pids(sys)) do if p == q then return true end end
        seen[p] = true
      end
    end
  end
  return false
end

local function run_all(sys, list)
  for _, c in ipairs(list or {}) do if not ok(sys.exec(c)) then return false end end
  return true
end

local function read_secs(sys)
  local text = sys.readf("/etc/config/dhcp")
  if not text then return nil end
  return require("lookout.settings").parse(text)
end

local function base(cfg)
  local p = portnum(cfg.server_port)
  return { name = M.NAME, port = p, url = M.url(M.NAME, p), ip_now = ip4(cfg.lan_ip) }
end

function M.status(sys, cfg)
  local v = base(cfg)
  if #(cfg.vendor or {}) > 0 or not sys.exists("/etc/init.d/dnsmasq") or not sys.exists("/etc/config/dhcp") then
    v.supported = false; v.why = "dnslan_unsupported"; return v
  end
  local secs = read_secs(sys)
  if not secs or not has_dnsmasq(secs) then v.supported = false; v.why = "dnslan_unsupported"; return v end
  -- Keep an existing switch available for removal even if the router's role or IP has changed.
  v = M.status_from(secs, { ip = v.ip_now, port = v.port, running = #pids(sys) > 0,
                             hosts = sys.readf("/etc/hosts"), ts = math.floor(sys.time()) })
  local instances = 0
  for _, s in ipairs(secs) do if s.type == "dnsmasq" then instances = instances + 1 end end
  if instances > 1 then v.why = "dnslan_many"
  elseif cfg.bridge then v.why = "dnslan_bridge"
  elseif cfg.topology == "ap" then v.why = "dnslan_ap"
  elseif not v.ip_now then v.why = "dnslan_no_ip"
  elseif v.dns_off then v.why = "dnslan_disabled" end
  -- When the managed resolver is in front, its conditional forwarding rule uses the
  -- local domain. Do not assume it forwards .lan when the owner chose another suffix.
  if not v.why and cfg.adguard_managed then
    for _, s in ipairs(secs) do
      if s.type == "dnsmasq" and not same(s.o.domain or "lan", "lan") then
        v.why = "dnslan_domain"; break
      end
    end
  end
  if v.why then v.supported = false end
  -- Keep url as the direct dashboard URL, even if a shortcut also exists. The browser
  -- must always have a way back in if the admin web server stops accepting HTTP.
  local shortcut = require("lookout.lan_shortcut").status(sys, cfg)
  if v.on or shortcut.on or shortcut.stale then v.shortcut = shortcut end
  return v
end

-- Both the collector timer and the published file use wall time, which can step backwards.
function M.recent(now, stamp, seconds)
  return stamp ~= nil and stamp <= now and now - stamp < seconds
end

-- the answer after a write; never reads /etc/config/dhcp as the unprivileged web user
function M.view(sys, cfg, run)
  local doc = run and sys.loadjson(run .. "/lan_name.json", nil) or nil
  if type(doc) ~= "table" then
    local v = base(cfg)
    v.pending = true
    return v
  end
  local p = portnum(cfg.server_port or doc.port)
  doc.name, doc.port, doc.url = M.NAME, p, M.url(M.NAME, p)
  return doc
end

-- Only an explicit shortcut request may change the admin web server to add a rule.
-- The same spool lock serialises both switches. The target is never supplied by the browser.
function M.set_shortcut(sys, cfg, on)
  local v = M.status(sys, cfg)
  if on then
    if not v.on then return nil, "dnslan_name_required" end
    if not v.supported then return nil, v.why or "dnslan_unsupported" end
    if not v.running then return nil, "dnslan_stopped" end
    if v.conflict then return nil, "dnslan_conflict" end
    if v.stale then return nil, "dnslan_stale" end
    if v.port == 80 then return nil, "lanshort_port" end
  end
  if not on and not (v.shortcut and (v.shortcut.on or v.shortcut.stale)) then return v end
  local ok_, why = require("lookout.lan_shortcut").set(sys, cfg, on)
  if not ok_ then return nil, why end
  return M.status(sys, cfg)
end

-- turn it on or off. Refuses a setup it cannot do without changing it; puts back its own write
-- when uci or the restart fails. `on` is a boolean. Turning it off needs no LAN address (one may
-- have gone), so an install can always take its own record away.
function M.set(sys, cfg, on)
  local st = M.status(sys, cfg)
  if st.why == "dnslan_unsupported" or st.why == "dnslan_many" or (on and not st.supported) then return nil, st.why or "dnslan_unsupported" end
  local secs = read_secs(sys)
  if not secs or not has_dnsmasq(secs) then return nil, "dnslan_unsupported" end
  local before, previous = pids(sys)
  local running = #before > 0
  if on and not running then return nil, "dnslan_stopped" end
  local p, why = M.plan(secs, { on = on, ip = cfg.lan_ip, port = st.port,
                                hosts = sys.readf("/etc/hosts") })
  if not p then return nil, why end
  if not p.changed then
    if not on then return M.set_shortcut(sys, cfg, false) end
    return st
  end
  -- A package-wide commit would otherwise also commit someone else's pending edits.
  if sys.sh("uci -q changes dhcp && echo clean") ~= "clean\n" then return nil, "dnslan_pending" end
  -- Detach first so a successful DNS removal never leaves a live redirect.
  -- On rollback restore only a current, owned rule, never stale or edited content.
  local restore = not on and st.on and st.supported and st.running and not st.stale and not st.conflict
                  and st.shortcut and st.shortcut.on and st.shortcut.supported and not st.shortcut.stale
  if not on and st.shortcut and (st.shortcut.on or st.shortcut.stale) then
    local removed, err = require("lookout.lan_shortcut").set(sys, cfg, false)
    if not removed then return nil, err end
  end
  local function failed(reason)
    if restore then
      if sys.sh("uci -q changes dhcp && echo clean") ~= "clean\n" then return nil, "dnslan_recovery" end
      local now = M.status(sys, cfg)
      if not now.on or now.ip ~= st.ip then return nil, "dnslan_recovery" end
      local sc = now.shortcut
      if not sc or sc.on or sc.stale or not M.set_shortcut(sys, cfg, true) then return nil, "lanshort_recovery" end
    elseif not on and st.shortcut and st.shortcut.on then
      -- Configured does not mean safe to reactivate. Report the partial change.
      return nil, "dnslan_shortcut_removed"
    end
    return nil, reason
  end
  if not run_all(sys, p.changes) then
    sys.exec("uci -q revert dhcp.lookout_lan")
    return failed("dnslan_write")
  end
  local after = read_secs(sys)
  local entry = M.own(after)
  if after and ((on and (not M.own_ok(entry) or entry.o.ip ~= p.ip)) or (not on and entry)) then
    -- Another writer changed the record. Do not overwrite it during rollback.
    return nil, "dnslan_write"
  end
  if not after or (running and not restart(sys, previous)) then
    local _, current = pids(sys)
    if sys.sh("uci -q changes dhcp && echo clean") ~= "clean\n" then return nil, "dnslan_recovery" end
    local restored = run_all(sys, p.revert)
    if not restored then sys.exec("uci -q revert dhcp.lookout_lan") end
    if (running and not restart(sys, current)) or not restored then return nil, "dnslan_recovery" end
    return failed(after and "dnslan_restart" or "dnslan_write")
  end
  return M.status(sys, cfg)
end

function M.cleanup(sys, cfg)
  -- The DNS entry may already have been removed by hand.
  local shortcut = require "lookout.lan_shortcut"
  local sc = shortcut.status(sys, cfg)
  if (sc.on or sc.stale) and not shortcut.set(sys, cfg, false) then return false end
  if not sys.exists("/etc/config/dhcp") then return false end
  local secs = read_secs(sys)
  if not secs or not M.own_ok(M.own(secs)) then return false end
  return M.set(sys, cfg, false) ~= nil
end

return M
