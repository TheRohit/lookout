-- remote/api: /api/remote/<name> for api.lua (plan 17.7). Runs as the web server's user.
-- Everything that changes the router goes through the root command spool (remote_* actions in
-- spool.lua, run by remote/handlers.lua); on a tarball install, which has no spool and runs the
-- API as root, the same handlers run in-process.
--
--   GET  status                 { tailscale, cloudflare, firmware, pkg_manager, port, checks }
--   GET  check?kind=[&refresh=1]  the cached check, or { job } for a fresh one (job result = check)
--   POST plan { kind, options, hostname }     { actions: [ { id, text, impact, consent } ], consents }
--   POST apply { kind, options, consents, token?, hostname? }   { job }
--   GET  job?id=                { id, kind, verb, done, ok, steps, auth_url?, needs?, needs_url?, result?, error? }
--   POST verify { kind, hostname? }  connect | disconnect | run_anyway { kind }  remove { kind, uninstall }   { job }
--   POST authkey { kind: "tailscale", job, authkey }   { ok }
--   GET  logs?kind=             { lines }   (masked)
--   GET  probe?n=<nonce>        no login: { lookout_probe: nonce } while a verification is running
-- Tokens and auth keys go in and never come back out.
local C = require "lookout.remote.common"
local JOBS = require "lookout.remote.jobs"
local SPOOL = require "lookout.spool"
local M = {}

M.CHECK_FRESH_S = 600
M.WAIT_S = 6

local function mod(kind) return require("lookout.remote." .. kind) end

local function lock_job(E, kind)
  local id = (E.sys.readf(E.rdir .. "/" .. kind .. ".lock") or ""):match("^([%w%-]+)")
  local j = id and JOBS.read(E, id)
  if j and not j.done and E.sys.time() - (j.t0 or 0) < JOBS.STALE_S then return id end
end

-- the probe answer for verify.lua: only while the job's nonce file is there (2 minutes at most)
function M.probe(E, n)
  if type(n) ~= "string" or not n:match("^%x+$") or #n ~= 32 then return "404 Not Found", { error = "not found" } end
  local st = E.sys.lstat(E.rdir .. "/probe-" .. n)
  if not st or st.type ~= "reg" or E.sys.time() - (st.mtime or 0) > 120 then return "404 Not Found", { error = "not found" } end
  return "200 OK", { lookout_probe = n }
end

-- queue a spool action and wait briefly for the collector's answer
function M.submit(E, ctx, action, args)
  local sys = E.sys
  if not ctx.spool then
    -- tarball install: no spool, the API is root; run the handler here
    local R = require("lookout.remote.handlers").new({ cfg = ctx.cfg, base = ctx.base, run = E.run, sys = sys })
    local id = string.format("%d-%d-%06x", sys.time(), sys.getpid(), tonumber(C.random_hex(sys, 3), 16))
    local clean, why = SPOOL.validate(action, args)
    if not clean then return nil, why end
    local ok, res, err = pcall(R.handlers[action], clean, { id = id })
    if not ok then return nil, "failed" end
    if not res then return nil, err or "failed" end
    return res
  end
  local id, why = SPOOL.submit(E.run, action, args)
  if not id then return nil, why end
  if sys.touch then sys.touch(E.run .. "/viewer") end   -- someone is looking: the collector runs its next cycle within a second
  local t0 = sys.now()
  while sys.now() - t0 < M.WAIT_S do
    local r = SPOOL.result(E.run, id)
    if r then
      if r.ok then return r.result or { ok = true } end
      return nil, r.error or "failed"
    end
    sys.sleep(0.25)
  end
  return { queued = id }   -- the collector has not picked it up yet; a job id is the request id
end

local function status(E)
  local pl = C.platform(E)
  local out = { firmware = pl.firmware, pkg_manager = C.pkg_manager(pl), port = E.port, checks = {} }
  for _, k in ipairs({ "tailscale", "cloudflare" }) do
    out[k] = mod(k).status(E, lock_job(E, k))
    out[k].last = JOBS.last(E, k)
    local chk = E.sys.loadjson(E.rdir .. "/check-" .. k .. ".json", nil)
    if chk then out.checks[k] = chk end
  end
  return out
end

local ERR = { outside = 409, not_set_up = 409, busy = 409, vendor_firmware = 409 }
local function fail(why) return (ERR[why] and (ERR[why] .. " Conflict") or "400 Bad Request"), { error = why } end
local function job_or(res, why)
  if not res then return fail(why) end
  if res.queued then return "202 Accepted", { job = res.queued } end
  return "202 Accepted", res
end

function M.handle(name, method, q, body, ctx)
  local E = C.env({ sys = ctx.sys, cfg = ctx.cfg, base = ctx.base, run = ctx.run })
  local kind = (method == "POST" and body.kind) or q("kind")
  if name ~= "status" and name ~= "job" and not C.KINDS[kind or ""] then return "400 Bad Request", { error = "kind" } end
  if name == "status" then return "200 OK", status(E) end
  if name == "job" then
    local j = JOBS.read(E, q("id"))
    if not j then return "404 Not Found", { error = "job" } end
    j.pid = nil
    return "200 OK", j
  end
  if name == "check" then
    local chk = E.sys.loadjson(E.rdir .. "/check-" .. kind .. ".json", nil)
    if C.platform(E).firmware == "vendor" then
      return "200 OK", { kind = kind, firmware = "vendor", ok = false, why = "vendor_firmware", why_text = C.why_text(kind, "vendor_firmware"), can_install = false, installed = mod(kind).status(E).installed }
    end
    if chk and q("refresh") ~= "1" and E.sys.time() - (chk.checked_at or 0) < M.CHECK_FRESH_S then return "200 OK", chk end
    local running = lock_job(E, kind)
    if running then return "202 Accepted", { job = running } end
    return job_or(M.submit(E, ctx, "remote_job", { kind = kind, verb = "check" }))
  end
  if name == "logs" then
    local r, why = M.submit(E, ctx, "remote_logs", { kind = kind })
    if not r then return fail(why) end
    if r.queued then return "202 Accepted", { lines = {}, pending = true } end
    return "200 OK", { lines = r.lines or {} }
  end
  if method ~= "POST" then return "405 Method Not Allowed", { error = "POST" } end
  if name == "plan" then
    local chk = E.sys.loadjson(E.rdir .. "/check-" .. kind .. ".json", nil)
    local o = kind == "cloudflare" and { hostname = body.hostname } or (type(body.options) == "table" and body.options or {})
    local p = mod(kind).plan(E, o, chk)
    p.check = chk and { ok = chk.ok, why = chk.why, why_text = chk.why_text, installed = chk.installed } or nil
    return "200 OK", p
  end
  if name == "apply" then
    if kind == "cloudflare" then
      local CF = mod("cloudflare")
      local st = CF.status(E)
      if body.token ~= nil and not CF.valid_token(body.token) then return "400 Bad Request", { error = "token" } end
      if body.token == nil and not (st.managed and st.token_set) then return "400 Bad Request", { error = "token" } end
      if not require("lookout.remote.verify").valid_host(body.hostname) then return "400 Bad Request", { error = "hostname" } end
    end
    return job_or(M.submit(E, ctx, "remote_apply", { kind = kind, options = kind == "tailscale" and (body.options or {}) or nil,
      consents = type(body.consents) == "table" and body.consents or {}, token = kind == "cloudflare" and body.token or nil,
      hostname = kind == "cloudflare" and body.hostname or nil }))
  end
  if name == "authkey" then
    local r, why = M.submit(E, ctx, "remote_authkey", { kind = kind, job = body.job, authkey = body.authkey })
    if not r then return fail(why) end
    return "200 OK", { ok = true }
  end
  local VERB = { verify = "verify", connect = "connect", disconnect = "disconnect", disable = "disconnect", remove = "remove", run_anyway = "run_anyway" }
  if VERB[name] then
    return job_or(M.submit(E, ctx, "remote_job", { kind = kind, verb = VERB[name], uninstall = body.uninstall == true or nil,
      hostname = name == "verify" and body.hostname or nil }))
  end
  return "400 Bad Request", { error = "op" }
end

return M
