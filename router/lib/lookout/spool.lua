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
--   process(run, handlers) -> n                take, run handlers[action](args, req), record results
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
  return string.format("%d-%d-%d-%06x", sys.time(), sys.getpid(), seq, r % 0x1000000)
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
  if not sys.writef(cmd .. "/" .. id .. ".json", body) then return nil, "spool" end
  return id
end

-- The outcome of a request, once the collector has run it; nil while it is pending (or unknown).
function M.result(run, id)
  if not validid(id) then return nil end
  local _, done = dirs(run)
  return sys.loadjson(done .. "/" .. id .. ".json", nil)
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
  sys.writef(done .. "/" .. id .. ".json", sys.json.stringify({ id = id, action = action, ok = ok, error = err, result = res, ts = sys.time() }))
end

function M.prune(run)
  local _, done = dirs(run)
  require("lookout.jobs").prune(sys, done, M.KEEP_S)
end

-- Collector side, once per cycle: run every pending request through handlers[action](args, req)
-- (commands.run: a handler returns a result table (or true), or nil and an error string; it may
-- raise; an action with no handler is refused with "unsupported"). Returns the number seen.
local lastprune = 0
function M.process(run, handlers)
  local cmd, done = dirs(run)
  if not sys.lstat(cmd) then return 0 end   -- no spool (tarball install as root): nothing to do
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
    local o = CMD.run(handlers and handlers[r.action], r.args, r)
    record(done, r.id, o.ok, o.error, o.result, r.action)
  end
  return #reqs + #bad
end

return M
