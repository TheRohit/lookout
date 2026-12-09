#!/usr/bin/lua
-- lookout: ask the stock OpenWrt access points for their radios and stations, once
-- (lib/lookout/aps.lua has the protocol; the collector starts this in the background each round
-- and reads what it writes):
--   lua ap-poll.lua <job.json>
-- job = { run, pass_dir?, deadline_s?, session_timeout?,
--         aps = { { id, addr, port?, mac, dev?, user?, via?, cursor?, dash? } },  the access points due this round (at most MAX_APS);
--                                                           dev: the interface they are on (br-lan);
--                                                           via "lookout": lookout runs there as a feeder
--                                                           (lib/lookout/feedc.lua: one GET op=feed with the
--                                                           token as a bearer, from ap-<id>.token), else its ubus API
--                                                           (aps.lua); cursor { boot, seq }: the events the collector
--                                                           has taken (feedc.lua); dash: this router's dashboard port
--         neigh = { [addr] = mac },                         this router's leases and neighbours, now
--         arp_file?, clock_file? }                          tests only: read instead of /proc/net/arp, /proc/uptime
-- For each access point it writes <run>/ap/<id>.json (the radio facts document, aps.lua, with id
-- and latency_ms; after a poll that got no answer or a garbled one it keeps the last good
-- stations for aps.GRACE s, aps.carry)
-- and <run>/ap/<id>.session (the session, the interface list and the stations' packet counts,
-- bound to the access point's MAC and address, owner-only), each through a temporary file and a
-- rename, and prints "<id> <state>" on a line. aps.forget removes them with the password.
-- All of them at once: one nixio.poll loop over non-blocking sockets; each access point has
-- CONNECT seconds to accept a connection and PER_AP seconds for its whole conversation, and
-- the run ends after the job's deadline_s (at most LIMIT) whatever anyone does; the clock is
-- /proc/uptime, which a wall-clock step does not move. HTTP/1.0 (the web server closes after
-- each answer); an answer is cut off at aps.MAX_ANSWER while it is read, and memory is given
-- back after each one.
-- The password is read from <pass_dir>/ap-<id>.pass (a feeder's token: ap-<id>.token) only when a sign-in is needed, and only
-- from a regular file (not a link) that root owns and only root can read (mode 600 or 400); it
-- goes nowhere but the request body; this never prints it or the session.
-- Before every connection that carries the password or the session, the address must still
-- belong to the access point's MAC (this router's ARP table, read once connected, on the
-- access point's interface; else the job's neigh): a lease that moved to another device gets
-- nothing.
-- A standalone helper like hello-ask.lua: it may use nixio and files directly.
do
  local here = (arg and arg[0] or ""):match("^(.*)/[^/]*$") or "."
  package.path = here .. "/lib/?.lua;" .. package.path
end
local nixio = require "nixio"
local fs = require "nixio.fs"
local jsonc = require "luci.jsonc"
local A = require "lookout.aps"
local FC = require "lookout.feedc"

local CONNECT, PER_AP, LIMIT, MAX_APS = 2, 6, 10, 8
local MAX_READ = A.MAX_ANSWER + 8192   -- the answer and its head
local band = nixio.bit.band
local IN, OUT = nixio.poll_flags("in", "hup", "err"), nixio.poll_flags("out", "hup", "err")
pcall(nixio.signal, nixio.const.SIGPIPE, "ign")

local function readf(p, max)
  local f = io.open(p, "rb"); if not f then return nil end
  local d = f:read(max or "*a"); f:close(); return d
end
-- every deadline is on this router's uptime: it only moves forward, whatever NTP or the owner do
-- to the time. uptime() -> seconds | nil when it cannot be read (or went back); last_up keeps
-- the last good reading, now() falls back to it for latencies. The poll loop ends the round
-- cleanly when the clock is gone (every access point still due: down) instead of raising.
local clock_file, last_up = "/proc/uptime", nil
local function uptime()
  local u = tonumber((readf(clock_file, 64) or ""):match("^([%d%.]+)"))
  if u and (not last_up or u >= last_up) then last_up = u; return u end
  return nil
end
local function now() return uptime() or last_up end
-- tmp + rename, so a reader never sees half a file; private: owner-only before anything is in it
local function writef(p, d, private)
  local t = p .. ".tmp"
  os.remove(t)
  local f = io.open(t, "wb")
  if not f then return false end
  if private and not fs.chmod(t, "rw-------") then f:close(); os.remove(t); return false end
  f:write(d); f:close()
  return os.rename(t, p)
end

local function ip_ok(ip)
  local o = { (ip or ""):match("^(%d%d?%d?)%.(%d%d?%d?)%.(%d%d?%d?)%.(%d%d?%d?)$") }
  if #o ~= 4 then return false end
  for _, v in ipairs(o) do if tonumber(v) > 255 or (#v > 1 and v:sub(1, 1) == "0") then return false end end
  return true
end
local dir_ok, id_ok = A.dir_ok, A.id_ok

local job = jsonc.parse(readf(arg[1] or "", 262144) or "")
if type(job) ~= "table" or not dir_ok(job.run) or type(job.aps) ~= "table" then
  io.stderr:write("ap-poll: no job\n"); os.exit(1)
end
local pass_dir = job.pass_dir == nil and "/etc/lookout" or job.pass_dir
if not dir_ok(pass_dir) then io.stderr:write("ap-poll: bad pass_dir\n"); os.exit(1) end
local arp_file = job.arp_file == nil and "/proc/net/arp" or job.arp_file
if not dir_ok(arp_file) then io.stderr:write("ap-poll: bad arp_file\n"); os.exit(1) end
if job.clock_file ~= nil then
  if not dir_ok(job.clock_file) then io.stderr:write("ap-poll: bad clock_file\n"); os.exit(1) end
  clock_file = job.clock_file
end
if not uptime() then io.stderr:write("ap-poll: no /proc/uptime\n"); os.exit(1) end

-- this router's ARP table, all of it (1024 entries, the kernel's default most, are ~80 KB; 1 MB
-- is a bound, not a limit anyone reaches): { [ip] = { [device] = mac } }
local function arp() return A.parse_arp(readf(arp_file, 1048576)) end
local neigh = type(job.neigh) == "table" and job.neigh or {}
local outdir = job.run:gsub("/+$", "") .. "/ap"
fs.mkdirr(outdir)
local timeout = tonumber(job.session_timeout)
if timeout then timeout = math.max(1, math.min(math.floor(timeout), 86400)) end

-- the password, only when a sign-in needs it: one line, from a regular file (not a link) that
-- root owns and only root can read; the file opened is the one checked (same device and inode)
-- (ext: ".pass", the device-list sign-in's password; ".token", lookout's pairing token there)
local function password(id, ext)
  local p = pass_dir .. "/ap-" .. id .. (ext or ".pass")
  local st = fs.lstat(p)
  if type(st) ~= "table" or st.type ~= "reg" or st.uid ~= 0 or (st.modedec ~= 600 and st.modedec ~= 400) then return nil end
  local f = nixio.open(p, "r")
  if not f then return nil end
  local st2 = f:stat()
  local d = st2 and st2.type == "reg" and st2.ino == st.ino and st2.dev == st.dev and f:read(256) or nil
  f:close()
  return type(d) == "string" and d:match("^([%w%p]+)%s*$") or nil
end

local t0 = now()
local deadline = t0 + math.max(1, math.min(tonumber(job.deadline_s) or (PER_AP + 1), LIMIT))
local list = {}
for _, ap in ipairs(job.aps) do
  if #list >= MAX_APS then break end
  local port = tonumber(type(ap) == "table" and ap.port or 80)
  if type(ap) == "table" and id_ok(ap.id) and ip_ok(ap.addr) and port and port >= 1 and port <= 65535 and port == math.floor(port) then
    local cache = jsonc.parse(readf(outdir .. "/" .. ap.id .. ".session", 65536) or "")
    local id = ap.id
    local conv
    if ap.via == "lookout" then
      conv = FC.poll({ cache = cache, mac = ap.mac, addr = ap.addr, password = function() return password(id, ".token") end,
                       cursor = ap.cursor, dash = ap.dash })
    else
      conv = A.poll({ cache = cache, mac = ap.mac, addr = ap.addr, user = type(ap.user) == "string" and ap.user or nil,
                      timeout = timeout, password = function() return password(id) end })
    end
    list[#list + 1] = { ap = ap, port = port, ends = t0 + PER_AP, dev = A.ifname_ok(ap.dev) and ap.dev or nil, conv = conv }
  end
end

local function close(st) if st.sock then st.sock:close(); st.sock = nil end end
local function answer(st, resp)
  close(st)
  resp.up, resp.t = now(), os.time()
  st.ms = math.floor((now() - st.started) * 1000 + 0.5)
  st.buf, st.out = {}, nil
  st.conv:answer(resp)
  -- an answer can be half a megabyte and its tables more: give it back before the next one
  resp.body = nil
  collectgarbage()
end

-- start the next request of one access point, or mark it done
local function start(st)
  local body, signed = st.conv:request()
  if not body then st.done = true; return end
  -- (a feeder's request carries its token as a bearer: built by its conversation)
  st.out = st.conv.wire and st.conv:wire(st.ap.addr, st.port) or A.http_request(st.ap.addr, st.port, body)
  st.signed, st.checked, st.sent, st.buf, st.started = signed, false, 0, {}, now()
  st.got = 0
  local s = nixio.socket("inet", "stream")
  if not s then return answer(st, { err = "refused" }) end
  s:setblocking(false)
  st.sock = s
  local ok, code = s:connect(st.ap.addr, st.port)
  if ok then st.phase = "send"
  elseif code == nixio.const.EINPROGRESS then st.phase, st.cdl = "connect", now() + CONNECT
  else answer(st, { err = "refused" }) end
end

-- connected: before anything signed goes out on this connection, the address must still be
-- the access point's (checked again for every connection: a lease can move between two)
local function connected(st)
  if st.signed and not st.checked then
    local ok, why = A.addr_ok(st.ap.mac, st.ap.addr, neigh, arp(), st.dev)
    if not ok then close(st); st.conv:fail("moved", why); return end
    st.checked = true
  end
  st.phase = "send"
end

while true do
  local t = uptime()
  if not t then
    -- no clock, so no deadline can be kept: end the round; those already done keep their result
    for _, st in ipairs(list) do
      if not st.done then close(st); st.conv:fail("down", "this router's clock could not be read"); st.done = true end
    end
    break
  end
  local active, fds = 0, {}
  for _, st in ipairs(list) do
    if not st.done then
      if t > st.ends or t > deadline then
        if st.sock then answer(st, { err = "timeout" }) end
        st.conv:fail("down", "no answer in time"); st.done = true
      else
        if not st.sock then start(st) end
        if st.phase == "connect" and st.sock and t > st.cdl then answer(st, { err = "timeout" }) end
        if st.sock then
          fds[#fds + 1] = { fd = st.sock, events = st.phase == "read" and IN or OUT, st = st }
        end
        if not st.done then active = active + 1 end
      end
    end
  end
  if active == 0 then break end
  if #fds > 0 then
    local n = nixio.poll(fds, 100)
    if n and n > 0 then
      for _, e in ipairs(fds) do
        local st, rev = e.st, e.revents or 0
        if st.sock and rev ~= 0 then
          if st.phase == "connect" then
            local err = st.sock:getopt("socket", "error")
            if err and err ~= 0 then answer(st, { err = "refused" }) else connected(st) end
          elseif st.phase == "send" then
            if st.signed and not st.checked then connected(st) end
            if st.sock then
              local w, code = st.sock:send(st.out, st.sent, #st.out - st.sent)
              if w then
                st.sent = st.sent + w
                if st.sent >= #st.out then st.phase = "read" end
              elseif code ~= nixio.const.EAGAIN then answer(st, { err = "refused" }) end
            end
          elseif st.phase == "read" then
            local d, code = st.sock:recv(65536)
            if d and d ~= "" then
              st.buf[#st.buf + 1] = d; st.got = st.got + #d
              if st.got > MAX_READ then answer(st, { err = "too_big" }) end
            elseif d == "" or code ~= nixio.const.EAGAIN then
              local resp, why = A.http_response(table.concat(st.buf))
              if resp then answer(st, resp)
              else close(st); st.conv:fail("invalid", "not an HTTP answer (" .. tostring(why) .. ")") end
            end
          end
        end
      end
    end
  else
    nixio.nanosleep(0, 10000000)
  end
end

for _, st in ipairs(list) do
  -- Stop or Remove ran while this round was out (the password file is gone): nothing is written
  -- for it, so its answer and session do not come back after they were deleted
  if not fs.lstat(pass_dir .. "/ap-" .. st.ap.id .. (st.ap.via == "lookout" and ".token" or ".pass")) then
    io.write(st.ap.id, " gone\n")
  else
    local doc, cache = st.conv:result()
    doc.id, doc.latency_ms = st.ap.id, st.ms
    doc.t, doc.up = doc.t or os.time(), doc.up or now()
    if doc.state ~= "ok" then
      -- what this file said before (written here, owner root, in the run directory)
      doc = A.carry(doc, jsonc.parse(readf(outdir .. "/" .. st.ap.id .. ".json", A.MAX_ANSWER) or ""))
    end
    writef(outdir .. "/" .. st.ap.id .. ".json", jsonc.stringify(doc) or "{}")
    writef(outdir .. "/" .. st.ap.id .. ".session", jsonc.stringify(cache) or "{}", true)
    io.write(st.ap.id, " ", doc.state, "\n")
  end
end
os.exit(0)
