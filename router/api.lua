#!/usr/bin/lua
-- lookout API (run by httpd.lua with CGI-style env). /api/setup/* is the setup wizard's
-- (lib/lookout/setup_api.lua). Every other call needs the access key in the
-- lookout_key cookie. Ops: state, day, ins, doctor, remote (and /api/remote/*), wifi, wifi_save, wifi_del, pcap, rename, block, unblock, capture,
-- adblock, adblock_update, adblock_allow, features, sync, sync_test, sync_preview, sync_estimate, sync_apply,
-- sync_remove, history, history_hello. op=metrics takes the metrics sink's bearer token instead.
-- Sign-in (plan 10): POST op=login { key } or { handoff } sets lookout_key as an HttpOnly,
-- SameSite=Strict cookie (compared in constant time, 1 s delay after a wrong key); POST op=logout
-- clears it. A handoff is a one-time code (60 s) that `lookout _handoff` makes for a LuCI admin
-- (luci-app-lookout): the shared login. Every POST must carry X-Lookout: 1 or a JSON content type.
-- op=state serves the schema v2 document (docs/schema.md) with "you": { ip, mac } added;
-- op=state&v=1 serves the old v1 document, built from v2 by lib/lookout/v1.lua (one release).
-- Device blocking, Wi-Fi kicks, the coverage reading and the ad blocker go through the probes
-- the collector's doctor chose (<run>/doctor.json "probes"; the profile pin or caps.FALLBACK
-- when the collector has not written it yet).
local HERE = (debug.getinfo(1, "S").source:match("^@(.*)/api%.lua$")) or "."
local BASE = os.getenv("LOOKOUT_BASE") or HERE
if not package.path:find(HERE .. "/lib/?.lua", 1, true) then package.path = HERE .. "/lib/?.lua;" .. package.path end
local sys = require "lookout.sys"
local jsonc = sys.json
local cfg = require("lookout.config").load({ base = BASE, quick = true })
require("lookout.store").attach(cfg)   -- the collector's storage mode: RAM data dir, or a missing USB stick's redirect
local DATA = cfg.data_dir
local RUN = cfg.run_dir
-- helper scripts need the paths when they are not the defaults (as in lookoutd.lua)
local SCRIPTENV = (RUN ~= "/tmp/lookout" and ("LOOKOUT_RUN=" .. RUN .. " ") or "") .. (DATA ~= BASE .. "/data" and ("LOOKOUT_DATA=" .. DATA .. " ") or "")

local readf, writef = sys.readf, sys.writef
local function loadjson(p) return sys.loadjson(p, {}) end

-- the probe object the collector chose for a domain (plan section 4)
local function probe(dom)
  local CAPS = require "lookout.caps"
  local rep = sys.loadjson(RUN .. "/doctor.json", nil)
  local prof = cfg.P or require("lookout.config").profile(cfg.profile or "generic") or {}
  local name = (type(rep) == "table" and type(rep.probes) == "table" and rep.probes[dom]) or (prof.probes and prof.probes[dom]) or CAPS.FALLBACK[dom]
  local mod = CAPS.load(name) or CAPS.load(CAPS.FALLBACK[dom])
  return mod.new({ cfg = cfg, base = BASE, scriptenv = SCRIPTENV, probes = {} })
end
-- MAC of a LAN address from the neighbour table
local function mac_of(ip)
  local arp = readf("/proc/net/arp") or ""
  return arp:match("\n" .. ip:gsub("%.", "%%.") .. "%s+%S+%s+%S+%s+(%x%x:%x%x:%x%x:%x%x:%x%x:%x%x)")
end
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

local op = q("op") or "state"
-- /api/remote/<name> (plan 17.7): uhttpd runs www/api/remote with PATH_INFO=/<name>; httpd.lua
-- sets the same two variables
do
  local rn = (os.getenv("SCRIPT_NAME") or ""):match("/api/remote$") and (os.getenv("PATH_INFO") or ""):match("^/([%w_]+)$")
  if rn then op = "remote/" .. rn end
end
local method = os.getenv("REQUEST_METHOD") or "GET"
-- cross-site requests: a page elsewhere cannot send X-Lookout: 1 or a JSON body without a CORS
-- preflight, which this API never answers (plan 10). uhttpd passes only a fixed list of request
-- headers to CGI programs and X-Lookout is not on it, so on uhttpd the JSON content type is what
-- carries the check; httpd.lua passes both.
local ctype = (os.getenv("CONTENT_TYPE") or ""):lower()
if method == "POST" and os.getenv("HTTP_X_LOOKOUT") ~= "1" and not ctype:match("^application/json") then
  return out("403 Forbidden", { error = "header" })
end
-- the setup wizard's calls: /api/setup/<name> (uhttpd runs www/api/setup with PATH_INFO=/<name>;
-- httpd.lua sets the same). lib/lookout/setup_api.lua answers them.
local CONFIG = require "lookout.config"
local function keyfile() return CONFIG.key_path(cfg) end
if not op:match("^remote/") and ((os.getenv("SCRIPT_NAME") or ""):match("/api/setup$") or (os.getenv("PATH_INFO") or ""):match("^/[%w_]+/?$")) then
  return require("lookout.setup_api").handle({ cfg = cfg, base = BASE, out = out, method = method, query = q,
    key = (readf(keyfile()) or ""):gsub("%s", ""), keyfile = keyfile })
end
local body = {}
if method == "POST" then
  local n = tonumber(os.getenv("CONTENT_LENGTH") or "0") or 0
  if n > 0 and n < 4096 then local ok, v = pcall(jsonc.parse, io.read(n)); if ok and type(v) == "table" then body = v end end
end

-- Prometheus metrics (plan 17.5): only the metrics sink's own bearer token, never the cookie
if op == "metrics" then
  local MET = require "lookout.sync.metrics"
  local ok, st, why = MET.check(cfg, os.getenv("HTTP_AUTHORIZATION"))
  if not ok then if st:match("^401") then sys.sleep(1) end; return out(st, { error = why }) end
  local state = sys.loadjson(RUN .. "/state.json", nil)
  return out("200 OK", MET.render(state, sys.loadjson(RUN .. "/sync.json", nil), { router_id = require("lookout.ident").router_id(cfg) }), MET.CONTENT_TYPE)
end

-- the Cloudflare Tunnel check (lib/lookout/remote/verify.lua) asks for this as an anonymous
-- visitor from the internet: it answers only a nonce the running check wrote, and reveals nothing
if op == "remote/probe" then
  local C = require "lookout.remote.common"
  return out(require("lookout.remote.api").probe(C.env({ sys = sys, cfg = cfg, base = BASE, run = RUN }), q("n")))
end

-- auth
local key = (readf(keyfile()) or ""):gsub("%s", "")
-- compare without stopping at the first difference
local function same(a, b)
  if type(a) ~= "string" or type(b) ~= "string" or b == "" then return false end
  local d = #a == #b and 0 or 1
  for i = 1, #b do if a:byte(i) ~= b:byte(i) then d = d + 1 end end
  return d == 0
end
local function cookie(v, age)
  local c = "lookout_key=" .. v .. "; Path=/; Max-Age=" .. age .. "; HttpOnly; SameSite=Strict"
  -- behind a tunnel: the proxy says so, or the page itself was https (uhttpd passes Origin, not X-Forwarded-*)
  if os.getenv("HTTP_X_FORWARDED_PROTO") == "https" or (os.getenv("HTTP_ORIGIN") or ""):match("^https://") then c = c .. "; Secure" end
  return c
end
if op == "logout" then
  if method ~= "POST" then return out("405 Method Not Allowed", { error = "POST" }) end
  setcookie = cookie("", 0)
  return out("200 OK", { ok = true })
end
if op == "login" then
  if method ~= "POST" then return out("405 Method Not Allowed", { error = "POST" }) end
  if key == "" then return out("503 Service Unavailable", { error = "no key yet" }) end
  local ok = false
  if type(body.handoff) == "string" and body.handoff:match("^%x+$") and #body.handoff == 32 then
    -- one-time code from `lookout _handoff` (root, for a LuCI admin): valid for 60 s, used once
    local f = RUN .. "/handoff/" .. body.handoff
    local st = sys.lstat(f)
    if st and st.type == "reg" then
      ok = sys.time() - st.mtime <= 60
      sys.remove(f)
    end
  else
    ok = same(tostring(body.key or ""):gsub("%s", ""), key)
  end
  if not ok then sys.sleep(1); return out("401 Unauthorized", { error = "key" }) end
  setcookie = cookie(key, 31536000)
  return out("200 OK", { ok = true })
end
-- until setup is complete the dashboard has nothing to show (the collector records nothing):
-- app.js sends the browser to setup.html. Read from the settings file itself: the quick config
-- (run_dir/config.json) is the collector's last copy and can be older than `lookout setup --reset`.
do local S = require "lookout.settings"; if S.setup_state(S.load(BASE)) ~= "complete" then return out("403 Forbidden", { error = "setup" }) end end
local cookies = os.getenv("HTTP_COOKIE") or ""
local ck = cookies:match("lookout_key=([^;%s]+)")
local old = not ck and cookies:match("%f[%w_]nd_key=([^;%s]+)")   -- rename-shim: accepted for one release
ck = ck or old
ck = ck and ck:gsub("%%(%x%x)", function(h) return string.char(tonumber(h, 16)) end)
if not same(ck, key) then
  if ck and ck ~= "" then sys.sleep(1) end   -- a wrong key: slow down guessing
  return out("401 Unauthorized", { error = "key" })
end
-- rename-shim (one release): nd_key, or an old cookie the page set itself, becomes the HttpOnly one
if old then setcookie = cookie(key, 31536000) end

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
  if q("v") == "1" then
    local ok, doc = pcall(jsonc.parse, s)
    if not ok or type(doc) ~= "table" then return out("503 Service Unavailable", { error = "state not readable" }) end
    if doc.schema ~= nil then s = jsonc.stringify(require("lookout.v1").from_v2(doc)) end   -- (a v1 file from an old collector passes through)
    if you then s = s:gsub("^{", '{"you":"' .. you .. '",', 1) end
    return out("200 OK", s)
  end
  if you then
    local mac = mac_of(you)
    s = s:gsub("^{", '{"you":' .. jsonc.stringify({ ip = you, mac = mac and mac:lower() or nil }) .. ',', 1)
  end
  return out("200 OK", s)
end

if op == "day" then
  local d = q("date") or ""
  if not d:match("^%d%d%d%d%-%d%d%-%d%d$") then return out("400 Bad Request", { error = "date" }) end
  local s = readf(DATA .. "/days/" .. d .. ".json")
  if not s then return out("404 Not Found", { error = "no data for that day" }) end
  return out("200 OK", s)
end

-- the collector's doctor report (plan 16.3): checks with status, reason and fix
if op == "doctor" then
  local s = readf(RUN .. "/doctor.json")
  if not s then return out("404 Not Found", { error = "no doctor report yet" }) end
  return out("200 OK", s)
end

-- remote access: the older read-only answer (lib/lookout/remote_status.lua), and the guided
-- set-up under /api/remote/* (lib/lookout/remote/api.lua; tokens go in and never come back)
if op == "remote" then
  return out("200 OK", require("lookout.remote_status").read(sys, {}))
end
do
  local rn = op:match("^remote/([%w_]+)$")
  if rn then
    return out(require("lookout.remote.api").handle(rn, method, q, body, { sys = sys, cfg = cfg, base = BASE, run = RUN,
      spool = sys.lstat(RUN .. "/cmd") ~= nil }))
  end
end

-- Settings → Cloud sync (plan 17.7; lib/lookout/sync/admin.lua): sync (GET) lists the sinks;
-- sync_test, sync_preview, sync_estimate, sync_apply, sync_remove are POSTs with a sink draft.
-- history_hello / history&from= read old days back through the router (the Worker's answers).
if op == "sync" or op == "history" or op == "history_hello" or (op:match("^sync_") and method == "POST") then
  local ADM = require "lookout.sync.admin"
  if op == "sync" then return out("200 OK", ADM.view(cfg)) end
  if op == "history" or op == "history_hello" then
    local v, st, why
    if op == "history" then v, st, why = ADM.history(cfg, q("from")) else v, st, why = ADM.hello(cfg) end
    if not v then return out(st, { error = why }) end
    return out("200 OK", v)
  end
  local fn = ({ sync_test = function() return ADM.test(cfg, body.sink, body.token) end,
                sync_preview = function() return ADM.preview(cfg, body.sink) end,
                sync_estimate = function() return ADM.estimate(cfg, body.sink) end,
                sync_apply = function() return ADM.apply(cfg, body) end,
                sync_remove = function() return ADM.remove(cfg, body) end })[op]
  if not fn then return out("400 Bad Request", { error = "op" }) end
  local ok, r = pcall(fn)
  if not ok then return out("500 Internal Server Error", { error = tostring(r):sub(1, 200) }) end
  return out((op == "sync_apply" or op == "sync_remove") and r.ok == false and not r.need_consent and "400 Bad Request" or "200 OK", r)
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
  -- the configured home country for the map (www/map.js); without one the map uses wan.home_cc
  if type(cfg.home_cc) == "string" and cfg.home_cc:match("^%u%u$") then s = s:gsub("^{", '{"home_cc":"' .. cfg.home_cc .. '",', 1) end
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
    local mac = validmac(mac_of(you))
    if mac then
      res.mac = mac
      local e = probe("wifi"):station(mac)   -- wifi_p:station(): one fresh reading (plan 8.2)
      if e and e.signal then
        res.sta = { sig = e.signal, avg = e.signal_avg, band = e.band or "2.4", ssid = e.ssid,
                    link = e.tx_rate and e.tx_rate / 1e6, rx = e.rx_rate and e.rx_rate / 1e6,
                    txp = e.tx_packets, txr = e.tx_retries, idle = e.inactive_ms }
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
  local ab = probe("adblock")
  if ab.read_only then return out("400 Bad Request", { error = "the ad blocker is managed by AdGuard Home" }) end
  if op == "adblock" then
    local on = body.on == true
    ab:set(on); writef(RUN .. "/reload", "1")
    return out("200 OK", { ok = true, on = on })
  end
  if op == "adblock_update" then ab:update(); return out("200 OK", { ok = true }) end
  if not ab:allow(body.domain, body.allow ~= false) then return out("400 Bad Request", { error = "domain" }) end
  return out("200 OK", { ok = true, allowed = body.allow ~= false })
end
-- Settings switches: features { per_device_domains = bool }. Stored in the lookout config
-- (UCI, else lookout.conf: config.set_feature); the collector re-reads it on the next cycle.
if op == "features" then
  local CONFIG = require "lookout.config"
  local n = 0
  for k, v in pairs(body) do
    if not CONFIG.FEATURES[k] then return out("400 Bad Request", { error = "unknown feature " .. tostring(k):sub(1, 40) }) end
    if type(v) ~= CONFIG.FEATURES[k] then return out("400 Bad Request", { error = k .. " must be a " .. CONFIG.FEATURES[k] }) end
    n = n + 1
  end
  if n == 0 then return out("400 Bad Request", { error = "no feature given" }) end
  local done = {}
  for k, v in pairs(body) do
    local ok, err = CONFIG.set_feature(BASE, k, v)
    if not ok then return out("500 Internal Server Error", { error = err }) end
    done[k] = v
  end
  writef(RUN .. "/reload", "1")
  return out("200 OK", { ok = true, features = done })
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
  local fw = probe("fw")
  if op == "block" then
    b[mac] = true
    fw:block(mac)
    -- kick it off Wi-Fi so flows already in the hardware fast path are dropped too
    probe("wifi"):kick(mac)
  else
    b[mac] = nil
    fw:unblock(mac)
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
