#!/usr/bin/lua
-- lookout API (run by httpd.lua with CGI-style env). Every call needs the access key in the
-- lookout_key cookie. Ops: state, day, ins, wifi, wifi_save, wifi_del, pcap, rename, block, unblock, capture,
-- adblock, adblock_update, adblock_allow.
local HERE = (debug.getinfo(1, "S").source:match("^@(.*)/api%.lua$")) or "."
local BASE = os.getenv("LOOKOUT_BASE") or HERE
if not package.path:find(HERE .. "/lib/?.lua", 1, true) then package.path = HERE .. "/lib/?.lua;" .. package.path end
local sys = require "lookout.sys"
local jsonc = sys.json
local cfg = require("lookout.config").load({ base = BASE, quick = true })
local DATA = cfg.data_dir
local RUN = cfg.run_dir
-- helper scripts need the paths when they are not the defaults (as in lookoutd.lua)
local SCRIPTENV = (RUN ~= "/tmp/lookout" and ("LOOKOUT_RUN=" .. RUN .. " ") or "") .. (DATA ~= BASE .. "/data" and ("LOOKOUT_DATA=" .. DATA .. " ") or "")

local readf, writef = sys.readf, sys.writef
local function loadjson(p) return sys.loadjson(p, {}) end
local setcookie   -- rename-shim (one release): a browser that still sends nd_key gets lookout_key
local function out(code, obj, ctype)
  io.write("Status: " .. code .. "\r\nContent-Type: " .. (ctype or "application/json") .. "\r\nCache-Control: no-store\r\n" ..
           (setcookie and ("Set-Cookie: " .. setcookie .. "\r\n") or "") .. "\r\n")
  io.write(type(obj) == "string" and obj or jsonc.stringify(obj))
end
local function q(name)
  local qs = os.getenv("QUERY_STRING") or ""
  local v = qs:match("[?&]?" .. name .. "=([^&]*)")
  return v and v:gsub("%%(%x%x)", function(h) return string.char(tonumber(h, 16)) end):gsub("+", " ")
end
local function validmac(m) return m and m:match("^%x%x:%x%x:%x%x:%x%x:%x%x:%x%x$") and m:lower() end

-- auth
local key = (readf(DATA .. "/key") or ""):gsub("%s", "")
local cookies = os.getenv("HTTP_COOKIE") or ""
local ck = cookies:match("lookout_key=([^;%s]+)")
local old = not ck and cookies:match("%f[%w_]nd_key=([^;%s]+)")   -- rename-shim: accepted for one release
ck = ck or old
ck = ck and ck:gsub("%%(%x%x)", function(h) return string.char(tonumber(h, 16)) end)
if key == "" or ck ~= key then return out("401 Unauthorized", { error = "key" }) end
if old then setcookie = "lookout_key=" .. old .. "; Path=/; Max-Age=31536000; SameSite=Strict" end

local op = q("op") or "state"
local method = os.getenv("REQUEST_METHOD") or "GET"
local body = {}
if method == "POST" then
  local n = tonumber(os.getenv("CONTENT_LENGTH") or "0") or 0
  if n > 0 and n < 4096 then local ok, v = pcall(jsonc.parse, io.read(n)); if ok and type(v) == "table" then body = v end end
end

if op == "state" then
  -- mark that someone is watching; the collector speeds up from 10 s to 2 s cycles and
  -- writes fresh state within about a second, so wait briefly instead of serving old data
  sys.touch(RUN .. "/viewer")
  local st = sys.stat(RUN .. "/state.json")
  if st and sys.time() - st.mtime > 4 then
    for _ = 1, 25 do sys.sleep(0.1); local n = sys.stat(RUN .. "/state.json"); if n and n.mtime ~= st.mtime then break end end
  end
  local s = readf(RUN .. "/state.json")
  if not s then return out("503 Service Unavailable", { error = "collector not running" }) end
  -- tell the page which device is looking at it, so it can mark "You"
  local you = (os.getenv("REMOTE_ADDR") or ""):match("^%d+%.%d+%.%d+%.%d+$")
  if you then s = s:gsub("^{", '{"you":"' .. you .. '",', 1) end
  return out("200 OK", s)
end

if op == "day" then
  local d = q("date") or ""
  if not d:match("^%d%d%d%d%-%d%d%-%d%d$") then return out("400 Bad Request", { error = "date" }) end
  local s = readf(DATA .. "/days/" .. d .. ".json")
  if not s then return out("404 Not Found", { error = "no data for that day" }) end
  return out("200 OK", s)
end

-- Insights rollups (see "insights" in lookoutd.lua): the /tmp copy is the freshest
if op == "ins" then
  local s = readf(RUN .. "/ins.json") or readf(DATA .. "/ins.json")
  if not s then return out("404 Not Found", { error = "no insights yet" }) end
  -- the map page asks with map=1: the collector measures server locations only while it's open
  if q("map") == "1" then
    sys.touch(RUN .. "/mapview")
    local pq = readf(RUN .. "/probe.json")
    if pq and pq:match("^{[%w\":,]*}$") then s = s:gsub("^{", '{"pq":' .. pq .. ',', 1) end
  end
  return out("200 OK", s)
end

-- Wi-Fi coverage (www/wifi.js). "wifi" returns the saved rooms plus the requesting device's
-- link as the router hears it (one reading; the page takes ten, a second apart, and keeps the
-- median). Only works on the home LAN, where the router can tell which device is asking.
if op == "wifi" or op == "wifi_save" or op == "wifi_del" then
  local wf = DATA .. "/wifi.json"
  local W = loadjson(wf); if type(W.rooms) ~= "table" then W.rooms = {} end
  local function clean(n) return tostring(n or ""):gsub("[%c<>\"]", ""):gsub("^%s+", ""):gsub("%s+$", ""):sub(1, 32) end
  local function find(n) for i, r in ipairs(W.rooms) do if r.n == n then return i end end end
  if op == "wifi_save" then
    if method ~= "POST" then return out("405 Method Not Allowed", { error = "POST" }) end
    local n, band = clean(body.room), tostring(body.band or "")
    local sig, link, rt = tonumber(body.sig), tonumber(body.link), tonumber(body.rt)
    if n == "" or (band ~= "5" and band ~= "2.4") or not sig or sig < -100 or sig > -10 then return out("400 Bad Request", { error = "reading" }) end
    local i = find(n)
    if not i then
      if #W.rooms >= 16 then return out("400 Bad Request", { error = "16 rooms at most" }) end
      W.rooms[#W.rooms + 1] = { n = n, r = {} }; i = #W.rooms
    end
    local r = W.rooms[i]; if type(r.r) ~= "table" then r.r = {} end
    if body.only then  -- adding a room without a reading yet
    else r.r[band] = { sig = math.floor(sig + .5), link = link and math.floor(link) or nil, rt = rt and math.floor(rt * 10 + .5) / 10 or nil,
                     dev = validmac(body.dev), t = sys.time() } end
    writef(wf, jsonc.stringify(W))
    return out("200 OK", W)
  end
  if op == "wifi_del" then
    if method ~= "POST" then return out("405 Method Not Allowed", { error = "POST" }) end
    local i = find(clean(body.room)); if i then table.remove(W.rooms, i); writef(wf, jsonc.stringify(W)) end
    return out("200 OK", W)
  end
  local res = { rooms = W.rooms }
  local you = (os.getenv("REMOTE_ADDR") or ""):match("^%d+%.%d+%.%d+%.%d+$")
  if you then
    res.ip = you
    local arp = readf("/proc/net/arp") or ""
    local mac = arp:match("\n" .. you:gsub("%.", "%%.") .. "%s+%S+%s+%S+%s+(%x%x:%x%x:%x%x:%x%x:%x%x:%x%x)")
    mac = validmac(mac)
    if mac then
      res.mac = mac
      for _, ifn in ipairs(cfg.wifi or {}) do
        local o = sys.sh("iw dev " .. ifn .. " station get " .. mac)
        local sig = tonumber(o:match("\n%s*signal:%s*(%-?%d+)") or "")
        if sig then
          local inf = sys.sh("iw dev " .. ifn .. " info")
          local mhz = tonumber(inf:match("channel %d+ %((%d+) MHz") or "")
          res.sta = { sig = sig, avg = tonumber(o:match("signal avg:%s*(%-?%d+)") or ""), band = mhz and (mhz > 4000 and "5" or "2.4") or (cfg.wifi_band and cfg.wifi_band[ifn] or "2.4"),
            ssid = inf:match("ssid ([^\n]+)"), link = tonumber(o:match("tx bitrate:%s*([%d%.]+)") or ""), rx = tonumber(o:match("rx bitrate:%s*([%d%.]+)") or ""),
            txp = tonumber(o:match("tx packets:%s*(%d+)") or ""), txr = tonumber(o:match("tx retries:%s*(%d+)") or ""),
            idle = tonumber(o:match("inactive time:%s*(%d+)") or "") }
          break
        end
      end
    end
  end
  return out("200 OK", res)
end

if op == "pcap" then
  local m = validmac(q("mac")); if not m then return out("400 Bad Request", { error = "mac" }) end
  local id = m:gsub(":", "")
  local d = readf(RUN .. "/cap-" .. id .. ".pcap")
  if not d then return out("404 Not Found", { error = "no capture" }) end
  io.write("Status: 200 OK\r\nContent-Type: application/vnd.tcpdump.pcap\r\nContent-Disposition: attachment; filename=\"" ..
           id .. ".pcap\"\r\n\r\n" .. d)
  return
end

if method ~= "POST" then return out("405 Method Not Allowed", { error = "POST required" }) end

-- ad blocker: adblock {on}, adblock_update {}, adblock_allow {domain, allow}
if op == "adblock" or op == "adblock_update" or op == "adblock_allow" then
  local function run(cmd) sys.exec(SCRIPTENV .. BASE .. "/adblock.sh " .. cmd .. " </dev/null >/dev/null 2>&1 &") end
  if op == "adblock" then
    local on = body.on == true
    if on then writef(DATA .. "/adblock.on", "1") else sys.remove(DATA .. "/adblock.on") end
    run(on and "on" or "off"); writef(RUN .. "/reload", "1")
    return out("200 OK", { ok = true, on = on })
  end
  if op == "adblock_update" then run("update"); return out("200 OK", { ok = true }) end
  local d = tostring(body.domain or ""):lower():gsub("^%s+", ""):gsub("%s+$", "")
  if #d > 253 or not d:match("^[a-z0-9][a-z0-9%.%-_]*$") then return out("400 Bad Request", { error = "domain" }) end
  local l = {}
  for x in (readf(DATA .. "/adblock.allow") or ""):gmatch("[^\n]+") do if x ~= d then l[#l + 1] = x end end
  if body.allow ~= false then l[#l + 1] = d end
  writef(DATA .. "/adblock.allow", #l > 0 and table.concat(l, "\n") .. "\n" or ""); run("apply")
  return out("200 OK", { ok = true, allowed = body.allow ~= false })
end
local mac = validmac(body.mac)
if not mac then return out("400 Bad Request", { error = "mac" }) end

local function touch() writef(RUN .. "/reload", "1") end

if op == "rename" then
  local names = loadjson(DATA .. "/names.json")
  local name = tostring(body.name or ""):gsub("[%c<>\"]", ""):sub(1, 40)
  if name == "" then names[mac] = nil else names[mac] = name end
  writef(DATA .. "/names.json", jsonc.stringify(names)); touch()
  return out("200 OK", { ok = true, name = name })
end

if op == "block" or op == "unblock" then
  local b = loadjson(DATA .. "/blocked.json")
  local rule = (cfg.fw_chain or "LOOKOUT_BLOCK") .. " -m mac --mac-source " .. mac .. " -j DROP"
  if op == "block" then
    b[mac] = true
    sys.exec("iptables -C " .. rule .. " 2>/dev/null || iptables -A " .. rule)
    sys.exec("ip6tables -C " .. rule .. " 2>/dev/null || ip6tables -A " .. rule)
    -- kick it off Wi-Fi so flows already in the hardware fast path are dropped too
    local del = {}
    for _, ifn in ipairs(cfg.wifi or {}) do del[#del + 1] = "iw dev " .. ifn .. " station del " .. mac .. " 2>/dev/null" end
    if #del > 0 then sys.exec(table.concat(del, "; ")) end
  else
    b[mac] = nil
    sys.exec("while iptables -D " .. rule .. " 2>/dev/null; do :; done; while ip6tables -D " .. rule .. " 2>/dev/null; do :; done")
  end
  writef(DATA .. "/blocked.json", jsonc.stringify(b)); touch()
  return out("200 OK", { ok = true, blocked = b[mac] or false })
end

if op == "capture" then
  local ip = tostring(body.ip or "")
  if not (cfg.lan4 and ip:match(cfg.lan4 .. "[%d%.]+$") and ip:match("^%d+%.%d+%.%d+%.%d+$")) then return out("400 Bad Request", { error = "ip" }) end
  local id = mac:gsub(":", "")
  local f = RUN .. "/cap-" .. id .. ".pcap"
  sys.exec("rm -f " .. RUN .. "/cap-*.pcap; (tcpdump -i " .. cfg.lan .. " -s 256 -c 30000 -U -w " .. f .. " host " .. ip ..
             " >/dev/null 2>&1 & P=$!; sleep 30; kill $P 2>/dev/null) </dev/null >/dev/null 2>&1 &")
  return out("200 OK", { ok = true, ready_in = 31, file = "cap-" .. id .. ".pcap" })
end

out("400 Bad Request", { error = "op" })
