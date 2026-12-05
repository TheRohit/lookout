#!/usr/bin/lua
-- netdash API (run by httpd.lua with CGI-style env). Every call needs the access key in the
-- nd_key cookie. Ops: state, day, ins, pcap, rename, block, unblock, capture,
-- adblock, adblock_update, adblock_allow.
local jsonc = require "luci.jsonc"
local BASE = os.getenv("ND_BASE") or "/tmp/app/netdash"
local DATA = BASE .. "/data"
local RUN = "/tmp/netdash"

local function readf(p) local f = io.open(p, "r"); if not f then return nil end; local d = f:read("*a"); f:close(); return d end
local function writef(p, d) local t = p .. ".tmp"; local f = io.open(t, "w"); if not f then return false end; f:write(d); f:close(); os.rename(t, p); return true end
local function loadjson(p) local ok, v = pcall(jsonc.parse, readf(p) or ""); return (ok and type(v) == "table") and v or {} end
local function out(code, obj, ctype)
  io.write("Status: " .. code .. "\r\nContent-Type: " .. (ctype or "application/json") .. "\r\nCache-Control: no-store\r\n\r\n")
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
local ck = (os.getenv("HTTP_COOKIE") or ""):match("nd_key=([^;%s]+)")
ck = ck and ck:gsub("%%(%x%x)", function(h) return string.char(tonumber(h, 16)) end)
if key == "" or ck ~= key then return out("401 Unauthorized", { error = "key" }) end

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
  local fs = require "nixio.fs"
  local vf = io.open(RUN .. "/viewer", "w"); if vf then vf:close() end
  local st = fs.stat(RUN .. "/state.json")
  if st and os.time() - st.mtime > 4 then
    for _ = 1, 25 do require("nixio").nanosleep(0, 1e8); local n = fs.stat(RUN .. "/state.json"); if n and n.mtime ~= st.mtime then break end end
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

-- Insights rollups (see "insights" in collector.lua): the /tmp copy is the freshest
if op == "ins" then
  local s = readf(RUN .. "/ins.json") or readf(DATA .. "/ins.json")
  if not s then return out("404 Not Found", { error = "no insights yet" }) end
  return out("200 OK", s)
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
  local function run(cmd) os.execute(BASE .. "/adblock.sh " .. cmd .. " </dev/null >/dev/null 2>&1 &") end
  if op == "adblock" then
    local on = body.on == true
    if on then writef(DATA .. "/adblock.on", "1") else os.remove(DATA .. "/adblock.on") end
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
  local rule = "NETDASH_BLOCK -m mac --mac-source " .. mac .. " -j DROP"
  if op == "block" then
    b[mac] = true
    os.execute("iptables -C " .. rule .. " 2>/dev/null || iptables -A " .. rule)
    os.execute("ip6tables -C " .. rule .. " 2>/dev/null || ip6tables -A " .. rule)
    -- kick it off Wi-Fi so flows already in the hardware fast path are dropped too
    os.execute("iw dev wlan0 station del " .. mac .. " 2>/dev/null; iw dev wlan1 station del " .. mac .. " 2>/dev/null")
  else
    b[mac] = nil
    os.execute("while iptables -D " .. rule .. " 2>/dev/null; do :; done; while ip6tables -D " .. rule .. " 2>/dev/null; do :; done")
  end
  writef(DATA .. "/blocked.json", jsonc.stringify(b)); touch()
  return out("200 OK", { ok = true, blocked = b[mac] or false })
end

if op == "capture" then
  local ip = tostring(body.ip or "")
  if not ip:match("^192%.168%.1%.%d+$") then return out("400 Bad Request", { error = "ip" }) end
  local id = mac:gsub(":", "")
  local f = RUN .. "/cap-" .. id .. ".pcap"
  os.execute("rm -f " .. RUN .. "/cap-*.pcap; (tcpdump -i br0 -s 256 -c 30000 -U -w " .. f .. " host " .. ip ..
             " >/dev/null 2>&1 & P=$!; sleep 30; kill $P 2>/dev/null) </dev/null >/dev/null 2>&1 &")
  return out("200 OK", { ok = true, ready_in = 31, file = "cap-" .. id .. ".pcap" })
end

out("400 Bad Request", { error = "op" })
