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
--   lan_pattern(ip, mask) -> Lua pattern matching addresses in the LAN (e.g. "^10%.0%.0%.")
--   public(cfg) -> the JSON-safe view written to config.json
local sys = require "lookout.sys"
local M = {}

M.PROFILES = { "airtel-aot5222zy" }   -- tried in order by detect_profile(); generic is the fallback

M.DEFAULTS = {
  run_dir = "/tmp/lookout",
  tick_active = 2, tick_idle = 10, send_every = 3600,
  fw_chain = "LOOKOUT_BLOCK",
  per_device_domains = false,   -- per-device site lists: off in the public version (plan 18.1 #6)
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
function M.profile(id)
  local mod = "lookout.profiles." .. tostring(id):gsub("[^%w]", "_")
  local ok, p = pcall(require, mod)
  if ok and type(p) == "table" then return p end
  return nil
end

function M.detect_profile()
  for _, id in ipairs(M.PROFILES) do
    local p = M.profile(id)
    if p and p.match then local ok, yes = pcall(p.match, sys); if ok and yes then return id end end
  end
  return "generic"
end

------------------------------------------------------------------ auto-detection (plan 6.3)
local function ubus_ifaces()
  local d = sys.ubus("network.interface", "dump")
  return d and d.interface or nil
end

function M.detect_wan(ifs)
  for _, i in ipairs(ifs or {}) do
    for _, r in ipairs(i.route or {}) do
      if r.target == "0.0.0.0" and r.mask == 0 and i.up then return i.l3_device or i.device, i.interface end
    end
  end
  local dev = sys.sh("ip route show default"):match("dev (%S+)")
  return dev
end

function M.detect_lan(ifs, wan_logical)
  for _, i in ipairs(ifs or {}) do
    local a = i["ipv4-address"] and i["ipv4-address"][1]
    if i.interface ~= wan_logical and a and a.address and M.private(a.address) then
      return i.l3_device or i.device, a.address, a.mask
    end
  end
  local o = sys.sh("ip -4 addr show dev br-lan")
  local ip, mask = o:match("inet (%d+%.%d+%.%d+%.%d+)/(%d+)")
  if ip then return "br-lan", ip, tonumber(mask) end
  return nil
end

function M.detect_wifi()
  local l = {}
  local w = sys.ubus("network.wireless", "status")
  if w then
    local radios = {}
    for r in pairs(w) do radios[#radios + 1] = r end
    table.sort(radios)
    for _, r in ipairs(radios) do
      for _, i in ipairs(w[r].interfaces or {}) do if i.ifname then l[#l + 1] = i.ifname end end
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

local function sections_to_flat(secs)
  local f = {}
  for _, s in ipairs(secs or {}) do
    local o = s.o
    if s.type == "lookout" then
      for _, k in ipairs({ "profile", "data_dir", "run_dir", "tick_active", "tick_idle", "home_cc", "per_device_domains" }) do if o[k] and o[k] ~= "" then f[k] = o[k] end end
    elseif s.type == "features" then
      if o.per_device_domains and o.per_device_domains ~= "" then f.per_device_domains = truthy(o.per_device_domains) end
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
    local wan, wanl = M.detect_wan(ifs)
    set("wan", wan, "auto")
    local lan, ip, mask = M.detect_lan(ifs, wanl or cfg.logical_wan)
    set("lan", lan, "auto"); set("lan_ip", ip, "auto"); set("lan_mask", mask, "auto")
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

-- what config.json and Settings show (no functions, no profile table)
function M.public(cfg)
  local o = {}
  for k, v in pairs(cfg) do if k ~= "P" and type(v) ~= "function" then o[k] = v end end
  return o
end

return M
