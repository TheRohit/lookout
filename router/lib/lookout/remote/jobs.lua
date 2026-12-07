-- remote/jobs: long remote-access actions (install, sign-in, verification) run as a root
-- background process (remote-job.lua) so the collector's 2-second cycle never waits on them.
--
--   <run>/remote/                 root, group web user, 0750: job progress the API reads
--     job-<id>.json               { id, kind, verb, done, ok, steps: [ { id, text, status, detail } ],
--                                   auth_url?, result?, needs?, error?, t0, t1 }
--     <kind>.lock                 the job id running for that kind (one at a time)
--     probe-<nonce>               a verification nonce the API answers on /api/remote/probe
--   <run>/remote/private/         root only, 0700: the request of a job that is about to start
--                                 (it may hold a tunnel token or an auth key; deleted on start)
--
--   start(E, verb, kind, args, id) -> id | nil, why      root side (spool handler)
--   read(E, id) -> job | nil                             any side
--   running(E, kind) -> id | nil
--   J = open(E, id) in the job process: J:step(id, status, detail), J:set(k, v), J:finish(ok, err)
local C = require "lookout.remote.common"
local M = {}

M.STALE_S = 1800   -- a lock older than this with no live process is ignored

local function validid(id) return type(id) == "string" and #id <= 64 and id:match("^[%w%-]+$") ~= nil end
M.validid = validid

function M.prepare(E)
  local sys = E.sys
  if not sys.lstat(E.pdir) then
    sys.mkdir(E.pdir)
    sys.exec("chmod 0700 '" .. E.pdir .. "'")
    local g = C.clean(E.web_user)
    if g and g ~= "root" then sys.exec("chown root:" .. g .. " '" .. E.rdir .. "' 2>/dev/null; chmod 0750 '" .. E.rdir .. "'") end
  end
end

function M.read(E, id)
  if not validid(id) then return nil end
  return E.sys.loadjson(E.rdir .. "/job-" .. id .. ".json", nil)
end

function M.running(E, kind)
  local sys = E.sys
  local id = (sys.readf(E.rdir .. "/" .. kind .. ".lock") or ""):match("^([%w%-]+)")
  if not id then return nil end
  local j = M.read(E, id)
  if not j or j.done then return nil end
  local pid = tonumber(j.pid)
  if pid and sys.kill(pid, 0) then return id end
  if not pid and sys.time() - (j.t0 or 0) < 30 then return id end   -- starting
  if sys.time() - (j.t0 or 0) > M.STALE_S or pid then
    j.done, j.ok, j.error = true, false, "stopped"
    sys.writef(E.rdir .. "/job-" .. id .. ".json", sys.json.stringify(j))
    return nil
  end
  return id
end

-- the steps a verb shows before it runs (texts come from the kind module)
function M.start(E, verb, kind, args, id, steps)
  local sys = E.sys
  if not validid(id) then return nil, "id" end
  M.prepare(E)
  local busy = M.running(E, kind)
  if busy then return nil, "busy" end
  local j = { id = id, kind = kind, verb = verb, done = false, steps = steps or {}, t0 = sys.time() }
  sys.writef(E.rdir .. "/job-" .. id .. ".json", sys.json.stringify(j))
  sys.writef(E.pdir .. "/" .. id .. ".json", sys.json.stringify({ verb = verb, kind = kind, args = args or {} }))
  sys.writef(E.rdir .. "/" .. kind .. ".lock", id)
  local env = "LOOKOUT_RUN='" .. E.run .. "' LOOKOUT_BASE='" .. E.base .. "' "
  sys.exec(env .. "lua '" .. E.base .. "/remote-job.lua' " .. id .. " </dev/null >/dev/null 2>&1 &")
  return id
end

-- in the job process
local J = {}
J.__index = J
function M.open(E, id)
  local sys = E.sys
  local j = M.read(E, id)
  if not j then return nil end
  local req = sys.loadjson(E.pdir .. "/" .. id .. ".json", nil)
  sys.remove(E.pdir .. "/" .. id .. ".json")   -- secrets live only in this process from here on
  j.pid = sys.getpid()
  local self = setmetatable({ E = E, j = j, req = req }, J)
  self:save()
  return self
end
function J:save() self.E.sys.writef(self.E.rdir .. "/job-" .. self.j.id .. ".json", self.E.sys.json.stringify(self.j)) end
-- detail: one plain sentence for the page; tech: command output or names, shown in a details
-- disclosure (already masked)
function J:step(id, status, detail, text, tech)
  local s
  for _, x in ipairs(self.j.steps) do if x.id == id then s = x end end
  if not s then s = { id = id, text = text or id }; self.j.steps[#self.j.steps + 1] = s end
  s.status = status
  if text then s.text = text end
  s.detail = detail
  s.tech = tech
  self:save()
end
function J:set(k, v) self.j[k] = v; self:save() end
function J:finish(ok, err, result)
  self.j.done, self.j.ok, self.j.error, self.j.t1 = true, ok and true or false, err, self.E.sys.time()
  if result ~= nil then self.j.result = result end
  for _, s in ipairs(self.j.steps) do if s.status == "pending" or s.status == "running" then s.status = "skipped" end end
  self:save()
  local lock = self.E.rdir .. "/" .. self.j.kind .. ".lock"
  if (self.E.sys.readf(lock) or ""):match("^([%w%-]+)") == self.j.id then self.E.sys.remove(lock) end
  -- the page shows how the last action ended, even after a reload
  if self.j.verb ~= "check" then self.E.sys.writef(self.E.rdir .. "/last-" .. self.j.kind, self.j.id) end
end

-- the last finished job of a kind (not checks), for a day
function M.last(E, kind)
  local id = (E.sys.readf(E.rdir .. "/last-" .. kind) or ""):match("^([%w%-]+)")
  local j = id and M.read(E, id)
  if not j or not j.done or E.sys.time() - (j.t1 or 0) > 86400 then return nil end
  j.pid = nil
  return j
end

-- the body of remote-job.lua: open the job, run the verb, record the outcome. Raises on a bug
-- (remote-job.lua catches it); no pcall in here, so a test can run it in a coroutine.
local MODS = { tailscale = "lookout.remote.tailscale", cloudflare = "lookout.remote.cloudflare" }
function M.run(E, id)
  local Jo = M.open(E, id)
  if not Jo then return nil, "no such job" end
  if not Jo.req or not MODS[Jo.j.kind] then Jo:finish(false, "request"); return Jo end
  local mod = require(MODS[Jo.j.kind])
  if Jo.req.verb == "check" then
    local chk = mod.check(E)
    E.sys.writef(E.rdir .. "/check-" .. Jo.j.kind .. ".json", E.sys.json.stringify(chk))
    Jo:finish(true, nil, chk)
    return Jo
  end
  mod.job(Jo, E, Jo.req.verb, Jo.req.args or {})
  if not Jo.j.done then Jo:finish(false, "unfinished") end
  return Jo
end

-- remove finished jobs older than a day
function M.prune(E)
  local sys = E.sys
  for _, n in ipairs(sys.ls(E.rdir)) do
    local p = E.rdir .. "/" .. n
    local st = sys.lstat(p)
    if st and (n:match("^job%-") or n:match("^probe%-")) and sys.time() - (st.mtime or 0) > (n:match("^probe") and 300 or 86400) then sys.remove(p) end
  end
end

return M
