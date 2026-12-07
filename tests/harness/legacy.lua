-- Runs the original v1 collector (tests/legacy/collector_v1.lua, byte-for-byte the code that
-- runs on the Airtel router before the refactor) against a replay fixture, without changing a
-- line of it: io, os and nixio are wrapped before the file is loaded. Its output is the
-- reference the refactored code must reproduce (tests/golden/).
--
--   lua tests/harness/legacy.lua <collector.lua>
-- env: REPLAY_DIR (fixture), REPLAY_BASE (stands in for ND_BASE), REPLAY_RUN (stands in for
--      /tmp/netdash, which v1 hard-codes), REPLAY_ONESHOT=1 or REPLAY_TICKS=<n>,
--      REPLAY_TRACE (optional log of misses and skipped commands)
local here = debug.getinfo(1, "S").source:match("^@(.*)/tests/harness/") or "."
package.path = here .. "/router/lib/?.lua;" .. package.path

local replay = require "lookout.replay"
local real_nixio = require "nixio"
local real_fs = require "nixio.fs"

local SRC = assert(arg[1], "usage: legacy.lua <collector.lua>")
local DIR, BASE, RUN = os.getenv("REPLAY_DIR"), os.getenv("REPLAY_BASE"), os.getenv("REPLAY_RUN")
local ONESHOT, TICKS = os.getenv("REPLAY_ONESHOT") == "1", tonumber(os.getenv("REPLAY_TICKS") or "")
assert(DIR and BASE and RUN, "REPLAY_DIR, REPLAY_BASE and REPLAY_RUN are required")
replay.init({ dir = DIR, own = { BASE = BASE, RUN = RUN }, trace = os.getenv("REPLAY_TRACE") })

local OLDRUN = "/tmp/netdash"
local function remap(p)
  if type(p) ~= "string" then return p end
  if p == OLDRUN or p:sub(1, #OLDRUN + 1) == OLDRUN .. "/" then return RUN .. p:sub(#OLDRUN + 1) end
  return p
end
local function remapcmd(c)
  local s, e = c:find(OLDRUN, 1, true)
  while s do c = c:sub(1, s - 1) .. RUN .. c:sub(e + 1); s, e = c:find(OLDRUN, s + #RUN, true) end
  return c
end

-- loop mode: after n-1 sleeps, ask for a clean stop so exactly n steps run
if TICKS then
  replay.on_sleep(function(r) if r.sleeps == TICKS - 1 then local f = io.open(RUN .. "/stop", "w"); f:write("1"); f:close() end end)
end

------------------------------------------------------------------ os / io
local real_open, real_popen, real_remove, real_rename = io.open, io.popen, os.remove, os.rename
local real_time, real_date, real_getenv = os.time, os.date, os.getenv

local function fakefile(data)
  local pos = 1
  local f = {}
  function f:read(fmt)
    if fmt == "*a" or fmt == "a" then local d = data:sub(pos); pos = #data + 1; return d end
    if fmt == "*l" or fmt == "l" or fmt == nil then
      if pos > #data then return nil end
      local e = data:find("\n", pos, true) or (#data + 1)
      local l = data:sub(pos, e - 1); pos = e + 1; return l
    end
    local n = tonumber(fmt); if pos > #data then return nil end
    local d = data:sub(pos, pos + n - 1); pos = pos + #d; return d
  end
  function f:lines() return function() return f:read("*l") end end
  function f:close() return true end
  return f
end

io.open = function(p, mode)
  p = remap(p)
  if replay.own(p) then return real_open(p, mode) end
  mode = mode or "r"
  if mode:find("[wa+]") then replay.note("write-refused", p); return nil end
  local fp = replay.fs(p)
  if not fp then return nil end
  return real_open(fp, mode)
end

io.popen = function(cmd, mode)
  cmd = remapcmd(cmd)
  local own_ls = cmd:match("^ls ([^|;&]-)%s*2>/dev/null$") or cmd:match("^ls ([^|;&]-)$")
  if own_ls and replay.own(own_ls:match("(%S+)$")) then return real_popen(cmd, mode) end
  return fakefile(replay.sh(cmd))
end

os.execute = function(cmd) return replay.exec(remapcmd(cmd)) end
os.remove = function(p) p = remap(p); if replay.own(p) then return real_remove(p) end; replay.note("remove-refused", p); return nil end
os.rename = function(a, b) a, b = remap(a), remap(b); if replay.own(a) and replay.own(b) then return real_rename(a, b) end; replay.note("rename-refused", a); return nil end
os.time = function(t) if t then return real_time(t) end; return replay.time() end
os.date = function(fmt, t) return real_date(fmt, t or replay.time()) end
os.getenv = function(k)
  if k == "ND_BASE" then return BASE end
  if k == "ONESHOT" then return ONESHOT and "1" or nil end
  if k == "ND_WAN" or k == "ND_SYNCTEST" or k == "ND_HOME_CC" then return nil end
  return real_getenv(k)
end

------------------------------------------------------------------ nixio
local fs = setmetatable({}, { __index = real_fs })
local function ownstat(f, p)
  local st = f(p); if st then local c = {}; for k, v in pairs(st) do c[k] = v end; c.mtime = replay.time(); return c end
  return nil
end
fs.stat = function(p) p = remap(p); if replay.own(p) then return ownstat(real_fs.stat, p) end; return replay.stat(p, real_fs.stat) end
fs.lstat = function(p) p = remap(p); if replay.own(p) then return ownstat(real_fs.lstat, p) end; return replay.stat(p, real_fs.lstat) end
fs.dir = function(p) p = remap(p); if replay.own(p) then return real_fs.dir(p) end; replay.note("dir-refused", p); return nil end
fs.readlink = function(p) return nil end

local nixio = setmetatable({ fs = fs }, { __index = real_nixio })
nixio.gettimeofday = function() local c = replay.now(); local s = math.floor(c); return s, math.floor((c - s) * 1e6 + 0.5) end
nixio.nanosleep = function(s, ns) replay.sleep((s or 0) + (ns or 0) / 1e9); return true end
nixio.kill = function() return false end
nixio.getpid = function() return 4242 end
nixio.open = function(p) if p == "/dev/kmsg" then return replay.kmsg() end; return nil end
nixio.socket = function() return replay.udp() end

package.loaded["nixio"] = nixio
package.loaded["nixio.fs"] = fs

local chunk = assert(loadfile(SRC))
chunk()
