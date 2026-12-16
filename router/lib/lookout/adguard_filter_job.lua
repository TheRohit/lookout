-- One background command, serialized with connection changes and the installer.
-- Only a server-side connection can select the destination. Never forward an
-- arbitrary management path, raw API response, exception or saved credential.
local sys = require "lookout.sys"
local links = require "lookout.adguard_connection"
local filters = require "lookout.adguard_filters"
local api = require "lookout.probes.adguard"
local permits = require "lookout.query_permit"
local M = {}
M.KINDS = { filter_request = function(a)
  if type(a) == "table" and (a.action == "policies" or a.action == "policy") then
    return require("lookout.adguard_policies").validate(a)
  end
  return filters.validate(a)
end }
M.COMMANDS = { adguard_filter = { args = { request = "filter_request" }, queue = true, background = "adguard",
  private = true, admit = permits.admit, guard = permits.guard } }

local function connection(cfg)
  if sys.replay or cfg.topology == "ap" or cfg.role == "feeder" then return nil, "adguard_unsupported" end
  if not cfg.adguard_managed then return links.load(cfg) end
  local c = api.conf(cfg)
  if c.url ~= api.DEFAULT_URL or not c.user or not c.pass or c.pass == "" then return nil, "adguard_unsupported" end
  return { url = c.url, user = c.user, password = c.pass, managed = true, editable = true }
end

local function read(ctx, c)
  local st, why = links.get(ctx, c, "/control/status")
  if not st then return nil, why end
  local observed = sys.now()
  local f, err = links.get(ctx, c, "/control/filtering/status")
  if not f then return nil, err end
  local ms = st.protection_disabled_duration
  if not st.protection_enabled and type(ms) == "number" and ms > 0 and observed + ms / 1000 <= sys.now() then
    st, why = links.get(ctx, c, "/control/status")
    if not st then return nil, why end
    observed = sys.now()
  end
  local binding = (c.generation or "legacy") .. "\0" .. c.url .. "\0" .. c.user
  local doc, reason = filters.status(st, f, c.managed == true, c.editable == true, binding, observed)
  if not doc then return nil, reason end
  if not c.managed then doc.url = c.url end
  if not c.managed and c.editable then doc.grant_rev = links.grant_rev(c) end
  if not c.editable then doc.rules, doc.rules_locked = {}, true end
  return doc, f
end

-- A forwarded or recycled address cannot reliably identify a private device.
-- Never show query history if any device opted out or privacy state is uncertain.
local function privacy_ok(cfg)
  -- A fresh install has no privacy file until the first opt-in. Absence
  -- is only meaningful with the collector's live empty-map permit and
  -- positive evidence that we are reading the active data directory.
  local store = require("lookout.store")
  local st = store.attach(cfg)
  if not st or st.fallback ~= false or st.path ~= cfg.data_dir then return false end
  local dir = sys.stat(cfg.data_dir)
  if not dir or dir.type ~= "dir" then return false end
  if st.mode == "usb" then
    local marker = sys.readf(cfg.data_dir .. "/" .. store.MARKER)
    if not marker or marker:gsub("%s+$", "") ~= tostring(cfg.router_id or "lookout") then return false end
  elseif st.mode ~= "ram" and st.mode ~= "flash" then return false end
  local path = cfg.data_dir .. "/privacy.json"
  local raw, why = sys.read_checked(path)
  if not raw then return why == "missing" and not sys.lstat(path) end
  return raw:match("^%s*{%s*}%s*$") or raw:match("^%s*%[%s*%]%s*$")
end
local function queries(ctx, c, a, id)
  if not c.editable then return nil, "adguard_readonly" end
  local function permitted()
    return id and permits.allowed(ctx.run, id) and privacy_ok(ctx.cfg)
  end
  local cfg = ctx.cfg
  if not permitted() then return nil, "adguard_privacy" end
  -- Fetch a fixed window and search locally. Never send search text, user
  -- identifiers or dashboard parameters as part of a URL or command line.
  local result, why = links.get(ctx, c, "/control/querylog?limit=50")
  if not result then return nil, why end
  if type(result.data) ~= "table" then return nil, "adguard_unreachable" end
  local needle, rows = (a.search or ""):lower(), {}
  for i, e in ipairs(result.data) do
    if i > 50 then break end
    local q = type(e) == "table" and e.question
    local d = type(q) == "table" and type(q.name) == "string" and q.name:lower():gsub("%.$", "")
    local ts = d and api.parse_time(e.time)
    if ts and #d <= 253 and d:match("^[a-z0-9_.%-]+$") and d:find(needle, 1, true) then
      local row = { domain = d, ts = math.floor(ts), blocked = api.blocked(e.reason) }
      if cfg.per_device_domains == true and type(e.client) == "string" and #e.client <= 45
        and e.client:match("^[%x.:]+$") and e.client:find("[.:]") then row.client = e.client end
      -- Prefer a name recorded by the resolver for this client ID. Never
      -- join old queries to the router's current owner of an IP address.
      local info = e.client_info
      if row.client and type(e.client_id) == "string" and e.client_id ~= ""
          and type(info) == "table" and type(info.name) == "string" and #info.name <= 128
          and not info.name:find("%c") then row.device = info.name end
      rows[#rows+1] = row
    end
  end
  if not permitted() then return nil, "adguard_privacy" end
  return { ok = true, queries = rows }
end

local function run(ctx, a, id)
  local c, why = connection(ctx.cfg)
  if not c then return nil, why or "adguard_unsupported" end
  -- Revocation depends only on the local grant. Never contact a server
  -- (or clear a newer grant from another tab) to make it read-only.
  if a.action == "permission" and not a.enabled then
    if c.managed then return nil, "adguard_unsupported" end
    if not c.editable or a.rev ~= links.grant_rev(c) then return nil, "adguard_stale" end
    local ok, err = links.permission(ctx.cfg, c, false)
    if not ok then return nil, err end
    return {ok=true, editable=false, permission_saved=true, revoked=true}
  end
  if a.action == "queries" then return queries(ctx, c, a, id) end
  if a.action == "policies" or a.action == "policy" then
    if not c.editable then return nil, "adguard_readonly" end
    return require("lookout.adguard_policies").run(ctx, c, a)
  end
  local doc, f = read(ctx, c)
  if not doc then return nil, f end
  if a.action == "status" then return doc end
  if not filters.current(a.rev, doc) then return nil, "adguard_stale" end
  if a.action == "permission" then
    if c.managed then return nil, "adguard_unsupported" end
    local ok, err = links.permission(ctx.cfg, c, true)
    if not ok then return nil, err end
    local loaded, fresh = pcall(read, ctx, c)
    if not loaded or not fresh then
      return {ok=true, permission_saved=true, editable=a.enabled, status_unavailable=true}
    end
    fresh.permission_saved = true
    return fresh
  end
  if not c.editable then return nil, "adguard_readonly" end
  local plan, reason = filters.plan(a, doc, f)
  if not plan then return nil, reason end
  -- Never retry POST, including on timeout. The write may have reached the
  -- server. Only a fresh read-back of the intended change can indicate success.
  local reply, failure = links.post(ctx, c, plan.path, plan.body)
  if not reply then return nil, failure or "adguard_unverified" end
  local fresh, raw = read(ctx, c)
  if not fresh or not plan.verify(fresh, raw) then return nil, "adguard_unverified" end
  if a.action == "refresh" then
    local n = reply.updated
    if type(n) ~= "number" or n < 0 or n % 1 ~= 0 then return nil, "adguard_unverified" end
    -- Zero also covers all downloads failing on v0.107.57.
    fresh.updated, fresh.updates_confirmed = n, n > 0
  end
  return fresh
end

function M.handlers(ctx)
  return { adguard_filter = function(args, req)
    local ok, doc, err = pcall(run, ctx, args.request, req and req.id)
    if not ok then return nil, "adguard_unverified" end
    if not doc then return nil, err end
    return doc
  end }
end
return M
