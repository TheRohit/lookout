#!/usr/bin/lua
-- lookout: the live join/leave feed of the stock OpenWrt access points. Long-lived: the collector
-- (lib/lookout/aplive.lua) starts it in the background, rewrites its job when the list changes and
-- starts it again when its heartbeat stops.
--   lua ap-listen.lua <job.json>
-- job = { v = 1, run, pass_dir?, parent?, session_timeout?,
--         aps = { { id, addr, port?, mac, dev?, user?, ifaces = { ifname }, transport? } },  at most MAX_APS; ifaces:
--                                                       the AP interfaces its last poll found ("Master");
--                                                       transport "ssh": its events session (below)
--         neigh = { [addr] = mac },                     this router's leases and neighbours
--         renew_s?, retry_s?, beat_s?, missing_s?, quiet_s?, quick_s?, arp_file?, clock_file?, dbclient?, alive_s? }   tests only
-- For each access point: one sign-in (the read-only one ap-poll.lua uses, its own session), then one
-- `GET /ubus/subscribe/hostapd.<ifname>` per interface (at most MAX_STREAMS), held open. What the
-- streams say goes through apevents.lua: probes and unknown types are dropped as they are read
-- (never kept, never written); joins and leaves go, at most EVENTS_S an access point a second, into
-- <run>/ap/<id>.live (the spool: the last apevents.SPOOL events with a sequence number, the state of
-- each stream; tmp + rename, owner-only, rewritten at most twice a second and every BEAT_S as a
-- heartbeat). <run>/ap/listen.pid = { pid, boot, up } is the listener's own heartbeat.
--
-- Staying connected:
--   * every RENEW_S a short signed request (system info) per access point: it keeps the session
--     alive (rpcd touches it on every check; the sign-in asks aps.TIMEOUT, 900 s), and the access
--     point's uptime going back means it restarted: its streams are dead, they are opened again.
--     -32002 (the session is gone): one new sign-in. No answer: the streams are closed and the
--     access point is tried again after a back-off (BACKOFF, then the last).
--   * a stream refused with "Permission denied" (uhttpd answers 200 with {"code":-13}, or 401/403):
--     one new sign-in and one more try; refused again with that fresh session = the ACL has no
--     ":subscribe" (an access point set up before this feed) -> needs_permission, asked again every
--     RETRY_S or when the job changes (the owner ran the setup command again and pressed Check).
--   * a stream that was open QUIET_S or longer and then ends is a normal end: uhttpd closes a stream
--     nothing was sent on for its network timeout (uhttpd -T, 30 s by default; on a quiet band at
--     night that is most of the time), with or without the last empty chunk. It is opened again at
--     once and stays "on" meanwhile; its back-off starts again. At most one such reopen a stream
--     every QUICK_S; a reopen that is refused or not answered falls back to the back-off below.
--   * a stream that ends sooner (Wi-Fi turned off: hostapd's object goes and uhttpd closes the
--     stream) or breaks: opened again after a back-off; {"code":4} (no such interface: for a moment after a
--     Wi-Fi reload, for good while its radio is off): missing, tried again after a growing wait
--     (MISSING: 5, 15, 60, 300 s) or when the job lists other interfaces. A missing stream counts
--     as fine for the access point's state only once it reached the longest wait (radio off); until
--     then the access point is connecting, not on.
-- Over SSH (transport "ssh", aplink.lua): one long `events` session per access point, with the
-- pinned key only (one not paired yet is left off until a poll pairs it) and its own HOME
-- (<run>/ap/<id>.listen). The box sends `I <ifname>` for each interface it follows, `E <ifname>
-- <json>` per notification and `T <uptime>` every 30 s; no T for ALIVE_S closes the session. The
-- box ends the session itself when hostapd's objects change (a Wi-Fi reload); a session that ends
-- is opened again after the back-off (from the start again once it lived LIVED s), and at once
-- when the job lists other interfaces. Interfaces the job lists that the box does not follow are
-- missing (as a radio that is off). Lines are capped (apevents' event size) and so is the bytes
-- read a second (BYTES_S per interface).
-- Before every connection that carries the password or the session, the access point's address must
-- still map to its MAC (aps.addr_ok, as ap-poll.lua). The password is read only when a sign-in is
-- needed, with ap-poll.lua's checks. Caps: line, event and head sizes (apevents), BYTES_S read per
-- stream a second (past it the socket is not read until the next second), EVENTS_S kept events an
-- access point a second (the rest are counted in `dropped`), sign-in answers 64 KB. The clock is
-- /proc/uptime. It stops when the job file goes or lists no access point, when its parent process
-- is gone, or when listen.pid names another listener; it then marks each spool off.
do
  local here = (arg and arg[0] or ""):match("^(.*)/[^/]*$") or "."
  package.path = here .. "/lib/?.lua;" .. package.path
end
local nixio = require "nixio"
local fs = require "nixio.fs"
local jsonc = require "luci.jsonc"
local A = require "lookout.aps"
local EV = require "lookout.apevents"
local L = require "lookout.aplink"
local mac_ok = require("lookout.probes.putil").mac

local MAX_APS, MAX_STREAMS = 8, 8
local CONNECT, REQ_S = 3, 6               -- seconds to connect; for a whole sign-in or renewal, or a stream's answer head
local RENEW_S, RETRY_S, BEAT_S = 60, 1800, 10
local BACKOFF = { 2, 5, 10, 30, 60, 120, 300 }
local MISSING = { 5, 15, 60, 300 }        -- waits after "no such interface", one more each time in a row
local EVENTS_S, BYTES_S = 10, 32 * 1024   -- (a real stream is about 1 KB a second, probes included)
local MAX_POST = 65536
local LIVED = 60                          -- a stream open this long starts its back-off again
local QUIET_S, QUICK_S = 20, 10           -- open this long, then ended: uhttpd's idle close, reopened at once (at most every QUICK_S)
local ALIVE_S = 75                        -- an SSH events session with no heartbeat this long is closed
local MAX_SSH_LINE = 65536
local IN, OUT = nixio.poll_flags("in", "hup", "err"), nixio.poll_flags("out", "hup", "err")
pcall(nixio.signal, nixio.const.SIGPIPE, "ign")

local function readf(p, max)
  local f = io.open(p, "rb"); if not f then return nil end
  local d = f:read(max or "*a"); f:close(); return d
end
local clock_file, last_up = "/proc/uptime", nil
local function uptime()
  local u = tonumber((readf(clock_file, 64) or ""):match("^([%d%.]+)"))
  if u and (not last_up or u >= last_up) then last_up = u end
  return last_up
end
local function writef(p, d)
  local t = p .. ".tmp"
  os.remove(t)
  local f = io.open(t, "wb")
  if not f then return false end
  if not fs.chmod(t, "rw-------") then f:close(); os.remove(t); return false end
  f:write(d); f:close()
  return os.rename(t, p)
end
local function backoff(n) return BACKOFF[math.max(1, math.min(n, #BACKOFF))] end

local jobf = arg[1] or ""
local function loadjob()
  local j = jsonc.parse(readf(jobf, 262144) or "")
  if type(j) ~= "table" or j.v ~= 1 or not A.dir_ok(j.run) or type(j.aps) ~= "table" then return nil end
  if j.pass_dir ~= nil and not A.dir_ok(j.pass_dir) then return nil end
  if j.arp_file ~= nil and not A.dir_ok(j.arp_file) then return nil end
  if j.clock_file ~= nil and not A.dir_ok(j.clock_file) then return nil end
  if j.dbclient ~= nil and not A.dir_ok(j.dbclient) then return nil end
  return j
end
local job = loadjob()
if not job then io.stderr:write("ap-listen: no job\n"); os.exit(1) end
if job.clock_file then clock_file = job.clock_file end
if not uptime() then io.stderr:write("ap-listen: no /proc/uptime\n"); os.exit(1) end
local function pos(v, d) v = tonumber(v); return v and v > 0 and v or d end
RENEW_S, RETRY_S, BEAT_S = pos(job.renew_s, RENEW_S), pos(job.retry_s, RETRY_S), pos(job.beat_s, BEAT_S)
ALIVE_S = pos(job.alive_s, ALIVE_S)
local dbclient = job.dbclient or L.DBCLIENT
QUIET_S, QUICK_S = pos(job.quiet_s, QUIET_S), pos(job.quick_s, QUICK_S)
if type(job.missing_s) == "table" and #job.missing_s > 0 then
  local l = {}
  for i, v in ipairs(job.missing_s) do l[i] = pos(v, MISSING[math.min(i, #MISSING)]) end
  MISSING = l
end
-- (a stream missing this many times in a row: its radio is off, not a reload)
local function gone(s) return s.state == "missing" and (s.misses or 0) >= #MISSING end
local outdir = job.run:gsub("/+$", "") .. "/ap"
fs.mkdirr(outdir)
local pidf = outdir .. "/listen.pid"
local me, boot = nixio.getpid(), math.floor(uptime() * 1000)

local pass_dir, arp_file, neigh, timeout
local function setjob(j)
  pass_dir = j.pass_dir or "/etc/lookout"
  arp_file = j.arp_file or "/proc/net/arp"
  neigh = type(j.neigh) == "table" and j.neigh or {}
  timeout = tonumber(j.session_timeout)
  if timeout then timeout = math.max(1, math.min(math.floor(timeout), 86400)) end
end
setjob(job)
local function arp() return A.parse_arp(readf(arp_file, 1048576)) end

-- ap-poll.lua's password checks: a regular file (not a link) that root owns and only root can read;
-- the file opened is the one checked
local function password(id, ext, pat)
  local p = pass_dir .. "/ap-" .. id .. (ext or ".pass")
  local st = fs.lstat(p)
  if type(st) ~= "table" or st.type ~= "reg" or st.uid ~= 0 or (st.modedec ~= 600 and st.modedec ~= 400) then return nil end
  local f = nixio.open(p, "r")
  if not f then return nil end
  local st2 = f:stat()
  local d = st2 and st2.type == "reg" and st2.ino == st.ino and st2.dev == st.dev and f:read(4096) or nil
  f:close()
  return type(d) == "string" and d:match(pat or "^([%w%p]+)%s*$") or nil
end
local function ip_ok(ip)
  local o = { (ip or ""):match("^(%d%d?%d?)%.(%d%d?%d?)%.(%d%d?%d?)%.(%d%d?%d?)$") }
  if #o ~= 4 then return false end
  for _, v in ipairs(o) do if tonumber(v) > 255 or (#v > 1 and v:sub(1, 1) == "0") then return false end end
  return true
end

------------------------------------------------------------------ access points and their streams
local aps, order = {}, {}
local function key(x) return table.concat({ x.addr, x.port, x.mac, x.dev or "", x.user or "", x.transport or "" }, "|") end

local function close(c) if c and c.sock then c.sock:close(); c.sock = nil end end
local function stop_stream(s) close(s.conn); s.conn = nil end
-- an SSH events session: its pipes closed, dbclient stopped
local function ssh_stop(ap)
  local c = ap.sshc
  if not c then return end
  if c.r then c.r:close() end
  if c.er then c.er:close() end
  if c.pid then nixio.kill(c.pid, nixio.const.SIGKILL); nixio.waitpid(c.pid) end
  ap.sshc = nil
end
local function stop_all(ap) for _, s in pairs(ap.streams) do stop_stream(s) end; close(ap.post); ap.post = nil; ssh_stop(ap) end

local function spool(ap, t)
  local ifs = {}
  for ifn, s in pairs(ap.streams) do ifs[ifn] = s.state end
  writef(outdir .. "/" .. ap.id .. ".live", EV.encode({ v = 1, id = ap.id, boot = boot, pid = me, up = t, t = os.time(), state = ap.state,
    why = ap.why, ifaces = ifs, seq = ap.seq, dropped = ap.lim.dropped, events = ap.events }))
  ap.dirty, ap.written = false, t
end

-- the access point's state, from its streams: on when every interface is open (or missing at the
-- longest wait: its radio is off), needs_permission when the ACL refuses, else connecting
local function summarize(ap)
  local any, all = false, true
  for _, s in pairs(ap.streams) do
    if s.state == "on" then any = true elseif not gone(s) then all = false end
  end
  local was = ap.state
  if ap.denied then ap.state = "needs_permission"
  elseif any and all then ap.state, ap.why = "on", nil
  elseif not next(ap.streams) then ap.state = "off"; ap.why = ap.why or "no interface to listen on"
  else ap.state = ap.state == "off" and "off" or "connecting" end
  if ap.state ~= was then ap.dirty = true end
end

local function add_ap(x, t)
  local ap = { id = x.id, addr = x.addr, port = x.port, mac = x.mac, dev = x.dev, user = x.user, key = key(x), streams = {}, ssh = x.transport == "ssh" or nil,
               state = "connecting", seq = 0, events = {}, lim = EV.limiter(EVENTS_S, 1), fails = 0, next = t, dirty = true, written = 0 }
  return ap
end

local function set_ifaces(ap, list, t)
  local want = {}
  for _, ifn in ipairs(list) do
    if EV.ifname_ok(ifn) and not want[ifn] then
      want[ifn] = true
      if not ap.streams[ifn] then ap.streams[ifn] = { ifn = ifn, state = "connecting", fails = 0, next = t } end
      local n = 0; for _ in pairs(ap.streams) do n = n + 1 end
      if n >= MAX_STREAMS then break end
    end
  end
  for ifn, s in pairs(ap.streams) do if not want[ifn] then stop_stream(s); ap.streams[ifn] = nil end end
  -- (another interface list: one that was missing may be back)
  for _, s in pairs(ap.streams) do if s.state == "missing" then s.next = t end end
  -- (over SSH the box picks its interfaces when the session opens: another list, another session)
  local sig = {}
  for ifn in pairs(ap.streams) do sig[#sig + 1] = ifn end
  table.sort(sig); sig = table.concat(sig, " ")
  if ap.ssh and ap.ifsig ~= nil and ap.ifsig ~= sig then ssh_stop(ap); ap.next = t end
  ap.ifsig = sig
end

local function apply(j, t)
  setjob(j)
  local keep = {}
  order = {}
  for _, x in ipairs(j.aps) do
    if #order >= MAX_APS then break end
    local port = tonumber(type(x) == "table" and (x.port or (x.transport == "ssh" and 22 or 80)))
    if type(x) == "table" and A.id_ok(x.id) and not keep[x.id] and ip_ok(x.addr) and port and port >= 1 and port <= 65535 and port == math.floor(port)
       and mac_ok(x.mac) and (x.dev == nil or A.ifname_ok(x.dev)) then
      x.port = port
      local ap = aps[x.id]
      if ap and ap.key ~= key(x) then stop_all(ap); ap = nil end
      if not ap then ap = add_ap(x, t); aps[x.id] = ap end
      -- (the owner pressed Check: they may have run the setup command again; ask at once)
      if x.chk ~= ap.chk then
        ap.chk = x.chk
        if ap.ssh and not ap.sshc then ap.next = t end
        if ap.denied then ap.denied, ap.relog, ap.next = nil, nil, t; for _, s in pairs(ap.streams) do s.next = t; s.fails = 0 end end
      end
      set_ifaces(ap, type(x.ifaces) == "table" and x.ifaces or {}, t)
      keep[x.id] = true
      order[#order + 1] = ap
    end
  end
  for id, ap in pairs(aps) do
    if not keep[id] then stop_all(ap); aps[id] = nil; os.remove(outdir .. "/" .. id .. ".live") end
  end
end

------------------------------------------------------------------ connections
-- a non-blocking connection: c = { sock, phase, out, sent, ends, signed, checked }
local function open(ap, out, t)
  local s = nixio.socket("inet", "stream")
  if not s then return nil end
  s:setblocking(false)
  local c = { sock = s, out = out, sent = 0, ends = t + REQ_S, cdl = t + CONNECT, signed = true, checked = false, buf = {}, got = 0 }
  local ok, code = s:connect(ap.addr, ap.port)
  if ok then c.phase = "send"
  elseif code == nixio.const.EINPROGRESS then c.phase = "connect"
  else s:close(); return nil end
  return c
end

local function ap_fail(ap, t, why, state)
  stop_all(ap)
  ap.fails = ap.fails + 1
  ap.next = t + backoff(ap.fails)
  ap.why = why
  ap.state = state or "connecting"
  for _, s in pairs(ap.streams) do s.reopen = nil; if s.state ~= "missing" then s.state = "connecting" end end
  ap.dirty = true
end

-- the address still belongs to the access point (before anything signed is sent on a connection)
local function addr_check(ap, c, t)
  if c.checked then return true end
  local ok, why = A.addr_ok(ap.mac, ap.addr, neigh, arp(), ap.dev)
  if not ok then ap_fail(ap, t, why, "off"); return false end
  c.checked = true
  return true
end

local function login_body(ap)
  local pw = password(ap.id)
  if not pw then return nil end
  return string.format('{"jsonrpc":"2.0","id":1,"method":"call","params":[%s,"session","login",{"username":%s,"password":%s,"timeout":%d}]}',
    A.jstr(A.NULL), A.jstr(ap.user or A.USER), A.jstr(pw), timeout or A.TIMEOUT)
end
local function renew_body(ap)
  return string.format('{"jsonrpc":"2.0","id":1,"method":"call","params":[%s,"system","info",{}]}', A.jstr(ap.sid))
end

-- a sign-in or renewal answered (resp = aps.http_response, or { err })
local function post_done(ap, resp, t)
  local kind = ap.post.kind
  close(ap.post); ap.post = nil
  local st, why = A.transport(resp)
  if st then
    -- no answer: whatever streams it has are not trusted (it may be restarting)
    return ap_fail(ap, t, why)
  end
  local v = A.decode(resp.body)
  local r = type(v) == "table" and v.jsonrpc == "2.0" and v.id == 1 and v.result
  if kind == "login" then
    if type(r) == "table" and r[1] == 6 then return ap_fail(ap, t, "password not accepted", "off") end
    local sid = type(r) == "table" and r[1] == 0 and type(r[2]) == "table" and r[2].ubus_rpc_session
    if type(sid) ~= "string" or #sid ~= 32 or not sid:match("^%x+$") then return ap_fail(ap, t, "sign-in answer not understood") end
    ap.sid, ap.signed_at, ap.next_renew = sid, t, t + RENEW_S
    if ap.relog == "pending" then ap.relog = sid end   -- (the fresh session a refused stream asked for)
    for _, s in pairs(ap.streams) do if s.state ~= "missing" and not s.conn then s.next = math.min(s.next or t, t) end end
    return
  end
  -- renewal
  if type(v) == "table" and type(v.error) == "table" and v.error.code == -32002 or (type(r) == "table" and r[1] == 6) then
    ap.sid = nil                                   -- (the session is gone: sign in again; streams already open stay)
    return
  end
  if type(r) ~= "table" or r[1] ~= 0 then return ap_fail(ap, t, "answer not understood") end
  local u = type(r[2]) == "table" and tonumber(r[2].uptime)
  if u and ap.ap_up and u < ap.ap_up + (t - ap.ap_up_at) - 30 then
    -- it restarted: every stream it had is gone (its end forgot them), and so is the session
    for _, s in pairs(ap.streams) do stop_stream(s); s.reopen = nil; if s.state ~= "missing" then s.state, s.next = "connecting", t end end
    ap.dirty = true
  end
  if u then ap.ap_up, ap.ap_up_at = u, t end
  ap.fails, ap.next_renew = 0, t + RENEW_S
end

-- a stream's head is in: what it means
local function stream_answer(ap, s, t)
  local a, why = EV.answer(s.p)
  if not a then return end
  if a == "stream" then
    if s.state ~= "on" then s.state = "on"; ap.dirty = true end
    s.opened, s.reopen = t, nil
    ap.relog, ap.fails, s.misses = nil, 0, 0
    return
  end
  stop_stream(s)
  -- (a planned reopen refused: no longer on; what the answer means decides the rest)
  if s.reopen then s.reopen = nil; if s.state == "on" then s.state = "connecting" end end
  if a == "denied" then
    if s.sid ~= ap.sid then
      s.next = t                                   -- (asked with a session replaced since: again, with the new one)
    elseif ap.relog ~= ap.sid then
      -- a session that is gone looks the same: sign in once more, then try again
      ap.relog, ap.sid = "pending", nil
      s.next = t
    else
      ap.denied, ap.next = true, t + RETRY_S
      for _, x in pairs(ap.streams) do stop_stream(x); x.next = t + RETRY_S; if x.state ~= "missing" then x.state = "needs_permission" end end
      ap.why = "no permission to follow joins and leaves"
    end
  elseif a == "missing" then
    -- (right after a Wi-Fi reload the object is back within seconds; a radio that is off is not)
    s.misses = (s.misses or 0) + 1
    s.state, s.next = "missing", t + MISSING[math.min(s.misses, #MISSING)]
  else
    s.fails = s.fails + 1
    s.state, s.next = "connecting", t + backoff(s.fails)
    ap.why = why
  end
  ap.dirty = true
end

local function stream_ended(ap, s, t, why)
  stop_stream(s)
  -- uhttpd's idle close (see the top): open it again now, still on, no back-off
  if s.state == "on" and not s.reopen and s.opened and t - s.opened >= QUIET_S and t - (s.quick or -QUICK_S) >= QUICK_S then
    s.reopen, s.quick, s.fails, s.next = true, t, 0, t
    return
  end
  s.reopen = nil
  if s.state == "on" and s.opened and t - s.opened >= LIVED then s.fails = 0 end
  s.fails = s.fails + 1
  s.state, s.next = "connecting", t + backoff(s.fails)
  if why then ap.why = why end
  ap.dirty = true
end

local function on_events(ap, s, evs, t)
  for _, e in ipairs(evs) do
    local m = EV.map(e.type, e.data, s.ifn)
    if m and ap.lim:take(t) then
      ap.seq = ap.seq + 1
      ap.events[#ap.events + 1] = { s = ap.seq, u = math.floor(t * 10 + 0.5) / 10, t = os.time(), k = m.k, m = m.m, i = s.ifn, r = m.r, e = m.e }
      if #ap.events > EV.SPOOL then table.remove(ap.events, 1) end
      ap.dirty = true
    end
  end
end

------------------------------------------------------------------ SSH events sessions
local function ssh_start(ap, t)
  local pin = password(ap.id, ".hostkey", "^([%w%-]+ [%w%+/=]+)\n$")
  if not L.key_ok(pin) then return ap_fail(ap, t, "not paired yet", "off") end
  if not fs.access(dbclient, "x") then return ap_fail(ap, t, "this router has no SSH client (dbclient)", "off") end
  local ok, why = A.addr_ok(ap.mac, ap.addr, neigh, arp(), ap.dev)
  if not ok then return ap_fail(ap, t, why, "off") end
  local home = outdir .. "/" .. ap.id .. ".listen"
  fs.mkdirr(home .. "/.ssh")
  fs.chmod(home, "rwx------"); fs.chmod(home .. "/.ssh", "rwx------")
  if not writef(home .. "/.ssh/known_hosts", ap.addr .. " " .. pin .. "\n") then return ap_fail(ap, t, "could not write known_hosts") end
  local r, w = nixio.pipe()
  local er, ew = nixio.pipe()
  if not r or not er then return ap_fail(ap, t, "no pipe") end
  local args = L.args({ key = pass_dir .. "/" .. L.KEY, port = ap.port, addr = ap.addr, mode = "events" })
  local pid = nixio.fork()
  if pid == 0 then
    -- (nothing here is close-on-exec: the other boxes' sockets and pipes are closed first, or this
    -- long session would hold them open after this listener closed its own copies)
    for _, o in pairs(aps) do
      if o.post and o.post.sock then o.post.sock:close() end
      for _, x in pairs(o.streams or {}) do if x.conn and x.conn.sock then x.conn.sock:close() end end
      if o.sshc then if o.sshc.r then o.sshc.r:close() end; if o.sshc.er then o.sshc.er:close() end end
    end
    r:close(); er:close()
    nixio.dup(w, nixio.stdout); nixio.dup(ew, nixio.stderr)
    local null = nixio.open("/dev/null", "r")
    if null then nixio.dup(null, nixio.stdin) end
    nixio.setenv("HOME", home)
    nixio.exec(dbclient, unpack(args))
    os.exit(127)
  end
  w:close(); ew:close()
  if not pid then r:close(); er:close(); return ap_fail(ap, t, "could not start the SSH client") end
  r:setblocking(false); er:setblocking(false)
  ap.sshc = { pid = pid, r = r, er = er, buf = "", err = "", started = t, beat = t, wt = math.floor(t), wb = 0 }
  for _, s in pairs(ap.streams) do if s.state ~= "missing" or not gone(s) then s.state = "connecting" end end
  ap.dirty = true
end

-- the session ended (dbclient exited, or it was closed here): what its errors say, then a back-off
local function ssh_ended(ap, t, why)
  local c = ap.sshc
  local err = c and c.err or ""
  local lived = c and t - c.started or 0
  ssh_stop(ap)
  local st = L.classify(1, err, { v = L.V, done = true })
  if st == "wrong_key" then return ap_fail(ap, t, "the box answered with another key", "off") end
  if st == "auth" then return ap_fail(ap, t, "the box did not accept this router's key", "off") end
  if lived >= LIVED then ap.fails = 0 end
  ap_fail(ap, t, why)
end

local function ssh_line(ap, line, t)
  local c = ap.sshc
  local e = L.event(line)
  if not e then return end
  if e.k == "T" then
    c.beat = t
    if not c.ready then
      -- (the box has named every interface it follows: the others are not there)
      c.ready = true
      for _, s in pairs(ap.streams) do
        if s.state ~= "on" then s.state, s.misses = "missing", #MISSING end
      end
      ap.dirty = true
    end
    if c.up and e.up < c.up then ap.dirty = true end
    c.up = e.up
  elseif e.k == "I" then
    local s = ap.streams[e.ifn]
    if s and s.state ~= "on" then s.state, s.opened, s.misses = "on", t, 0; ap.dirty = true end
  elseif e.k == "E" then
    local s = ap.streams[e.ifn]
    -- (apevents.map reads the notification's body as text, as the HTTP stream gives it)
    if s then on_events(ap, s, { { type = e.type, data = jsonc.stringify(e.data) or "" } }, t) end
  end
end

local function ssh_read(ap, which, t)
  local c = ap.sshc
  local f = c and (which == "out" and c.r or c.er)
  if not f then return end
  local d, code = f:read(16384)
  if d and d ~= "" then
    if which == "err" then
      if #c.err < 4096 then c.err = c.err .. d:sub(1, 4096 - #c.err) end
      return
    end
    c.wb = c.wb + #d
    local buf = c.buf .. d
    local from = 1
    while true do
      local i = buf:find("\n", from, true)
      if not i then break end
      ssh_line(ap, buf:sub(from, i - 1), t)
      if not ap.sshc then return end
      from = i + 1
    end
    c.buf = buf:sub(from)
    if #c.buf > MAX_SSH_LINE then return ssh_ended(ap, t, "a line from the box was too long") end
  elseif d == "" or ((d == nil or d == false) and code ~= nixio.const.EAGAIN) then
    if which == "out" then c.r:close(); c.r = nil else c.er:close(); c.er = nil end
    if not c.r then return ssh_ended(ap, t, "the box ended the session") end
  end
end

-- what each access point should do now
local function step(ap, t)
  if ap.ssh then
    if not ap.sshc and t >= ap.next then ssh_start(ap, t) end
    return
  end
  if ap.post or t < ap.next then return end
  if ap.denied then
    -- asked again now and then (or when the owner presses Check)
    ap.denied, ap.relog = nil, nil
    for _, s in pairs(ap.streams) do s.next = t end
  end
  if not ap.sid then
    local body = login_body(ap)
    if not body then ap_fail(ap, t, "no password stored", "off"); return end
    local c = open(ap, A.http_request(ap.addr, ap.port, body), t)
    if not c then return ap_fail(ap, t, "connection refused") end
    c.kind = "login"; ap.post = c
    return
  end
  if t >= (ap.next_renew or 0) then
    local c = open(ap, A.http_request(ap.addr, ap.port, renew_body(ap)), t)
    if not c then return ap_fail(ap, t, "connection refused") end
    c.kind = "renew"; ap.post = c
    return
  end
  for _, s in pairs(ap.streams) do
    if not s.conn and t >= (s.next or 0) then
      local c = open(ap, EV.request(ap.addr, ap.port, "hostapd." .. s.ifn, ap.sid), t)
      if c then
        c.kind = "stream"
        s.conn, s.p, s.wt, s.wb, s.sid = c, EV.parser(), math.floor(t), 0, ap.sid
        if s.state ~= "missing" and not (s.reopen and s.state == "on") then s.state = "connecting" end
      else
        if s.reopen then s.reopen = nil; if s.state == "on" then s.state = "connecting"; ap.dirty = true end end
        s.fails = s.fails + 1; s.next = t + backoff(s.fails)
      end
    end
  end
end

------------------------------------------------------------------ the loop
local function alive(pid) return pid == nil or fs.stat("/proc/" .. math.floor(pid)) ~= nil end
local function ours()
  local p = jsonc.parse(readf(pidf, 4096) or "")
  return type(p) == "table" and p.pid == me and p.boot == boot
end
local function beat(t) writef(pidf, jsonc.stringify({ pid = me, boot = boot, up = t })) end

local t0 = uptime()
apply(job, t0)
beat(t0)
local jstat = fs.stat(jobf)
local function jsig(s) return s and (s.mtime .. ":" .. s.size .. ":" .. s.ino) or nil end
local jlast, checked, beaten = jsig(jstat), t0, t0
local parent = tonumber(job.parent)

local function quit(why)
  local t = uptime()
  -- (another listener took over: the spools are its own now, not marked off over it)
  for _, ap in pairs(aps) do stop_all(ap); ap.state, ap.why = "off", why; if why ~= "another listener" then spool(ap, t) end end
  if ours() then os.remove(pidf) end
  os.exit(0)
end

while true do
  local t = uptime()
  if t - checked >= 2 then
    checked = t
    if not alive(parent) then quit("lookout stopped") end
    if not ours() then quit("another listener") end
    local s = jsig(fs.stat(jobf))
    if not s then quit("no job") end
    if s ~= jlast then
      jlast = s
      local j = loadjob()
      if j then parent = tonumber(j.parent) or parent; apply(j, t) end
    end
    if #order == 0 then quit("no access point") end
  end
  if t - beaten >= BEAT_S then beaten = t; beat(t) end

  local fds = {}
  for _, ap in ipairs(order) do
    step(ap, t)
    local c = ap.sshc
    if c then
      if t - c.beat > ALIVE_S then ssh_ended(ap, t, "no heartbeat from the box")
      else
        if math.floor(t) ~= c.wt then c.wt, c.wb = math.floor(t), 0 end
        local n = 0; for _ in pairs(ap.streams) do n = n + 1 end
        if c.r and c.wb < BYTES_S * math.max(1, n) then fds[#fds + 1] = { fd = c.r, events = IN, ap = ap, ssh = "out" } end
        if c.er then fds[#fds + 1] = { fd = c.er, events = IN, ap = ap, ssh = "err" } end
      end
    end
    local c = ap.post
    if c and c.sock then
      if t > c.ends or (c.phase == "connect" and t > c.cdl) then post_done(ap, { err = "timeout" }, t)
      else fds[#fds + 1] = { fd = c.sock, events = c.phase == "read" and IN or OUT, ap = ap, c = c } end
    end
    for _, s in pairs(ap.streams) do
      local sc = s.conn
      if sc and sc.sock then
        if (sc.phase == "connect" and t > sc.cdl) or ((s.state ~= "on" or s.reopen) and t > sc.ends) then
          stream_ended(ap, s, t, "no answer in time")
        elseif sc.phase ~= "read" or math.floor(t) ~= s.wt or s.wb < BYTES_S then
          if math.floor(t) ~= s.wt then s.wt, s.wb = math.floor(t), 0 end
          fds[#fds + 1] = { fd = sc.sock, events = sc.phase == "read" and IN or OUT, ap = ap, s = s, c = sc }
        end
      end
    end
  end

  if #fds > 0 then
    local n = nixio.poll(fds, 500)
    t = uptime()
    if n and n > 0 then
      for _, e in ipairs(fds) do
        local ap, c, rev = e.ap, e.c, e.revents or 0
        if e.ssh then
          if rev ~= 0 and ap.sshc then ssh_read(ap, e.ssh, t) end
        elseif c.sock and rev ~= 0 then
          if c.phase == "connect" then
            local err = c.sock:getopt("socket", "error")
            if err and err ~= 0 then
              if e.s then stream_ended(ap, e.s, t, "connection refused") else post_done(ap, { err = "refused" }, t) end
            elseif addr_check(ap, c, t) then c.phase = "send" end
          elseif c.phase == "send" then
            if addr_check(ap, c, t) and c.sock then
              local w, code = c.sock:send(c.out, c.sent, #c.out - c.sent)
              if w then
                c.sent = c.sent + w
                if c.sent >= #c.out then c.phase, c.out = "read", nil end
              elseif code ~= nixio.const.EAGAIN then
                if e.s then stream_ended(ap, e.s, t, "connection refused") else post_done(ap, { err = "refused" }, t) end
              end
            end
          elseif c.phase == "read" then
            local d, code = c.sock:recv(e.s and 16384 or 65536)
            if e.s then
              local s = e.s
              if d and d ~= "" then
                s.wb = s.wb + #d
                local evs = s.p:feed(d)
                if s.state ~= "on" or s.reopen then stream_answer(ap, s, t) end
                if s.conn then
                  on_events(ap, s, evs, t)
                  if s.p.state == "end" or s.p.state == "bad" then
                    stream_ended(ap, s, t, s.p.state == "bad" and s.p.why or "the access point ended the stream")
                  end
                end
              elseif d == "" or code ~= nixio.const.EAGAIN then
                if s.state ~= "on" or s.reopen then stream_answer(ap, s, t) end
                if s.conn then stream_ended(ap, s, t, "the stream closed") end
              end
            else
              if d and d ~= "" then
                c.buf[#c.buf + 1] = d; c.got = c.got + #d
                if c.got > MAX_POST then post_done(ap, { err = "too_big" }, t) end
              elseif d == "" or code ~= nixio.const.EAGAIN then
                local resp = A.http_response(table.concat(c.buf))
                post_done(ap, resp or { status = 0 }, t)
              end
            end
          end
        end
      end
    end
  else
    nixio.nanosleep(0, 500000000)
    t = uptime()
  end

  for _, ap in ipairs(order) do
    summarize(ap)
    if (ap.dirty and t - ap.written >= 0.5) or t - ap.written >= BEAT_S then spool(ap, t) end
  end
  collectgarbage("step", 0)
end
