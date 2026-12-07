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
-- Public functions:
--   ACTIONS                                   action name -> { arg = kind } (the fixed list)
--   validate(action, args) -> clean | nil, why    same rules on both sides
--   submit(run, action, args) -> id | nil, why    web server side
--   result(run, id) -> { id, action, ok, error, result, ts } | nil
--   pending(run, id) -> true while the request waits for the collector (not yet taken)
--   take(run) -> { { id, action, args } }, rejected   collector side; deletes what it read
--   process(run, handlers) -> n                take, run handlers[action](args, req), record results
--   prune(run)                                 drop results older than KEEP_S
local sys = require "lookout.sys"
local M = {}

M.MAX_BYTES = 16384    -- a request larger than this is not read (a setup draft is the largest)
M.MAX_AGE_S = 120      -- a request older than this is dropped unexecuted (the user has given up)
M.PER_TICK = 16        -- requests handled per collector cycle; the rest wait for the next one
M.KEEP_S = 300         -- results are kept this long for the API to read
M.CMD, M.DONE = "cmd", "cmd-done"

-- Argument kinds. Each returns the cleaned value, or nil and a reason.
local KIND = {}
function KIND.mac(v)
  v = type(v) == "string" and v:lower() or nil
  if v and v:match("^%x%x:%x%x:%x%x:%x%x:%x%x:%x%x$") then return v end
  return nil, "mac"
end
function KIND.ip4(v)
  if type(v) ~= "string" then return nil, "ip" end
  local a, b, c, d = v:match("^(%d+)%.(%d+)%.(%d+)%.(%d+)$")
  if not d then return nil, "ip" end
  for _, o in ipairs({ a, b, c, d }) do if not o or tonumber(o) > 255 or (#o > 1 and o:sub(1, 1) == "0") then return nil, "ip" end end
  return v
end
function KIND.name(v)   -- a device name; empty clears it (api.lua rule: no control chars, <, > or ")
  if v == nil then v = "" end
  if type(v) ~= "string" and type(v) ~= "number" then return nil, "name" end
  return (tostring(v):gsub("[%c<>\"]", ""):sub(1, 40))
end
function KIND.room(v)   -- a Wi-Fi coverage room name (api.lua rule)
  local n = tostring(v or ""):gsub("[%c<>\"]", ""):gsub("^%s+", ""):gsub("%s+$", ""):sub(1, 32)
  if n == "" then return nil, "room" end
  return n
end
function KIND.domain(v)
  local d = type(v) == "string" and v:lower():gsub("^%s+", ""):gsub("%s+$", "") or ""
  if #d > 253 or not d:match("^[a-z0-9][a-z0-9%.%-_]*$") then return nil, "domain" end
  return d
end
function KIND.bool(v)
  if v == true or v == false then return v end
  return nil, "bool"
end
function KIND.band(v)
  v = tostring(v or "")
  if v == "2.4" or v == "5" or v == "6" then return v end
  return nil, "band"
end
function KIND.num(v)
  v = tonumber(v)
  if v and v == v and v > -1e9 and v < 1e9 then return v end
  return nil, "number"
end

-- setup (phase 7; setupd.lua runs these): a job id, the wizard's draft (setup.clean_draft checks
-- every field and drops the rest), the consents given and when the dnsmasq restart may happen
function KIND.job(v)
  if type(v) == "string" and #v >= 8 and #v <= 32 and v:match("^%x+$") then return v end
  return nil, "job"
end
function KIND.draft(v)
  local d, why = require("lookout.setup").clean_draft(v)
  if not d then return nil, "draft: " .. tostring(why) end
  return d
end
function KIND.consents(v)
  if type(v) ~= "table" then return nil, "consents" end
  local o = {}
  for i, c in ipairs(v) do
    if i > 16 or type(c) ~= "string" or #c > 40 or not c:match("^[%w_:%-]+$") then return nil, "consents" end
    o[#o + 1] = c
  end
  return o
end
function KIND.schedule(v)
  if type(v) ~= "table" then return nil, "schedule" end
  local w = v.dns_restart
  if w ~= nil and w ~= "now" and w ~= "04:00" and w ~= "never" then return nil, "schedule" end
  return { dns_restart = w }
end
-- remote access (plan 17, lib/lookout/remote/): which tool, which job, and its inputs
function KIND.rkind(v)
  if v == "tailscale" or v == "cloudflare" then return v end
  return nil, "kind"
end
local VERBS = { check = true, verify = true, connect = true, disconnect = true, remove = true, run_anyway = true }
function KIND.rverb(v)
  if type(v) == "string" and VERBS[v] then return v end
  return nil, "verb"
end
function KIND.hostname(v)
  if type(v) == "string" and #v <= 253 and v:match("^[%w][%w%-%.]*%.[%a][%w%-]*$") and not v:find("..", 1, true) then return v:lower() end
  return nil, "hostname"
end
function KIND.secret(v)   -- a tunnel token or an auth key: one word of URL-safe characters
  if type(v) == "string" and #v >= 8 and #v <= 4096 and v:match("^[%w%+/=_%-]+$") then return v end
  return nil, "secret"
end
function KIND.jobid(v)
  if type(v) == "string" and #v <= 64 and v:match("^[%w%-]+$") then return v end
  return nil, "job"
end
local RCONSENTS = { install = true, fw_zone = true, routes = true }
function KIND.rconsents(v)   -- remote access's consents (a fixed set; setup's are KIND.consents)
  if type(v) ~= "table" then return nil, "consents" end
  local out = {}
  for _, c in ipairs(v) do if RCONSENTS[c] then out[#out + 1] = c else return nil, "consents" end end
  return out
end
function KIND.ropts(v)   -- Tailscale options: what to make reachable (remote/tailscale.lua)
  if type(v) ~= "table" then return nil, "options" end
  local out = {}
  for _, k in ipairs({ "dashboard", "ssh", "routes" }) do
    if v[k] ~= nil then if type(v[k]) ~= "boolean" then return nil, "options" end; out[k] = v[k] end
  end
  if v.expose ~= nil then if v.expose ~= "serve" and v.expose ~= "bind" then return nil, "options" end; out.expose = v.expose end
  return out
end

-- Settings switches: { per_device_domains = true } (config.FEATURES: name -> Lua type)
function KIND.features(v)
  if type(v) ~= "table" then return nil, "features" end
  local F, o, n = require("lookout.config").FEATURES, {}, 0
  for k, x in pairs(v) do
    if type(k) ~= "string" or not F[k] then return nil, "unknown feature " .. tostring(k):gsub("[^%w_]", ""):sub(1, 40) end
    if type(x) ~= F[k] then return nil, k .. " must be a " .. F[k] end
    o[k] = x; n = n + 1
  end
  if n == 0 then return nil, "no feature given" end
  return o
end

-- Cloud sync (sync/admin.lua): a destination draft as Settings → Cloud sync sends it. Only these
-- fields, each typed and shape-checked here; sinks.check() checks them again, with the config,
-- before anything is saved.
local SINK_TEXT = { label = 40, url = 300, header = 300 }
function KIND.sinkid(v)
  if type(v) == "string" and #v >= 1 and #v <= 24 and v:match("^[%w_]+$") then return v end
  return nil, "id"
end
function KIND.sink(v)
  if type(v) ~= "table" then return nil, "sink" end
  local SINKS = require "lookout.sync.sinks"
  local o = {}
  if v.id ~= nil then local id = KIND.sinkid(v.id); if not id then return nil, "id" end; o.id = id end
  if v.type ~= nil then
    if type(v.type) ~= "string" or not SINKS.TYPES[v.type] then return nil, "type" end
    o.type = v.type
  end
  for k, max in pairs(SINK_TEXT) do
    local x = v[k]
    if x ~= nil then
      if type(x) ~= "string" or #x > max or x:find("[%c\\]") then return nil, k end
      o[k] = x
    end
  end
  if o.url and o.url ~= "" and not SINKS.parse_url(o.url) then return nil, "url" end
  if v.level ~= nil then
    local l = require("lookout.sync.levels").norm(v.level)
    if not l then return nil, "level" end
    o.level = l
  end
  if v.interval ~= nil then
    local n = tonumber(v.interval)
    if not n or n ~= n or n < 0 or n > 1e7 then return nil, "interval" end
    o.interval = math.floor(n)
  end
  if v.enabled ~= nil then
    if v.enabled == true or v.enabled == false then o.enabled = v.enabled
    elseif v.enabled == "1" or v.enabled == "0" then o.enabled = v.enabled == "1"
    else return nil, "enabled" end
  end
  return o
end
-- a token or shared secret: what sinks.save() accepts (no spaces or control characters)
function KIND.token(v)
  if type(v) == "string" and #v >= 1 and #v <= 4096 and not v:find("[%c%s]") then return v end
  return nil, "token"
end
function KIND.date(v)
  if type(v) == "string" and v:match("^%d%d%d%d%-%d%d%-%d%d$") then return v end
  return nil, "date"
end

-- The fixed list (plan section 10: block, unblock, kick, capture, ad block on/off/update/allow,
-- rename, settings). A trailing "?" makes an argument optional. Arguments not listed are dropped.
-- setup_* are the wizard's (phase 7); features and sync_* are Settings (api.lua sends them here
-- when it runs unprivileged, actions.lua runs them).
M.ACTIONS = {
  block = { mac = "mac" },
  unblock = { mac = "mac" },
  kick = { mac = "mac" },
  rename = { mac = "mac", name = "name?" },
  capture = { mac = "mac", ip = "ip4" },
  adblock = { on = "bool" },
  adblock_update = {},
  adblock_allow = { domain = "domain", allow = "bool?" },
  wifi_save = { room = "room", band = "band?", sig = "num?", link = "num?", rt = "num?", dev = "mac?", only = "bool?" },
  wifi_del = { room = "room" },
  reload = {},
  features = { set = "features" },
  sync_apply = { sink = "sink", token = "token?", consents = "consents?" },
  sync_remove = { id = "sinkid", forget_queue = "bool?" },
  sync_test = { sink = "sink", token = "token?" },
  sync_history = { from = "date?" },
  setup_detect = {},
  setup_apply = { job = "job", draft = "draft", consents = "consents?", schedule = "schedule?" },
  setup_retry = { job = "job" },
  setup_skip = { job = "job" },
  -- remote access (lib/lookout/remote/handlers.lua): long work runs as a background job
  remote_apply = { kind = "rkind", options = "ropts?", consents = "rconsents?", token = "secret?", hostname = "hostname?" },
  remote_job = { kind = "rkind", verb = "rverb", uninstall = "bool?", hostname = "hostname?" },
  remote_authkey = { kind = "rkind", job = "jobid", authkey = "secret" },
  remote_logs = { kind = "rkind" },
}

function M.validate(action, args)
  local spec = type(action) == "string" and M.ACTIONS[action]
  if not spec then return nil, "action" end
  if args ~= nil and type(args) ~= "table" then return nil, "args" end
  args = args or {}
  local out = {}
  for k, kind in pairs(spec) do
    local opt = kind:sub(-1) == "?"
    if opt then kind = kind:sub(1, -2) end
    local v = args[k]
    if v == nil and opt then
      -- absent optional argument
    else
      local c, why = KIND[kind](v)
      if c == nil then return nil, why or k end
      out[k] = c
    end
  end
  return out
end

local function dirs(run) run = run:gsub("/+$", ""); return run .. "/" .. M.CMD, run .. "/" .. M.DONE end
M.dirs = dirs

local seq = 0
local function newid()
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
  local clean, why = M.validate(action, args)
  if not clean then return nil, why end
  local cmd = dirs(run)
  local id = newid()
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
        local clean, why = M.validate(j.action, j.args)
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
  local now = sys.time()
  for _, n in ipairs(sys.ls(done)) do
    local p = done .. "/" .. n
    local st = sys.lstat(p)
    if st and now - (st.mtime or 0) > M.KEEP_S then sys.remove(p) end
  end
end

-- Collector side, once per cycle: run every pending request through handlers[action](args, req).
-- A handler returns a result table (or true), or nil and an error string; it may raise. Actions
-- with no handler are refused with "unsupported". Returns the number of requests seen.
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
  for _, r in ipairs(reqs) do
    local h = handlers and handlers[r.action]
    if not h then record(done, r.id, false, "unsupported", nil, r.action)
    else
      local ok, res, err = pcall(h, r.args, r)
      if not ok then record(done, r.id, false, "failed: " .. tostring(res):sub(1, 200), nil, r.action)
      elseif res == nil or res == false then record(done, r.id, false, tostring(err or "failed"), nil, r.action)
      else record(done, r.id, true, nil, type(res) == "table" and res or nil, r.action) end
    end
  end
  return #reqs + #bad
end

return M
