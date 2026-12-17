-- A client update replaces the entire persistent client. Never synthesize a
-- record from UI fields or select a client by its name, address or position.
local sys = require "lookout.sys"
local http = require "lookout.adguard_connection"
local ip4 = require("lookout.commands").KIND.ip4
local dns = require "lookout.dns_provider"
local parse_time = require("lookout.probes.adguard").parse_time
local hash = require("lookout.sync.sha256").hex
local M = {}
local INVALID, UNSUPPORTED = "adguard_invalid", "adguard_unsupported"
local function bool(v) return type(v) == "boolean" end
local function digest(v) return type(v) == "string" and #v == 64 and not v:find("[^a-f0-9]") end
local function client_id(s)
  return type(s) == "string" and #s <= 63 and s:match("^[a-z][a-z0-9%-]*$") and not s:find("%-$")
end
local function mac(s)
  return type(s) == "string" and s:match("^%x%x:%x%x:%x%x:%x%x:%x%x:%x%x$")
    and tonumber(s:sub(1,2), 16) % 2 == 0 and s ~= "00:00:00:00:00:00" and s:lower()
end
local function label(s)
  return type(s) == "string" and #s <= 128 and s:find("%S") and not s:find("[%c/\\@?#=]")
end
local function array(t, max)
  if type(t) ~= "table" or #t > max then return false end
  local n = 0
  for k in pairs(t) do
    if type(k) ~= "number" or k <= 0 or k > #t or k % 1 ~= 0 then return false end
    n = n + 1
  end
  return n == #t
end
local function service_id(s)
  return type(s) == "string" and #s <= 64 and s:match("^[a-z0-9_%-]+$")
end
local function services(t, catalog)
  if not array(t, 64) then return end
  local seen = {}
  for _, s in ipairs(t) do
    if not service_id(s) or seen[s] or (catalog and not catalog[s]) then return end
    seen[s] = true
  end
  return true
end

local flags = {"inherit","filtering","parental","safe_search","safe_browsing","inherit_services"}
function M.validate(a)
  local out = {action=a.action}
  if a.action == "policy" then
    if not digest(a.rev) or not services(a.blocked) then return nil, INVALID end
    if a.key == nil then
      if not client_id(a.client_id) then return nil, INVALID end
      out.client_id = a.client_id
    elseif digest(a.key) then out.key = a.key
    else return nil, INVALID end
    if a.dns ~= "inherit" and a.dns ~= "custom" and not dns.ENCRYPTED[a.dns] then return nil, INVALID end
    out.rev, out.blocked, out.dns = a.rev, a.blocked, a.dns
    for _, k in ipairs(flags) do
      if not bool(a[k]) then return nil, INVALID end
      out[k] = a[k]
    end
  elseif a.action ~= "policies" then return nil, INVALID end
  for k in pairs(a) do if out[k] == nil then return nil, INVALID end end
  return out
end

-- Object order and the order of the persistent clients change across reads.
-- Compare every retained field, including schedules, tags and privacy options.
local function canonical(t, depth)
  if type(t) ~= "table" then return sys.json.stringify(t) end
  if (depth or 0) > 10 then return nil end
  local parts = {}
  for k,v in pairs(t) do
    local value = canonical(v, (depth or 0)+1)
    if not value then return nil end
    parts[#parts+1] = sys.json.stringify(k) .. ":" .. value
  end
  table.sort(parts)
  return "{" .. table.concat(parts, ",") .. "}"
end

-- Only the DNS server's own DHCP database enables its MAC matching. A
-- dnsmasq reservation, Lookout's neighbor cache or a recent query cannot.
local function bindings(dhcp, ids)
  local found, used, conflicts = {}, {}, {}
  if not dhcp or dhcp.enabled ~= true then return found end
  local dynamic, static = dhcp.leases, dhcp.static_leases
  if dynamic == nil then dynamic = {} end
  if static == nil then static = {} end
  if not array(dynamic, 512) or not array(static, 512) then return found end
  for id in pairs(ids) do
    if id:find("/",1,true) then return found end -- a network could shadow a MAC
  end
  local now = sys.time()
  for _, group in ipairs({dynamic, static}) do
    for _, l in ipairs(group) do
      if type(l) ~= "table" then return {} end
      local m, ip = mac(l.mac), l.ip
      local expiry = parse_time(l.expires, true)
      if m and ip4(ip) and ip ~= "0.0.0.0" and ip ~= "255.255.255.255"
          and (group == static or (expiry and expiry > now)) then
        if used[ip] and used[ip] ~= m then conflicts[used[ip]], conflicts[m] = true, true end
        if ids[ip] or (found[m] and found[m] ~= ip) then conflicts[m] = true end
        found[m], used[ip] = ip, m
      end
    end
  end
  for m in pairs(conflicts) do found[m] = nil end
  return found
end

local function local_route()
  local dm = dns.read_dnsmasq()
  if not dm or dm.count ~= 1 or dm.inst.port ~= dns.DNSMASQ_PORT then return end
  local domain = dm.domain or "lan"
  if domain:match("^[%w.%-]+$") then return "[/" .. domain .. "/]127.0.0.1:" .. dm.inst.port end
end
local function provider(up, route)
  if #up == 0 then return "inherit" end
  if #up == 1 or (#up == 2 and up[1] == route) then
    for id,url in pairs(dns.ENCRYPTED) do if up[#up] == url then return id end end
  end
  return "custom"
end
local function blank(id)
  return {name=id, ids={id}, use_global_settings=true, use_global_blocked_services=true,
    filtering_enabled=true, parental_enabled=false, safebrowsing_enabled=false,
    safe_search={enabled=false}, blocked_services={}, upstreams={}, tags={}}
end
local optional_lists = {"blocked_services", "upstreams", "tags"}
local function supported(x, catalog)
  -- jsonc drops null slices. Normalize only these optional lists, never
  -- malformed values or required identifiers.
  for _,k in ipairs(optional_lists) do
    if x[k] == nil then x[k] = {} end
  end
  if not bool(x.use_global_settings) or not bool(x.use_global_blocked_services)
      or not bool(x.filtering_enabled) or not bool(x.parental_enabled) or not bool(x.safebrowsing_enabled)
      or type(x.safe_search) ~= "table" or not bool(x.safe_search.enabled)
      or not services(x.blocked_services, catalog) or not array(x.upstreams, 32)
      or not array(x.tags, 128) then return false end
  for _,v in pairs(x.safe_search) do if not bool(v) then return false end end
  -- Don't round-trip private resolver URLs through the management transport.
  for _,u in ipairs(x.upstreams) do
    if type(u) ~= "string" or u:find("[%c@?#]") or (u:find("://",1,true) and not u:match("^https://[%w.%-]+/dns%-query$")
        and not u:match("^%a+://[%w.%-]+$")) then return false end
  end
  return true
end

local function snapshot(ctx, c, catalog_source)
  local all, why = catalog_source
  if not all then all, why = http.get(ctx,c,"/control/blocked_services/all") end
  if not all then return nil, why end
  if not array(all.blocked_services, 512) or #all.blocked_services == 0 then return nil, UNSUPPORTED end
  local doc = {ok=true,managed=c.managed == true,devices={},services={},skipped=0}
  local catalog, ids, names, rows = {}, {}, {}, {}
  for _,s in ipairs(all.blocked_services) do
    if type(s) ~= "table" or not service_id(s.id) or not label(s.name) or catalog[s.id] then return nil, UNSUPPORTED end
    catalog[s.id] = s.name
    doc.services[#doc.services+1] = {id=s.id,name=s.name}
  end
  -- Keep only the validated names and IDs for the two checks in this job.
  all = nil
  local route = c.managed and local_route() or nil
  local dhcp = http.get(ctx,c,"/control/dhcp/status")
  local result, err = http.get(ctx,c,"/control/clients")
  if not result then return nil, err end
  if not array(result.clients, 256) then return nil, UNSUPPORTED end
  local raw = {}
  for _,x in ipairs(result.clients) do
    if type(x) ~= "table" or type(x.name) ~= "string" or not array(x.ids, 256) or #x.ids == 0
        or names[x.name] then return nil, UNSUPPORTED end
    names[x.name] = true
    for _,id in ipairs(x.ids) do
      if type(id) ~= "string" or ids[id:lower()] then return nil, UNSUPPORTED end
      ids[id:lower()] = true
    end
    raw[x.name] = x
  end
  local leases = bindings(dhcp, ids)
  -- A current router observation can veto a stale server lease, but can
  -- never establish a binding. Keep unrelated leases out of this decision.
  if next(leases) and ctx.run then
    local state = sys.loadjson(ctx.run .. "/state.json", {})
    local owner = {}
    for m,ip in pairs(leases) do owner[ip] = m end
    for _,device in ipairs(state.devices or {}) do
      local id, ip = mac(device.mac), device.ip4
      if id and ip4(ip) then
        if leases[id] and leases[id] ~= ip then leases[id] = nil end
        if owner[ip] and owner[ip] ~= id then leases[owner[ip]] = nil end
      end
    end
  end
  local binding = canonical({c.generation or "managed", c.user, c.url, doc.managed})
  local function key(id) return hash(binding .. "\0" .. id) end
  local function add(x, id, configured)
    local d = {key=key(id),identifier=id,kind=mac(id) and "mac" or "client_id",name=x.name,
      configured=configured,inherit=x.use_global_settings,filtering=x.filtering_enabled,
      parental=x.parental_enabled,safe_search=x.safe_search.enabled,safe_browsing=x.safebrowsing_enabled,
      inherit_services=x.use_global_blocked_services,blocked=x.blocked_services,dns=provider(x.upstreams,route)}
    doc.devices[#doc.devices+1] = d
    rows[d.key] = {data=x,view=d}
  end
  for _,x in ipairs(result.clients) do
    local id = x.ids[1]
    local m = mac(id)
    if #x.ids == 1 and (client_id(id) or (m and leases[m])) and label(x.name) and supported(x,catalog) then
      add(x,m or id,true)
    else doc.skipped = doc.skipped + 1 end
  end
  for m in pairs(leases) do
    if not ids[m] and not names[m] then add(blank(m),m,false) end
  end
  table.sort(doc.devices,function(a,b) return a.name < b.name end)
  local revision = canonical({binding,raw,catalog,leases,route or ""})
  if not revision then return nil, UNSUPPORTED end
  doc.rev = hash(revision)
  return doc, {services={blocked_services=doc.services}, rows=rows, ids=ids, names=names, catalog=catalog, route=route, key=key}
end

local engines = {"bing","duckduckgo","ecosia","google","pixabay","yandex","youtube"}
local function apply(c, a, state)
  local x, update, current
  if a.client_id then
    if state.ids[a.client_id] or state.names[a.client_id] then return nil, "adguard_duplicate" end
    x, current = blank(a.client_id), "inherit"
  else
    local r = state.rows[a.key]
    if not r then return nil, "adguard_stale" end
    x, update, current = r.data, r.view.configured, r.view.dns
  end
  if not services(a.blocked,state.catalog) then return nil, INVALID end
  if current ~= a.dns then
    if not c.managed then return nil, "adguard_readonly" end
    if current == "custom" or a.dns == "custom" then return nil, UNSUPPORTED end
    if a.dns ~= "inherit" and not state.route then return nil, UNSUPPORTED end
    x.upstreams = a.dns == "inherit" and {} or {state.route, dns.ENCRYPTED[a.dns]}
  end
  x.use_global_settings, x.use_global_blocked_services = a.inherit, a.inherit_services
  if not a.inherit then
    x.filtering_enabled, x.parental_enabled, x.safebrowsing_enabled = a.filtering, a.parental, a.safe_browsing
    local search, selected = x.safe_search, false
    for k,v in pairs(search) do if k ~= "enabled" and v then selected = true end end
    if a.safe_search and not selected then for _,k in ipairs(engines) do search[k] = true end end
    search.enabled = a.safe_search
    if x.safesearch_enabled ~= nil then x.safesearch_enabled = a.safe_search end
  end
  if not a.inherit_services then x.blocked_services = a.blocked end
  return x, update
end

function M.run(ctx,c,a)
  if not c.editable then return nil, "adguard_readonly" end
  local doc, state = snapshot(ctx,c)
  if not doc then return nil, state end
  if a.action == "policies" then return doc end
  if a.rev ~= doc.rev then return nil, "adguard_stale" end
  local x, update = apply(c,a,state)
  if not x then return nil, update end
  local key = a.key or state.key(a.client_id)
  if dns.ENCRYPTED[a.dns] and (not update or state.rows[key].view.dns ~= a.dns) then
    local ok, why = dns.test_encrypted(ctx.cfg, a.dns)
    if not ok then return nil, why end
  end
  -- Check again even without a resolver probe. The API has no CAS: another
  -- writer can still race the POST for fields that must be replaced.
  local checked = snapshot(ctx,c,state.services)
  if not checked or checked.rev ~= doc.rev then return nil, "adguard_stale" end
  -- v0.107.57 and .72 pass nil as the previous client to jsonToClient
  -- on update. Omitting privacy flags would reset them, not preserve them.
  local reply, failure = http.post(ctx,c,update and "/control/clients/update" or "/control/clients/add",
    update and {name=x.name,data=x} or x)
  if not reply then return nil, failure or "adguard_unverified" end
  local fresh, after = snapshot(ctx,c,state.services)
  local found = fresh and after.rows[key]
  if not found or not found.view.configured then return nil, "adguard_unverified" end
  -- New clients acquire server defaults. Verify all fields sent, allowing
  -- additional defaults (e.g. the server's default service schedule).
  for k,v in pairs(x) do
    local actual = found.data[k]
    if k == "safe_search" then
      for engine,on in pairs(v) do if actual[engine] ~= on then return nil, "adguard_unverified" end end
    elseif canonical(v) ~= canonical(actual) then return nil, "adguard_unverified" end
  end
  return fresh
end
return M
