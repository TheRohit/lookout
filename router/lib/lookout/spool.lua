-- spool: the command spool between the web server and the collector (plan section 10).
--
-- On a package install the web server (uhttpd running api.lua) is the unprivileged user
-- `lookout`; the collector is root. The API never runs a privileged command itself: it writes a
-- small JSON request into <run_dir>/cmd/, and the collector picks it up on its next cycle,
-- validates it again against a fixed list of actions, runs it and writes the outcome to
-- <run_dir>/cmd-done/<id>.json, which the API may poll.
--
--   <run_dir>/cmd/        owned by the web user (it creates requests); the collector reads and
--                         deletes them. Only regular files named <id>.json are read; symlinks,
--                         temporary files, oversized and stale requests are deleted unread.
--   <run_dir>/cmd-done/   owned by root, readable by the web user's group. The collector never
--                         writes into a directory the web user can write to.
--
-- The actions and their argument kinds are commands.lua's (the fixed list); this module only
-- carries requests and results. Both sides validate every request against that list.
--
-- Public functions:
--   newid() -> id                              a request id (time, pid, sequence, random)
--   submit(run, action, args) -> id | nil, why    web server side
--   result(run, id) -> { id, action, ok, error, result, ts } | nil
--   pending(run, id) -> true while the request waits for the collector (not yet taken)
--   take(run) -> { { id, action, args } }, rejected   collector side; deletes what it read
--   process(run, handlers[, o]) -> n           take, run handlers[action](args, req), record results;
--                                              o.start(req) -> true hands a background action
--                                              (commands.lua spec.background) to another process
--   starter{ run, base, scriptenv, script? } -> start   that o.start: command-job.lua <id> in the background
--   claim(run, id) -> req | nil                command-job.lua: its request (deleted on read)
--   record(run, id, outcome, action)           write a result (the collector, command-job.lua)
--   prune(run)                                 drop results older than KEEP_S (the job store's prune)
local sys = require "lookout.sys"
local M = {}
local function validate(action, args) return require("lookout.commands").validate(action, args) end

M.MAX_BYTES = 16384    -- a request larger than this is not read (a setup draft is the largest)
M.MAX_AGE_S = 120      -- a request older than this is dropped unexecuted (the user has given up)
M.PER_TICK = 16        -- requests handled per collector cycle; the rest wait for the next one
M.KEEP_S = 300         -- results are kept this long for the API to read
M.CMD, M.DONE = "cmd", "cmd-done"

local function dirs(run) run = run:gsub("/+$", ""); return run .. "/" .. M.CMD, run .. "/" .. M.DONE end
M.dirs = dirs

local seq = 0
function M.newid()
  seq = seq + 1
  local r = 0
  local f = sys.open("/dev/urandom", "rb")
  if f then local b = f:read(3) or ""; f:close(); for i = 1, #b do r = r * 256 + b:byte(i) end end
  -- sys.ls sorts names lexically. Keep 10 after 9 for the same second and writer.
  return string.format("%d-%d-%010d-%06x", sys.time(), sys.getpid(), seq, r % 0x1000000)
end
local function validid(id) return type(id) == "string" and #id <= 64 and id:match("^[%w%-]+$") ~= nil end

-- Web server side: queue one request. Returns its id, or nil and why (bad action or argument,
-- or the spool directory is not writable).
function M.submit(run, action, args)
  local clean, why = validate(action, args)
  if not clean then return nil, why end
  local cmd = dirs(run)
  local id = M.newid()
  local body = sys.json.stringify({ v = 1, id = id, action = action, args = clean, ts = sys.time() })
  -- sys.writef writes <path>.tmp and renames it, so the collector never sees half a request
  local write = (action == "adguard_connection" or action == "adguard_filter") and sys.writef_private or sys.writef
  if not write(cmd .. "/" .. id .. ".json", body) then return nil, "spool" end
  return id
end

-- Query windows are short-lived, unlike ordinary job replies. Only the
-- collector can issue a permit. Replacing it invalidates even a late worker.
local function permit(run) return run .. "/cmd-done/.query-window" end
local function uptime()
  return tonumber((sys.readf("/proc/uptime") or ""):match("^([%d.]+)"))
end
local function grant(run, id)
  local now = uptime()
  return now and sys.writef(permit(run), id .. " " .. (now + 30))
end
local function active(raw)
  local id, deadline = raw:match("^([%w%-]+) ([%d.]+)$")
  local now = uptime()
  deadline = tonumber(deadline)
  if now and deadline and now >= deadline - 30 and now < deadline then return id end
end
function M.query_allowed(run, id)
  return validid(id) and active(sys.readf(permit(run)) or "") == id
end

-- Rename first to revoke immediately. Keep the revoked id until a terminal
-- reply is durable, even if the worker hasn't produced any result yet.
local function finish_revocation(run)
  local p = permit(run) .. ".revoked"
  local raw, why = sys.read_checked(p)
  if not raw then return why == "missing" end
  local id = raw:match("^([%w%-]+)") -- also accept legacy id-only permits
  if validid(id) and not M.record(run, id, { ok = false, error = "adguard_privacy" }, "adguard_filter") then
    return false
  end
  return sys.remove(p)
end
local function clear_window(run)
  if not finish_revocation(run) then return false end
  local p = permit(run)
  local present, why = sys.exists_checked(p)
  if not present then return why == "missing" end
  return sys.rename(p, p .. ".revoked") and finish_revocation(run)
end

-- The outcome of a request, once the collector has run it; nil while it is pending (or unknown).
function M.result(run, id)
  if not validid(id) then return nil end
  local _, done = dirs(run)
  local r = sys.loadjson(done .. "/" .. id .. ".json", nil)
  if r and r.action == "adguard_filter" and r.result and r.result.queries and not M.query_allowed(run, id) then
    return { action = r.action, id = id, ok = false, error = "adguard_privacy" }
  end
  return r
end

-- Is the request still waiting for the collector (not yet taken)?
function M.pending(run, id)
  if not validid(id) then return false end
  return sys.exists(dirs(run) .. "/" .. id .. ".json")
end

-- Collector side: read and delete pending requests, oldest first. Returns the valid requests
-- and a list of { id, error } for the ones that were refused (they still get a result file).
function M.take(run, max)
  local cmd = dirs(run)
  local now = sys.time()
  local names = sys.ls(cmd)
  local reqs, bad = {}, {}
  for _, n in ipairs(names) do
    if #reqs >= (max or M.PER_TICK) then break end
    local p = cmd .. "/" .. n
    local st = sys.lstat(p)
    local id = n:match("^([%w%-]+)%.json$")
    if not st then
      -- gone already
    elseif st.type ~= "reg" or not id or not validid(id) then
      -- symlinks, directories, temporary files: delete without reading (stale .tmp after a while)
      if st.type ~= "reg" or not n:match("%.tmp$") or now - (st.mtime or 0) > M.MAX_AGE_S then sys.remove(p) end
    elseif (st.size or 0) > M.MAX_BYTES then
      sys.remove(p); bad[#bad + 1] = { id = id, error = "too_large" }
    elseif now - (st.mtime or 0) > M.MAX_AGE_S then
      sys.remove(p); bad[#bad + 1] = { id = id, error = "expired" }
    else
      local d = sys.readf(p)
      sys.remove(p)
      local ok, j = pcall(sys.json.parse, d or "")
      if not ok or type(j) ~= "table" then bad[#bad + 1] = { id = id, error = "json" }
      else
        local clean, why = validate(j.action, j.args)
        if clean then reqs[#reqs + 1] = { id = id, action = j.action, args = clean, ts = tonumber(j.ts) }
        else bad[#bad + 1] = { id = id, error = why } end
      end
    end
  end
  return reqs, bad
end

local function record(done, id, ok, err, res, action)
  local body = sys.json.stringify({ id = id, action = action, ok = ok, error = err, result = res, ts = sys.time() })
  -- Revocation and a worker finishing late must not share a temporary file.
  return sys.writef(done .. "/" .. id .. ".json", body, action == "adguard_filter")
end
function M.record(run, id, o, action)
  if not validid(id) then return end
  local _, done = dirs(run)
  if action == "adguard_filter" and o.result and o.result.queries and not M.query_allowed(run, id) then
    return record(done, id, false, "adguard_privacy", nil, action)
  end
  return record(done, id, o.ok, o.error, o.result, action)
end

-- Long actions (the network, a package manager) run in their own process, command-job.lua, so
-- the collector's cycle never waits on them. The request (it may hold a token) waits in
-- <run>/cmd-done/private/ (root only, 0700); command-job.lua takes it and records the result
-- in cmd-done/ like the collector would. A spec.background that is a string is a lock: one
-- process of that name at a time (a second request is refused "busy"); true runs any number.
M.START_S = 30   -- a lock this young whose process has not written its pid yet still counts
local function store(run) local _, done = dirs(run); return require("lookout.jobs").store({ sys = sys, dir = done }) end
local function lockpath(run, name) return store(run).pdir .. "/" .. name .. ".lock" end
local function locked(run, name)
  local p = lockpath(run, name)
  local marker, why = sys.read_checked(p)
  if name == "adguard" and not marker and why ~= "missing" then return true end
  local pid = tonumber((marker or ""):match("^pid (%d+)") or "")
  if pid then
    local alive, errno = sys.kill(pid, 0)
    -- Only ESRCH proves that a previous worker is gone.
    if name == "adguard" then return alive or errno ~= 3 end
    return alive and true or false
  end
  local st = sys.stat(p)
  return st ~= nil and sys.time() - (st.mtime or 0) < M.START_S
end
-- The startup marker is replaced by rename, so lock a separate, permanent
-- inode in private/. Never hold this guard across spawn or the job itself.
local function guarded(S, lock, fn)
  if lock ~= "adguard" then return fn() end
  S:prepare()
  return sys.try_locked(S.pdir .. "/adguard.guard", fn)
end

-- Legacy collector writes have no worker reservation. Serialize the check
-- and write with delayed claims, including expired startup reservations.
-- A completed install/removal can release its lock before the collector
-- sees its restart flag; never use the old probe across that boundary.
function M.with_adguard_idle(run, fn)
  return guarded(store(run), "adguard", function()
    if locked(run, "adguard") or sys.exists(run .. "/setup/restart") then return nil end
    return fn()
  end)
end

function M.starter(o)
  local run, base, env = o.run, o.base, o.scriptenv or ""
  local script = o.script or (base .. "/command-job.lua")
  return function(r)
    local spec = require("lookout.commands").spec(r.action)
    local lock = spec and type(spec.background) == "string" and spec.background or nil
    local function refuse(why)
      M.record(run, r.id, { ok = false, error = why }, r.action)
      return true
    end
    local S = store(run)
    local handled = guarded(S, lock, function()
      if lock and locked(run, lock) then return refuse(lock == "adguard" and "adguard_busy" or "busy") end
      if lock == "adguard" then
        local op = r.action == "adguard_filter" and r.args.request.action
        if op == "queries" or op == "permission" or r.action == "adguard_install" or r.action == "adguard_remove"
            or (r.action == "adguard_connection" and r.args.connection.action ~= "status") then
          if not clear_window(run) then return refuse("adguard_storage") end
        end
        if op == "queries" and (not o.queries_ok or not o.queries_ok() or not grant(run, r.id)) then
          return refuse("adguard_privacy")
        end
      end
      if not S:put_secret(r.id, { action = r.action, args = r.args, lock = lock }) then
        if lock == "adguard" then return refuse("adguard_storage") end
        return false
      end
      if lock and not sys.writef(lockpath(run, lock), "start " .. r.id) then
        S:take_secret(r.id)
        return refuse(lock == "adguard" and "adguard_storage" or "spool")
      end
      return "spawn"
    end)
    if handled == nil then
      M.record(run, r.id, { ok = false, error = "adguard_busy" }, r.action)
      return true
    end
    if handled ~= "spawn" then return handled end
    sys.exec(env .. "LOOKOUT_RUN='" .. run .. "' LOOKOUT_BASE='" .. base .. "' lua '" .. script .. "' " .. r.id .. " </dev/null >/dev/null 2>&1 &")
    return true
  end
end
-- command-job.lua: the request, once (the file is deleted); its lock now names this process
function M.claim(run, id)
  local r = store(run):take_secret(id)
  if type(r) ~= "table" then return nil end
  if type(r.lock) == "string" and r.lock:match("^[%w_]+$") then
    local p = lockpath(run, r.lock)
    local owner
    local pid = "pid " .. sys.getpid()
    if r.lock == "adguard" then pid = pid .. " " .. id end
    if not guarded(store(run), r.lock, function()
      owner = sys.readf(p)
      return owner == "start " .. id and sys.writef(p, pid)
    end) then
      -- A delayed job can lose its startup reservation after START_S.
      local err = r.lock == "adguard" and "adguard_storage" or "spool"
      if r.lock == "adguard" and owner and owner ~= "start " .. id
          and (owner:match("^start [%w%-]+$") or owner:match("^pid %d+$") or owner:match("^pid %d+ [%w%-]+$")) then err = "adguard_busy" end
      M.record(run, id, { ok = false, error = err }, r.action)
      return nil
    end
    if r.lock == "adguard" then r.owner = pid end
  else r.lock = nil end
  return r
end
function M.release(run, r)
  if not (r and r.lock) then return end
  local p = lockpath(run, r.lock)
  if r.lock ~= "adguard" then return sys.remove(p) end
  return guarded(store(run), r.lock, function()
    if r.owner and sys.readf(p) == r.owner then return sys.remove(p) end
  end)
end

function M.prune(run)
  local _, done = dirs(run)
  require("lookout.jobs").prune(sys, done, M.KEEP_S, "^[^.]") -- leave permit cleanup to clear_window
end

-- Collector side, once per cycle: run every pending request through handlers[action](args, req)
-- (commands.run: a handler returns a result table (or true), or nil and an error string; it may
-- raise; an action with no handler is refused with "unsupported"). Returns the number seen.
local lastprune = 0
function M.process(run, handlers, o)
  local cmd, done = dirs(run)
  if not sys.lstat(cmd) then return 0 end   -- no spool (tarball install as root): nothing to do
  if sys.lstat(permit(run) .. ".revoked") then finish_revocation(run) end
  local window = sys.readf(permit(run))
  if window and not active(window) then clear_window(run) end
  local reqs, bad = M.take(run)
  local now = sys.time()
  if #reqs + #bad == 0 then
    if now - lastprune >= M.KEEP_S then lastprune = now; M.prune(run) end
    return 0
  end
  if not sys.lstat(done) then sys.mkdir(done) end
  for _, b in ipairs(bad) do record(done, b.id, false, b.error) end
  local CMD = require "lookout.commands"
  for _, r in ipairs(reqs) do
    local spec = CMD.spec(r.action)
    if o and o.collector and o.collector.reset_restart then
      record(done, r.id, false, "History is being reset. Retry after the restart.")
    elseif spec and spec.excludes == "adguard" then
      local out = M.with_adguard_idle(run, function()
        return CMD.run(handlers and handlers[r.action], r.args, r)
      end) or {ok=false, error="adguard_busy"}
      record(done, r.id, out.ok, out.error, out.result, r.action)
    elseif (r.action == "reset_all" or r.action == "erase_history" or
        (r.action == "device_privacy" and r.args.enabled)) and not clear_window(run) then
      record(done, r.id, false, "adguard_storage", nil, r.action)
    elseif not (o and o.start and spec and spec.background and o.start(r)) then
      local out = CMD.run(handlers and handlers[r.action], r.args, r)
      record(done, r.id, out.ok, out.error, out.result, r.action)
    end
  end
  return #reqs + #bad
end

return M
