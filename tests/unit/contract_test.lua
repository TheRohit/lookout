-- The API contract (tests/contract/*.json) replayed against the real api.lua, run the way uhttpd
-- and httpd.lua run it (CGI environment, request body on stdin). dev/contract_test.py replays the
-- same examples against dev/mock.py, so the mock answers what the router answers.
-- LOOKOUT_CONTRACT_DUMP=1 prints every reply (to record a new example).
local T = ...
local J = require "luci.jsonc"
local MATCH = dofile(T.ROOT .. "/tests/contract/match.lua")
local function q(s) return "'" .. tostring(s):gsub("'", "'\\''") .. "'" end

local KEY = "k3y"
local CODE = "7KQ2M9XD4WFPR3TZH8CNV6JEP2"   -- a setup code (setupcode.lua: 26 Crockford base32 characters)
local GOLDEN = T.ROOT .. "/tests/golden/airtel-v2/oneshot/stdout.json"
local INVENTORY = T.ROOT .. "/tests/contract/router/inventory.json"
local DOCTOR = T.ROOT .. "/tests/contract/router/doctor.json"

-- a router as the examples' "given" describes it (tests/contract/README.md)
local function site(given)
  local tmp = T.tmpdir()
  local S = { tmp = tmp, base = tmp .. "/base", run = tmp .. "/run", data = tmp .. "/base/data" }
  os.execute("mkdir -p " .. S.data .. "/days " .. S.run .. "/cmd " .. S.run .. "/setup " .. S.run .. "/handoff")
  local conf = "config lookout 'main'\n\toption profile '" .. (given.profile == "airtel" and "airtel-aot5222zy" or "generic") .. "'\n\toption run_dir '" .. S.run .. "'\n\toption data_dir '" .. S.data .. "'\n"
  if given.setup == "new" then conf = conf .. "\nconfig setup 'setup'\n\toption state 'new'\n" end
  if given.vpn then   -- one connection lookout made (vpn.lua's record; README "given")
    conf = conf .. "\nconfig vpn 'c1'\n\toption name 'Home VPN'\n\toption owner 'lookout'\n\toption iface 'lkvpn1'\n" ..
           "\toption kind 'wireguard'\n\toption down 'block'\n\tlist dns4 '10.2.0.1'\n"
  end
  T.writef(S.base .. "/lookout.conf", conf)
  T.writef(S.data .. "/key", KEY .. "\n")
  if given.setup == "new" then T.writef(S.data .. "/setup-token", CODE .. "\n") end
  if not given.empty then
    T.writef(S.run .. "/state.json", T.readf(GOLDEN))
    T.writef(S.data .. "/days/2026-11-28.json", '{"day":"2026-11-28","dev":{},"rx":0,"tx":0,"dns":0}')
  end
  if given.peers then   -- the collector lists two lookouts, one id at two addresses; that id is confirmed at the first
    T.writef(S.run .. "/peers.found.json", J.stringify({ found = {
      { id = "0000a11ce0000000", addr = "192.168.1.3", port = 8080, path = "/" }, { id = "0000a11ce0000001", addr = "192.168.1.4", port = 8080, path = "/" },
      { id = "0000a11ce0000001", addr = "192.168.1.66", port = 8080, path = "/" } } }))
    T.writef(S.data .. "/peers.json", J.stringify({ confirmed = { ["0000a11ce0000001"] = { addr = "192.168.1.4", port = 8080, path = "/", seen = 1800000000 } } }))
  end
  if given.detected then
    T.writef(S.run .. "/doctor.json", T.readf(DOCTOR))
    T.writef(S.run .. "/setup/inventory.json", T.readf(INVENTORY))
  end
  return S
end

local function cgi(S, given, req, cookie)
  local path, name = req.path or "/api/x", nil
  local script = path
  name = path:match("^/api/setup/([%w_]+)$") or path:match("^/api/remote/([%w_]+)$")
  if name then script = path:match("^(/api/%w+)/") end
  local method = req.method or "GET"
  local e = { "LOOKOUT_BASE=" .. q(S.base), "REQUEST_METHOD=" .. method, "SCRIPT_NAME=" .. script,
              "QUERY_STRING=" .. q(req.query or ""), "REMOTE_ADDR=192.0.2.9" }
  if name then e[#e + 1] = "PATH_INFO=/" .. name end
  if given.queue then e[#e + 1] = "LOOKOUT_API_SPOOL=1"; e[#e + 1] = "LOOKOUT_API_WAIT=0" end
  local headers = req.headers or (method == "POST" and { ["Content-Type"] = "application/json" } or {})
  for k, v in pairs(headers) do
    local n = k:upper():gsub("%-", "_")
    if n ~= "CONTENT_TYPE" then n = "HTTP_" .. n end
    e[#e + 1] = n .. "=" .. q(v)
  end
  if cookie then e[#e + 1] = "HTTP_COOKIE=" .. q(cookie) end
  local body = req.body == nil and "" or (type(req.body) == "string" and req.body or J.stringify(req.body))
  body = body:gsub("<key>", KEY):gsub("<code>", CODE)
  e[#e + 1] = "CONTENT_LENGTH=" .. #body
  T.writef(S.tmp .. "/body", body)
  local out = T.sh("env -i PATH=$PATH " .. table.concat(e, " ") .. " lua " .. q(T.ROOT .. "/router/api.lua") .. " < " .. q(S.tmp .. "/body") .. " 2>&1")
  local head, rest = out:match("^(.-)\r\n\r\n(.*)$")
  local r = { raw = out, status = tonumber((head or ""):match("^Status: (%d+)")), cookies = {}, body = rest }
  for c in (head or ""):gmatch("Set%-Cookie: ([^\r\n]+)") do r.cookies[#r.cookies + 1] = c end
  return r
end

-- "auth": "key" (the dashboard cookie) or "setup" (a setup session, claimed with the setup code)
local function cookie_for(S, given, auth)
  if auth == "key" then return "lookout_key=" .. KEY end
  if auth == "setup" then
    local r = cgi(S, given, { method = "POST", path = "/api/setup/claim", body = { token = CODE } })
    local sid = (r.cookies[1] or ""):match("^lookout_setup=(%x+)")
    assert(sid, "claim failed: " .. tostring(r.raw))
    return "lookout_setup=" .. sid
  end
end

T.test("daily usage serves saved traffic after a device leaves the offline list", function()
  local S = site({ empty = true })
  T.writef(S.run .. "/state.json", '{"schema":2,"devices":[],"offline":[],"days":["2026-11-28"]}')
  local day = '{"day":"2026-11-28","dev":{"02:00:5e:10:00:99":{"b":9000000,"q":0}}}'
  T.writef(S.data .. "/days/2026-11-28.json", day)
  local r = cgi(S, {}, { query = "op=day&date=2026-11-28" }, "lookout_key=" .. KEY)
  os.execute("rm -rf " .. q(S.tmp))
  T.eq(r.status, 200)
  T.eq(r.body, day)
end)

local function check(ex)
  local given = ex.given or {}
  local S = site(given)
  local req = ex.request
  if type(req.body) == "table" and req.body.code == "<invite>" then
    local invite = cgi(S, given, { method = "POST", query = "op=mobile_invite", body = "{}" }, "lookout_key=" .. KEY)
    T.eq(invite.status, 200, "could not create invitation")
    req.body.code = assert(J.parse(invite.body).code)
    if given.spent then T.eq(cgi(S, given, req).status, 200, "could not redeem invitation") end
  end
  local r = cgi(S, given, req, cookie_for(S, given, req.auth))
  if os.getenv("LOOKOUT_CONTRACT_DUMP") then io.write("  ", ex.name, "\n    ", r.raw:gsub("\r", ""):gsub("\n", "\n    "):sub(1, 600), "\n") end
  os.execute("rm -rf " .. q(S.tmp))
  T.eq(r.status, ex.reply.status, "status (" .. tostring(r.raw):sub(1, 300) .. ")")
  if ex.reply.body ~= nil then
    local ok, got = pcall(J.parse, r.body or "")
    T.ok(ok and got ~= nil, "a JSON reply: " .. tostring(r.body):sub(1, 200))
    local why = MATCH.match(got, ex.reply.body)
    T.ok(not why, why)
  end
  for i, c in ipairs(ex.reply.cookies or {}) do
    local pat = "^" .. c:gsub("[%^%$%(%)%%%.%[%]%*%+%-%?]", "%%%0"):gsub("<value>", "[^;]*") .. "$"
    T.match(r.cookies[i], pat, "Set-Cookie " .. i)
  end
  T.eq(#r.cookies, #(ex.reply.cookies or {}), "Set-Cookie count")
end

for f in T.sh("ls " .. q(T.ROOT .. "/tests/contract") .. "/*.json"):gmatch("[^\n]+") do
  local doc = J.parse(T.readf(f))
  local file = f:match("([^/]+)%.json$")
  for _, ex in ipairs(doc.examples) do
    if ex.adapters == nil or ex.adapters.router ~= false then
      T.test("contract " .. file .. ": " .. ex.name, function() check(ex) end)
    end
  end
end
