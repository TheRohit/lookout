-- sys: the only module that touches the operating system. Nothing else in lookout may
-- require "nixio" or "luci.jsonc", or call io.open, io.popen or os.execute directly (plan
-- section 2). That keeps a later port (ucode, or another Lua backend) to one file, and lets
-- the whole collector run against recorded fixtures (LOOKOUT_REPLAY, see replay.lua).
--
-- Public functions:
--   setup{ own = {NAME = dir}, replay = dir|nil, trace = path|nil, clock = s|nil }   at startup
--   add_own(name, dir)                     another real dir (a data dir outside the base)
--   now() time() date(fmt, t) sleep(s)     clock (frozen and advanced by sleep() in replay)
--   readf(p) writef(p, d) appendf(p, d) open(p, mode) touch(p) exists(p) remove(p) rename(a, b)
--   stat(p) lstat(p) age(p) ls(dir) dirkb(dir) mkdir(dir, ...) statvfs(p)
--   sh(cmd) run(cmd) exec(cmd)            sh appends 2>/dev/null; run does not
--   json.parse json.stringify loadjson(p, default)
--   kill(pid, sig) getpid() kmsg() udp() on_sleep(fn)
--   ubus(obj, method, args) uci_show(config) getenv(k)
--   writes                                 bytes written per data-dir file class (accounting)
local M = { replay = false, writes = {}, written = 0, own = {} }   -- own: api.lua and cli.lua never call setup()

local jsonc = require "luci.jsonc"
local nixio = require "nixio"
local fs = require "nixio.fs"
local R   -- replay module when active

M.json = { parse = jsonc.parse, stringify = jsonc.stringify }
M.nixio = nil   -- deliberately not exported

local io_open, io_popen, os_execute = io.open, io.popen, os.execute

function M.getenv(k) return os.getenv(k) end

-- own = { BASE = dir, RUN = dir }; replay = fixture dir (or LOOKOUT_REPLAY)
function M.setup(o)
  o = o or {}
  local dir = o.replay or os.getenv("LOOKOUT_REPLAY")
  if dir and dir ~= "" then
    R = require "lookout.replay"
    R.init({ dir = dir, own = o.own or {}, trace = o.trace or os.getenv("LOOKOUT_REPLAY_TRACE"), clock = o.clock,
             hits = o.hits or os.getenv("LOOKOUT_REPLAY_HITS") == "1" })
    M.replay = true
  else
    R, M.replay = nil, false
  end
  M.writes, M.written, M.writes_day = {}, 0, nil
  M.own = o.own or {}
  return M
end
function M.add_own(name, dir)
  M.own[name] = dir
  if R then
    local st = R.state(); st.own[#st.own + 1] = { name = name, path = (dir:gsub("/+$", "")) }
    table.sort(st.own, function(a, b) return #a.path > #b.path end)
  end
end
local function own(p) return not R or R.own(p) end

------------------------------------------------------------------ clock
function M.now()
  if R then return R.now() end
  local s, us = nixio.gettimeofday(); return s + us / 1e6
end
function M.time() if R then return R.time() end; return os.time() end
-- os.date with the (possibly frozen) clock; os.time(table) is plain arithmetic and stays os.time
function M.date(fmt, t) return os.date(fmt, t or M.time()) end
function M.mktime(tbl) return os.time(tbl) end
function M.sleep(s)
  if R then return R.sleep(s) end
  nixio.nanosleep(math.floor(s), math.floor((s % 1) * 1e9))
end

------------------------------------------------------------------ files
local function account(p, n)
  local root = M.own.DATA or (M.own.BASE and M.own.BASE .. "/data")
  if not root or p:sub(1, #root + 1) ~= root .. "/" then return end
  local class = p:sub(#root + 2):gsub("%d%d%d%d%-%d%d%-%d%d", "DAY"):gsub("%d%d%d%d%d%d%d%d%-%d%d%d%d%d%d", "TS")
  local day = M.date("%Y-%m-%d")
  if M.writes_day ~= day then M.writes, M.written, M.writes_day = {}, 0, day end
  local e = M.writes[class] or { n = 0, b = 0 }; M.writes[class] = e
  e.n = e.n + 1; e.b = e.b + n; M.written = M.written + n
end

function M.open(p, mode)
  if own(p) then return io_open(p, mode) end
  mode = mode or "r"
  if mode:find("[wa+]") then R.note("write-refused", p); return nil end
  local fp = R.fs(p); if not fp then return nil end
  return io_open(fp, mode)
end
function M.readf(p) local f = M.open(p, "r"); if not f then return nil end; local d = f:read("*a"); f:close(); return d end
function M.writef(p, d)
  if not own(p) then R.note("write-refused", p); return false end
  local t = p .. ".tmp"; local f = io_open(t, "w"); if not f then return false end
  f:write(d); f:close(); os.rename(t, p); account(p, #d); return true
end
function M.appendf(p, d)
  if not own(p) then R.note("write-refused", p); return false end
  local f = io_open(p, "a"); if not f then return false end; f:write(d); f:close(); account(p, #d); return true
end
function M.touch(p) local f = M.open(p, "w"); if f then f:close(); return true end; return false end
function M.exists(p) local f = M.open(p, "r"); if f then f:close(); return true end; return false end
function M.remove(p) if not own(p) then R.note("remove-refused", p); return nil end; return os.remove(p) end
function M.rename(a, b) if not (own(a) and own(b)) then R.note("rename-refused", a); return nil end; return os.rename(a, b) end

local function copy(st) if not st then return nil end; local c = {}; for k, v in pairs(st) do c[k] = v end; return c end
local function stat_with(f, p)
  if own(p) then
    local st = copy(f(p)); if st and R then st.mtime = R.time() end   -- replay: own files are "just written"
    return st
  end
  return R.stat(p, f)
end
function M.stat(p) return stat_with(fs.stat, p) end
function M.lstat(p) return stat_with(fs.lstat, p) end
-- seconds since p was modified, nil if it does not exist
function M.age(p) local st = M.stat(p); return st and (M.time() - st.mtime) or nil end
-- sorted names in a directory (like ls: no dot files), {} if missing
function M.ls(dir)
  local out = {}
  if not own(dir) then R.note("ls-refused", dir); return out end
  local it = fs.dir(dir); if not it then return out end
  for n in it do if n:sub(1, 1) ~= "." then out[#out + 1] = n end end
  table.sort(out)
  return out
end
-- total size of a tree in kB (busybox on some firmware has no du)
function M.dirkb(p)
  local tot = 0
  local function walk(d)
    local it = own(d) and fs.dir(d); if not it then return end
    for n in it do local x = fs.lstat(d .. "/" .. n); if x then if x.type == "dir" then walk(d .. "/" .. n) else tot = tot + (x.size or 0) end end end
  end
  walk(p); return math.floor(tot / 1024)
end
function M.mkdir(...) return M.exec("mkdir -p " .. table.concat({ ... }, " ")) end
-- file system size of the mount holding p: { total, used, free } in bytes (free = available to
-- non-root, as df shows it), nil if p cannot be examined. Replay answers from `df -k <p>`.
function M.statvfs(p)
  if R then
    local tot, used, avail = R.sh("df -k " .. p):match("\n%S+%s+(%d+)%s+(%d+)%s+(%d+)")
    if not tot then return nil end
    return { total = tonumber(tot) * 1024, used = tonumber(used) * 1024, free = tonumber(avail) * 1024 }
  end
  local st = fs.statvfs(p)
  if not st then return nil end
  local fr = st.frsize or st.bsize or 0
  return { total = st.blocks * fr, used = (st.blocks - st.bfree) * fr, free = st.bavail * fr }
end

function M.loadjson(p, def)
  local d = M.readf(p); local ok, v = pcall(jsonc.parse, d or ""); if ok and type(v) == "table" then return v end; return def
end

------------------------------------------------------------------ processes
-- command output; stderr dropped
function M.sh(c)
  if R then return R.sh(c .. " 2>/dev/null") end
  local f = io_popen(c .. " 2>/dev/null"); if not f then return "" end; local d = f:read("*a") or ""; f:close(); return d
end
-- command output, the command line used as given (it may redirect stderr itself)
function M.run(c)
  if R then return R.sh(c) end
  local p = io_popen(c); local out = p and p:read("*a") or ""; if p then p:close() end; return out
end
function M.exec(c) if R then return R.exec(c) end; return os_execute(c) end
function M.kill(pid, sig) if R then return false end; return nixio.kill(pid, sig) end
function M.getpid() if R then return 4242 end; return nixio.getpid() end

-- non-blocking reader on /dev/kmsg, positioned at the end; nil if unavailable
function M.kmsg()
  local fd
  if R then fd = R.kmsg() else fd = nixio.open("/dev/kmsg", nixio.open_flags("rdonly", "nonblock")) end
  if not fd then return nil end
  fd:seek(0, "end"); return fd
end
-- replay only: run fn(state) after every sleep (tests use it to script events)
function M.on_sleep(fn) if R then R.on_sleep(fn) end end
-- non-blocking UDP socket (IPv4); nil if it cannot be made
function M.udp()
  if R then return R.udp() end
  return nixio.socket("inet", "dgram")
end

------------------------------------------------------------------ ubus / uci (shell-out; cached per call site by callers)
function M.ubus(obj, method, args)
  local c = "ubus call " .. obj .. " " .. method
  if args then c = c .. " '" .. jsonc.stringify(args):gsub("'", "'\\''") .. "'" end
  local out = M.sh(c)
  if out == "" then return nil end
  local ok, v = pcall(jsonc.parse, out)
  return ok and v or nil
end
function M.uci_show(config) return M.sh("uci -q show " .. config) end

return M
