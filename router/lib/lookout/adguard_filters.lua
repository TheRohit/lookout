-- No I/O here: project a full snapshot and plan one conditional upstream write.
local sha = require "lookout.sync.sha256"
local parse_time = require("lookout.probes.adguard").parse_time
local sys = require "lookout.sys"
local M = {}
local INVALID, PRIVATE, UNSUPPORTED = "adguard_invalid", "adguard_private", "adguard_unsupported"
local function bool(x) return type(x) == "boolean" end
local function uint(x, max) return type(x) == "number" and x >= 0 and x <= max and x % 1 == 0 end
local function string_ok(x, n) return type(x) == "string" and #x <= n and not x:find("%c") end
local function digest(x) return type(x) == "string" and #x == 64 and not x:find("[^0-9a-f]") end
local function array(t, max)
  if type(t) ~= "table" or #t > max then return false end
  local n = 0
  for k in pairs(t) do
    if not uint(k, #t) or k == 0 then return false end
    n = n + 1
  end
  return n == #t
end

local function hostname(s)
  if not string_ok(s, 253) or not s:match("%.[a-z][a-z]+$") or s:find("..", 1, true) or s:sub(1,1) == "." then return false end
  for label in s:gmatch("[^.]+") do
    if #label > 63 or label:find("[^a-z0-9%-]") or label:match("^%-") or label:match("%-$") then return false end
  end
  return true
end

-- Exact catalog only for downloads. AdGuard, not Lookout, resolves hosts and
-- follows redirects: trust its network/DNS and the registry operator. This is
-- not an egress firewall. Both catalog entries contain blocking rules.
local catalog = {
  ["https://adguardteam.github.io/HostlistsRegistry/assets/filter_1.txt"] = true,
  ["https://adguardteam.github.io/HostlistsRegistry/assets/filter_2.txt"] = true,
}

-- Syntax alone is sufficient only for display, duplicate checks and removal.
local reserved = {localhost=true, localdomain=true, ["local"]=true, lan=true, internal=true,
  home=true, arpa=true, onion=true, test=true, invalid=true, example=true, corp=true}
-- The legacy Update action and boot refresh must obey the same download policy.
function M.can_refresh(lists)
  if not array(lists, 256) then return false end
  for _, l in ipairs(lists) do
    if type(l) ~= "table" or not bool(l.enabled) or (l.enabled and not catalog[l.url]) then return false end
  end
  return true
end

local function public_url(url)
  if not string_ok(url, 2048) or url:find("[^A-Za-z0-9%.%_~:/%-]") then return nil end
  local host, path = url:match("^https://([^/]+)(.*)$")
  if not host then return nil end
  host = host:lower()
  if not hostname(host) or reserved[host:match("([^.]+)$")] then return nil end
  return "https://" .. host .. path
end

local function sensitive(s)
  local v = s:lower()
  return v:find("://", 1, true) or v:find("[%w_.%-]@") or v:find("password") or v:find("bearer%s")
    or v:find("token%s*[:=]") or v:find("secret%s*[:=]") or v:find("key%s*[:=]") or v:find("passwd")
    or v:find("pass%s*[:=]") or v:find("authorization%s*:") or v:find("user%s*[:=]")
end
local function safe_name(s)
  return string_ok(s, 128) and s:find("%S") and not s:find("[/\\@?#:]") and not sensitive(s)
end
local function rules_copy(t)
  if not array(t, 256) then return nil end
  local out, bytes = {}, math.max(0, #t - 1)
  for i, line in ipairs(t) do
    if type(line) ~= "string" then return nil end
    bytes = bytes + #line
    if bytes > 8192 or line:find("[%z\1-\8\10-\31\127]") or sensitive(line) then return nil end
    out[i] = line
  end
  return out
end

function M.validate(a)
  if type(a) ~= "table" then return nil, INVALID end
  local op = a.action
  local c = {action=op}
  if op ~= "status" and op ~= "queries" then
    if not digest(a.rev) then return nil, INVALID end
    c.rev = a.rev
  end
  if op == "queries" then
    if a.search ~= nil and not string_ok(a.search, 253) then return nil, INVALID end
    c.search = a.search
  elseif op == "permission" or op == "protection" or op == "toggle" then
    if not bool(a.enabled) then return nil, INVALID end
    c.enabled = a.enabled
    if op == "protection" and not a.enabled and (a.minutes == 5 or a.minutes == 30 or a.minutes == 60) then c.minutes = a.minutes end
    if op == "toggle" and digest(a.id) then c.id = a.id end
    if op == "toggle" and not c.id then return nil, INVALID end
  elseif op == "remove" then
    if not digest(a.id) then return nil, INVALID end
    c.id = a.id
  elseif op == "refresh" or op == "add" then
    if not bool(a.allow) then return nil, INVALID end
    c.allow = a.allow
    if op == "add" then
      if not safe_name(a.name) then return nil, INVALID end
      c.name, c.url = a.name, a.url
      if a.allow or type(a.url) ~= "string" or not catalog[a.url] then return nil, PRIVATE end
    end
  elseif op == "domain" then
    if type(a.domain) ~= "string" or not hostname(a.domain:lower()) or
        (a.mode ~= "block" and a.mode ~= "allow" and a.mode ~= "clear") then return nil, INVALID end
    c.domain, c.mode = a.domain:lower(), a.mode
  elseif op == "rules" then
    c.rules = rules_copy(a.rules)
    if not c.rules then return nil, INVALID end
  elseif op ~= "status" then return nil, INVALID end
  for k in pairs(a) do if c[k] == nil then return nil, INVALID end end
  return c
end

local function group(f, allow)
  if allow then return f.whitelist_filters or {} end
  return f.filters
end

function M.status(st, f, managed, editable, binding, observed)
  if type(st) ~= "table" or type(f) ~= "table" or not bool(st.protection_enabled) or not bool(f.enabled)
      or type(binding) ~= "string" or binding == "" or not bool(managed) or not bool(editable)
      or not array(f.filters, 256) or (f.whitelist_filters ~= nil and not array(f.whitelist_filters, 256)) then return nil, UNSUPPORTED end
  local d = {ok=true, managed=managed, editable=managed or editable, protection=st.protection_enabled,
    filtering=f.enabled, lists={}, rules=rules_copy(f.user_rules)}
  if not d.rules then d.rules, d.rules_locked = {}, true end
  local ms = st.protection_disabled_duration or 0
  if not uint(ms, 9007199254740991) or (f.interval ~= nil and not uint(f.interval, 4294967295)) then return nil, UNSUPPORTED end
  if not d.protection and ms > 0 then d.paused_until = (observed or sys.now()) + ms / 1000 end
  -- Length framing, not object serialization: JSON key order is unstable.
  local parts = {}
  local function put(v)
    local s = tostring(v)
    parts[#parts+1] = #s .. ":" .. s
  end
  put(binding); put(managed); put(d.editable); put(d.protection); put(d.paused_until ~= nil); put(f.enabled)
  put(f.interval); put(d.rules_locked)
  local seen = {}
  for _, allow in ipairs({false,true}) do
    local lists, by_url = group(f, allow), {}
    put(#lists)
    for _, l in ipairs(lists) do
      if type(l) ~= "table" or not bool(l.enabled) or not uint(l.id, 9007199254740991)
          or not string_ok(l.url, 4096) or l.url == "" or type(l.name) ~= "string"
          or not uint(l.rules_count, 4294967295) then return nil, UNSUPPORTED end
      local key = string.format("%.0f", l.id)
      local id = sha.hex(binding .. ":" .. key)
      if seen[id] then return nil, UNSUPPORTED end
      seen[id] = true
      put(key); put(l.url); put(l.name); put(l.enabled); put(l.rules_count)
      local t = parse_time(l.last_updated)
      local supported = public_url(l.url) ~= nil
      local named = supported and not not safe_name(l.name)
      d.lists[#d.lists+1] = {id=id, name=named and l.name or "", enabled=l.enabled, allow=allow, count=l.rules_count,
        can_toggle=named and catalog[l.url] == true, can_remove=supported, can_refresh=catalog[l.url] == true,
        updated=t and t > 0 and math.floor(t) or nil}
      -- Upstream mutations select by (list type, exact URL), not ID.
      local row, prior = d.lists[#d.lists], by_url[l.url]
      if prior then
        prior.can_toggle, prior.can_remove = false, false
        row.can_toggle, row.can_remove = false, false
      end
      by_url[l.url] = row
    end
  end
  if array(f.user_rules, 65536) then
    for _, line in ipairs(f.user_rules) do if type(line) == "string" then put(line) end end
  end
  d.rev = sha.hex(table.concat(parts))
  -- Keep the 64-hex wire format. A timed revision carries the absolute
  -- deadline separately so second-boundary jitter needn't invalidate it.
  if d.paused_until then
    d.rev = d.rev:sub(1, 52) .. string.format("%012x", math.floor(d.paused_until))
  end
  return d
end

function M.current(rev, d)
  if rev == d.rev then return true end
  return d.paused_until ~= nil and digest(rev) and rev:sub(1,52) == d.rev:sub(1,52)
    and math.abs(tonumber(rev:sub(53),16) - math.floor(d.paused_until)) <= 3
end

local function write(path, body, verify)
  return {path="/control/" .. path, body=body, verify=verify}
end
local function set_rules(a, d)
  if d.rules_locked then return nil, PRIVATE end
  local rules = a.rules
  if a.action == "domain" then
    local block = "||" .. a.domain .. "^"
    local allow = "@@" .. block
    rules = {}
    for _, line in ipairs(d.rules) do
      local lower = line:lower()
      local remove = lower == allow or (lower == block and a.mode ~= "unallow")
      if a.legacy and lower == "@@||" .. a.domain then remove = true end
      if not remove then rules[#rules+1] = line end
    end
    if a.mode ~= "clear" and a.mode ~= "unallow" then rules[#rules+1] = a.mode == "allow" and allow or block end
    if not rules_copy(rules) then return nil, INVALID end
  end
  return write("filtering/set_rules", {rules=rules}, function(fresh)
    if fresh.rules_locked or #fresh.rules ~= #rules then return false end
    for i, line in ipairs(rules) do if fresh.rules[i] ~= line then return false end end
    return true
  end)
end

-- Older dashboards still call adblock_allow. Only remove that exception
-- when asked to unallow; do not discard an independent block rule.
function M.allow_plan(domain, enabled, raw)
  local rules = rules_copy(raw.user_rules)
  if not rules then return nil, PRIVATE end
  local plan, why = set_rules({action="domain", domain=domain, legacy=true,
    mode=enabled and "allow" or "unallow"}, {rules=rules})
  if not plan then return nil, why end
  local function same(fresh)
    local copy = fresh and rules_copy(fresh.user_rules)
    if not copy or #copy ~= #rules then return false end
    for i,line in ipairs(rules) do if line ~= copy[i] then return false end end
    return true
  end
  return plan, same
end

local function list_plan(a, d, f)
  local target, allow
  local i = 0
  for _, white in ipairs({false,true}) do
    for _, l in ipairs(group(f, white)) do
      i = i + 1
      local url = public_url(l.url)
      if a.action == "add" and url == a.url then return nil, "adguard_duplicate" end
      if d.lists[i].id == a.id then target, allow = l, white end
      if a.action == "refresh" and a.allow == white and l.enabled and not catalog[l.url] then return nil, PRIVATE end
    end
  end
  if a.action == "refresh" then
    -- A successful refresh can legitimately update zero lists.
    return write("filtering/refresh", {whitelist=a.allow}, function(fresh) return fresh.ok == true end)
  end
  if a.action == "add" then
    if a.allow or not catalog[a.url] then return nil, PRIVATE end
    return write("filtering/add_url", {name=a.name,url=a.url,whitelist=a.allow}, function(_, raw)
      for _, l in ipairs(group(raw, a.allow)) do
        if l.url == a.url and l.name == a.name and l.enabled then return true end
      end
      return false
    end)
  end
  if not target then return nil, "adguard_stale" end
  if not public_url(target.url) then return nil, PRIVATE end
  -- The upstream API addresses a row by its exact URL and list type, not ID.
  for _, l in ipairs(group(f, allow)) do
    if l ~= target and l.url == target.url then return nil, UNSUPPORTED end
  end
  local body = {url=target.url, whitelist=allow}
  if a.action == "remove" then
    return write("filtering/remove_url", body, function(_, raw)
      for _, l in ipairs(group(raw, allow)) do
        if l.id == target.id or l.url == target.url then return false end
      end
      return true
    end)
  end
  if not catalog[target.url] or not safe_name(target.name) then return nil, PRIVATE end
  body.data = {name=target.name,url=target.url,enabled=a.enabled}
  return write("filtering/set_url", body, function(_, raw)
    for _, l in ipairs(group(raw, allow)) do
      if l.id == target.id and l.url == target.url then return l.enabled == a.enabled and l.name == target.name end
    end
    return false
  end)
end

function M.plan(a, d, f)
  if not M.current(a.rev, d) then return nil, "adguard_stale" end
  if not d.editable then return nil, "adguard_readonly" end
  local op = a.action
  if op == "protection" then
    return write("protection", {enabled=a.enabled,duration=(a.minutes or 0)*60000}, function(fresh)
      if fresh.protection ~= a.enabled then return false end
      if not a.minutes then return fresh.paused_until == nil end
      -- A previously active pause of a different length is not confirmation.
      return fresh.paused_until ~= nil and math.abs(fresh.paused_until - sys.now() - a.minutes * 60) <= 60
    end)
  elseif op == "domain" or op == "rules" then return set_rules(a, d)
  elseif op == "add" or op == "refresh" or op == "remove" or op == "toggle" then return list_plan(a, d, f) end
  return nil, INVALID
end
return M
