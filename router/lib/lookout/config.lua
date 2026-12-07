-- config: the effective configuration, assembled in the order of plan section 6.1:
--   1. environment (LOOKOUT_BASE, LOOKOUT_RUN, LOOKOUT_DATA, LOOKOUT_WAN, LOOKOUT_PROFILE,
--      LOOKOUT_ONESHOT, LOOKOUT_SYNCTEST, LOOKOUT_HOME_CC, LOOKOUT_TICKS)
--   2. UCI /etc/config/lookout (`uci -q show lookout`), when uci works
--   3. <base>/lookout.conf, the same syntax, read by parse_conf() below (tarball installs)
--   4. profile defaults (profiles/<id>.lua)
--   5. auto-detection for what is still unset (WAN, LAN, Wi-Fi interfaces; plan 6.3)
--   6. built-in defaults
-- Every value records where it came from in cfg.src[key]; run_dir/config.json holds both
-- (written by lookoutd, not in replay).
--
-- Public functions:
--   load{ base = dir, quick = bool } -> cfg     quick: reuse run_dir/config.json if present (api.lua)
--   parse_conf(text) -> sections                 UCI file syntax (config / option / list)
--   parse_uci_show(text) -> sections             `uci -q show <config>` output
--   profile(id) -> profile table                 "airtel-aot5222zy" -> profiles/airtel_aot5222zy.lua
--   detect_profile() -> id
--   detect_wan(ifs) -> l3 device, logical    detect_lan(ifs, wan_logical) -> device, ip, mask
--   detect_topology(ifs) -> probes/net_ubus build() result (mode, wan, wans, uplink, segments)
--   detect_wifi() -> AP interface names
--   Generic routers also get cfg.topology ("router" | "ap"), cfg.wans (more than one WAN, best
--   first) and cfg.uplink (AP mode: the LAN interface holding the default route); in AP mode
--   cfg.wan stays unset.
--   lan_pattern(ip, mask) -> Lua pattern matching addresses in the LAN (e.g. "^10%.0%.0%.")
--   public(cfg) -> the JSON-safe view written to config.json
--   FEATURES, set_feature(base, key, value) -> true, "uci" | "file" | nil, reason   (api.lua op=features)
--   read_features(base) -> { per_device_domains = bool | nil }   conf_set(text, type, name, key, value) -> text
local sys = require "lookout.sys"
local M = {}

-- The profile registry (plan 7 and 16.11), tried in order by detect_profile(); generic is the
-- fallback. A profile with an empty match list is listed (docs/hardware.md) but never detected.
M.PROFILES = { "airtel-aot5222zy", "jiorouter-ax6000-jidu6101", "openwrt-test-images" }

M.DEFAULTS = {
  run_dir = "/tmp/lookout",
  tick_active = 2, tick_idle = 10, send_every = 3600,
  fw_chain = "LOOKOUT_BLOCK",
  per_device_domains = false,   -- per-device site lists: off in the public version (plan 18.1 #6)
  storage_mode = "auto",        -- auto | flash | usb | ram (store.lua, plan 9.2)
  write_budget_mb = 25,         -- per day; over it, periodic saves stretch to twice their interval (plan 9.3)
  ram_snapshot_hours = 6,       -- ram mode: compressed snapshot of the data dir to flash
  board = { model = "OpenWrt router", soc = "", fw = "OpenWrt" },
  quirks = { hostname_ignore = {}, klog_keep = { "anic", "Oops" }, klog_drop = {} },
}

------------------------------------------------------------------ parsers
local function unquote(v)
  v = v:match("^%s*(.-)%s*$")
  local q = v:sub(1, 1)
  if (q == "'" or q == '"') and v:sub(-1) == q then return v:sub(2, -2) end
  return v
end

-- UCI file syntax: config <type> ['<name>'] / option <k> '<v>' / list <k> '<v>'; # comments
function M.parse_conf(text)
  local out, cur = {}, nil
  for line in (text or ""):gmatch("[^\n]+") do
    line = line:gsub("^%s+", "")
    if line ~= "" and line:sub(1, 1) ~= "#" then
      -- drop a trailing comment that is outside quotes
      local kw, rest = line:match("^(%a+)%s+(.*)$")
      if kw then
        local toks, i = {}, 1
        while i <= #rest do
          local c = rest:sub(i, i)
          if c == "#" then break
          elseif c == "'" or c == '"' then local j = rest:find(c, i + 1, true) or (#rest + 1); toks[#toks + 1] = rest:sub(i + 1, j - 1); i = j + 1
          elseif c:match("%s") then i = i + 1
          else local j = rest:find("[%s#]", i) or (#rest + 1); toks[#toks + 1] = rest:sub(i, j - 1); i = j end
        end
        if kw == "config" then
          cur = { type = toks[1], name = toks[2], o = {} }; out[#out + 1] = cur
        elseif cur and kw == "option" and toks[1] then cur.o[toks[1]] = toks[2] or ""
        elseif cur and kw == "list" and toks[1] then
          local l = cur.o[toks[1]]; if type(l) ~= "table" then l = {}; cur.o[toks[1]] = l end; l[#l + 1] = toks[2] or ""
        end
      end
    end
  end
  return out
end

-- `uci -q show lookout`:  lookout.main=lookout / lookout.main.data_dir='/x' /
-- lookout.@interface[0]=interface / lookout.wifi.ifname='phy0-ap0' 'phy1-ap0' (lists)
function M.parse_uci_show(text)
  local out, byname = {}, {}
  for line in (text or ""):gmatch("[^\n]+") do
    local sec, val = line:match("^[^.=]+%.([^.=]+)=(.*)$")
    if sec then
      local s = { type = val, name = not sec:match("^@") and sec or nil, o = {} }
      out[#out + 1] = s; byname[sec] = s
    else
      local sec2, k, v = line:match("^[^.=]+%.([^.=]+)%.([^.=]+)=(.*)$")
      local s = sec2 and byname[sec2]
      if s then
        local items = {}
        for q in v:gmatch("'([^']*)'") do items[#items + 1] = q end
        if #items > 1 then s.o[k] = items else s.o[k] = items[1] or unquote(v) end
      end
    end
  end
  return out
end

------------------------------------------------------------------ profiles
-- a profile with `extends = "<id>"` takes every field it does not set from that profile
-- (tables such as quirks are merged key by key); registry-only profiles extend "generic"
local merged = {}
function M.profile(id)
  if merged[id] then return merged[id] end
  local mod = "lookout.profiles." .. tostring(id):gsub("[^%w]", "_")
  local ok, p = pcall(require, mod)
  if not ok or type(p) ~= "table" then return nil end
  if p.extends and p.extends ~= id then
    local b = M.profile(p.extends)
    if b then
      local m = {}
      for k, v in pairs(b) do m[k] = v end
      for k, v in pairs(p) do
        if type(v) == "table" and type(b[k]) == "table" and (k == "defaults" or k == "probes" or k == "quirks" or k == "board") then
          local t = {}
          for kk, vv in pairs(b[k]) do t[kk] = vv end
          for kk, vv in pairs(v) do t[kk] = vv end
          m[k] = t
        else m[k] = v end
      end
      p = m
    end
  end
  merged[id] = p
  return p
end

-- declarative match rules (plan 16.11): any rule set may match; in a set every key must.
-- board_name is compared exactly, the other keys (model, target, ...) as Lua patterns.
-- Returns the first key of the rule set that matched, or nil.
function M.match_rules(rules, ident)
  if type(rules) ~= "table" then return nil end
  for _, rule in ipairs(rules) do
    local all, first = true, nil
    for k, want in pairs(rule) do
      local have = ident[k]
      if have == nil then all = false; break end
      if k == "board_name" then if have ~= want then all = false; break end
      elseif not tostring(have):find(want) then all = false; break end
      first = first and (first < k and first or k) or k
    end
    if all and first then return first end
  end
  return nil
end

-- the identity config can afford on every load: files OpenWrt writes at boot, no ubus call
function M.sysinfo()
  local function trim(s) s = s and s:match("^%s*(.-)%s*$"); return s ~= "" and s or nil end
  local rel = sys.readf("/etc/openwrt_release") or ""
  return { board_name = trim(sys.readf("/tmp/sysinfo/board_name")), model = trim(sys.readf("/tmp/sysinfo/model")),
           target = rel:match("DISTRIB_TARGET='([^']*)'"), release = rel:match("DISTRIB_RELEASE='([^']*)'") }
end

function M.detect_profile()
  local ident
  for _, id in ipairs(M.PROFILES) do
    local p = M.profile(id)
    if p and type(p.match) == "function" then local ok, yes = pcall(p.match, sys); if ok and yes then return id end
    elseif p and type(p.match) == "table" and #p.match > 0 then
      ident = ident or M.sysinfo()
      if M.match_rules(p.match, ident) then return id end
    end
  end
  return "generic"
end

------------------------------------------------------------------ auto-detection (plan 6.3)
local function ubus_ifaces()
  local d = sys.ubus("network.interface", "dump")
  return d and d.interface or nil
end

-- the WAN: the netifd interface holding the best default route (lowest metric, IPv4 before
-- IPv6-only), else `ip route show default`. Returns l3 device, logical name.
function M.detect_wan(ifs)
  local c = require("lookout.probes.net_ubus").rank(ifs)[1]
  if c then return c.i.l3_device or c.i.device, c.i.interface end
  local dev = sys.sh("ip route show default"):match("dev (%S+)")
  return dev
end

-- the main LAN: the logical interface "lan" when it has a private address, else the first other
-- non-WAN interface with one, else br-lan from `ip`. Returns device, address, mask.
function M.detect_lan(ifs, wan_logical)
  local best
  for _, i in ipairs(ifs or {}) do
    local a = i["ipv4-address"] and i["ipv4-address"][1]
    if i.interface ~= wan_logical and a and a.address and M.private(a.address) then
      if i.interface == "lan" then best = i; break end
      best = best or i
    end
  end
  if best then
    local a = best["ipv4-address"][1]
    return best.l3_device or best.device, a.address, a.mask
  end
  local o = sys.sh("ip -4 addr show dev br-lan")
  local ip, mask = o:match("inet (%d+%.%d+%.%d+%.%d+)/(%d+)")
  if ip then return "br-lan", ip, tonumber(mask) end
  return nil
end

-- router or access point, every WAN, the segments (probes/net_ubus.lua build(); plan 16.4, 16.12).
-- Uses the firewall zones and DHCP pools from UCI to tell an AP's LAN uplink from a WAN.
function M.detect_topology(ifs)
  if not ifs then return nil end
  local NU, U = require "lookout.probes.net_ubus", require "lookout.probes.putil"
  return NU.build({ interface = ifs }, nil, U.uci(sys.uci_show("firewall")), U.uci(sys.uci_show("dhcp")), nil, sys.time())
end

function M.detect_wifi()
  local l = {}
  local w = sys.ubus("network.wireless", "status")
  if w then
    local radios = {}
    for r in pairs(w) do radios[#radios + 1] = r end
    table.sort(radios)
    for _, r in ipairs(radios) do
      for _, i in ipairs(w[r].interfaces or {}) do
        local mode = type(i.config) == "table" and i.config.mode or "ap"
        if i.ifname and mode == "ap" then l[#l + 1] = i.ifname end   -- not sta / mesh / monitor
      end
    end
  end
  if #l == 0 then
    local cur
    for line in sys.sh("iw dev"):gmatch("[^\n]+") do
      local n = line:match("^%s*Interface (%S+)")
      if n then cur = n
      elseif cur and line:match("^%s*type AP") then l[#l + 1] = cur; cur = nil end
    end
    table.sort(l)
  end
  return l
end

function M.private(ip)
  local a, b = ip:match("^(%d+)%.(%d+)%.")
  a, b = tonumber(a), tonumber(b)
  return a == 10 or (a == 172 and b and b >= 16 and b < 32) or (a == 192 and b == 168) or false
end

-- pattern for addresses inside the LAN's IPv4 subnet (octet-aligned; /24 when unsure)
function M.lan_pattern(ip, mask)
  local o = {}
  for n in (ip or ""):gmatch("%d+") do o[#o + 1] = n end
  if #o ~= 4 then return nil end
  local keep = (mask and mask <= 8) and 1 or (mask and mask <= 16) and 2 or 3
  local p = {}
  for i = 1, keep do p[i] = o[i] end
  return "^" .. table.concat(p, "%.") .. "%."
end

------------------------------------------------------------------ load
local function truthy(v) return v == "1" or v == "true" or v == "yes" or v == "on" end

-- UCI `source` / `engine` values -> probe pins (nil: auto)
local SOURCE = {
  dns = { dnsmasq = "dns_dnsmasq", adguard = "dns_adguard", none = "dns_none" },
  adblock = { hosts = "adblock_hosts", adguard = "adblock_adguard" },
  flows = { procfs = "flows_procfs", nlbwmon = "flows_nlbwmon" },
}
M.SOURCE = SOURCE

local function sections_to_flat(secs)
  local f = {}
  for _, s in ipairs(secs or {}) do
    local o = s.o
    if s.type == "lookout" then
      for _, k in ipairs({ "profile", "data_dir", "run_dir", "tick_active", "tick_idle", "home_cc", "router_id", "low_memory", "config_version" }) do if o[k] and o[k] ~= "" then f[k] = o[k] end end
      -- older spelling; `config features` (what set_feature writes) wins wherever it is
      if o.per_device_domains and o.per_device_domains ~= "" and f.per_device_domains == nil then f.per_device_domains = truthy(o.per_device_domains) end
    elseif s.type == "setup" then
      -- phase 7: nil (no section) is an install from before setup existed, which counts as complete
      f.setup_state = (o.state == "complete" or o.state == "in_progress") and o.state or "new"
    elseif s.type == "server" then
      if o.key_file and o.key_file ~= "" then f.key_file = o.key_file end
    elseif s.type == "features" then
      if o.per_device_domains and o.per_device_domains ~= "" then f.per_device_domains = truthy(o.per_device_domains) end
    elseif s.type == "dns" then
      -- source auto | dnsmasq | adguard | none -> the dns probe pin (caps.select)
      if o.source and SOURCE.dns[o.source] then f.probe_dns = SOURCE.dns[o.source] end
      for _, k in ipairs({ "adguard_url", "adguard_user", "adguard_pass_file" }) do if o[k] and o[k] ~= "" then f[k] = o[k] end end
    elseif s.type == "adblock" then
      if o.engine and SOURCE.adblock[o.engine] then f.probe_adblock = SOURCE.adblock[o.engine] end
    elseif s.type == "flows" then
      if o.source and SOURCE.flows[o.source] then f.probe_flows = SOURCE.flows[o.source] end
    elseif s.type == "storage" then
      if o.mode and o.mode ~= "" then f.storage_mode = o.mode end
      for _, k in ipairs({ "write_budget_mb", "ram_snapshot_hours", "snapshot_dir" }) do if o[k] and o[k] ~= "" then f[k] = tonumber(o[k]) or o[k] end end
    elseif s.type == "history" then
      if o.days and o.days ~= "" then f.history_days = tonumber(o.days) end
      if o.insights_days and o.insights_days ~= "" then f.insights_days = tonumber(o.insights_days) end
    elseif s.type == "network" then
      if o.isp_name and o.isp_name ~= "" then f.isp_name = o.isp_name end
      if o.home_cc and o.home_cc ~= "" then f.home_cc = o.home_cc end
    elseif s.type == "interface" and o.name and o.name ~= "" then
      local dev = o.name
      if o.kind ~= "device" then f["logical_" .. (o.role or "")] = o.name end
      if o.role == "wan" and (o.primary == "1" or not f.wan) then f.wan = dev; f.wan_kind = o.kind end
      if o.role == "lan" and not f.lan then f.lan = dev; f.lan_kind = o.kind end
    elseif s.type == "wifi" then
      local l = o.ifname
      if type(l) == "string" then l = { l } end
      if type(l) == "table" then local c = {}; for _, x in ipairs(l) do if x ~= "" then c[#c + 1] = x end end; if #c > 0 then f.wifi = c end end
    end
  end
  return f
end

-- logical netifd name -> kernel device (only when kind is not 'device')
local function resolve(name, kind)
  if not name or kind == "device" then return name end
  local s = sys.ubus("network.interface." .. name, "status")
  return s and (s.l3_device or s.device) or name
end

local function script_dir()
  local src = debug.getinfo(1, "S").source:match("^@(.*)/lib/lookout/config%.lua$")
  return src
end

function M.load(o)
  o = o or {}
  local cfg, src = {}, {}
  cfg.src = src
  local function set(k, v, from) if v ~= nil and cfg[k] == nil then cfg[k] = v; src[k] = from end end
  local env = sys.getenv

  -- 1. environment
  set("base", env("LOOKOUT_BASE"), "env")
  set("run_dir", env("LOOKOUT_RUN"), "env")
  set("data_dir", env("LOOKOUT_DATA"), "env")
  set("wan", env("LOOKOUT_WAN"), "env")
  set("profile", env("LOOKOUT_PROFILE"), "env")
  set("home_cc", env("LOOKOUT_HOME_CC"), "env")
  cfg.oneshot = env("LOOKOUT_ONESHOT") == "1"
  cfg.synctest = env("LOOKOUT_SYNCTEST") == "1"
  cfg.ticks = tonumber(env("LOOKOUT_TICKS") or "")
  set("base", o.base, "arg")
  set("base", script_dir(), "default")
  cfg.base = (cfg.base or "."):gsub("/+$", "")

  -- 2. UCI, 3. lookout.conf (the file wins over nothing; UCI wins over the file)
  local file = sys.readf(cfg.base .. "/lookout.conf")
  local fflat = file and sections_to_flat(M.parse_conf(file)) or {}
  local uflat = {}
  if not o.quick or not file then
    local u = sys.uci_show("lookout")
    if u ~= "" then uflat = sections_to_flat(M.parse_uci_show(u)) end
  end
  for _, layer in ipairs({ { uflat, "uci" }, { fflat, "file" } }) do
    for k, v in pairs(layer[1]) do set(k, v, layer[2]) end
  end

  if o.quick then
    local run = cfg.run_dir
    if not run then
      local p = (cfg.profile and cfg.profile ~= "auto") and M.profile(cfg.profile)
      run = p and p.defaults and p.defaults.run_dir or M.DEFAULTS.run_dir
    end
    local j = sys.loadjson(run .. "/config.json", nil)
    if j and j.run_dir then j.src = j.src or {}; j.quick = true; return j end
  end

  -- 4. profile
  if not cfg.profile or cfg.profile == "auto" then cfg.profile = M.detect_profile(); src.profile = "auto" end
  local P = M.profile(cfg.profile)
  if not P then P = M.profile("generic"); cfg.profile = "generic"; src.profile = "fallback" end
  cfg.P = P
  for k, v in pairs(P.defaults or {}) do set(k, v, "profile") end
  set("board", P.board, "profile")
  set("quirks", P.quirks, "profile")
  cfg.vendor = P.vendor or {}

  -- 5. auto-detection for what is still missing (generic routers)
  if not cfg.wan or not cfg.lan or not cfg.lan_ip then
    local ifs = ubus_ifaces()
    local topo = M.detect_topology(ifs)
    if topo then
      set("topology", topo.mode, "auto")
      local w = topo.wan
      if w then set("wan", w.ifname, "auto") end
      if #topo.wans > 1 then
        local l = {}; for _, x in ipairs(topo.wans) do l[#l + 1] = x.ifname end
        set("wans", l, "auto")
      end
      if topo.uplink then set("uplink", topo.uplink.ifname, "auto") end
      local seg = topo.segments[1]
      if seg and seg.ip4 and M.private(seg.ip4) then
        set("lan", seg.ifname, "auto"); set("lan_ip", seg.ip4, "auto"); set("lan_mask", seg.mask4, "auto")
      end
    end
    if not topo then
      local wan, wanl = M.detect_wan(ifs)
      set("wan", wan, "auto")
      local lan, ip, mask = M.detect_lan(ifs, wanl or cfg.logical_wan)
      set("lan", lan, "auto"); set("lan_ip", ip, "auto"); set("lan_mask", mask, "auto")
    elseif not cfg.lan then
      local lan, ip, mask = M.detect_lan(nil)
      set("lan", lan, "auto"); set("lan_ip", ip, "auto"); set("lan_mask", mask, "auto")
    end
  end
  cfg.wan = src.wan ~= "auto" and resolve(cfg.wan, cfg.wan_kind) or cfg.wan
  cfg.lan = src.lan ~= "auto" and resolve(cfg.lan, cfg.lan_kind) or cfg.lan
  if not cfg.wifi then set("wifi", M.detect_wifi(), "auto") end

  -- 6. built-in defaults
  for k, v in pairs(M.DEFAULTS) do set(k, v, "default") end
  set("data_dir", cfg.base .. "/data", "default")
  cfg.run_dir = cfg.run_dir:gsub("/+$", ""); cfg.data_dir = cfg.data_dir:gsub("/+$", "")
  cfg.tick_active, cfg.tick_idle = tonumber(cfg.tick_active) or 2, tonumber(cfg.tick_idle) or 10
  set("lan4", M.lan_pattern(cfg.lan_ip, cfg.lan_mask), "auto")
  return cfg
end

-- the dashboard access key file: server.key_file (package installs: /etc/lookout/key), else
-- <data_dir>/key (tarball installs). A package install from before phase 7 may still have it in
-- the data dir until its first apply or migration: that copy is used while key_file is missing.
function M.key_path(cfg)
  local d = (cfg.data_dir or ".") .. "/key"
  if cfg.key_file and cfg.key_file ~= "" then
    if sys.exists(cfg.key_file) or not sys.exists(d) then return cfg.key_file end
  end
  return d
end
-- setup state: "complete" when there is no setup section (an install from before phase 7)
function M.setup_complete(cfg) return cfg.setup_state == nil or cfg.setup_state == "complete" end

------------------------------------------------------------------ features (Settings switches)
-- Switches the dashboard may change (api.lua op=features), with their type. Stored as options of
-- `config features 'features'`: in UCI /etc/config/lookout when the router has it (package
-- installs), else in <base>/lookout.conf (tarball installs). lookoutd re-reads them on reload.
M.FEATURES = { per_device_domains = "boolean" }

-- set `option <key> '<value>'` in the named section of a UCI-syntax file, adding the option or
-- the section when missing; everything else is kept as it is
function M.conf_set(text, typ, name, key, value)
  local lines = {}
  for line in ((text or "") .. (text and text ~= "" and not text:find("\n$") and "\n" or "")):gmatch("([^\n]*)\n") do lines[#lines + 1] = line end
  local opt = "\toption " .. key .. " '" .. value .. "'"
  local start, stop
  for i, line in ipairs(lines) do
    local t, n = line:match("^%s*config%s+(%S+)%s*(.-)%s*$")
    if t then
      if start and not stop then stop = i - 1 end
      n = n:gsub("^['\"]", ""):gsub("['\"]$", "")
      if not start and t == typ and (n == name or n == "") then start = i end
    end
  end
  if start then
    stop = stop or #lines
    for i = start + 1, stop do
      if lines[i]:match("^%s*option%s+" .. key:gsub("%p", "%%%0") .. "%s") then lines[i] = opt; return table.concat(lines, "\n") .. "\n" end
    end
    table.insert(lines, start + 1, opt)
    return table.concat(lines, "\n") .. "\n"
  end
  if #lines > 0 and lines[#lines] ~= "" then lines[#lines + 1] = "" end
  lines[#lines + 1] = "config " .. typ .. " '" .. name .. "'"
  lines[#lines + 1] = opt
  return table.concat(lines, "\n") .. "\n"
end

-- persist one feature switch; returns true, "uci" | "file", or nil, reason
function M.set_feature(base, key, value)
  if M.FEATURES[key] ~= "boolean" or type(value) ~= "boolean" then return nil, "bad feature" end
  local v = value and "1" or "0"
  if sys.exists("/etc/config/lookout") then
    local ok = sys.exec("uci -q set lookout.features=features && uci -q set lookout.features." .. key .. "='" .. v .. "' && uci -q commit lookout")
    if ok == true or ok == 0 then return true, "uci" end
    return nil, "uci failed"
  end
  local p = base .. "/lookout.conf"
  if not sys.writef(p, M.conf_set(sys.readf(p) or "", "features", "features", key, v)) then return nil, "cannot write " .. p end
  return true, "file"
end

-- the feature switches as stored (UCI wins over the file, as in load); nil = not set there
function M.read_features(base)
  local u = sys.uci_show("lookout")
  local uf = u ~= "" and sections_to_flat(M.parse_uci_show(u)) or {}
  local file = sys.readf(base .. "/lookout.conf")
  local ff = file and sections_to_flat(M.parse_conf(file)) or {}
  local out = {}
  for k in pairs(M.FEATURES) do
    local v = uf[k]; if v == nil then v = ff[k] end
    if type(v) == "string" then v = truthy(v) end
    out[k] = v
  end
  return out
end

-- what config.json and Settings show (no functions, no profile table)
function M.public(cfg)
  local o = {}
  for k, v in pairs(cfg) do if k ~= "P" and type(v) ~= "function" then o[k] = v end end
  return o
end

return M
