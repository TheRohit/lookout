#!/usr/bin/lua
-- netdash collector: samples Wi-Fi, WAN, DNS and conntrack every 2 s and
-- writes /tmp/netdash/state.json for the dashboard. Read-only on the system;
-- the only things it writes are its own files under /tmp/netdash and
-- $ND_BASE/data (history, names, events). One exception, the SSH guard (see
-- ssh_guard): if SSH gets switched off it switches it back on.
local jsonc = require "luci.jsonc"
local nixio = require "nixio"

local BASE    = os.getenv("ND_BASE") or "/tmp/app/netdash"
local DATA    = BASE .. "/data"
local RUN     = "/tmp/netdash"
local DNSLOG  = RUN .. "/dns.log"
local WAN     = os.getenv("ND_WAN") or "ppp111"
local LAN4    = "^192%.168%.1%."
local ONESHOT = os.getenv("ONESHOT") == "1"
local TICK    = 2    -- seconds per cycle while someone has the dashboard open
local IDLE    = 10   -- seconds per cycle when nobody is looking (history, DNS and logs keep going)
local SEND_EVERY = 3600  -- upload queued rows to Turso once an hour
local VIEWF   = RUN .. "/viewer"  -- api.lua touches this on every dashboard poll

---------------------------------------------------------------- helpers
local function now() local s, us = nixio.gettimeofday(); return s + us / 1e6 end
local function readf(p) local f = io.open(p, "r"); if not f then return nil end; local d = f:read("*a"); f:close(); return d end
local function writef(p, d)
  local t = p .. ".tmp"; local f = io.open(t, "w"); if not f then return false end
  f:write(d); f:close(); os.rename(t, p); return true
end
local function sh(c) local f = io.popen(c .. " 2>/dev/null"); if not f then return "" end; local d = f:read("*a") or ""; f:close(); return d end
local function loadjson(p, def) local d = readf(p); local ok, v = pcall(jsonc.parse, d or ""); if ok and type(v) == "table" then return v end; return def end
local function sleep(s) nixio.nanosleep(math.floor(s), math.floor((s % 1) * 1e9)) end
local function viewing() local st = require("nixio.fs").stat(VIEWF); return st ~= nil and os.time() - st.mtime < 30 end
local function ring(t, v, n) t[#t + 1] = v; while #t > n do table.remove(t, 1) end end
local function r1(x) return math.floor(x * 10 + 0.5) / 10 end
local function r2(x) return math.floor(x * 100 + 0.5) / 100 end

os.execute("mkdir -p " .. RUN .. " " .. DATA)

---------------------------------------------------------------- persistent state
local names   = loadjson(DATA .. "/names.json", {})     -- mac -> custom name
local blocked = loadjson(DATA .. "/blocked.json", {})   -- mac -> true
local P = loadjson(DATA .. "/hist.json", {})
P.h1 = P.h1 or { d = {}, u = {}, w = {}, c = {} }       -- 60 x 1 min
P.d1 = P.d1 or { d = {}, u = {}, w = {}, c = {} }       -- 144 x 10 min
P.w1 = P.w1 or { d = {}, u = {}, w = {}, c = {} }       -- 168 x 1 h
local m1new = P.m1 == nil
P.m1 = P.m1 or { d = {}, u = {}, w = {}, c = {} }       -- 120 x 6 h (30 days)
P.dev = P.dev or {}                                     -- mac -> {act={},sig={},first=ts}
P.events = P.events or {}
P.today = P.today or { day = os.date("%Y-%m-%d"), rx = 0, tx = 0, dns = 0, cached = 0, fwd = 0, fail = 0 }
P.seen = P.seen or {}                                   -- mac -> last seen ts (for "offline" list)

local SPECS = { { k = "h1", sec = 60, n = 60 }, { k = "d1", sec = 600, n = 144 }, { k = "w1", sec = 3600, n = 168 }, { k = "m1", sec = 21600, n = 120 } }
local acc = {}
-- exact bytes per graph bar (the d/u/w series are rounded Mbps, too coarse to add up)
P.hb = P.hb or {}
for _, s in ipairs(SPECS) do P.hb[s.k] = P.hb[s.k] or { r = {}, t = {}, w = {} } end
for _, s in ipairs(SPECS) do acc[s.k] = { start = math.floor(now() / s.sec) * s.sec, rx = 0, tx = 0, w = 0, c = 0, cn = 0 } end
-- first run with the 1-month view: build it from the week of hourly bars already saved
if m1new and #P.w1.d > 0 then
  local w, n = P.w1, #P.w1.d
  local cur = math.floor((math.floor(now() / 3600) * 3600 - acc.m1.start) / 3600)  -- hours already in the current 6 h bar
  local function hb(a, i) return (a[i] or 0) * 1e6 / 8 * 3600 end                 -- Mbps over an hour -> bytes
  for i = n - cur + 1, n do
    if i >= 1 then local a = acc.m1; a.rx = a.rx + hb(w.d, i); a.tx = a.tx + hb(w.u, i); a.w = a.w + hb(w.w, i); a.c = a.c + (w.c[i] or 0); a.cn = a.cn + 1 end
  end
  local last = n - cur; local first = last - math.floor(last / 6) * 6 + 1
  for i = first, last, 6 do
    local d, u, ww, c = 0, 0, 0, 0
    for j = i, i + 5 do d = d + (w.d[j] or 0); u = u + (w.u[j] or 0); ww = ww + (w.w[j] or 0); c = c + (w.c[j] or 0) end
    ring(P.m1.d, r1(d / 6), 120); ring(P.m1.u, r1(u / 6), 120); ring(P.m1.w, r1(ww / 6), 120); ring(P.m1.c, math.floor(c / 6), 120)
  end
end
local DEVB = 900  -- per-device 15-min buckets, 96 per day
local devacc = { start = math.floor(now() / DEVB) * DEVB, b = {} }

---------------------------------------------------------------- Turso sync
-- Rows are buffered in RAM and written as SQL batches to /tmp/netdash/q every
-- hour (sooner past 2000 rows); turso-send.sh pushes them hourly. Off unless $DATA/turso.env exists.
local SYNC = (not ONESHOT or os.getenv("ND_SYNCTEST") == "1") and readf(DATA .. "/turso.env") ~= nil
local QDIR = RUN .. "/q"
if SYNC then os.execute("mkdir -p " .. QDIR) end
local UP = { dns = {}, flows = {}, traffic = {}, events = {}, router = {}, devices = {} }
local UPN = 0
local COLS = { dns = "ts,mac,ip,domain,app", flows = "ts,mac,ip,dst,proto,port,bytes", traffic = "ts,mac,down,up,sig",
               events = "ts,mac,kind,text", router = "ts,wan_rx,wan_tx,cpu,mem,conns,clients", devices = "mac,name,host,ip,first_seen,last_seen" }
local function sq(v)
  if v == nil then return "NULL" end
  if type(v) == "number" and (v ~= v or v == math.huge or v == -math.huge) then return "NULL" end
  if type(v) == "number" then return (v == math.floor(v)) and string.format("%.0f", v) or string.format("%.2f", v) end
  if type(v) == "boolean" then return v and "1" or "0" end
  return "'" .. tostring(v):gsub("'", "''"):gsub("[%z\1-\31]", "") .. "'"
end
local function uprow(tbl, ...)
  if not SYNC then return end
  local a = { ... }; local n = select("#", ...)
  local t = {}; for i = 1, n do t[i] = sq(a[i]) end
  local b = UP[tbl]; b[#b + 1] = "(" .. table.concat(t, ",") .. ")"; UPN = UPN + 1
end
local function qsize()
  local n = 0; for sz in sh("ls -l " .. QDIR):gmatch("%S+%s+%S+%s+%S+%s+%S+%s+(%d+)") do n = n + tonumber(sz) end; return n
end
-- spill: move rows from memory to a queue file in /tmp (no network)
local function spill()
  if not SYNC or UPN == 0 then return end
  local reqs = {}
  for tbl, rows in pairs(UP) do
    local i = 1
    while i <= #rows do
      local chunk = {}; for j = i, math.min(#rows, i + 299) do chunk[#chunk + 1] = rows[j] end
      local sql = "INSERT INTO " .. tbl .. "(" .. COLS[tbl] .. ") VALUES " .. table.concat(chunk, ",")
      if tbl == "devices" then sql = sql .. " ON CONFLICT(mac) DO UPDATE SET name=excluded.name, host=excluded.host, ip=excluded.ip, last_seen=excluded.last_seen"
      elseif tbl == "router" then sql = sql .. " ON CONFLICT(ts) DO NOTHING" end
      reqs[#reqs + 1] = { type = "execute", stmt = { sql = sql } }
      i = i + 300
    end
  end
  reqs[#reqs + 1] = { type = "close" }
  -- drop the oldest batches if the queue passes ~20 MB (long internet outage)
  if qsize() > 20e6 then for f in sh("ls " .. QDIR .. "/*.json | head -n 5"):gmatch("[^\n]+") do os.remove(f) end end
  writef(QDIR .. "/" .. string.format("%.0f", now() * 1000) .. ".json", jsonc.stringify({ requests = reqs }))
  for k in pairs(UP) do UP[k] = {} end; UPN = 0
end
-- flush: spill, then upload every queued file
local function flush()
  if not SYNC then return end
  spill(); os.execute(BASE .. "/turso-send.sh </dev/null >/dev/null 2>&1 &")
end

local function event(mac, kind, text)
  ring(P.events, { math.floor(now()), mac, kind, text }, 400)
  uprow("events", math.floor(now()), mac, kind, text)
end

-- Router restarts, checked once at startup. The vendor firmware logs every restart in
-- /tmp/app/rebootHistory ("TYPE DETAIL 2026-12-05T15:00:00", times in UTC) and the kernel
-- keeps the last crash in pstore. New entries become events with their real time.
local REBOOTS = {
  EXCEP_REBOOT = { "crash", "Router crashed and restarted." },
  HACHI_ZYXEL_WATCH_DOG_REBOOT = { "crash", "Router restarted by its watchdog after a system service stopped responding." },
  POWER_REBOOT = { "reboot", "Router restarted after a power cut or a press of the power button." },
  TR369_EVENT_REBOOT = { "reboot", "Router restarted remotely by the internet provider." },
  GUI_UPLOAD_CONFIG_REBOOT = { "reboot", "Router restarted after a settings upload." },
}
local function crashinfo()
  local d = readf("/sys/fs/pstore/dmesg-ramoops-0")
  if not d or not d:find("Kernel panic") and not d:find("Internal error") then return nil end
  local fn, mod = d:match("pc : ([%w_%.]+)%+0x%x+/0x%x+ %[([%w_]+)%]")
  fn = fn or d:match("pc : ([%w_%.]+)")
  local where = mod == "rtk_wifi6" and "the Wi-Fi driver (rtk_wifi6)" or mod and ("the " .. mod .. " module") or "the kernel"
  return string.format(" Kernel crash in %s%s.", where, fn and (", function " .. fn) or "")
end
-- Crash archive: every new kernel crash dump (pstore keeps only the latest) is copied to
-- data/crashes/ together with the black box from just before it (see bb_push), newest 10 kept.
-- Returns a short line about what the Wi-Fi was doing right before the crash.
local CRASHD = DATA .. "/crashes"
local function bb_summary(bb)
  if type(bb) ~= "table" or type(bb.snaps) ~= "table" or #bb.snaps == 0 then return nil end
  local function nm(mac) return names[mac] or mac end
  local parts, gone = {}, {}
  local cut = (bb.saved or 0) - 60
  for _, k in ipairs(bb.klog or {}) do
    local mac = k[1] >= cut and (k[2]:match("OnDisassoc.-ta=(%x%x:%x%x:%x%x:%x%x:%x%x:%x%x)") or k[2]:match("OnDeAuth.-ta=(%x%x:%x%x:%x%x:%x%x:%x%x:%x%x)"))
    if mac and not gone[mac:lower()] then gone[mac:lower()] = true; parts[#parts + 1] = nm(mac:lower()) .. " disconnected" end
  end
  local last, before = bb.snaps[#bb.snaps], bb.snaps[#bb.snaps - 1]
  if before then
    local now_ = {}
    for _, x in ipairs(last[2]) do now_[x[1]] = true end
    for _, x in ipairs(before[2]) do if not now_[x[1]] and not gone[x[1]] then gone[x[1]] = true; parts[#parts + 1] = nm(x[1]) .. " left" end end
  end
  local worst
  for _, x in ipairs(last[2]) do if (x[4] or 0) >= 3000 or (x[3] ~= 0 and x[3] <= -80) then if not worst or (x[4] or 0) > (worst[4] or 0) then worst = x end end end
  if worst and not gone[worst[1]] then parts[#parts + 1] = string.format("%s at %d dBm, quiet for %.0f s", nm(worst[1]), worst[3], (worst[4] or 0) / 1000) end
  if #parts == 0 then return nil end
  return " Just before: " .. table.concat(parts, "; ") .. "."
end
local function crash_archive(crash_ts, boot)
  local d = readf("/sys/fs/pstore/dmesg-ramoops-0")
  if not d then return nil end
  local sig = (d:match("(%[%s*[%d%.]+%] Unable to handle[^\n]*)") or d:match("(%[%s*[%d%.]+%] Kernel panic[^\n]*)") or "") .. #d
  if sig == P.crash_sig then return nil end
  P.crash_sig = sig
  os.execute("mkdir -p " .. CRASHD)
  local tag = os.date("%Y%m%d-%H%M%S", crash_ts or boot)
  writef(CRASHD .. "/" .. tag .. "-kernel.txt", d)
  local bbraw = readf(DATA .. "/blackbox.json")
  local bb = bbraw and jsonc.parse(bbraw)
  local summary
  if type(bb) == "table" and (bb.saved or 0) < boot then
    writef(CRASHD .. "/" .. tag .. "-blackbox.json", bbraw); summary = bb_summary(bb)
  end
  local files = {}
  for f in sh("ls " .. CRASHD):gmatch("(%d+%-%d+)%-kernel%.txt") do files[#files + 1] = f end
  table.sort(files)
  for i = 1, #files - 10 do os.remove(CRASHD .. "/" .. files[i] .. "-kernel.txt"); os.remove(CRASHD .. "/" .. files[i] .. "-blackbox.json") end
  return summary or ""
end
local function reboot_events()
  local up = tonumber((readf("/proc/uptime") or ""):match("^(%S+)")) or 1e9
  local boot = math.floor(os.time() - up)
  local utcoff = os.time() - os.time(os.date("!*t"))
  local since, new, newest = P.reboot_ts or (os.time() - 7 * 86400), {}, P.reboot_ts or 0
  for line in (readf("/tmp/app/rebootHistory") or ""):gmatch("[^\n]+") do
    local a, b, y, mo, d, h, mi, sec = line:match("^(%S+)%s+(%S+)%s+(%d+)%-(%d+)%-(%d+)T(%d+):(%d+):(%d+)")
    if a then
      local ts = os.time({ year = tonumber(y), month = tonumber(mo), day = tonumber(d), hour = tonumber(h), min = tonumber(mi), sec = tonumber(sec) }) + utcoff
      if ts > since then new[#new + 1] = { ts, REBOOTS[b] or REBOOTS[a] or { "reboot", "Router restarted (" .. (b ~= "N/A" and b or a) .. ")." } } end
      if ts > newest then newest = ts end
    end
  end
  -- firmware without that log: a fresh boot we haven't seen still gets an event
  if up < 900 and P.boot and math.abs(P.boot - boot) > 120 then
    local logged = false
    for _, e in ipairs(new) do if math.abs(e[1] - boot) < 1800 then logged = true end end
    if not logged then new[#new + 1] = { boot, { "reboot", "Router restarted." } } end
  end
  P.boot, P.reboot_ts = boot, newest
  table.sort(new, function(x, y2) return x[1] < y2[1] end)
  local last = new[#new]
  local latest_crash
  for _, e in ipairs(new) do if e[2][1] == "crash" then latest_crash = e[1] end end
  local summary = crash_archive(latest_crash, boot)
  if #new == 0 then if summary then writef(DATA .. "/hist.json", jsonc.stringify(P)) end; return end
  for _, e in ipairs(new) do
    local text = e[2][2]
    -- pstore only holds the latest crash, so its details go on the latest crash entry
    if e == last and e[2][1] == "crash" and up < 3600 then text = text .. (crashinfo() or "") .. (summary or "") end
    P.events[#P.events + 1] = { e[1], "router", e[2][1], text }
    uprow("events", e[1], "router", e[2][1], text)
  end
  table.sort(P.events, function(x, y2) return x[1] < y2[1] end)
  while #P.events > 400 do table.remove(P.events, 1) end
  writef(DATA .. "/hist.json", jsonc.stringify(P))
end

-- Re-apply blocks after a reboot.
local function ipt(args) os.execute("iptables " .. args .. " 2>/dev/null; ip6tables " .. args .. " 2>/dev/null") end
if not ONESHOT then
  ipt("-N NETDASH_BLOCK")
  os.execute("iptables -C FORWARD -j NETDASH_BLOCK 2>/dev/null || iptables -I FORWARD 1 -j NETDASH_BLOCK")
  os.execute("ip6tables -C FORWARD -j NETDASH_BLOCK 2>/dev/null || ip6tables -I FORWARD 1 -j NETDASH_BLOCK")
  ipt("-F NETDASH_BLOCK")
  for mac in pairs(blocked) do ipt("-A NETDASH_BLOCK -m mac --mac-source " .. mac .. " -j DROP") end
end

---------------------------------------------------------------- readers
local function netdev()
  local t = {}
  for line in (readf("/proc/net/dev") or ""):gmatch("[^\n]+") do
    local ifn, rest = line:match("^%s*([%w%._%-]+):%s*(.*)$")
    if ifn then
      local f = {}; for n in rest:gmatch("%d+") do f[#f + 1] = tonumber(n) end
      t[ifn] = { rx = f[1] or 0, tx = f[9] or 0 }
    end
  end
  return t
end

local function cpu()
  local l = (readf("/proc/stat") or ""):match("^cpu%s+([^\n]+)")
  local f = {}; for n in (l or ""):gmatch("%d+") do f[#f + 1] = tonumber(n) end
  local idle = (f[4] or 0) + (f[5] or 0); local tot = 0; for _, v in ipairs(f) do tot = tot + v end
  return tot, idle
end

local function meminfo()
  local m = readf("/proc/meminfo") or ""
  return tonumber(m:match("MemTotal:%s*(%d+)")) or 0, tonumber(m:match("MemAvailable:%s*(%d+)")) or 0
end

local function hosts()
  local ip2name, v6 = {}, {}
  for line in (readf("/etc/hosts") or ""):gmatch("[^\n]+") do
    local ip, n = line:match("^(%S+)%s+(%S+)")
    if ip and n and not ip:match("^#") then
      if ip:find(":") then v6[ip] = n else ip2name[ip] = n end
    end
  end
  return ip2name, v6
end

local function arp()
  local mac2ip, ip2mac = {}, {}
  for line in (readf("/proc/net/arp") or ""):gmatch("[^\n]+") do
    local ip, flags, mac, dev = line:match("^(%S+)%s+%S+%s+(%S+)%s+(%S+)%s+%S+%s+(%S+)")
    if ip and dev == "br0" and mac ~= "00:00:00:00:00:00" and ip:match(LAN4) then
      mac2ip[mac] = ip; ip2mac[ip] = mac
    end
  end
  return mac2ip, ip2mac
end

local function radios()
  local r = {}
  for _, ifn in ipairs({ "wlan0", "wlan1" }) do
    local o = sh("iw dev " .. ifn .. " info")
    local ch, mhz, w = o:match("channel (%d+) %((%d+) MHz%), width: (%d+)")
    if ch then
      r[#r + 1] = { ifname = ifn, ssid = o:match("ssid ([^\n]+)") or "", channel = tonumber(ch),
                    band = tonumber(mhz) > 4000 and 5 or 2.4, width = tonumber(w),
                    txpower = tonumber(o:match("txpower ([%d%.]+)")) }
    end
  end
  return r
end

local function stations(rad)
  local st = {}
  for _, r in ipairs(rad) do
    local cur
    for line in sh("iw dev " .. r.ifname .. " station dump"):gmatch("[^\n]+") do
      local mac = line:match("^Station (%S+)")
      if mac then cur = { mac = mac, band = r.band, ifname = r.ifname, channel = r.channel, ssid = r.ssid }; st[mac] = cur
      elseif cur then
        local k, v = line:match("^%s*([%a %-]+):%s*(.-)%s*$")
        if k == "rx bytes" then cur.rxb = tonumber(v)
        elseif k == "tx bytes" then cur.txb = tonumber(v)
        elseif k == "tx packets" then cur.txp = tonumber(v)
        elseif k == "tx retries" then cur.txr = tonumber(v)
        elseif k == "signal" then cur.sig = tonumber(v:match("(%-?%d+)"))
        elseif k == "inactive time" then cur.inactive = tonumber(v:match("(%d+)"))
        elseif k == "tx bitrate" then cur.link_tx = tonumber(v:match("([%d%.]+)"))
        elseif k == "rx bitrate" then cur.link_rx = tonumber(v:match("([%d%.]+)"))
        elseif k == "connected time" then cur.conn = tonumber(v:match("(%d+)")) end
      end
    end
  end
  return st
end

local function df(path)
  local o = sh("df -k " .. path)
  local tot, used, avail = o:match("\n%S+%s+(%d+)%s+(%d+)%s+(%d+)")
  return { total = tonumber(tot) or 0, used = tonumber(used) or 0, free = tonumber(avail) or 0 }
end
local function rss(pid)
  local st = pid and readf("/proc/" .. pid .. "/status")
  return st and tonumber(st:match("VmRSS:%s*(%d+)")) or 0
end

local function ping(host)
  local o = sh("ping -c 1 -W 1 " .. host)
  return tonumber(o:match("time=([%d%.]+)"))
end

---------------------------------------------------------------- DNS log
local dns = { off = 0, byip = {}, apps = {}, ip2dom = {}, old = {}, ndom = 0, lastq = {}, nlq = 0, recent = {}, recentfg = {}, cn = nil, cnip = false,
              -- apps that keep connections open in the background; they never count as time in apps
              sys = { Apple = true, ["App Store"] = true, iCloud = true, Samsung = true, Microsoft = true, Xiaomi = true, Tuya = true,
                      Google = true, ["Google Play"] = true, Speedtest = true, Alexa = true, OneDrive = true, Dropbox = true,
                      ["Google Drive"] = true, Truecaller = true } }
-- apps phone home while closed (Netflix pings logs.netflix.com every ~30 s); such lookups
-- shouldn't make an app look "in use"
-- conntrack prints IPv6 in full (2404:6800:0000:...:005c), dnsmasq in short form (2404:6800::5c)
local function full6(a)
  if not a:find(":", 1, true) then return a end
  local l, r = a:match("^(.-)::(.*)$")
  local g = {}
  local function add(part) for h in part:gmatch("[^:]+") do g[#g + 1] = string.format("%04x", tonumber(h, 16) or 0) end end
  if l then
    add(l); local nl = #g; local rg = {}; for h in r:gmatch("[^:]+") do rg[#rg + 1] = h end
    for _ = 1, 8 - nl - #rg do g[#g + 1] = "0000" end
    add(r)
  else add(a) end
  return table.concat(g, ":")
end
local function background(dom)
  local h = dom:match("^([^%.]+)%.") or ""
  if h:match("^logs?$") or h:match("^telemetry") or h:match("^metrics") or h:match("^analytics") or h:match("^stats$")
     or h:match("^beacons?%d*$") or h:match("^push$") or h:match("^events?$") or h:match("^crash") or h:match("^diag") then return true end
  return dom:find("%.logs?%.") or dom:find("%.push%.") or dom:find("%.telemetry%.") or dom:find("%.metrics%.") or false
end
-- longest suffix wins, so tv.apple.com is "Apple TV" and plain apple.com is "Apple"
local APPMAP = {
  -- video and music
  { "YouTube", { "youtube.com", "googlevideo.com", "ytimg.com", "youtubei.googleapis.com", "youtube-nocookie.com", "youtu.be" } },
  { "Netflix", { "netflix.com", "nflxvideo.net", "nflximg.net", "nflxso.net", "nflxext.com" } },
  { "Prime Video", { "primevideo.com", "aiv-cdn.net", "aiv-delivery.net", "pv-cdn.net" } },
  { "JioHotstar", { "hotstar.com", "hotstarext.com", "jiocinema.com", "jiohotstar.com", "jiocinema.net" } },
  { "Disney+", { "disneyplus.com", "disney-plus.net", "dssott.com", "bamgrid.com" } },
  { "SonyLIV", { "sonyliv.com" } },
  { "ZEE5", { "zee5.com" } },
  { "Apple TV", { "tv.apple.com", "hls.itunes.apple.com", "play.itunes.apple.com", "uts-api.itunes.apple.com" } },
  { "Twitch", { "twitch.tv", "ttvnw.net", "live-video.net", "jtvnw.net" } },
  { "Crunchyroll", { "crunchyroll.com" } },
  { "Vimeo", { "vimeo.com", "vimeocdn.com" } },
  { "Spotify", { "spotify.com", "scdn.co", "spotifycdn.com", "spotifycdn.net" } },
  { "Apple Music", { "music.apple.com", "aod.itunes.apple.com", "aod-ssl.itunes.apple.com", "audio-ssl.itunes.apple.com", "mvod.itunes.apple.com" } },
  { "JioSaavn", { "jiosaavn.com", "saavn.com", "saavncdn.com" } },
  { "SoundCloud", { "soundcloud.com", "sndcdn.com" } },
  -- social and chat
  { "Instagram", { "instagram.com", "cdninstagram.com" } },
  { "WhatsApp", { "whatsapp.net", "whatsapp.com" } },
  { "Facebook", { "facebook.com", "fbcdn.net", "facebook.net", "fb.com" } },
  { "Messenger", { "messenger.com" } },
  { "Threads", { "threads.net", "threads.com" } },
  { "X", { "twitter.com", "x.com", "twimg.com" } },
  { "Snapchat", { "snapchat.com", "sc-cdn.net", "snap-dev.net" } },
  { "TikTok", { "tiktok.com", "tiktokcdn.com", "tiktokv.com", "tiktokcdn-us.com", "byteoversea.com" } },
  { "Telegram", { "telegram.org", "t.me" } },
  { "Signal", { "signal.org", "whispersystems.org" } },
  { "Discord", { "discord.gg", "discord.com", "discordapp.com", "discordapp.net", "discord.media" } },
  { "Reddit", { "reddit.com", "redd.it", "redditmedia.com", "redditstatic.com" } },
  { "Pinterest", { "pinterest.com", "pinimg.com" } },
  { "LinkedIn", { "linkedin.com", "licdn.com" } },
  { "Quora", { "quora.com", "quoracdn.net" } },
  { "Truecaller", { "truecaller.com" } },
  { "Wikipedia", { "wikipedia.org", "wikimedia.org" } },
  -- work and dev
  { "GitHub", { "github.com", "githubusercontent.com", "githubassets.com", "github.io" } },
  { "Claude", { "anthropic.com", "claude.ai", "claude.com" } },
  { "ChatGPT", { "openai.com", "chatgpt.com", "oaistatic.com", "oaiusercontent.com" } },
  { "Gemini", { "gemini.google.com", "bard.google.com" } },
  { "Perplexity", { "perplexity.ai" } },
  { "T3 Code", { "t3.codes" } },
  { "Cursor", { "cursor.sh", "cursor.com", "cursorapi.com" } },
  { "VS Code", { "vscode.dev", "vscode-cdn.net", "vsassets.io", "visualstudio.com", "vscode-unpkg.net" } },
  { "npm", { "npmjs.org", "npmjs.com" } },
  { "Docker", { "docker.com", "docker.io" } },
  { "Vercel", { "vercel.com", "vercel.app" } },
  { "Slack", { "slack.com", "slack-edge.com", "slack-msgs.com", "slack-imgs.com", "slackb.com" } },
  { "Teams", { "teams.microsoft.com", "teams.live.com", "teams.cloud.microsoft" } },
  { "Outlook", { "outlook.com", "outlook.office.com", "outlook.office365.com", "outlook.live.com" } },
  { "OneDrive", { "onedrive.com", "onedrive.live.com", "1drv.com", "1drv.ms" } },
  { "Zoom", { "zoom.us", "zoom.com" } },
  { "Google Meet", { "meet.google.com" } },
  { "Gmail", { "mail.google.com", "gmail.com" } },
  { "Google Drive", { "drive.google.com", "docs.google.com", "drive.usercontent.google.com" } },
  { "Google Maps", { "maps.google.com", "maps.googleapis.com", "maps.gstatic.com" } },
  { "Google Play", { "play.google.com", "play.googleapis.com", "play-fe.googleapis.com", "play-lh.googleusercontent.com" } },
  { "Dropbox", { "dropbox.com", "dropboxapi.com", "dropboxusercontent.com" } },
  { "Notion", { "notion.so", "notion.com", "notion-static.com" } },
  { "Figma", { "figma.com" } },
  { "Linear", { "linear.app" } },
  { "Atlassian", { "atlassian.com", "atlassian.net", "jira.com" } },
  { "Grammarly", { "grammarly.com", "grammarly.io" } },
  { "Duolingo", { "duolingo.com" } },
  -- gaming
  { "Steam", { "steamcontent.com", "steampowered.com", "steamstatic.com", "steamserver.net", "steamcommunity.com" } },
  { "PlayStation", { "playstation.net", "playstation.com", "sonyentertainmentnetwork.com" } },
  { "Xbox", { "xboxlive.com", "xbox.com" } },
  { "Epic Games", { "epicgames.com", "unrealengine.com", "epicgames.dev" } },
  { "Riot Games", { "riotgames.com", "riotcdn.net", "leagueoflegends.com", "playvalorant.com" } },
  { "BGMI", { "battlegroundsmobileindia.com", "pubgmobile.com", "igamecj.com", "proximabeta.com", "krafton.com" } },
  { "Free Fire", { "freefiremobile.com", "garena.com" } },
  { "Call of Duty", { "callofduty.com", "activision.com", "demonware.net" } },
  { "Battle.net", { "battle.net", "blizzard.com" } },
  { "EA", { "ea.com", "origin.com" } },
  { "Roblox", { "roblox.com", "rbxcdn.com" } },
  { "Minecraft", { "minecraft.net", "mojang.com", "minecraftservices.com" } },
  { "Ubisoft", { "ubisoft.com", "ubi.com" } },
  { "Nintendo", { "nintendo.net", "nintendo.com" } },
  { "Supercell", { "supercell.com", "supercell.net", "clashofclans.com", "clashroyale.com", "brawlstars.com" } },
  { "GeForce NOW", { "geforcenow.com", "nvidiagrid.net", "nvidia.com" } },
  -- shopping, food, payments, rides
  { "Amazon", { "amazon.in", "amazon.com", "media-amazon.com", "ssl-images-amazon.com" } },
  { "Flipkart", { "flipkart.com", "flixcart.com" } },
  { "Myntra", { "myntra.com", "myntassets.com" } },
  { "Swiggy", { "swiggy.com", "swiggy.in" } },
  { "Zomato", { "zomato.com", "zmtcdn.com" } },
  { "Blinkit", { "blinkit.com", "grofers.com" } },
  { "Zepto", { "zeptonow.com", "zepto.com" } },
  { "PhonePe", { "phonepe.com" } },
  { "Paytm", { "paytm.com", "paytm.in" } },
  { "Google Pay", { "pay.google.com" } },
  { "Uber", { "uber.com", "ubercdn.net" } },
  { "Ola", { "olacabs.com" } },
  -- devices and platforms
  { "Apple", { "apple.com", "mzstatic.com", "apple-dns.net", "aaplimg.com", "cdn-apple.com", "itunes.apple.com" } },
  { "App Store", { "apps.apple.com", "iosapps.itunes.apple.com", "osxapps.itunes.apple.com" } },
  { "iCloud", { "icloud.com", "icloud-content.com", "apple-cloudkit.com" } },
  { "Alexa", { "alexa.amazon.com", "alexa.amazon.in", "amazonalexa.com" } },
  { "Samsung", { "samsung.com", "samsungcloud.com", "samsungapps.com", "samsungosp.com" } },
  { "Microsoft", { "microsoft.com", "windows.com", "windowsupdate.com", "live.com", "office.com", "office.net", "msftconnecttest.com", "bing.com", "msn.com", "azure.com", "skype.com", "microsoftonline.com" } },
  { "Xiaomi", { "mi.com", "xiaomi.com", "miui.com", "xiaomi.net" } },
  { "Tuya", { "tuya.com", "tuyaeu.com", "tuyain.com", "tuyaus.com", "tuyacn.com" } },
  { "Speedtest", { "speedtest.net", "ookla.com", "fast.com" } },
  { "Google", { "google.com", "gstatic.com", "googleapis.com", "gvt1.com", "gvt2.com", "googleusercontent.com", "google.co.in", "googletagmanager.com" } },
}
local SUFFIX = {}
for _, a in ipairs(APPMAP) do for _, s in ipairs(a[2]) do SUFFIX[s] = a[1] end end
local function appof(dom)
  local d = dom
  while d do
    if SUFFIX[d] then return SUFFIX[d] end
    d = d:match("^[^%.]+%.(.+)$")
  end
  return nil
end
-- one dnsmasq answer line. An alias is logged as "reply www.x.com is <CNAME>" and the
-- addresses that follow belong to the name the device asked for, not to the CDN name at
-- the end of the chain (d123.cloudfront.net, x.l.google.com). Never let a system or
-- unknown name overwrite an address already known to belong to an app.
function dns.put(d2, ans)
  d2 = d2:lower()
  if ans == "<CNAME>" then
    if not dns.cn or dns.cnip then dns.cn = d2 end
    dns.cnip = false
    return
  end
  if not (ans:match("^%d+%.%d+%.%d+%.%d+$") or ans:find(":")) then return end
  ans = full6(ans)
  local name = dns.cn or d2
  dns.cnip = dns.cn ~= nil
  local had = dns.ip2dom[ans] or dns.old[ans]
  if had and had ~= name then
    local a0 = appof(had)
    if a0 and not dns.sys[a0] then local a1 = appof(name); if not a1 or dns.sys[a1] then return end end
  end
  if not dns.ip2dom[ans] then dns.ndom = dns.ndom + 1 end
  dns.ip2dom[ans] = name
end
function dns.name(ip) local n = dns.ip2dom[ip]; if n then return n end
  n = dns.old[ip]; if n then dns.ip2dom[ip] = n; dns.ndom = dns.ndom + 1 end; return n end

-- 7-day history: one small JSON per day in $DATA/days (per device: bytes, DNS
-- lookups per domain, app counts). Today's file is rewritten every 30 min;
-- finished days are written once at midnight; older than 7 days are deleted.
local DAYS = DATA .. "/days"
os.execute("mkdir -p " .. DAYS)
local ip2mac_g = {}
local function newday(day) return { day = day, dev = {}, apps = {}, rx = 0, tx = 0, dns = 0, blocked = 0, blk = {} } end
local DAY = loadjson(DAYS .. "/" .. os.date("%Y-%m-%d") .. ".json", nil) or newday(os.date("%Y-%m-%d"))
local function daydev(mac) local d = DAY.dev[mac]; if not d then d = { b = 0, q = 0, dom = {}, nd = 0, app = {} }; DAY.dev[mac] = d end; return d end
local function savedays()
  if ONESHOT then return end
  DAY.rx, DAY.tx, DAY.dns = P.today.rx, P.today.tx, P.today.dns
  writef(DAYS .. "/" .. DAY.day .. ".json", jsonc.stringify(DAY))
end
local function prunedays()
  local keep = {}
  for i = 0, 30 do keep[os.date("%Y-%m-%d", os.time() - i * 86400) .. ".json"] = true end
  for f in sh("ls " .. DAYS):gmatch("[^\n]+") do if not keep[f] then os.remove(DAYS .. "/" .. f) end end
end

local function today_roll()
  local day = os.date("%Y-%m-%d")
  if P.today.day ~= day then
    savedays(); DAY = newday(day); prunedays()
    P.today = { day = day, rx = 0, tx = 0, dns = 0, cached = 0, fwd = 0, fail = 0 }
  end
end

local function dnsread()
  local f = io.open(DNSLOG, "r"); if not f then return end
  local size = f:seek("end")
  if size < dns.off then dns.off = 0 end
  f:seek("set", dns.off)
  local data = f:read(262144) or ""
  dns.off = f:seek(); f:close()
  for line in data:gmatch("[^\n]+") do
    local qt, dom, ip = line:match("query%[(%w+)%] (%S+) from (%S+)")
    if line:find("query[", 1, true) then dns.cn = nil end
    if qt == "A" and ip and dom ~= "localhost" then
      dom = dom:lower()
      P.today.dns = P.today.dns + 1
      if not dns.lastq[dom] then dns.nlq = dns.nlq + 1 end; dns.lastq[dom] = ip  -- who asked, for ad block counts
      local t = dns.byip[ip]; if not t then t = {}; dns.byip[ip] = t end
      t[dom] = (t[dom] or 0) + 1
      local app = appof(dom)
      if app then  -- for "using now"
        local r = dns.recent[ip] or {}; dns.recent[ip] = r; r[app] = now()
        if not background(dom) then local rf = dns.recentfg[ip] or {}; dns.recentfg[ip] = rf; rf[app] = now() end
      end
      local mac = ip2mac_g[ip]
      uprow("dns", math.floor(now()), mac, ip, dom, app)
      if mac then
        local dd = daydev(mac); dd.q = dd.q + 1
        if dd.dom[dom] then dd.dom[dom] = dd.dom[dom] + 1
        elseif dd.nd < 400 then dd.dom[dom] = 1; dd.nd = dd.nd + 1
        else dd.dom["(other)"] = (dd.dom["(other)"] or 0) + 1 end
        if app then dd.app[app] = (dd.app[app] or 0) + 1 end
      end
      if app then DAY.apps[app] = (DAY.apps[app] or 0) + 1 end
      if app then
        dns.apps[app] = (dns.apps[app] or 0) + 1
        local ta = t["@" .. app]; t["@" .. app] = (ta or 0) + 1
      end
    elseif not qt then
      local bd = line:match("adblock%.hosts (%S+) is 0%.0%.0%.0")
      local kind, d2, ans
      if not bd then kind, d2, ans = line:match(" (%a+) (%S+) is (%S+)") end
      if bd then  -- answered from the ad block list
        bd = bd:lower()
        P.today.blocked = (P.today.blocked or 0) + 1; DAY.blocked = (DAY.blocked or 0) + 1
        local bk = DAY.blk or {}; DAY.blk = bk
        if bk[bd] then bk[bd] = bk[bd] + 1 elseif (DAY.nblk or 0) < 300 then bk[bd] = 1; DAY.nblk = (DAY.nblk or 0) + 1 end
        local mac = ip2mac_g[dns.lastq[bd] or ""]
        if mac then local dd = daydev(mac); dd.blk = (dd.blk or 0) + 1 end
      elseif kind == "reply" or kind == "cached" then
        if kind == "cached" then P.today.cached = P.today.cached + 1 end
        if ans == "SERVFAIL" or ans == "REFUSED" then P.today.fail = P.today.fail + 1 else dns.put(d2, ans) end
      else
        dns.cn = nil
        if line:find(" forwarded ", 1, true) then P.today.fwd = P.today.fwd + 1 end
      end
    end
  end
  -- two generations, so a long stream whose address was learned an hour ago keeps its name
  if dns.ndom > 8000 then dns.old = dns.ip2dom; dns.ip2dom = {}; dns.ndom = 0 end
  if dns.nlq > 4000 then dns.lastq = {}; dns.nlq = 0 end
  if size > 524288 then  -- keep the log small; dnsmasq appends with O_APPEND
    local w = io.open(DNSLOG, "w"); if w then w:close() end; dns.off = 0
  end
end

-- on start, read the existing log only to learn which IP belongs to which name; counting it
-- again would double today's lookups, re-send rows to Turso and mark every app "just looked up"
local function dnsseed()
  local f = io.open(DNSLOG, "r"); if not f then return end
  for line in f:lines() do
    local kind, d2, ans = line:match(" (%a+) (%S+) is (%S+)")
    if kind == "reply" or kind == "cached" then dns.put(d2, ans) else dns.cn = nil end
  end
  dns.off = f:seek(); f:close()
end

local function dnsdecay() -- ~37 min half-life so "recent" means roughly the last hour
  for ip, t in pairs(dns.byip) do
    local any = false
    for k, v in pairs(t) do v = v * 0.83; if v < 0.5 then t[k] = nil else t[k] = v; any = true end end
    if not any then dns.byip[ip] = nil end
  end
  for k, v in pairs(dns.apps) do v = v * 0.83; if v < 0.5 then dns.apps[k] = nil else dns.apps[k] = v end end
end

---------------------------------------------------------------- conntrack
local ct = { seen = {}, feed = {}, byip = {}, count = 0, max = 0, using = {} }
local function ctscan(v6map)
  local byip, seen, n, use, dls = {}, {}, 0, {}, {}
  local f = io.open("/proc/net/nf_conntrack", "r"); if not f then return end
  for line in f:lines() do
    n = n + 1
    local proto = line:match("^%S+%s+%d+%s+(%a+)")
    local src, dst = line:match("src=(%S+) dst=(%S+)")
    if src then
      local dev = src:match(LAN4) and src or v6map[src]
      if dev and not dst:match(LAN4) and not v6map[dst] and not dst:match("^fe80") and not dst:match("^ff0") and dst ~= "192.168.1.1" then
        local dport = line:match("dport=(%d+)")
        local b1, b2 = line:match("bytes=(%d+).-bytes=(%d+)")
        local bytes = (tonumber(b1) or 0) + (tonumber(b2) or 0)
        local key = proto .. src .. (line:match("sport=(%d+)") or "") .. dst .. (dport or "")
        seen[key] = true
        local name = dns.name(dst) or dst
        local app = name ~= dst and appof(name) or nil
        local t = byip[dev]; if not t then t = {}; byip[dev] = t end
        t[#t + 1] = { name, proto, tonumber(dport) or 0, bytes, app }
        -- "using now": open connections per app / site. Byte counters can't be used: the
        -- Realtek hardware fast path forwards most packets without updating conntrack.
        if dport ~= "53" and dport ~= "123" then
          local u = use[dev]; if not u then u = { apps = {}, sites = {}, ips = 0, sp = {}, nb = {} }; use[dev] = u end
          if app and not ct.seen[key] then u.nb[app] = (u.nb[app] or 0) + 1 end  -- new since the last scan
          local dl = dls[dev]; if not dl then dl = {}; dls[dev] = dl end    -- for the data map
          dl[#dl + 1] = { dst, app or (name ~= dst and (name:match("([^%.]+%.[^%.]+)$") or name)) or dst, app }
          if app then u.apps[app] = (u.apps[app] or 0) + 1
          elseif name ~= dst then local site = name:match("([^%.]+%.[^%.]+)$") or name; u.sites[site] = (u.sites[site] or 0) + 1
          else u.ips = u.ips + 1; local sp = line:match("sport=(%d+)"); if sp then u.sp[sp] = (u.sp[sp] or 0) + 1 end end
        end
        if not ct.seen[key] and next(ct.seen) ~= nil then
          ring(ct.feed, { math.floor(now()), dev, name, proto, tonumber(dport) or 0, bytes }, 80)
          uprow("flows", math.floor(now()), ip2mac_g[dev], dev, name, proto, tonumber(dport) or 0, bytes)
        end
      end
    end
  end
  f:close()
  for _, t in pairs(byip) do
    table.sort(t, function(a, b) return a[4] > b[4] end)
    while #t > 20 do table.remove(t) end
  end
  local function top(m, k) local l = {}; for x, c in pairs(m) do l[#l + 1] = { x, c } end
    table.sort(l, function(a, b) return a[2] > b[2] end); while #l > k do table.remove(l) end; return l end
  local using = {}
  for dev, u in pairs(use) do
    local sp, spn = nil, 0; for p, c in pairs(u.sp) do if c > spn then sp, spn = p, c end end
    using[dev] = { apps = top(u.apps, 12), sites = top(u.sites, 6), ips = u.ips, p2p = spn >= 15 and { tonumber(sp), spn } or nil, nb = u.nb }
  end
  ct.byip, ct.seen, ct.count, ct.using, ct.dl = byip, seen, n, using, dls
  ct.max = tonumber(readf("/proc/sys/net/netfilter/nf_conntrack_max") or "") or 0
end

---------------------------------------------------------------- main loop
local prev = { t = now() }
local rad, ip2name, v6map, mac2ip, ip2mac = {}, {}, {}, {}, {}
local lat = {}
local isp_peer = (sh("ifconfig " .. WAN)):match("P%-t%-P:(%S+)")
local live = { spark = {}, devspark = {}, sigwarn = {}, heavy = {}, present = {}, lastip = {}, retry = {} }
local tickn = 0
local sync_state = { on = false }
local sys = { cpuh = {}, memh = {}, flash = {}, ramdisk = {}, data_kb = 0 }
local lastsave = now()
local lastsend, lastct, lastping = now(), 0, 0

---------------------------------------------------------------- insights
-- Small daily rollups for the Insights page, kept 35 days in data/ins.json. The API reads a
-- copy in /tmp, refreshed every minute while someone is looking (every 10 min otherwise).
-- Per day:  p/pn/pl  ping to 1.1.1.1 per hour (sum of ms, answered, lost)
--           i/ia     ping to Airtel's gateway per hour (sum of ms, answered)
--           dev[mac].h  minutes per hour with traffic;  dev[mac].s  estimated seconds per app
--           rx/tx    bytes through the WAN
-- out:  outages { start, end, kind, how }. kind: drop (internet down while the router was on),
--       power, crash, restart (by Airtel), reboot. down: the outage in progress, if any.
-- Power cuts: data/hb holds a timestamp written every 2 min; after a restart, the gap between
-- it and the boot time is time the router was off.
local INS = loadjson(RUN .. "/ins.json", nil) or loadjson(DATA .. "/ins.json", {})
INS.v, INS.days, INS.out = 1, INS.days or {}, INS.out or {}
local insq = { saved_r = 0, saved_d = now(), hb = 0, fails = 0, first_fail = nil, bsince = {}, scan = nil,
               fr = RUN .. "/ins.json", fd = DATA .. "/ins.json", hbf = DATA .. "/hb",
               sys = dns.sys, st = {}, usince = {} }
-- all insights functions live in one table: the main chunk is close to Lua 5.1's 200-local limit
-- and step() to its 60-upvalue limit
local insx = {}
function insx.z24() local a = {}; for i = 1, 24 do a[i] = 0 end; return a end
function insx.day(ts)
  local k = os.date("%Y-%m-%d", ts)
  local d = INS.days[k]
  if not d then
    local z = insx.z24
    d = { p = z(), pn = z(), pl = z(), i = z(), ia = z(), dev = {}, rx = 0, tx = 0 }; INS.days[k] = d
    local keep = {}; for j = 0, 35 do keep[os.date("%Y-%m-%d", ts - j * 86400)] = true end
    for kk, dd in pairs(INS.days) do if not keep[kk] then INS.days[kk] = nil elseif dd.geo then dd.geo.w = nil end end
    while #INS.out > 300 do table.remove(INS.out, 1) end
  end
  return d, tonumber(os.date("%H", ts)) + 1
end
function insx.dev(d, mac) local v = d.dev[mac]; if not v then v = { h = insx.z24(), s = {} }; d.dev[mac] = v end; return v end
function insx.fmin(s) s = math.floor(s / 60 + 0.5); return s >= 60 and string.format("%d h %d min", math.floor(s / 60), s % 60) or s .. " min" end
-- internet back: close the outage in progress (blips under 45 s are ignored)
function insx.up(t)
  local o = INS.down; if not o then return end
  INS.down = nil
  local dur = t - o[1]
  if dur < 45 then return end
  INS.out[#INS.out + 1] = { o[1], math.floor(t), o[2], o[3] }
  if o[2] == "drop" then
    event("router", "wan", (o[3] == "line" and "Internet line dropped" or "Internet stopped answering") .. " for " .. insx.fmin(dur) .. ".")
  end
end
function insx.ping(t, cf, g, isp)
  local d, h = insx.day(t)
  if cf then d.p[h] = r1(d.p[h] + cf); d.pn[h] = d.pn[h] + 1 else d.pl[h] = d.pl[h] + 1 end
  if isp then d.i[h] = r1(d.i[h] + isp); d.ia[h] = d.ia[h] + 1 end
  if cf or g then insq.fails, insq.first_fail = 0, nil; insx.up(t)
  else
    insq.fails = insq.fails + 1; insq.first_fail = insq.first_fail or math.floor(t)
    if insq.fails >= 2 and not INS.down then INS.down = { insq.first_fail, "drop", "noinet" } end
  end
end
-- once at startup: was the router off or restarting since the last heartbeat?
function insx.boot()
  local up = tonumber((readf("/proc/uptime") or ""):match("^(%S+)")) or 1e9
  local boot, hb = math.floor(os.time() - up), tonumber(readf(insq.hbf) or "")
  if not hb or boot <= hb + 30 then return end
  local kind = "reboot"
  for _, e in ipairs(P.events) do
    if e[2] == "router" and e[1] >= hb - 300 and e[1] <= boot + 900 then
      if e[3] == "crash" then kind = "crash"
      elseif (e[4] or ""):find("power cut", 1, true) then kind = "power"
      elseif (e[4] or ""):find("internet provider", 1, true) then kind = "restart" end
    end
  end
  if INS.down then INS.out[#INS.out + 1] = { INS.down[1], hb, INS.down[2], INS.down[3] } end
  INS.down = { math.min(hb + 60, boot), kind, "boot" }  -- closed by the first answered ping
end
-- time in apps, after each conntrack scan. Two questions, answered separately:
--   is the device in use?  bytes per second from the Wi-Fi counters (a 60 s average too)
--   which app?             decaying evidence per app: +3 for a foreground lookup since the last
--                          scan, +1 per new connection (max 4), half-life 3 min. Open connections
--                          only make an app eligible; their count says nothing (stale tabs).
-- One app wins each interval and keeps it (sticky) until another shows clearly more activity.
-- A video app streaming above 40 KB/s holds the time through buffering pauses. Sessions under
-- 60 s are dropped (background refresh). Big game or package downloads and upload-heavy
-- backups go to "~bulk", in use with no known app to "~other".
insq.cls = { YouTube = "v", Netflix = "v", ["Prime Video"] = "v", JioHotstar = "v", ["Disney+"] = "v", SonyLIV = "v",
  ZEE5 = "v", ["Apple TV"] = "v", Twitch = "v", Crunchyroll = "v", Vimeo = "v", ["GeForce NOW"] = "v",
  Spotify = "a", ["Apple Music"] = "a", JioSaavn = "a", SoundCloud = "a",
  Zoom = "c", ["Google Meet"] = "c", Teams = "c",
  Steam = "g", PlayStation = "g", Xbox = "g", ["Epic Games"] = "g", ["Riot Games"] = "g", BGMI = "g", ["Free Fire"] = "g",
  ["Call of Duty"] = "g", ["Battle.net"] = "g", EA = "g", Roblox = "g", Minecraft = "g", Ubisoft = "g", Nintendo = "g",
  Supercell = "g", npm = "b", Docker = "b" }                      -- everything else is "i" (interactive)
insq.gapok = { v = 120, a = 300, g = 60, c = 30, i = 60, b = 60 }   -- quiet seconds bridged, per class
function insx.pick(s, u, fg, t0)
  local open, best, bs, vid, vs = {}, nil, 0, nil, -1
  for _, a in ipairs(u.apps or {}) do open[a[1]] = true end
  for a in pairs(open) do if not insq.sys[a] then
    local add = math.min(u.nb and u.nb[a] or 0, 4) + ((fg[a] or 0) > t0 and 3 or 0)
    if add > 0 then s.sc[a] = math.min((s.sc[a] or 0) + add, 20); s.ev = true end
    local sc = s.sc[a] or 0
    if insq.cls[a] == "v" then
      if a == s.cur then vid, vs = a, 99 elseif sc > vs then vid, vs = a, sc end
    elseif sc > bs then best, bs = a, sc end
  end end
  local cur = s.cur and open[s.cur] and s.cur or nil
  if vid and s.e >= 40e3 and bs < 8 and (vid == cur or s.sc[vid] or not best) then return vid end
  if best and bs >= 2 and (not cur or best == cur or bs >= 1.5 * (s.sc[cur] or 0) + 2) then return best end
  if vid and not cur and (s.sc[vid] or 0) >= 2 then return vid end
  return cur
end
function insx.screen(t)
  local t0 = insq.scan; insq.scan = t
  local b, ub = insq.bsince, insq.usince; insq.bsince, insq.usince = {}, {}
  local dtc = t0 and (t - t0) or 0
  insq.gb = b
  if dtc <= 0 or dtc > 120 then insq.st = {}; return end
  local d, decay, k = insx.day(t), 0.5 ^ (dtc / 180), 1 - 0.5 ^ (dtc / 60)
  for mac, n in pairs(b) do
    local ip = mac2ip[mac]
    local u, fg = ip and ct.using[ip] or {}, ip and dns.recentfg[ip] or {}
    local s = insq.st[mac]; if not s then s = { e = 0, sc = {}, pend = 0, gap = 0 }; insq.st[mac] = s end
    local r, up = n / dtc, (ub[mac] or 0) / dtc
    s.e = s.e + (r - s.e) * k; s.ev = false
    for a, v in pairs(s.sc) do v = v * decay; s.sc[a] = v > 0.2 and v or nil end
    local app = insx.pick(s, u, fg, t0)
    local c = app and (insq.cls[app] or "i")
    if not (r >= 2000 or s.ev) then app = nil
    elseif (up > 60e3 and up > 2 * (r - up) and c ~= "c") or (s.e > 300e3 and (c == "g" or c == "b")) then app = "~bulk"
    elseif not app and s.ev then app = "~other" end
    if app then
      if app ~= "~bulk" and app ~= "~other" then s.cur = app end
      s.pend = s.pend + dtc + s.gap; s.gap = 0
      if s.live or s.pend >= 60 then
        local v = insx.dev(d, mac); v.s[app] = (v.s[app] or 0) + math.floor(s.pend + 0.5)
        s.pend, s.live = 0, true
      end
    else
      s.gap = s.gap + dtc
      if s.gap > (insq.gapok[insq.cls[s.cur or ""] or "i"]) then s.cur, s.pend, s.gap, s.live = nil, 0, 0, nil end
    end
  end
  for mac in pairs(insq.st) do if not b[mac] then insq.st[mac] = nil end end   -- left the network
end
-- "Where your data goes". geo.bin (dev/build-geodb.py, DB-IP Lite + iptoasn) maps an address to
-- a country and, for a curated list, the network that owns it. Each device's bytes in an
-- interval (from the Wi-Fi counters; per-connection bytes are not counted by the hardware
-- fast path) are split evenly across the services it has open, then evenly across each
-- service's connections, so 100 idle tabs to one site weigh no more than one stream.
-- Per day: geo = { v = 2, c = {cc=bytes}, o = {owner=bytes}, ca = {cc={app=bytes}}, dg = {mac={c,o}},
--   sr = {how placed=bytes}, ai = bytes served from inside Airtel };
-- INS.now holds the same for the last interval only.
function insx.geoinit()
  local f = io.open(BASE .. "/geo.bin", "rb"); if not f then return end
  local s = f:read("*a"); f:close()
  if s:sub(1, 7) ~= "NDGEO1\n" then return end
  local function u16(o) local a, b = s:byte(o, o + 1); return a * 256 + b end
  local function u32(o) local a, b, c, d = s:byte(o, o + 3); return ((a * 256 + b) * 256 + c) * 256 + d end
  local o, g = 8, { s = s, cc = {}, org = {}, sec = {}, cache = {}, nc = 0 }
  local n = u16(o); o = o + 2
  for i = 0, n - 1 do g.cc[i] = s:sub(o + i * 2, o + i * 2 + 1) end; o = o + n * 2
  n = u16(o); o = o + 2
  for i = 0, n - 1 do local l = s:byte(o); g.org[i] = s:sub(o + 1, o + l); o = o + 1 + l end
  for k = 1, 4 do
    local w = k <= 2 and 4 or 8
    n = u32(o); o = o + 4
    g.sec[k] = { n = n, st = o, w = w, va = o + n * w }; o = o + n * w + n
  end
  g.u32 = u32; insq.geo = g
end
-- last start <= (hi, lo) in section k; returns the value byte
function insx.gfind(k, hi, lo)
  local g = insq.geo; local x = g.sec[k]; local u32, a, b = g.u32, 1, x.n
  if b < 1 then return 0 end
  while a < b do
    local m = math.floor((a + b + 1) / 2); local p = x.st + (m - 1) * x.w
    local h = u32(p); local le = h < hi or (h == hi and (x.w == 4 or u32(p + 4) <= lo))
    if le then a = m else b = m - 1 end
  end
  local p = x.st + (a - 1) * x.w; local h = u32(p)
  if h > hi or (h == hi and x.w == 8 and u32(p + 4) > lo) then return 0 end
  return g.s:byte(x.va + a - 1)
end
function insx.where(ip)
  local g = insq.geo; local c = g.cache[ip]; if c then return c[1], c[2] end
  local cc, og
  local a, b, c3, d = ip:match("^(%d+)%.(%d+)%.(%d+)%.(%d+)$")
  if a then
    local v = ((tonumber(a) * 256 + tonumber(b)) * 256 + tonumber(c3)) * 256 + tonumber(d)
    cc, og = insx.gfind(1, v, 0), insx.gfind(2, v, 0)
  elseif #ip == 39 then
    -- 16-bit halves: this Lua's tonumber(x, 16) saturates above 2^31
    local h1, h2, h3, h4 = tonumber(ip:sub(1, 4), 16), tonumber(ip:sub(6, 9), 16), tonumber(ip:sub(11, 14), 16), tonumber(ip:sub(16, 19), 16)
    if not (h1 and h2 and h3 and h4) then return nil end
    local hi, lo = h1 * 65536 + h2, h3 * 65536 + h4
    cc, og = insx.gfind(3, hi, lo), insx.gfind(4, hi, lo)
  else return nil end
  cc, og = g.cc[cc] or "--", g.org[og] or ""
  if g.nc > 20000 then g.cache, g.nc = {}, 0 end
  g.cache[ip] = { cc, og }; g.nc = g.nc + 1
  return cc, og
end
-- Placing servers. The registry country in geo.bin is where a network registered an address
-- block, which for global CDNs says nothing about where the server is (Google's blocks read
-- Canada, Cloudflare's France, yet both answer from Delhi in 5 ms). So each destination /24
-- (IPv4) or /48 (IPv6) is measured from here, one small job every 5 s, busiest first, and only
-- while someone has the map page open (api.lua touches RUN/mapview), so nothing runs unseen:
--   ping x3 (the minimum counts), reverse DNS once a week, and where ping can't settle it a
--   bare HTTP request to the address (probe.lua): TCP connect time, plus the site code that Cloudflare
--   (CF-RAY ...-DEL), CloudFront (X-Amz-Cf-Pop) and Fastly (X-Served-By) put in headers.
-- Light in fibre covers about 100 km per ms of round trip, so a reply after m ms rules out
-- every country farther than m x 100 km (geohints.txt "F"). Rules, strongest first:
--   1. a site code from headers or the host name, if physically possible
--   2. m < 35 ms: home (a neighbour only if registered there and not a global CDN)
--   3. registry country, if physically possible and the owner isn't a global CDN
--   4. else unplaced: "?N" nearby, unconfirmed (m < 90); "?A" abroad, country unknown
-- No reply at all: registry for ordinary networks, "?U" for CDNs. Not measured yet: registry
-- for ordinary networks, "?M" for CDNs. Approach after RIPE IPmap, CBG and HLOC.
insq.home, insq.pr, insq.pb, insq.npb, insq.cq = os.getenv("ND_HOME_CC") or "IN", {}, {}, 0, {}
insq.cdn = { Google = 1, Cloudflare = 1, Akamai = 1, Fastly = 1, Meta = 1, Apple = 1, Edgio = 1, CDN77 = 1, Bunny = 1 }
insq.hdr = { Cloudflare = 1, Amazon = 1, Fastly = 1 }
insq.near = { NP = 1, PK = 1, BD = 1, BT = 1 }
insq.awsr = { ["us-east"] = "US", ["us-west"] = "US", ["ap-south"] = "IN", ["ap-southeast-1"] = "SG", ["ap-southeast-2"] = "AU",
  ["ap-southeast-3"] = "ID", ["ap-southeast-5"] = "MY", ["ap-northeast-1"] = "JP", ["ap-northeast-2"] = "KR", ["ap-northeast-3"] = "JP",
  ["ap-east"] = "HK", ["eu-west-1"] = "IE", ["eu-west-2"] = "GB", ["eu-west-3"] = "FR", ["eu-central-1"] = "DE", ["eu-central-2"] = "CH",
  ["eu-north"] = "SE", ["eu-south-1"] = "IT", ["eu-south-2"] = "ES", ["me-south"] = "BH", ["me-central"] = "AE", ["ca-central"] = "CA",
  ["sa-east"] = "BR", ["af-south"] = "ZA", ["il-central"] = "IL" }
function insx.pfx(ip) return ip:match("^(%d+%.%d+%.%d+)%.") or ip:sub(1, 14) end
function insx.hintsinit()
  local s = readf(BASE .. "/geohints.txt") or ""
  local f, a = s:match("^F ([^\n]*)\nA ([^\n]*)")
  if not f then return end
  local fl = {}; for cc, v in f:gmatch("(%u%u)(%d+)") do fl[cc] = tonumber(v) / 10 end
  insq.floor, insq.iata = fl, " " .. a
end
function insx.iata(c)   -- "del" -> "IN"
  c = c and c:upper(); if not c or #c ~= 3 then return nil end
  local i = insq.iata:find(" " .. c, 1, true); return i and insq.iata:sub(i + 4, i + 5) or nil
end
function insx.ok(cc, m) local f = insq.floor[cc]; return f ~= nil and (not m or f <= m) end
function insx.awsreg(r) return insq.awsr[r] or insq.awsr[(r:gsub("%-%d+$", ""))] end
function insx.rdnshint(n)
  if not n or n == "" then return nil end
  n = n:lower()
  local c = n:match("^%a%a(%a%a%a)%a%-in%-f%d+%.1e100%.net$") or n:match("^(%a%a%a)%d+s%d+%-in%-f%d+%.1e100%.net$")
    or n:match("%-(%a%a%a)%d+%.fbcdn%.net$") or n:match("%-(%a%a%a)%d+%.facebook%.com$")
    or n:match("%-(%a%a%a)%d%d%d%-.*%.nflxvideo%.net$") or n:match("%.(%a%a%a)%d+%-?%w*%.r%.cloudfront%.net$")
  if c then local cc = insx.iata(c); if cc then return cc, c:upper() end end
  local r = n:match("%.([a-z]+%-[a-z]+%-%d)%.compute%.amazonaws%.com$") or (n:match("%.compute%-1%.amazonaws%.com$") and "us-east-1")
  if r then local cc = insx.awsreg(r); if cc then return cc, r end end
  local a = n:match("^(%a%a)%a%a%a?%d*%-.*%.aaplimg%.com$")
  if a and insq.floor[a:upper()] then return a:upper(), a:upper() end
end
function insx.hdrhint(h)
  h = h:lower()
  local c = h:match("\ncf%-ray:%s*%x+%-(%a%a%a)") or h:match("\nx%-amz%-cf%-pop:%s*(%a%a%a)")
  if not c then local l = h:match("\nx%-served%-by:([^\r\n]*)"); c = l and l:match("%-(%a%a%a)%s*$") end
  local cc = c and insx.iata(c); if cc then return cc, c:upper() end
end
function insx.decide(e, t)
  local i, c, m = e.m, e.tc
  if i and c then m = c > 1.5 * i + 15 and c or math.min(i, c) else m = i or c end
  e.mm = m
  local cdn, reg = insq.cdn[e.og], e.reg
  local hcc, hsrc = e.hcc, "hdr"; if not hcc then hcc, hsrc = e.rcc, "rdns" end
  local cc, src
  if hcc and insx.ok(hcc, m) then cc, src = hcc, hsrc
  elseif m then
    if m < 35 then
      if insq.near[reg] and insx.ok(reg, m) and not cdn then cc, src = reg, "regl" else cc, src = insq.home, "lat" end
    elseif m >= 90 and reg == insq.home then cc, src = "?A", "lat"
    elseif not cdn and reg ~= "--" and insx.ok(reg, m) then cc, src = reg, "regl"
    else cc, src = m >= 90 and "?A" or "?N", "lat" end
  elseif not cdn and reg ~= "--" then cc, src = reg, "reg"
  else cc, src = "?U", "none" end
  e.cc, e.src = cc, src
  local ttl
  if not m then ttl = math.min(21600, 1800 * 2 ^ math.min(4, math.max(0, (e.fail or 1) - 1)))
  elseif src == "hdr" or (cdn and cc ~= insq.home) or m >= 35 and m < 90 then ttl = 3600
  elseif m < 20 then ttl = 86400 else ttl = 21600 end
  e.exp = t + ttl
end
function insx.place(pf, reg, og)
  local e = insq.pr[pf]
  if e and e.cc then return e.cc, e.src end
  if insq.cdn[og] or reg == "--" then return "?M", "wait" end
  return reg, "reg"
end
function insx.prdone(t, o)
  local e = insq.pr[o:match("^K (%S+)") or ""]; if not e then return end
  local p = o:match("\nP (%S+)")
  if p then e.m = tonumber(p); e.pt = t; e.fail = e.m and 0 or (e.fail or 0) + 1 end
  local r = o:match("\nR (%S+)")
  if r then e.rd = r ~= "-" and r or ""; e.rt = t; e.rcc, e.rcode = insx.rdnshint(e.rd) end
  if o:find("\nTC ", 1, true) then
    local tc; for w in o:gmatch("\nTC ([%d%.]+)") do local v = tonumber(w); if v and v > 0 then tc = math.min(tc or 1e9, v * 1000) end end
    e.tc, e.ct, e.ph = tc and math.floor(tc * 10 + .5) / 10, t, nil
    e.hcc, e.hcode = insx.hdrhint(o)
  elseif p then
    local m = e.m   -- ping can't settle it: ask the server itself (rate-limited)
    if not m or (insq.hdr[e.og] and m >= 20) or (m >= 35 and m < 90) then e.ph = "c" end
  end
  insx.decide(e, t)
end
function insx.prsave(path)
  local l, n = {}, 0
  for k, e in pairs(insq.pr) do if e.pt then n = n + 1; l[n] = { e.pt, table.concat({ k, e.ip, e.m or "", e.tc or "", e.hcc or "", e.hcode or "", e.rd or "",
    math.floor(e.pt), math.floor(e.rt or 0), math.floor(e.exp or 0), e.fail or 0 }, "|"), k } end end
  if n > 3000 then table.sort(l, function(a, b) return a[1] > b[1] end); for x = 3001, n do insq.pr[l[x][3]] = nil; l[x] = nil end end
  local out = {}; for x = 1, #l do out[x] = l[x][2] end
  writef(path, table.concat(out, "\n"))
end
function insx.prload()
  local s = readf(RUN .. "/geoprobe.txt") or readf(DATA .. "/geoprobe.txt") or ""
  local now = os.time()
  for line in s:gmatch("[^\n]+") do
    local k, ip, m, tc, hcc, hcode, rd, pt, rt, exp, fail = line:match("^([^|]+)|([^|]+)|([^|]*)|([^|]*)|([^|]*)|([^|]*)|([^|]*)|(%d+)|(%d+)|(%d+)|(%d+)$")
    if k then
      local reg, og = insx.where(ip)
      if reg then
        local e = { ip = ip, reg = reg, og = og, m = tonumber(m), tc = tonumber(tc), hcc = hcc ~= "" and hcc or nil, hcode = hcode ~= "" and hcode or nil,
          rd = rd, pt = tonumber(pt), rt = tonumber(rt), fail = tonumber(fail) }
        e.rcc, e.rcode = insx.rdnshint(rd); insx.decide(e, now); e.exp = tonumber(exp); insq.pr[k] = e
      end
    end
  end
  os.remove(RUN .. "/geoprobe.txt")
end
function insx.probe(t)
  if ONESHOT or not insq.floor or not insq.geo then return end
  local o = readf(RUN .. "/probe.out")
  if o then os.remove(RUN .. "/probe.out"); insq.job = nil; insx.prdone(t, o) end
  local j = insq.job
  if j and t - j.t > 40 then   -- never finished: back off this one
    local e = insq.pr[j.k]; if e then e.ph = nil; e.pt = e.pt or t; e.fail = (e.fail or 0) + 1; insx.decide(e, t) end
    insq.job = nil
  end
  if t - (insq.prsr or 0) >= 300 then insq.prsr = t; insx.prsave(RUN .. "/geoprobe.txt") end
  if t - (insq.prsd or t) >= 21600 then insq.prsd = t; insx.prsave(DATA .. "/geoprobe.txt") end; insq.prsd = insq.prsd or t
  local mv = require("nixio.fs").stat(RUN .. "/mapview")
  if not mv or os.time() - mv.mtime > 90 then insq.pqon = nil; return end   -- nobody is looking at the map
  local cq = insq.cq; for x = #cq, 1, -1 do if t - cq[x] > 60 then table.remove(cq, x) end end
  local cok = #cq < 4
  if insq.npb == 0 then return end   -- just started: wait for the first scan to fill the list
  -- work list: servers used in the last 30 minutes that are unmeasured, stale or half-done
  local best, bv, todo, done = nil, nil, 0, 0
  for k, pb in pairs(insq.pb) do
    if t - (pb[3] or 0) <= 1800 then
      local e, pr = insq.pr[k]
      if not e or not e.pt then pr = 2 elseif e.ph == "c" then pr = cok and 3 or 0 elseif t >= (e.exp or 0) then pr = 1 end
      if pr then todo = todo + 1 else done = done + 1 end
      if pr and pr > 0 then local v = pr * 1e15 + pb[2]; if not bv or v > bv then best, bv = k, v end end
    end
  end
  if insq.job then todo = math.max(todo, 1) end
  if t - (insq.pqat or 0) >= 4 or (todo == 0) ~= (insq.pqtodo == 0) then
    insq.pqat, insq.pqtodo = t, todo
    if not insq.pqon and todo > 0 then insq.pqon = { t0 = math.floor(t) } end
    writef(RUN .. "/probe.json", string.format('{"todo":%d,"done":%d,"t":%d,"t0":%d}', todo, done, math.floor(t), (insq.pqon or {}).t0 or 0))
  end
  if insq.job or t - (insq.jobat or 0) < 5 or not best then return end
  local e = insq.pr[best]
  if not e then
    local ip = insq.pb[best][1]; local reg, og = insx.where(ip); if not reg then insq.pb[best] = nil; return end
    e = { ip = ip, reg = reg, og = og }; insq.pr[best] = e
  end
  local ip = e.ip; local v6 = ip:find(":", 1, true)
  if not (ip:match("^%d+%.%d+%.%d+%.%d+$") or ip:match("^[%x:]+$")) then insq.pr[best] = nil; return end
  local cmd = { "echo 'K " .. best .. "'" }
  if e.ph == "c" then
    cq[#cq + 1] = t
    cmd[#cmd + 1] = "lua " .. BASE .. "/probe.lua " .. ip .. " 2>/dev/null"
  else
    cmd[#cmd + 1] = "m=$(" .. (v6 and "ping6" or "ping") .. " -c 3 -W 1 " .. ip .. " 2>/dev/null | sed -n 's/.*= \\([0-9.]*\\)\\/.*/\\1/p'); echo \"P ${m:--}\""
    if not e.rt or t - e.rt > 604800 then
      cmd[#cmd + 1] = "n=$(nslookup " .. ip .. " 2>/dev/null | sed -n 's/.*name = \\([^ ]*\\).*/\\1/p' | head -n 1); echo \"R ${n:--}\""
    end
  end
  insq.job, insq.jobat = { k = best, t = t }, t
  os.execute("(" .. table.concat(cmd, "; ") .. ") > " .. RUN .. "/probe.tmp 2>/dev/null; mv " .. RUN .. "/probe.tmp " .. RUN .. "/probe.out &")
  if insq.npb > 3000 then insq.pb, insq.npb = {}, 0 end
end
-- Traffic counted while its server was still unchecked goes to "Couldn't place" (?M). G.w keeps,
-- per server prefix, how much that was (in total, per device and per app) so that once the server
-- is placed the bytes move to the right country. Today only, at most 300 servers.
function insx.wadd(G, pf, og, mac, app, v)
  local W = G.w; if not W then W = {}; G.w = W end
  local w = W[pf]
  if not w then
    if (insq.wcount or 0) >= 300 then return end
    w = { o = og, b = 0, d = {}, a = {} }; W[pf] = w; insq.wcount = (insq.wcount or 0) + 1
  end
  w.b = w.b + v; w.d[mac] = (w.d[mac] or 0) + v
  if app then w.a[app] = (w.a[app] or 0) + v end
end
function insx.wfix(G)
  local W = G.w; if not W then insq.wcount = 0; return end
  local function mv(mf, kf, mt, kt, v)
    if not mf or not mt then return end
    local x = (mf[kf] or 0) - v; mf[kf] = x > 0.5 and x or nil; mt[kt] = (mt[kt] or 0) + v
  end
  local n = 0
  for pf, w in pairs(W) do
    local e = insq.pr[pf]
    if e and e.cc then
      local cc, b, air = e.cc, w.b or 0, w.o == "Airtel" and e.cc == insq.home
      mv(G.c, "?M", G.c, cc, b); mv(G.sr, "wait", G.sr, e.src, b)
      if air then G.ai = (G.ai or 0) + b end
      for mac, v in pairs(w.d or {}) do local dg = G.dg[mac]
        if dg then mv(dg.c, "?M", dg.c, cc, v); if air then dg.ai = (dg.ai or 0) + v end end end
      local from = G.ca["?M"]
      if from then
        G.ca[cc] = G.ca[cc] or {}
        for app, v in pairs(w.a or {}) do mv(from, app, G.ca[cc], app, v) end
        if next(from) == nil then G.ca["?M"] = nil end
      end
      W[pf] = nil
    else n = n + 1 end
  end
  insq.wcount = n
end
function insx.geostep(t)
  local b = insq.gb; insq.gb = nil
  if not insq.geo or not b or not ct.dl then return end
  local d = insx.day(t)
  local G = d.geo; if not G or G.v ~= 2 then G = { v = 2, c = {}, o = {}, ca = {}, dg = {}, sr = {} }; d.geo = G end
  local N = { c = {}, o = {}, ca = {}, dg = {}, sr = {}, t = math.floor(t) }
  local function add(m, k, v) m[k] = (m[k] or 0) + v end
  local tp, tx = {}, {}
  for mac, n in pairs(b) do
    local l = n >= 1000 and ct.dl[mac2ip[mac] or ""]
    if l and #l > 0 then
      local grp, ng = {}, 0
      for _, x in ipairs(l) do local q = grp[x[2]]; if not q then q = {}; grp[x[2]] = q; ng = ng + 1 end; q[#q + 1] = x end
      local dg = G.dg[mac] or { c = {}, o = {} }; G.dg[mac] = dg
      local ng2 = N.dg[mac] or { c = {}, o = {} }; N.dg[mac] = ng2
      for _, q in pairs(grp) do
        local share = n / ng / #q
        for _, x in ipairs(q) do
          local cc, og = insx.where(x[1])
          if cc then
            local pf = insx.pfx(x[1]); local pb = insq.pb[pf]
            if pb then pb[2] = pb[2] + share; pb[3] = t else insq.pb[pf] = { x[1], share, t }; insq.npb = insq.npb + 1 end
            local src; cc, src = insx.place(pf, cc, og)
            tp[pf] = (tp[pf] or 0) + share; if not tx[pf] or x[3] then tx[pf] = x end
            add(G.sr, src, share); add(N.sr, src, share)
            if src == "wait" then insx.wadd(G, pf, og, mac, x[3], share) end
            if og == "Airtel" and cc == insq.home then add(G, "ai", share); add(N, "ai", share); add(dg, "ai", share); add(ng2, "ai", share) end
            og = og ~= "" and og or "~"
            add(G.c, cc, share); add(G.o, og, share); add(dg.c, cc, share); add(dg.o, og, share)
            add(N.c, cc, share); add(N.o, og, share); add(ng2.c, cc, share); add(ng2.o, og, share)
            if x[3] then
              local ca = G.ca[cc] or {}; G.ca[cc] = ca; add(ca, x[3], share)
              local cn = N.ca[cc] or {}; N.ca[cc] = cn; add(cn, x[3], share)
            end
          end
        end
      end
    end
  end
  insx.wfix(G)
  local function rnd(m) for k, v in pairs(m) do if type(v) == "table" then rnd(v) elseif type(v) == "number" and k ~= "t" and k ~= "v" then m[k] = math.floor(v + 0.5) end end end
  -- the busiest servers right now, with how each was placed, so the page can show its work
  local l = {}; for pf, v in pairs(tp) do l[#l + 1] = { pf, v } end
  table.sort(l, function(a, c) return a[2] > c[2] end)
  N.top = {}
  for x = 1, math.min(12, #l) do
    local pf, e, y = l[x][1], insq.pr[l[x][1]], tx[l[x][1]]
    local reg, og = insx.where(y[1])
    local cc, src = insx.place(pf, reg or "--", og or "")
    N.top[x] = { d = dns.name(y[1]) or y[1], a = y[3], s = l[x][2], cc = cc, h = src, ms = e and e.mm and math.floor(e.mm * 10 + .5) / 10,
      k = e and (e.hcc and e.hcode or e.rcc and e.rcode) or nil, o = og ~= "" and og or nil }
  end
  rnd(G); rnd(N)
  INS.now = N
end
-- 1-year history: each finished day (the same record the Insights page reads, plus the outages
-- that started that day) is queued once for Turso's "days" table; turso-send.sh uploads it with
-- the hourly batch. INS.cs is the last day queued. The Worker in worker/ serves them back.
function insx.cloud(t)
  local today, ks = os.date("%Y-%m-%d", t), {}
  for k in pairs(INS.days) do if k < today and k > (INS.cs or "") then ks[#ks + 1] = k end end
  if #ks == 0 then return end
  table.sort(ks)
  local reqs = { { type = "execute", stmt = { sql = "CREATE TABLE IF NOT EXISTS days (day TEXT PRIMARY KEY, v INTEGER, j TEXT NOT NULL, ts INTEGER)" } } }
  for _, k in ipairs(ks) do
    local d, c = INS.days[k], {}
    for f, v in pairs(d) do c[f] = v end
    if d.geo then local g = {}; for f, v in pairs(d.geo) do if f ~= "w" then g[f] = v end end; c.geo = g end
    local y, m, dd = k:match("^(%d+)-(%d+)-(%d+)$")
    local s0 = os.time({ year = tonumber(y), month = tonumber(m), day = tonumber(dd), hour = 0 })
    local out = {}; for _, o in ipairs(INS.out) do if o[1] >= s0 and o[1] < s0 + 86400 then out[#out + 1] = o end end
    c.out = out
    reqs[#reqs + 1] = { type = "execute", stmt = { sql = "INSERT OR REPLACE INTO days(day, v, j, ts) VALUES (?, ?, ?, ?)",
      args = { { type = "text", value = k }, { type = "integer", value = "1" }, { type = "text", value = jsonc.stringify(c) },
               { type = "integer", value = string.format("%d", os.time()) } } } }
  end
  reqs[#reqs + 1] = { type = "close" }
  writef(QDIR .. "/" .. string.format("%.0f", now() * 1000) .. "d.json", jsonc.stringify({ requests = reqs }))
  INS.cs = ks[#ks]
end
function insx.save(t, live_, force)
  if ONESHOT then return end
  if SYNC and t - (insq.cst or 0) >= 600 then insq.cst = t; pcall(insx.cloud, t) end
  if force or t - insq.saved_r >= (live_ and 60 or 600) then writef(insq.fr, jsonc.stringify(INS)); insq.saved_r = t end
  if force or t - insq.saved_d >= 1800 then writef(insq.fd, jsonc.stringify(INS)); insq.saved_d = t end
end
function insx.tick(t, nd)
  -- the PPP interface disappears when the line drops (only trusted once it has been seen)
  if nd[WAN] then insq.wanseen = true elseif insq.wanseen and not INS.down then INS.down = { math.floor(t), "drop", "line" } end
  local d = insx.day(t); d.rx, d.tx = P.today.rx, P.today.tx
  if not ONESHOT and t - insq.hb >= 120 then writef(insq.hbf, tostring(os.time())); insq.hb = t end
end
function insx.pingevery(live_) return (INS.down or insq.fails > 0) and 15 or live_ and 30 or 120 end

local minute = { dev = {}, cpu = 0, mem = 0, n = 0, clients = 0 }
local function bucket_push(spec, a)
  if spec.k == "h1" then
    local idd, ih = insx.day(a.start)
    for mac, m in pairs(minute.dev) do
      uprow("traffic", math.floor(a.start), mac, math.floor(m.d), math.floor(m.u), m.sig)
      if (m.a or 0) >= 20 and m.d + m.u > 150e3 then local v = insx.dev(idd, mac); v.h[ih] = v.h[ih] + 1 end  -- an "online" minute
    end
    uprow("router", math.floor(a.start), math.floor(a.rx), math.floor(a.tx), minute.n > 0 and r1(minute.cpu / minute.n) or nil,
       minute.n > 0 and r1(minute.mem / minute.n) or nil, a.cn > 0 and math.floor(a.c / a.cn) or 0, minute.clients)
    minute = { dev = {}, cpu = 0, mem = 0, n = 0, clients = 0 }
  end
  local h = P[spec.k]
  local secs = spec.sec
  ring(h.d, r1(a.rx * 8 / secs / 1e6), spec.n)
  ring(h.u, r1(a.tx * 8 / secs / 1e6), spec.n)
  ring(h.w, r1(a.w * 8 / secs / 1e6), spec.n)
  ring(h.c, a.cn > 0 and math.floor(a.c / a.cn) or 0, spec.n)
  local hb = P.hb[spec.k]
  ring(hb.r, math.floor(a.rx), spec.n); ring(hb.t, math.floor(a.tx), spec.n); ring(hb.w, math.floor(a.w), spec.n)
end
-- data moved in each graph range, including the bar still filling; bars from before the
-- byte counts existed are estimated from their average speed
local function hist_totals(t)
  local o = {}
  for _, sp in ipairs(SPECS) do
    local h, hb, a = P[sp.k], P.hb[sp.k], acc[sp.k]
    local n, nb = #h.d, #hb.r
    local rx, tx, w, k = a.rx, a.tx, a.w, sp.sec * 1e6 / 8
    for i = 1, n - nb do rx = rx + (h.d[i] or 0) * k; tx = tx + (h.u[i] or 0) * k; w = w + (h.w[i] or 0) * k end
    for i = 1, nb do rx = rx + hb.r[i]; tx = tx + (hb.t[i] or 0); w = w + (hb.w[i] or 0) end
    o[sp.k] = { rx = math.floor(rx), tx = math.floor(tx), w = math.floor(w), span = math.floor(n * sp.sec + t - a.start) }
  end
  return o
end

-- mDNS discovery. The router never hears the LAN's multicast chatter, so every 15 min it
-- asks once, with the "unicast reply" bit set; devices answer straight to this socket with
-- their friendly name, model and the services they offer (AirPlay, Google Cast, HomeKit...).
local MDNS_SVC = { airplay = "_airplay._tcp.local", raop = "_raop._tcp.local", cast = "_googlecast._tcp.local",
  companion = "_companion-link._tcp.local", homekit = "_hap._tcp.local", spotify = "_spotify-connect._tcp.local",
  info = "_device-info._tcp.local", printer = "_ipp._tcp.local", firetv = "_amzn-wplay._tcp.local",
  androidtv = "_androidtvremote2._tcp.local" }
local mdns = { byip = {}, last = -1e9 }
local function dnsname(d, i)
  local parts, ret = {}, nil
  for _ = 1, 40 do
    local l = d:byte(i)
    if not l then return nil, #d + 1 end
    if l == 0 then i = i + 1; break end
    if l >= 192 then
      local o = (l - 192) * 256 + (d:byte(i + 1) or 0) + 1
      ret = ret or i + 2
      if o >= i then return nil, ret end  -- pointers only go backwards; anything else is junk
      i = o
    else parts[#parts + 1] = d:sub(i + 1, i + l); i = i + 1 + l end
  end
  return table.concat(parts, "."), ret or i
end
local function mdns_parse(d, ip)
  if #d < 12 then return end
  local function u16(i) return (d:byte(i) or 0) * 256 + (d:byte(i + 1) or 0) end
  local i, nrr = 13, math.min(u16(7) + u16(9) + u16(11), 80)
  for _ = 1, u16(5) do local _, j = dnsname(d, i); i = j + 4 end
  local e = mdns.byip[ip] or { s = {}, nm = {} }
  for _ = 1, nrr do
    local nm, j = dnsname(d, i)
    if not nm or j + 10 > #d + 1 then break end
    local ty, rl, rd = u16(j), u16(j + 8), j + 10
    if ty == 12 then
      local inst = dnsname(d, rd)
      for k, svc in pairs(MDNS_SVC) do
        if nm == svc and inst and #inst > #svc + 1 then e.s[k] = true; e.nm[k] = inst:sub(1, #inst - #svc - 1) end
      end
    elseif ty == 16 then
      local k = rd
      while k < rd + rl do
        local l = d:byte(k) or 0
        local key, val = d:sub(k + 1, k + l):match("^([^=]+)=(.*)$")
        k = k + 1 + l
        -- AirPlay/device-info "model" (55C6K, Mac16,12) is more exact than Cast/HomeKit "md" (Smart TV Pro)
        if key == "model" or key == "am" then e.m = val:gsub("[%z\1-\31]", ""):sub(1, 48)
        elseif key == "md" then e.md = val:gsub("[%z\1-\31]", ""):sub(1, 48)
        elseif key == "manufacturer" then e.mf = val:gsub("[%z\1-\31]", ""):sub(1, 32)
        elseif key == "fn" then e.fn = val:gsub("[%z\1-\31]", ""):sub(1, 48) end
      end
    end
    i = rd + rl
  end
  if next(e.s) or e.m or e.md or e.fn then e.ts = os.time(); mdns.byip[ip] = e end
end
local function mdns_tick(t)
  if not mdns.sock then
    local s = nixio.socket("inet", "dgram")
    if not s or not s:bind("192.168.1.1", 0) then mdns.last = t; return end
    s:setblocking(false); mdns.sock = s
  end
  for _ = 1, 60 do
    local d, ip = mdns.sock:recvfrom(9000)
    if not d then break end
    if ip and ip:match("^%d+%.%d+%.%d+%.%d+$") then pcall(mdns_parse, d, ip) end
  end
  if t - mdns.last >= 900 then
    mdns.last = t
    local function name(n) local o = {}; for part in n:gmatch("[^%.]+") do o[#o + 1] = string.char(#part) .. part end; return table.concat(o) .. "\0" end
    local q, n = {}, 0
    for _, svc in pairs(MDNS_SVC) do q[#q + 1] = name(svc) .. "\0\12\128\1"; n = n + 1 end  -- PTR, class IN + unicast bit
    -- touch data/mdns.off to stop asking (devices keep the names they already gave)
    if not readf(DATA .. "/mdns.off") then
      mdns.sock:sendto("\0\0\0\0\0" .. string.char(n) .. "\0\0\0\0\0\0" .. table.concat(q), "224.0.0.251", 5353)
    end
    for ip, e in pairs(mdns.byip) do if os.time() - e.ts > 86400 then mdns.byip[ip] = nil end end
  end
end
local function mdns_info(ip)
  local e = ip and mdns.byip[ip]
  if not e then return nil end
  local s = {}
  for k in pairs(e.s) do s[#s + 1] = k end
  table.sort(s)
  -- Spotify Connect instance names are often IDs like "SpZc-528CC6", so they never name a device
  local n = e.fn or e.nm.airplay or e.nm.companion or e.nm.info or e.nm.homekit
  if not n and e.nm.raop then n = e.nm.raop:match("@(.+)$") end
  return { n = n, m = e.m or e.md, mf = e.mf, s = s }
end

-- Black box: the last ~30 cycles of every Wi-Fi device (signal, idle time, traffic) and the
-- Wi-Fi driver's kernel messages (who disconnected and why). Kept in RAM and written to flash
-- right after a disconnect (at most every 10 s), otherwise every 5 min, so it survives a crash
-- without steady flash writes (it was every 30 s: ~48 MB/day). crash_archive() picks it up.
local BB_EVERY, BB_MIN = 300, 10
local BB = { snaps = {}, klog = {}, last = 0, dirty = false }
local function bb_kmsg()
  if BB.kfd == nil then
    local fd = nixio.open("/dev/kmsg", nixio.open_flags("rdonly", "nonblock"))
    if not fd then BB.kfd = false; return end
    fd:seek(0, "end"); BB.kfd = fd
  end
  if not BB.kfd then return end
  for _ = 1, 300 do
    local rec = BB.kfd:read(4096)
    if not rec or rec == "" then break end
    local msg = rec:match(";([^\n]*)") or rec
    if (msg:find("RTW") or msg:find("anic") or msg:find("Oops")) and not msg:find("OM carried") and not msg:find("sitesurvey") and not msg:find("setmib") then
      ring(BB.klog, { math.floor(now()), msg:sub(1, 200) }, 80)
      if msg:find("Disassoc") or msg:find("DeAuth") or msg:find("Keep alive") then BB.dirty = true end
    end
  end
end
local function bb_push(t, snap)
  pcall(bb_kmsg)
  ring(BB.snaps, { math.floor(t), snap }, 30)
  local since = t - BB.last
  if (BB.dirty and since >= BB_MIN) or since >= BB_EVERY then
    BB.dirty = false; BB.last = t
    writef(DATA .. "/blackbox.json", jsonc.stringify({ saved = math.floor(t), snaps = BB.snaps, klog = BB.klog }))
  end
end

local function devices_step(t, dt, st)
  pcall(mdns_tick, t)
  -- devices
  local b = math.floor(t / DEVB) * DEVB
  local roll = b ~= devacc.start
  local devs = {}
  local retryhist = { [5] = { 0, 0, 0, 0, 0, 0, 0 }, [2.4] = { 0, 0, 0, 0, 0, 0, 0 } }
  local bbs = {}
  for mac, s in pairs(st) do
    local p = prev.st and prev.st[mac]
    local down, up = 0, 0
    if p and dt > 0 then
      down = math.max(0, (s.txb or 0) - (p.txb or 0)) * 8 / dt
      up = math.max(0, (s.rxb or 0) - (p.rxb or 0)) * 8 / dt
      local dp, dr = math.max(0, (s.txp or 0) - (p.txp or 0)), math.max(0, (s.txr or 0) - (p.txr or 0))
      local r = live.retry[mac] or { p = 0, r = 0 }
      r.p = r.p * 0.97 + dp; r.r = r.r * 0.97 + dr; live.retry[mac] = r
    end
    local r = live.retry[mac]
    local pct = (r and r.p > 20) and (r.r / (r.p + r.r) * 100) or 0
    local bin = pct >= 35 and 1 or pct >= 25 and 2 or pct >= 20 and 3 or pct >= 15 and 4 or pct >= 10 and 5 or pct >= 5 and 6 or 7
    retryhist[s.band][bin] = retryhist[s.band][bin] + 1

    bbs[#bbs + 1] = { mac, s.band, s.sig or 0, s.inactive or 0, math.floor(down / 1e3), math.floor(up / 1e3) }
    local ip = mac2ip[mac]
    local hn = ip and ip2name[ip]
    if hn and (hn:match("^Unknown_") or hn == "wlan0" or hn == "wlan1") then hn = nil end
    local mm = minute.dev[mac] or { d = 0, u = 0 }; minute.dev[mac] = mm
    mm.d = mm.d + down * dt / 8; mm.u = mm.u + up * dt / 8; mm.sig = s.sig
    if (down + up) / 8 > 2000 then mm.a = (mm.a or 0) + dt end  -- seconds with real traffic
    local sp = live.devspark[mac] or {}; ring(sp, r2(down / 1e6), 30); live.devspark[mac] = sp

    local pd = P.dev[mac] or { act = {}, sig = {}, first = math.floor(t) }; P.dev[mac] = pd
    local da = devacc.b[mac] or { bytes = 0, sig = 0, n = 0 }; devacc.b[mac] = da
    insq.bsince[mac] = (insq.bsince[mac] or 0) + (down + up) * dt / 8; insq.usince[mac] = (insq.usince[mac] or 0) + up * dt / 8
    da.bytes = da.bytes + (down + up) * dt / 8; local dd = daydev(mac); dd.b = dd.b + math.floor((down + up) * dt / 8); if s.sig then da.sig = da.sig + s.sig; da.n = da.n + 1 end

    -- events
    if not live.present[mac] then
      if prev.st then event(mac, "join", string.format("Connected to %s at %s dBm on channel %d.", s.ssid, s.sig or "?", s.channel)) end
      mdns.last = math.min(mdns.last, t - 880)  -- ask who it is in about 20 s
      live.present[mac] = true
    end
    if ip and live.lastip[mac] ~= ip then
      if live.lastip[mac] then event(mac, "ip", "Got IP address " .. ip .. " from the router.") end
      live.lastip[mac] = ip
    end
    if s.sig and s.sig <= -75 and not live.sigwarn[mac] then
      event(mac, "warn", string.format("Weak signal: %d dBm. Link rate %s Mbps.", s.sig, s.link_tx or "?")); live.sigwarn[mac] = t
    elseif s.sig and s.sig > -70 and live.sigwarn[mac] and t - live.sigwarn[mac] > 600 then live.sigwarn[mac] = nil end
    if down > 100e6 and not live.heavy[mac] then
      event(mac, "warn", string.format("Heavy download: %d Mbps.", math.floor(down / 1e6))); live.heavy[mac] = t
    elseif down < 20e6 and live.heavy[mac] and t - live.heavy[mac] > 900 then live.heavy[mac] = nil end
    P.seen[mac] = math.floor(t)

    -- using now: apps with open connections, then apps looked up in the last 10 minutes
    -- lookups with no connection go last; [4] = 1 when they were only background check-ins
    local cu, rec, ua, useen = ip and ct.using[ip] or {}, ip and dns.recent[ip] or {}, {}, {}
    local recf = ip and dns.recentfg[ip] or {}
    for _, a in ipairs(cu.apps or {}) do ua[#ua + 1] = { a[1], a[2], math.floor(t), 0 }; useen[a[1]] = true end
    for app, ts in pairs(recf) do if t - ts > 600 then recf[app] = nil end end
    for app, ts in pairs(rec) do
      if t - ts > 600 then rec[app] = nil
      elseif not useen[app] then ua[#ua + 1] = { app, 0, math.floor(recf[app] or ts), recf[app] and 0 or 1 } end
    end
    table.sort(ua, function(a, b2) if a[2] ~= b2[2] then return a[2] > b2[2] end; return a[3] > b2[3] end)
    local dq = ip and dns.byip[ip]
    local doms, apps = {}, {}
    if dq then
      for k, v in pairs(dq) do
        if k:sub(1, 1) == "@" then apps[#apps + 1] = { k:sub(2), math.floor(v + 0.5) }
        else doms[#doms + 1] = { k, math.floor(v + 0.5) } end
      end
      table.sort(doms, function(a, b2) return a[2] > b2[2] end); while #doms > 10 do table.remove(doms) end
      table.sort(apps, function(a, b2) return a[2] > b2[2] end)
    end

    devs[#devs + 1] = {
      mac = mac, ip = ip, host = hn, name = names[mac], band = s.band, channel = s.channel, ssid = s.ssid,
      sig = s.sig, link_tx = s.link_tx, link_rx = s.link_rx, inactive = s.inactive, conn = s.conn,
      down = math.floor(down), up = math.floor(up), retry = r1(pct), spark = sp,
      act = pd.act, sigh = pd.sig, first = pd.first, blocked = blocked[mac] or false,
      doms = doms, apps = apps, flows = ip and ct.byip[ip] or {}, blk = dd.blk or 0,
      using = { apps = ua, sites = cu.sites or {}, ips = cu.ips or 0, p2p = cu.p2p },
      md = mdns_info(ip)
    }
  end
  for mac in pairs(live.present) do
    if not st[mac] then live.present[mac] = nil; event(mac, "leave", "Disconnected from Wi-Fi."); BB.dirty = true end
  end
  bb_push(t, bbs)
  if roll then
    for mac, da in pairs(devacc.b) do
      local pd = P.dev[mac]
      if pd then
        ring(pd.act, r2(da.bytes * 8 / DEVB / 1e6), 96)
        ring(pd.sig, da.n > 0 and math.floor(da.sig / da.n) or 0, 96)
      end
    end
    devacc = { start = b, b = {} }
  end

  -- offline devices seen in the last 24 h
  local offline = {}
  for mac, ts in pairs(P.seen) do
    if not st[mac] then
      if t - ts > 86400 then P.seen[mac] = nil; P.dev[mac] = nil
      else offline[#offline + 1] = { mac = mac, last = ts, name = names[mac], ip = mac2ip[mac], blocked = blocked[mac] or false, md = mdns_info(mac2ip[mac]) } end
    end
  end

  -- AirPlay / Cast guess: a receiver found over mDNS pulls a steady stream from the Wi-Fi while
  -- another Wi-Fi device sends about the same amount, and that traffic isn't leaving for the
  -- internet. Needs two matching cycles in a row; the label holds for 20 s after the last match.
  live.cast = live.cast or {}
  local bymac = {}
  for _, d in ipairs(devs) do bymac[d.mac] = d end
  for _, r in ipairs(devs) do
    local m = r.ip and mdns.byip[r.ip]
    local c = live.cast[r.mac]
    if m and (m.s.airplay or m.s.cast) and r.down > 1.5e6 then
      local best
      for _, x in ipairs(devs) do
        if x ~= r and x.up > 1e6 and x.up > r.down * 0.6 and x.up < r.down * 1.6 and (live.wanup or 0) < x.up * 0.5
           and (not best or math.abs(x.up - r.down) < math.abs(best.up - r.down)) then best = x end
      end
      if best then
        if c and c.from == best.mac then c.n = c.n + 1; c.t = t
        else c = { from = best.mac, n = 1, t = t, kind = m.s.airplay and "AirPlay" or "Cast" }; live.cast[r.mac] = c end
      end
    end
    if c and t - c.t > 20 then live.cast[r.mac] = nil; c = nil end
    if c and c.n >= 2 and bymac[c.from] then
      r.using.cast = { from = c.from, kind = c.kind }
      bymac[c.from].using.castto = { to = r.mac, kind = c.kind }
    end
  end

  -- global apps
  local apps = {}
  for k, v in pairs(dns.apps) do apps[#apps + 1] = { k, math.floor(v + 0.5) } end
  table.sort(apps, function(a, b2) return a[2] > b2[2] end)
  return devs, offline, apps, retryhist
end

-- busybox here has no du
local function dirkb(p)
  local fs, tot = require "nixio.fs", 0
  local function walk(d)
    local it = fs.dir(d); if not it then return end
    for n in it do local x = fs.lstat(d .. "/" .. n); if x then if x.type == "dir" then walk(d .. "/" .. n) else tot = tot + (x.size or 0) end end end
  end
  walk(p); return math.floor(tot / 1024)
end

-- ad blocker status (adblock.sh writes it) + daily list refresh around 4 AM
local ab, ab_try = { on = false }, 0
local function adblock_tick(t)
  local s, allow = {}, {}
  for k, v in (readf(RUN .. "/adblock.status") or ""):gmatch("(%w+)=([^\n]*)") do s[k] = v end
  for x in (readf(DATA .. "/adblock.allow") or ""):gmatch("[^\n]+") do allow[#allow + 1] = x end
  local top = {}
  for d, n in pairs(DAY.blk or {}) do top[#top + 1] = { d, n } end
  table.sort(top, function(a, b) return a[2] > b[2] end); while #top > 10 do table.remove(top) end
  local upd = tonumber(s.updated or "")
  ab = { on = readf(DATA .. "/adblock.on") ~= nil, count = tonumber(s.count or "") or 0, updated = upd, busy = s.busy == "1",
         msg = (s.msg and s.msg ~= "") and s.msg or nil, allow = allow, today = P.today.blocked or 0, top = top }
  if ab.on and not ab.busy and not ONESHOT and t - ab_try > 1800 and
     (not upd or t - upd > 172800 or (t - upd > 72000 and os.date("%H") == "04")) then
    ab_try = t; os.execute(BASE .. "/adblock.sh update </dev/null >/dev/null 2>&1 &")
  end
end

local function sys_step(st, ctot, cidle, mt, ma)
  local cpu_pct = 0
  if prev.ctot and ctot > prev.ctot then cpu_pct = 100 * (1 - (cidle - prev.cidle) / (ctot - prev.ctot)) end
  minute.cpu = minute.cpu + cpu_pct; minute.mem = minute.mem + (mt > 0 and (mt - ma) / mt * 100 or 0); minute.n = minute.n + 1
  local ncl = 0; for _ in pairs(st) do ncl = ncl + 1 end; minute.clients = math.max(minute.clients, ncl)
  ring(sys.cpuh, r1(cpu_pct), 60); ring(sys.memh, mt > 0 and r1((mt - ma) / mt * 100) or 0, 60)
  if tickn % 30 == 1 then
    sys.flash = df(BASE); sys.ramdisk = df("/tmp")
    sys.self_kb = rss("self"); sys.httpd_kb = rss((readf(RUN .. "/httpd.pid") or ""):match("%d+"))
  end
  if tickn % 150 == 1 then sys.data_kb = dirkb(BASE); sys.tmp_kb = dirkb(RUN) end
  local up_s = tonumber((readf("/proc/uptime") or ""):match("^([%d%.]+)")) or 0
  return cpu_pct, up_s
end

local function tail_step(t, devs)
  if SYNC and tickn % 300 == 2 then
    for _, d in ipairs(devs) do uprow("devices", d.mac, d.name, d.host, d.ip, d.first, math.floor(t)) end
  end
  if SYNC and UPN > 2000 then spill() end
  if SYNC and t - lastsend >= SEND_EVERY then flush(); lastsend = t end
  sync_state = SYNC and { on = true, queued = UPN, last_ok = tonumber(readf(RUN .. "/sent.ok") or ""), err = readf(RUN .. "/sent.err") } or { on = false }
  if not ONESHOT and t - lastsave > 1800 then
    writef(DATA .. "/hist.json", jsonc.stringify(P)); savedays(); lastsave = t
  end
end

-- SSH guard: keeps root SSH on the LAN reachable.
-- Every 60 s: is anything listening on TCP 22? (a /proc read, no processes started)
-- At startup, every 30 min, and whenever port 22 is down: ask the settings service whether
-- SSH is enabled on the LAN. If something turned it off, turn it back on. If the setting is on
-- but nothing has listened on 22 for two checks in a row, start dropbear with the firmware's
-- own arguments. Also logs firmware changes, since new firmware could close the unlock.
local SSHG = { last = -1e9, rdm = -1e9, down = 0 }
local SSHKEY, SSHBAK = "/tmp/app/ssh.rsa", DATA .. "/ssh.rsa.bak"
local SSHOBJ = "InternetGatewayDevice.X_5067F0_RemoteMGMT.SSH"
local function ssh_listening()
  for _, f in ipairs({ "/proc/net/tcp", "/proc/net/tcp6" }) do
    for line in (readf(f) or ""):gmatch("[^\n]+") do
      if line:match("^%s*%d+: %x+:0016 %x+:%x+ 0A ") then return true end
    end
  end
  return false
end
local function ccc(body, bg)
  local f = RUN .. "/guard.ccc"
  writef(f, "RDMNAME config;\nREQUEST;\n" .. body .. "\nSEND;\n")
  if bg then os.execute("(ccctest -f " .. f .. "; rm -f " .. f .. ") </dev/null >/dev/null 2>&1 &"); return {} end
  local p = io.popen("ccctest -f " .. f .. " 2>&1"); local out = p and p:read("*a") or ""; if p then p:close() end; os.remove(f)
  local r = {}
  for blk in (out .. "\n\n"):gmatch("(.-)\n%s*\n") do
    local k, v = blk:match("GET (%S+): success"), blk:match("\n%s*Value=([^\n]*)")
    if k and v then r[k] = v end
  end
  return r
end
local function ssh_guard(t)
  if t - SSHG.last < 60 then return end
  SSHG.last = t
  local up = ssh_listening()
  SSHG.down = up and 0 or SSHG.down + 1
  local g = sys.ssh or {}
  g.listening, g.checked = up, math.floor(t)
  sys.ssh = g
  if up and t - SSHG.rdm < 1800 then return end
  SSHG.rdm = t
  local r = ccc("SEL InternetGatewayDevice.DeviceInfo;\nGET SoftwareVersion;\nSEL " .. SSHOBJ .. ";\nGET Type;\nGET Interface;\nGET Port;")
  if not r.Interface then return end  -- settings service didn't answer; try again next time
  g.iface, g.type, g.port = r.Interface, r.Type, tonumber((r.Port or ""):match("%((%d+)%)") or r.Port)
  local changed = false
  -- firmware: version string plus kernel build, so a same-name rebuild is caught too
  local fw = (r.SoftwareVersion or "?") .. " / " .. ((readf("/proc/version") or ""):match("#%d+ (.-)%s*$") or "?")
  g.sw = r.SoftwareVersion
  if P.fw and P.fw ~= fw then
    event("router", "fw", "Router firmware changed: " .. P.fw .. " -> " .. fw .. ". Check SSH and the unlock still work."); changed = true
  end
  if P.fw ~= fw then P.fw = fw; changed = true end
  if r.Interface ~= "LAN" or (r.Type and r.Type ~= "all") then
    ccc("SEL " .. SSHOBJ .. ";\nSET Interface string LAN;\nSET Type string all;\nSAVE;", true)
    event("router", "ssh", "SSH was switched off (setting was \"" .. r.Interface .. "\"). lookout switched it back on for the LAN.")
    changed = true
  elseif SSHG.down >= 2 then
    -- setting is on but dropbear is gone: start it like the firmware does
    local fs = require "nixio.fs"
    if not fs.stat(SSHKEY) and fs.stat(SSHBAK) then os.execute("cp -p " .. SSHBAK .. " " .. SSHKEY .. "; chmod 600 " .. SSHKEY) end
    os.execute("/usr/sbin/dropbear -r /var/app/ssh.rsa" .. (fs.stat(SSHKEY) and "" or " -R") .. " -p 22 -P /var/run/dropbear.pid </dev/null >/dev/null 2>&1")
    event("router", "ssh", "SSH server was not running. lookout restarted it.")
    SSHG.down, SSHG.rdm, changed = 0, -1e9, true
  end
  -- spare copy of the SSH host key, so a deleted key file doesn't change the fingerprint
  local key = readf(SSHKEY)
  if key and #key > 100 and readf(SSHBAK) ~= key then writef(SSHBAK, key); os.execute("chmod 600 " .. SSHBAK) end
  g.ok = r.Interface == "LAN" and (up or SSHG.down == 0)
  if changed then writef(DATA .. "/hist.json", jsonc.stringify(P)) end
end

local function step()
  local t = now()
  local dt = t - prev.t
  local live_ = ONESHOT or viewing()
  tickn = tickn + 1
  today_roll()

  if tickn % 30 == 1 then ip2name, v6map = hosts() end
  -- after a reboot or Wi-Fi restart one radio can come up later than the collector; re-check every 3 cycles until both are there
  if tickn % 30 == 1 or #rad == 0 or (#rad < 2 and tickn % 3 == 0) then rad = radios(); isp_peer = isp_peer or (sh("ifconfig " .. WAN)):match("P%-t%-P:(%S+)") end
  mac2ip, ip2mac = arp(); ip2mac_g = ip2mac
  local v6dev = {}
  for v6, n in pairs(v6map) do for ip, n4 in pairs(ip2name) do if n4 == n then v6dev[full6(v6)] = ip end end end

  local nd = netdev()
  local st = stations(rad)
  local ctot, cidle = cpu()
  local mt, ma = meminfo()

  -- WAN + Wi-Fi totals
  local wan = nd[WAN] or { rx = 0, tx = 0 }
  local wl = (nd.wlan0 and nd.wlan0.tx or 0) + (nd.wlan1 and nd.wlan1.tx or 0)
  local drx, dtx, dwl = 0, 0, 0
  if prev.wan and dt > 0 then
    drx = math.max(0, wan.rx - prev.wan.rx); dtx = math.max(0, wan.tx - prev.wan.tx); dwl = math.max(0, wl - (prev.wl or wl))
    P.today.rx = P.today.rx + drx; P.today.tx = P.today.tx + dtx
  end
  insx.tick(t, nd)
  local down_bps = dt > 0 and drx * 8 / dt or 0
  local up_bps = dt > 0 and dtx * 8 / dt or 0
  ring(live.spark, r1(down_bps / 1e6), 60)

  for _, s in ipairs(SPECS) do
    local a = acc[s.k]
    local b = math.floor(t / s.sec) * s.sec
    if b ~= a.start then bucket_push(s, a); acc[s.k] = { start = b, rx = 0, tx = 0, w = 0, c = 0, cn = 0 }; a = acc[s.k] end
    a.rx = a.rx + drx; a.tx = a.tx + dtx; a.w = a.w + dwl; a.c = a.c + ct.count; a.cn = a.cn + 1
  end

  -- conntrack + DNS
  dnsread()
  if t - lastct >= (live_ and 10 or 30) then
    lastct = t
    -- phones, Macs and TVs use several rotating IPv6 addresses that aren't in /etc/hosts;
    -- the neighbour table maps each one to a MAC, and the MAC to the device's IPv4 address
    for line in sh("ip -6 neigh show dev br0"):gmatch("[^\n]+") do
      local a, m = line:match("^(%S+) .-lladdr (%x%x:%x%x:%x%x:%x%x:%x%x:%x%x)")
      if a and mac2ip[m:lower()] then v6dev[full6(a)] = mac2ip[m:lower()] end
    end
    ctscan(v6dev)
    insx.screen(t); insx.geostep(t)
  end
  pcall(insx.probe, t)   -- every tick; paces itself (one server per 5 s, only while the map is open)
  if tickn % 300 == 0 then dnsdecay() end
  if tickn % 3 == 1 then adblock_tick(t) end
  -- every 2 min (30 s while watched); every 15 s while the internet looks down, to time the outage
  if t - lastping >= insx.pingevery(live_) then lastping = t
    lat.cf = ping("1.1.1.1"); lat.g = ping("8.8.8.8"); if isp_peer then lat.isp = ping(isp_peer) end
    insx.ping(t, lat.cf, lat.g, lat.isp)
  end

  live.wanup = up_bps
  local devs, offline, apps, retryhist = devices_step(t, dt, st)
  local cpu_pct, up_s = sys_step(st, ctot, cidle, mt, ma)


  -- nobody looking: skip building state.json (shell-outs + a big JSON encode)
  if live_ then
  local state = {
    v = 1, ts = math.floor(t),
    router = { model = "AOT5222ZY", fw = sys.ssh and sys.ssh.sw or "OpenWrt 22.03", ssh = sys.ssh, soc = "Realtek RTL9607F", uptime = math.floor(up_s),
               cpu = r1(cpu_pct), mem_total = mt, mem_avail = ma, load = (readf("/proc/loadavg") or ""):match("^(%S+)"),
               conntrack = ct.count, conntrack_max = ct.max, lan_ip = "192.168.1.1",
               cpu_hist = sys.cpuh, mem_hist = sys.memh, flash = sys.flash, ramdisk = sys.ramdisk,
               nd = { collector_kb = sys.self_kb, httpd_kb = sys.httpd_kb, data_kb = sys.data_kb, tmp_kb = sys.tmp_kb } },
    wan = { ifname = WAN, ip = (sh("ifconfig " .. WAN)):match("inet addr:(%S+)"), peer = isp_peer,
            down = math.floor(down_bps), up = math.floor(up_bps), today_rx = P.today.rx, today_tx = P.today.tx,
            spark = live.spark, lat = lat },
    radios = rad,
    hist = { h1 = P.h1, d1 = P.d1, w1 = P.w1, m1 = P.m1, tot = hist_totals(t) },
    devices = devs, offline = offline,
    retry = { ["5"] = retryhist[5], ["2.4"] = retryhist[2.4] },
    dns = { today = P.today.dns, cached = P.today.cached, fwd = P.today.fwd, fail = P.today.fail, apps = apps,
            logging = io.open(DNSLOG, "r") ~= nil },
    feed = ct.feed,
    sync = sync_state,
    adblock = ab,
    days = (function() local l = {}; for f in sh("ls " .. DAYS):gmatch("([%d%-]+)%.json") do l[#l + 1] = f end; if not l[1] or l[#l] ~= DAY.day then l[#l + 1] = DAY.day end; return l end)(),
    events = P.events,
  }
  if ONESHOT then
    if prev.st then io.write(jsonc.stringify(state)); if SYNC then tail_step(t, devs) end; return true end
  else
    writef(RUN .. "/state.json", jsonc.stringify(state))
  end
  end
  prev = { t = t, wan = { rx = wan.rx, tx = wan.tx }, wl = wl, st = st, ctot = ctot, cidle = cidle }

  tail_step(t, devs)
  insx.save(t, live_)
end

-- reload names/blocks when the API touches them
local function reload()
  if readf(RUN .. "/reload") then
    os.remove(RUN .. "/reload")
    names = loadjson(DATA .. "/names.json", {}); blocked = loadjson(DATA .. "/blocked.json", {})
  end
end

if ONESHOT then
  step(); sleep(TICK); step()
  if SYNC then flush() end
  return
end

local PIDF = RUN .. "/collector.pid"
local op = readf(PIDF)
if op and nixio.kill(tonumber(op) or 0, 0) then return end
writef(PIDF, tostring(nixio.getpid()))
-- names learned before a restart (kept in RAM only), so long-running streams keep their app
do local o = loadjson(RUN .. "/ipdom.json", nil); if type(o) == "table" then dns.old = o end; os.remove(RUN .. "/ipdom.json") end
dnsseed()
do local ok, err = pcall(reboot_events); if not ok then io.stderr:write("netdash: reboot log: " .. tostring(err) .. "\n") end end
do local ok, err = pcall(insx.geoinit); if not ok then io.stderr:write("netdash: geo: " .. tostring(err) .. "\n") end end
do local ok, err = pcall(insx.hintsinit); if ok then ok, err = pcall(insx.prload) end; if not ok then io.stderr:write("netdash: geohints: " .. tostring(err) .. "\n") end end
do local ok, err = pcall(insx.boot); if not ok then io.stderr:write("netdash: insights boot: " .. tostring(err) .. "\n") end end

while true do
  local ok, err = pcall(step)
  if not ok then io.stderr:write("netdash: " .. tostring(err) .. "\n") end
  ok, err = pcall(ssh_guard, now())
  if not ok then io.stderr:write("netdash: ssh guard: " .. tostring(err) .. "\n") end
  reload()
  -- clean stop (stop.sh touches this): save history and queued rows, then exit
  if readf(RUN .. "/stop") then
    os.remove(RUN .. "/stop"); writef(DATA .. "/hist.json", jsonc.stringify(P)); savedays(); insx.save(now(), false, true)
    if not ONESHOT then local m = {}; for k, v in pairs(dns.old) do m[k] = v end; for k, v in pairs(dns.ip2dom) do m[k] = v end; writef(RUN .. "/ipdom.json", jsonc.stringify(m)) end
    if not ONESHOT and insq.floor then pcall(insx.prsave, DATA .. "/geoprobe.txt") end
    if SYNC and UPN > 0 then flush() end
    os.remove(PIDF); break
  end
  if viewing() then sleep(TICK)
  else for _ = 1, IDLE do sleep(1); if viewing() then break end end end  -- wake within 1 s when someone opens it
end
