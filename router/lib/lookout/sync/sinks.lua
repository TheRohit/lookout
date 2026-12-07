-- sync/sinks: the configured cloud-sync destinations (plan 17.7 `config sink` sections), the
-- shared queue settings (`config sync`), the pre-phase-11 <data>/turso.env, its one-time
-- migration, and the writes the Settings page makes. docs/cloud-sync.md describes the options.
--
-- Where sinks live: UCI /etc/config/lookout when the router has it (package installs), else
-- <base>/lookout.conf (tarball installs). A section is `config sink '<id>'` (or an anonymous
-- `config sink` with `option id`). Options: id, type (libsql | webhook | metrics), enabled,
-- url, token_file (libsql token, webhook secret or metrics bearer token), level (totals |
-- devices | full; "aggregate" is read as totals), interval (seconds between sends), header
-- (webhook only: one extra "Name: value" header).
--
-- turso.env: while no sink section has the id "turso", a <data>/turso.env (TURSO_URL,
-- TURSO_TOKEN) is read as the libsql sink "turso" at level full with the old hourly interval:
-- exactly what the router sent before sinks existed. migrate() writes that sink into the
-- config; its token_file stays the turso.env (the secret is not copied anywhere), so the old
-- bundle still works after a rollback.
--
-- Public:
--   TYPES, ID_PAT
--   where() -> "uci" | "file"
--   settings(cfg) -> { queue_mb, queue_persist, history_source }
--   list(cfg) -> { sink, ... }  (enabled or not; secrets never read here)
--   get(cfg, id) -> sink | nil
--   legacy_env(cfg) -> { url, token } | nil         <data>/turso.env
--   read_token(sink) -> string | nil                the token / secret (bare file or env file)
--   check(draft, cfg, perdom) -> clean sink | nil, why
--   default_label(sink) -> "Turso" | "Database" | "Webhook" | "Prometheus metrics"   (option label wins)
--   save(cfg, sink, token) -> true | nil, why      config section (+ token file, mode 600)
--   remove(cfg, id, forget_token) -> true | nil, why
--   migrate(cfg, { dry = bool }) -> { done, text, sink } | nil, why
--   token_path(cfg, id) -> default token file path
--   conf_put(text, id, opts) conf_del(text, id)    lookout.conf editing (pure)
local sys = require "lookout.sys"
local CONFIG = require "lookout.config"
local LV = require "lookout.sync.levels"

local M = {}
M.TYPES = { libsql = true, webhook = true, metrics = true }
M.ID_PAT = "^[%w_]+$"   -- UCI section names: letters, digits, underscore
M.ORDER = { "id", "label", "type", "enabled", "url", "token_file", "level", "interval", "header", "migrated_from" }

local function truthy(v) return v == "1" or v == "true" or v == "yes" or v == "on" or v == true end

function M.where() return sys.exists("/etc/config/lookout") and "uci" or "file" end

-- `uci -q show lookout`, keeping each section's own key (@sink[0] for anonymous ones)
local function uci_sections()
  local out, by = {}, {}
  for line in sys.uci_show("lookout"):gmatch("[^\n]+") do
    local sec, typ = line:match("^lookout%.([^.=]+)=(.*)$")
    if sec then
      local s = { type = typ, key = sec, name = not sec:match("^@") and sec or nil, o = {} }
      out[#out + 1] = s; by[sec] = s
    else
      local sec2, k, v = line:match("^lookout%.([^.=]+)%.([^.=]+)=(.*)$")
      local s = sec2 and by[sec2]
      if s then
        local items = {}
        for x in v:gmatch("'([^']*)'") do items[#items + 1] = x end
        s.o[k] = #items > 1 and items or items[1] or v
      end
    end
  end
  return out
end

local function sections(cfg)
  if M.where() == "uci" then return uci_sections(), "uci" end
  return CONFIG.parse_conf(cfg.base and sys.readf(cfg.base .. "/lookout.conf") or ""), "file"
end
M.sections = sections

function M.settings(cfg)
  local s = { queue_mb = 4, queue_persist = false, history_source = "auto" }
  for _, x in ipairs((sections(cfg))) do
    if x.type == "sync" then
      s.queue_mb = math.max(1, math.min(64, tonumber(x.o.queue_mb) or 4))
      s.queue_persist = truthy(x.o.queue_persist)
      local h = x.o.history_source
      if h == "auto" or h == "worker" or h == "router" or h == "off" then s.history_source = h end
    end
  end
  return s
end

function M.legacy_env(cfg)
  local env = sys.readf(cfg.data_dir .. "/turso.env")
  if not env then return nil end
  local url = env:match("TURSO_URL=['\"]?([^'\"\n]+)")
  local token = env:match("TURSO_TOKEN=['\"]?([^'\"\n]+)")
  return { url = url, token = token }
end

-- what the page calls a destination when the config gives no label
function M.default_label(s)
  if s.type == "webhook" then return "Webhook" end
  if s.type == "metrics" then return "Prometheus metrics" end
  local host = type(s.url) == "string" and s.url:match("^%a+://([^/:]+)") or ""
  if s.id == "turso" or host:match("turso%.io$") then return "Turso" end
  return "Database"
end

local function shape(cfg, o, src, key)
  local typ = o.type or "libsql"
  local s = {
    id = o.id or key, type = typ, enabled = truthy(o.enabled), url = o.url or "",
    token_file = (o.token_file and o.token_file ~= "") and o.token_file or nil,
    level = LV.norm(o.level) or "totals", interval = tonumber(o.interval) or (typ == "webhook" and 300 or 3600),
    header = (o.header and o.header ~= "") and o.header or nil, migrated_from = o.migrated_from,
    src = src, key = key,
  }
  s.label = (type(o.label) == "string" and o.label:match("%S")) and o.label or M.default_label(s)
  if s.interval < 60 then s.interval = 60 end
  return s
end

function M.list(cfg)
  local secs, src = sections(cfg)
  local out, seen = {}, {}
  for _, x in ipairs(secs) do
    if x.type == "sink" then
      local id = x.o.id or x.name
      if type(id) == "string" and id:match(M.ID_PAT) and not seen[id] then
        seen[id] = #out + 1
        out[#out + 1] = shape(cfg, x.o, src, x.key or x.name or id)
        out[#out].id = id
      end
    end
  end
  -- turso.env stands for the sink "turso" until a section of that name has a URL (the package's
  -- default config has an empty, disabled one)
  local t = seen.turso and out[seen.turso]
  if not t or t.url == "" then
    local env = M.legacy_env(cfg)
    if env then
      local l = { id = "turso", type = "libsql", enabled = true, url = env.url or "", token_file = cfg.data_dir .. "/turso.env",
                  level = "full", interval = tonumber(cfg.send_every) or 3600, src = "turso.env", legacy = true, key = t and t.key,
                  label = "Turso" }
      if t then out[seen.turso] = l else out[#out + 1] = l end
    end
  end
  return out
end

function M.get(cfg, id) for _, s in ipairs(M.list(cfg)) do if s.id == id then return s end end end

-- the token: a bare file, or an env file with TURSO_TOKEN= / TOKEN= / SECRET=
function M.read_token(s)
  if not s or not s.token_file then return nil end
  local d = sys.readf(s.token_file)
  if not d then return nil end
  local v = d:match("TURSO_TOKEN=['\"]?([^'\"\n]+)") or d:match("\nTOKEN=['\"]?([^'\"\n]+)") or d:match("^TOKEN=['\"]?([^'\"\n]+)")
    or d:match("SECRET=['\"]?([^'\"\n]+)")
  if not v and not d:find("^%u[%u_]*=") then v = d:match("^%s*(.-)%s*$") end
  if v == "" then v = nil end
  return v
end

-- whether a token is saved, without reading it: the web server (package install) may not read
-- the token files, but it may see them (/etc/lookout is root:lookout 0750)
function M.has_token(s)
  if M.read_token(s) then return true end
  if not s or not s.token_file then return false end
  local st = sys.stat(s.token_file)
  return st ~= nil and st.type == "reg" and (st.size or 0) > 1 and not sys.readf(s.token_file)
end

-- the unprivileged web server's group on a package install (it checks the metrics token)
function M.web_group()
  if M.where() ~= "uci" then return nil end
  return ("\n" .. (sys.readf("/etc/group") or "")):find("\nlookout:", 1, true) and "lookout" or nil
end

function M.token_path(cfg, id)
  if M.where() == "uci" then return "/etc/lookout/sink-" .. id .. ".token" end
  return cfg.data_dir .. "/sink-" .. id .. ".token"
end

------------------------------------------------------------------ validation
local function private_host(h)
  h = (h or ""):lower()
  if h == "localhost" or h:match("^127%.") then return true end
  if h:match("^%d+%.%d+%.%d+%.%d+$") then return CONFIG.private(h) or h:match("^169%.254%.") ~= nil end
  if h:match("^%[?f[cd]%x%x:") or h:match("^%[?fe80:") or h == "[::1]" then return true end
  for _, suf in ipairs({ "%.lan$", "%.local$", "%.home%.arpa$", "%.internal$" }) do if h:find(suf) then return true end end
  return not h:find(".", 1, true)   -- a bare host name on the LAN
end
M.private_host = private_host

-- returns scheme, host, port, path or nil, why
function M.parse_url(u)
  if type(u) ~= "string" or u == "" then return nil, "Enter the address." end
  if #u > 300 or u:find("[%s%c'\"\\`$]") then return nil, "Remove the spaces and quotes from the address." end
  local scheme, rest = u:match("^(%a[%w+]*)://(.+)$")
  if not scheme then return nil, "Start the address with https:// (or libsql:// for a database)." end
  scheme = scheme:lower()
  local host, port, path = rest:match("^([%w%.%-]+):?(%d*)(/?.*)$")
  if not host or host == "" then host, port, path = rest:match("^(%[[%x:]+%]):?(%d*)(/?.*)$") end
  if not host or host == "" then return nil, "Add the server name after https://." end
  return scheme, host, tonumber(port), path ~= "" and path or "/"
end

function M.check(d, cfg, perdom)
  if type(d) ~= "table" then return nil, "sink" end
  local id = tostring(d.id or "")
  if not id:match(M.ID_PAT) or #id > 24 then return nil, "Use only letters, digits and _ in the id, 24 at most." end
  local typ = d.type
  if not M.TYPES[typ] then return nil, "Choose a database, a webhook or Prometheus." end
  local s = { id = id, type = typ, enabled = d.enabled ~= false and d.enabled ~= "0" }
  if typ ~= "metrics" then
    local scheme, host = M.parse_url(d.url)
    if not scheme then return nil, host end
    local okscheme = scheme == "https" or (typ == "libsql" and scheme == "libsql")
    if scheme == "http" then
      if not private_host(host) then return nil, "Use https://. Plain http:// works only for addresses on your own network." end
      okscheme = true
    end
    if not okscheme then return nil, "Start the address with https://." end
    s.url = d.url
    local iv = tonumber(d.interval) or (typ == "webhook" and 300 or 3600)
    if iv < 60 or iv > 86400 then return nil, "Choose a schedule between 1 minute and 24 hours." end
    s.interval = math.floor(iv)
  end
  local lvl = LV.norm(d.level or "totals")
  if not lvl then return nil, "Choose Totals only, Per device, or Per device and sites." end
  if typ == "metrics" then lvl = "totals" end   -- /metrics never carries per-device series
  local ok, why = LV.allowed(lvl, perdom)
  if not ok and not (d.keep_full and lvl == "full") then return nil, why end
  s.level = lvl
  if typ == "webhook" and d.header and d.header ~= "" then
    local hn, hv = tostring(d.header):match("^([%w%-]+):%s*([^%c]+)$")
    if not hn or #d.header > 300 then return nil, "Write the extra header as Name: value, for example Authorization: Bearer abc123." end
    if hn:lower() == "host" or hn:lower() == "content-length" or hn:lower():match("^x%-lookout") then return nil, "lookout sets that header itself. Choose another one." end
    s.header = hn .. ": " .. hv
  end
  local lb = type(d.label) == "string" and d.label:gsub("^%s+", ""):gsub("%s+$", "") or ""
  if lb == "" then lb = M.default_label(s) end
  if #lb > 40 or lb:find("[%c'\"\\]") then return nil, "Use a name of up to 40 characters, without quotes." end
  s.label = lb
  s.token_file = d.token_file
  return s
end

------------------------------------------------------------------ lookout.conf editing (pure)
local function lines_of(text)
  local l = {}
  for line in ((text or "") .. ((text and text ~= "" and not text:find("\n$")) and "\n" or "")):gmatch("([^\n]*)\n") do l[#l + 1] = line end
  return l
end
local function qv(v) return "'" .. tostring(v):gsub("'", "") .. "'" end

-- the [start, stop] line range of the sink section with this id (named, or anonymous with option id)
local function find_section(l, id)
  local i = 1
  while i <= #l do
    local t, n = l[i]:match("^%s*config%s+(%S+)%s*(.-)%s*$")
    if t == "sink" then
      n = n:gsub("^['\"]", ""):gsub("['\"]$", "")
      local j = i + 1
      while j <= #l and not l[j]:match("^%s*config%s") do j = j + 1 end
      local stop = j - 1
      while stop > i and l[stop]:match("^%s*$") do stop = stop - 1 end
      local oid
      for k = i + 1, stop do local v = l[k]:match("^%s*option%s+id%s+['\"]?([^'\"%s]+)") ; if v then oid = v end end
      if (oid or n) == id then return i, stop end
      i = j
    else i = i + 1 end
  end
end

function M.conf_del(text, id)
  local l = lines_of(text)
  local a, b = find_section(l, id)
  if not a then return text, false end
  for _ = a, b do table.remove(l, a) end
  if l[a] == "" and (a == 1 or l[a - 1] == "") then table.remove(l, a) end
  while #l > 0 and l[#l] == "" do l[#l] = nil end
  return #l > 0 and (table.concat(l, "\n") .. "\n") or "", true
end

function M.conf_put(text, id, o)
  local l = lines_of(text)
  local a, b = find_section(l, id)
  local sec = { "config sink " .. qv(id) }
  for _, k in ipairs(M.ORDER) do
    local v = o[k]
    if v ~= nil and v ~= "" then
      if type(v) == "boolean" then v = v and "1" or "0" end
      sec[#sec + 1] = "\toption " .. k .. " " .. qv(v)
    end
  end
  if a then
    for _ = a, b do table.remove(l, a) end
    for i = #sec, 1, -1 do table.insert(l, a, sec[i]) end
  else
    while #l > 0 and l[#l] == "" do l[#l] = nil end
    if #l > 0 then l[#l + 1] = "" end
    for _, x in ipairs(sec) do l[#l + 1] = x end
  end
  return table.concat(l, "\n") .. "\n"
end

------------------------------------------------------------------ writes
local function opts_of(s)
  return { id = s.id, label = s.label, type = s.type, enabled = s.enabled, url = s.url, token_file = s.token_file, level = s.level,
           interval = s.interval and tostring(s.interval) or nil, header = s.header, migrated_from = s.migrated_from }
end

local function uci_ref(id)
  for _, x in ipairs(uci_sections()) do
    if x.type == "sink" and (x.o.id or x.name) == id then return x.key end
  end
end

-- write a secret with mode 600 from the start (the temp file sys.writef renames is made first)
local function write_secret(p, v)
  if not p:match("^/[%w%._/%-]+$") then return nil, "token file path" end
  sys.exec("umask 077; : > '" .. p .. ".tmp'")
  if not sys.writef(p, v .. "\n") then return nil, "cannot write " .. p end
  sys.exec("chmod 600 '" .. p .. "'")
  return true
end
M.write_secret = write_secret

function M.save(cfg, s, token)
  if token and token ~= "" then
    if #token > 4096 or token:find("[%c%s]") then return nil, "the token has characters that are not allowed" end
    s.token_file = s.token_file or M.token_path(cfg, s.id)
    local ok, why = write_secret(s.token_file, token)
    if not ok then return nil, why end
    -- /metrics is answered by the web server itself: on a package install it runs as `lookout`
    -- and must read this one token (group read; the database and webhook tokens stay root's)
    local g = s.type == "metrics" and M.web_group()
    if g then sys.exec("chgrp " .. g .. " '" .. s.token_file .. "' && chmod 640 '" .. s.token_file .. "'") end
  end
  local o = opts_of(s)
  if M.where() == "uci" then
    local key = uci_ref(s.id)
    if key and key ~= s.id then
      sys.exec("uci -q delete lookout." .. key)
    end
    local cmd = { "uci -q set lookout." .. s.id .. "=sink" }
    for _, k in ipairs(M.ORDER) do
      local v = o[k]
      if type(v) == "boolean" then v = v and "1" or "0" end
      if v ~= nil and v ~= "" then cmd[#cmd + 1] = "uci -q set lookout." .. s.id .. "." .. k .. "=" .. qv(v)
      else cmd[#cmd + 1] = "{ uci -q delete lookout." .. s.id .. "." .. k .. "; true; }" end
    end
    cmd[#cmd + 1] = "uci -q commit lookout"
    local r = sys.exec(table.concat(cmd, " && "))
    if r == true or r == 0 then return true end
    return nil, "Couldn't save the settings on the router."
  end
  local p = cfg.base .. "/lookout.conf"
  if not sys.writef(p, M.conf_put(sys.readf(p) or "", s.id, o)) then return nil, "cannot write " .. p end
  return true
end

function M.remove(cfg, id, forget_token)
  local s = M.get(cfg, id)
  if not s then return nil, "no such destination" end
  if s.legacy then return nil, "this destination comes from turso.env; move it to the settings first (lookout sync migrate)" end
  if M.where() == "uci" then
    local key = uci_ref(id)
    if key then
      local r = sys.exec("uci -q delete lookout." .. key .. " && uci -q commit lookout")
      if not (r == true or r == 0) then return nil, "Couldn't save the settings on the router." end
    end
  else
    local p = cfg.base .. "/lookout.conf"
    local text = M.conf_del(sys.readf(p) or "", id)
    if not sys.writef(p, text) then return nil, "cannot write " .. p end
  end
  -- the token file goes too, unless it is the turso.env a rollback would need
  if forget_token and s.token_file and s.token_file ~= cfg.data_dir .. "/turso.env" then sys.remove(s.token_file) end
  return true
end

-- turso.env -> a libsql sink "turso" at level full, sending what it sent before
function M.migrate(cfg, o)
  o = o or {}
  local env = M.legacy_env(cfg)
  if not env then return nil, "no " .. cfg.data_dir .. "/turso.env: nothing to move" end
  if not env.url then return nil, "turso.env has no TURSO_URL" end
  for _, s in ipairs(M.list(cfg)) do
    if s.id == "turso" and not s.legacy and s.url ~= "" then return { done = false, already = true, sink = s } end
  end
  local s = { id = "turso", type = "libsql", enabled = true, url = env.url, token_file = cfg.data_dir .. "/turso.env",
              level = "full", interval = tonumber(cfg.send_every) or 3600, migrated_from = "turso.env", label = "Turso" }
  local text = M.conf_put("", "turso", opts_of(s))
  if o.dry then return { done = false, text = text, sink = s, where = M.where() } end
  local ok, why = M.save(cfg, s)
  if not ok then return nil, why end
  return { done = true, text = text, sink = s, where = M.where() }
end

return M
