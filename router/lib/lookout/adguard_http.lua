-- Bounded transport shared by connection checks and filtering jobs. Paths are
-- fixed by the caller below. No redirects, argv credentials or write retries.
local sys = require "lookout.sys"
local b64 = require("lookout.probes.adguard").b64
local M = {}
local INVALID, DOWN = "adguard_invalid", "adguard_unreachable"
-- /blocked_services/all includes base64 icons and rules even when we only
-- need names. Both supported releases return hundreds of KiB for that path.
local function limit(path)
  return path == "/control/blocked_services/all" and 512 * 1024 or 256 * 1024
end

local function private(ip)
  local a, b, c, d = ip:match("^(%d+)%.(%d+)%.(%d+)%.(%d+)$")
  if not a then return false end
  for _, n in ipairs({a,b,c,d}) do
    if #n > 3 or tonumber(n) > 255 or (#n > 1 and n:sub(1,1) == "0") then return false end
  end
  return a == "10" or a == "127" or (a == "192" and b == "168")
      or (a == "172" and tonumber(b) >= 16 and tonumber(b) <= 31)
end

local function hostname(host)
  if #host > 253 or host:find("..", 1, true) or host:find("^%.") or host:find("%.$") then return false end
  -- Reject legacy numeric addresses (hex, octal, shortened), which curl
  -- could canonicalize before consulting its --resolve entry.
  local numeric = true
  for label in host:gmatch("[^.]+") do
    if #label > 63 or label:find("^%-") or label:find("%-$") then return false end
    if not label:match("^%d+$") and not label:match("^0x%x*$") then numeric = false end
  end
  return not numeric or private(host)
end

local function origin(url)
  if type(url) ~= "string" or #url > 270 then return nil end
  local scheme, host, suffix = url:lower():match("^(https?)://([a-z0-9.%-]+)(:?%d*)/?$")
  if not host then return nil end
  local port = suffix:match("^:(%d+)$")
  if suffix ~= "" and (not port or #port > 5 or tonumber(port) < 1 or tonumber(port) > 65535) then return nil end
  port = tonumber(port)
  if scheme == "http" then
    if not port or (host ~= "localhost" and host ~= "127.0.0.1") then return nil end
    host = "127.0.0.1"
  elseif not hostname(host) then return nil end
  local explicit = port and (scheme == "http" or port ~= 443)
  return scheme .. "://" .. host .. (explicit and (":" .. port) or ""), host, port or 443
end

function M.normalize(url)
  local base = origin(url)
  if not base then return nil, INVALID end
  return base
end

local function local_request(host, port, path, auth, payload)
  -- sys.ask uses nonblocking nixio connect/send/recv with poll deadlines.
  -- HTTP/1.0 asks for a plain, close-delimited response (no chunking).
  local req = (payload and "POST " or "GET ") .. path .. " HTTP/1.0\r\nHost: " .. host .. ":" .. port .. "\r\nConnection: close\r\n"
      .. (auth and auth .. "\r\n" or "")
      .. (payload and ("Content-Type: application/json\r\nContent-Length: " .. #payload .. "\r\n") or "")
      .. "\r\n" .. (payload or "")
  local max = limit(path)
  local raw = sys.ask(host, port, req, {wait=payload and 20 or 2, max=max+1})
  if not raw then return nil, DOWN end
  if #raw > max then return nil, "adguard_large" end
  local head, body = raw:match("^(.-)\r\n\r\n(.*)$")
  if not head then return nil, DOWN end
  local length = head:lower():match("\ncontent%-length:%s*(%d+)")
  if length and tonumber(length) ~= #body then return nil, DOWN end
  local code = tonumber(head:match("^HTTP/1%.[01] (%d%d%d)"))
  if not code then return nil, DOWN end
  return code, body
end

local function resolve(host)
  if private(host) then return host end
  local ip = sys.resolve4(host, 2)
  if not ip then return nil, DOWN end
  if not private(ip) then return nil, INVALID end
  return ip
end

local function https(ctx, base, host, port, path, auth, payload)
  if sys.sh("command -v curl") == "" then return nil, "adguard_no_curl" end
  local ip, why = resolve(host)
  if not ip then return nil, why end
  local data = payload and (ctx.run .. "/.adguard-http-" .. sys.getpid() .. ".data")
  local wrote, timeout, max = false, payload and 20 or 4, limit(path)
  local function request()
    local input = auth and ('header = "' .. auth .. '"\n')
    local config = input and " -K -" or ""
    if data then
      if not sys.writef_private(data, payload) then return nil, "adguard_storage" end
      wrote = true
      config = config .. " -H 'Content-Type: application/json' --data-binary '@" .. data:gsub("'", "'\\''") .. "'"
    end
    -- Older curl versions don't enforce --max-filesize on streaming bodies.
    -- Bound the pipe too. Keep both the HTTP status and curl's exit status.
    local cmd = "{ curl -q -s -4 --proto '=https' --proxy '' --noproxy '*' --max-redirs 0"
      .. " --connect-timeout 2 --max-time " .. timeout .. " --max-filesize " .. max
      .. " --resolve '" .. host .. ":" .. port .. ":" .. ip .. "' -w '\\n%{http_code}'"
      .. config .. " '" .. base .. path .. "'; echo :$?; } 2>/dev/null | head -c " .. (max+16)
    local out, err = sys.run_for(cmd, timeout + 1, input)
    if err then return nil, DOWN end
    if #out >= max+16 then return nil, "adguard_large" end
    local at, _, status, exit = out:find("\n(%d%d%d):(%d+)\n$", math.max(1, #out-15))
    if exit == "35" or exit == "51" or exit == "60" or exit == "77" then return nil, "adguard_tls" end
    if exit == "63" or (at and at-1 > max) then return nil, "adguard_large" end
    if exit ~= "0" then return nil, DOWN end
    return tonumber(status), out:sub(1, at-1)
  end
  local ok, code, body = pcall(request)
  if wrote then sys.remove(data) end
  if not ok then return nil, DOWN end
  return code, body
end

-- jsonc drops nulls and cannot distinguish {} from []. Accept an empty
-- slice only if the original JSON contains one unambiguous top-level key.
local function empty_slice(body, key, allow_null)
  local text = body:gsub("\\.", "_")
  local depth, quoted, found = 0, false, false
  for i, ch in text:gmatch('()([%[%]{}"])') do
    if ch == '"' then
      if not quoted and depth == 1 and text:match('^"' .. key .. '"%s*:', i) then
        if found then return false end
        found = text:match('^"' .. key .. '"%s*:%s*%[%s*%]', i)
          or (allow_null and text:match('^"' .. key .. '"%s*:%s*null%s*[,}]', i))
        if not found then return false end
      end
      quoted = not quoted
    elseif not quoted then
      depth = depth + ((ch == "{" or ch == "[") and 1 or -1)
    end
  end
  return found
end

local function request(ctx, connection, path, payload)
  local base, host, port = origin(connection.url)
  local user, pass = connection.user, connection.password
  if not base or type(user) ~= "string" or type(pass) ~= "string" or (user == "") ~= (pass == "")
      or #user > 128 or #pass > 512 or user:find("[:%c]") or pass:find("%c") then return nil, INVALID end
  local auth = user ~= "" and ("Authorization: Basic " .. b64(user .. ":" .. pass))
  local code, body
  if base:sub(1,5) == "http:" then code, body = local_request(host, port, path, auth, payload)
  else code, body = https(ctx, base, host, port, path, auth, payload) end
  if not code then return nil, payload and body == DOWN and "adguard_unverified" or body end
  -- A proxy can allow sign-in but forbid a single management endpoint.
  if code == 403 and path ~= "/control/status" then return nil, "adguard_forbidden" end
  if code == 401 or code == 403 then return nil, "adguard_auth" end
  if code == 429 then return nil, "adguard_wait" end
  if code >= 300 and code < 400 then return nil, "adguard_redirect" end
  if payload then
    if code ~= 200 then return nil, "adguard_unverified" end
    -- Most actions return an empty body or plain text; never display it.
    if path ~= "/control/filtering/refresh" then return {} end
  end
  if code ~= 200 or not body:match("^%s*{") then return nil, payload and "adguard_unverified" or INVALID end
  local ok, parsed = pcall(sys.json.parse, body)
  if not ok or type(parsed) ~= "table" then return nil, payload and "adguard_unverified" or DOWN end
  local function slice(key, nullable)
    local value = parsed[key]
    if value == nil or (type(value) == "table" and not next(value)) then
      parsed[key] = empty_slice(body, key, nullable) and {} or nil
    end
  end
  if path == "/control/filtering/status" then
    slice("filters", type(parsed.interval) == "number")
    if not parsed.filters then return nil, INVALID end
    slice("user_rules", true)
  elseif path == "/control/clients" then
    slice("clients", type(parsed.supported_tags) == "table")
  end
  return parsed
end
local reads = { ["/control/status"]=true, ["/control/filtering/status"]=true,
  ["/control/querylog?limit=50"]=true, ["/control/clients"]=true,
  ["/control/dhcp/status"]=true, ["/control/blocked_services/all"]=true }
function M.get(ctx, connection, path)
  if not reads[path] then return nil, INVALID end
  return request(ctx, connection, path)
end

local writes = { ["/control/clients/add"]=true, ["/control/clients/update"]=true,
  ["/control/protection"]=true, ["/control/filtering/refresh"]=true,
  ["/control/filtering/add_url"]=true, ["/control/filtering/set_url"]=true,
  ["/control/filtering/remove_url"]=true, ["/control/filtering/set_rules"]=true }
function M.post(ctx, connection, path, body)
  if not writes[path] or type(body) ~= "table" then return nil, INVALID end
  local payload = sys.json.stringify(body)
  if not payload or #payload > 16384 then return nil, INVALID end
  return request(ctx, connection, path, payload)
end
return M
