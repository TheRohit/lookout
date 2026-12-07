-- api.lua as httpd.lua runs it: config from lookout.conf / run_dir/config.json, the key
-- cookie under the new name, and the old nd_key cookie accepted once and replaced (rename-shim).
local T = ...

local function api(env, state, files)
  local tmp = T.tmpdir()
  local base, run = tmp .. "/base", tmp .. "/run"
  os.execute("mkdir -p " .. base .. "/data " .. run)
  T.writef(base .. "/lookout.conf", "config lookout 'main'\n\toption profile 'airtel-aot5222zy'\n\toption run_dir '" .. run .. "'\n")
  T.writef(base .. "/data/key", "k3y\n")
  T.writef(run .. "/state.json", state or '{"v":1,"devices":[]}')
  for k, v in pairs(files or {}) do T.writef(run .. "/" .. k, v) end
  local e = { "LOOKOUT_BASE=" .. base, "REQUEST_METHOD=GET" }
  for k, v in pairs(env) do e[#e + 1] = k .. "='" .. v .. "'" end
  local out = T.sh("env -i PATH=$PATH " .. table.concat(e, " ") .. " lua " .. T.ROOT .. "/router/api.lua 2>&1")
  local viewer = T.readf(run .. "/viewer") ~= nil
  os.execute("rm -rf " .. tmp)
  return out, viewer
end

T.test("api: lookout_key cookie opens the state", function()
  local out, viewer = api({ QUERY_STRING = "op=state", HTTP_COOKIE = "lookout_key=k3y" })
  T.match(out, "^Status: 200 OK")
  T.match(out, '{"v":1,"devices":%[%]}$')
  T.ok(not out:find("Set-Cookie", 1, true), "no cookie change")
  T.ok(viewer, "viewer file touched in the run dir from lookout.conf")
end)

T.test("api: old nd_key cookie still works and is swapped for lookout_key", function()
  local out = api({ QUERY_STRING = "op=state", HTTP_COOKIE = "theme=x; nd_key=k3y" })
  T.match(out, "^Status: 200 OK")
  T.match(out, "Set%-Cookie: lookout_key=k3y; Path=/; Max%-Age=31536000; HttpOnly; SameSite=Strict\r\n")
end)

T.test("api: wrong or missing key is refused", function()
  T.match(api({ QUERY_STRING = "op=state", HTTP_COOKIE = "lookout_key=nope" }), "^Status: 401")
  T.match(api({ QUERY_STRING = "op=state" }), "^Status: 401")
  T.match(api({ QUERY_STRING = "op=state", HTTP_COOKIE = "xnd_key=k3y" }), "^Status: 401")
end)

-- schema v2 (phase 3): op=state serves the collector's v2 document with "you" as an object;
-- op=state&v=1 serves the v1 document built from it (lib/lookout/v1.lua), for one release.
local V2 = T.ROOT .. "/tests/golden/airtel-v2/oneshot/stdout.json"
local V1 = T.ROOT .. "/tests/golden/airtel/oneshot/stdout.json"

T.test("api: op=state serves v2 with you = { ip }", function()
  local v2 = T.readf(V2)
  local out = api({ QUERY_STRING = "op=state", HTTP_COOKIE = "lookout_key=k3y", REMOTE_ADDR = "192.0.2.9" }, v2)
  T.match(out, "^Status: 200 OK")
  local body = out:match("\r\n\r\n(.*)$")
  T.eq(body, '{"you":{"ip":"192.0.2.9"},' .. v2:sub(2))
end)

T.test("api: op=state&v=1 serves the v1 document built from v2, byte-identical to golden v1", function()
  local out = api({ QUERY_STRING = "op=state&v=1", HTTP_COOKIE = "lookout_key=k3y" }, T.readf(V2))
  T.match(out, "^Status: 200 OK")
  T.eq(out:match("\r\n\r\n(.*)$"), T.readf(V1))
  out = api({ QUERY_STRING = "op=state&v=1", HTTP_COOKIE = "lookout_key=k3y", REMOTE_ADDR = "192.0.2.9" }, T.readf(V2))
  T.eq(out:match("\r\n\r\n(.*)$"), '{"you":"192.0.2.9",' .. T.readf(V1):sub(2))
  -- a v1 file from an older collector passes through unchanged
  out = api({ QUERY_STRING = "op=state&v=1", HTTP_COOKIE = "lookout_key=k3y" }, '{"v":1,"devices":[]}')
  T.match(out, '{"v":1,"devices":%[%]}$')
end)

T.test("api: op=doctor serves doctor.json, 404 before the first run", function()
  T.match(api({ QUERY_STRING = "op=doctor", HTTP_COOKIE = "lookout_key=k3y" }), "^Status: 404")
  local out = api({ QUERY_STRING = "op=doctor", HTTP_COOKIE = "lookout_key=k3y" }, nil, { ["doctor.json"] = '{"v":1,"checks":[]}' })
  T.match(out, '^Status: 200 OK.*{"v":1,"checks":%[%]}$')
end)

-- op=features (Settings switch for per-device site lists): authenticated POST, a boolean,
-- written to the lookout config (here lookout.conf: the test image has no /etc/config/lookout),
-- and the collector told to reload.
local function features(body, opts)
  opts = opts or {}
  local tmp = T.tmpdir()
  local base, run = tmp .. "/base", tmp .. "/run"
  os.execute("mkdir -p " .. base .. "/data " .. run)
  local conf = "config lookout 'main'\n\toption profile 'airtel-aot5222zy'\n\toption run_dir '" .. run .. "'\n"
  T.writef(base .. "/lookout.conf", conf .. (opts.extra or ""))
  T.writef(base .. "/data/key", "k3y\n")
  local e = { "LOOKOUT_BASE=" .. base, "REQUEST_METHOD=" .. (opts.method or "POST"), "QUERY_STRING=op=features",
              "HTTP_COOKIE=lookout_key=" .. (opts.key or "k3y"), "CONTENT_LENGTH=" .. #body }
  if not opts.noheader then e[#e + 1] = "HTTP_X_LOOKOUT=1" end
  T.writef(tmp .. "/body", body)
  local out = T.sh("env -i PATH=$PATH " .. table.concat(e, " ") .. " lua " .. T.ROOT .. "/router/api.lua < " .. tmp .. "/body 2>&1")
  local res = { out = out, conf = T.readf(base .. "/lookout.conf"), reload = T.readf(run .. "/reload") ~= nil }
  local CONFIG = require "lookout.config"
  res.read = CONFIG.read_features(base).per_device_domains
  os.execute("rm -rf " .. tmp)
  return res
end

T.test("api: op=features stores per_device_domains and asks the collector to reload", function()
  local r = features('{"per_device_domains":true}')
  T.match(r.out, "^Status: 200 OK")
  T.match(r.out, '"per_device_domains":true')
  T.eq(r.read, true); T.eq(r.reload, true)
  T.match(r.conf, "^config lookout 'main'\n\toption profile 'airtel%-aot5222zy'\n")   -- the rest of the file is kept
  T.match(r.conf, "\nconfig features 'features'\n\toption per_device_domains '1'\n$")
  -- switching it off rewrites the same option, wherever the section is
  r = features('{"per_device_domains":false}', { extra = "\nconfig features 'features'\n\toption per_device_domains '1'\n\nconfig network 'n'\n\toption isp_name 'X'\n" })
  T.match(r.out, "^Status: 200 OK")
  T.eq(r.read, false)
  local _, n = r.conf:gsub("per_device_domains", "")
  T.eq(n, 1, "one option, replaced in place")
  T.match(r.conf, "config features 'features'\n\toption per_device_domains '0'\n\nconfig network 'n'\n\toption isp_name 'X'\n")
end)

T.test("api: op=features validates and needs the key and POST", function()
  local function refused(body, opts, status, why)
    local r = features(body, opts)
    T.match(r.out, "^Status: " .. status)
    if why then T.match(r.out, why) end
    T.eq(r.reload, false, "no reload on " .. body)
    T.ok(not r.conf:find("features", 1, true), "config untouched on " .. body)
  end
  refused('{"per_device_domains":"yes"}', nil, "400", "must be a boolean")
  refused('{"per_device_domains":1}', nil, "400", "must be a boolean")
  refused('{"sites":true}', nil, "400", "unknown feature")
  refused('{}', nil, "400", "no feature")
  refused('{"per_device_domains":true}', { key = "nope" }, "401")
  refused('{"per_device_domains":true}', { method = "GET" }, "405")
end)

------------------------------------------------------------------ sign-in (plan 10)
-- POST op=<op> with a JSON body; files = { [path under run] = { data, age_s } }
local function post(op, body, opts)
  opts = opts or {}
  local tmp = T.tmpdir()
  local base, run = tmp .. "/base", tmp .. "/run"
  os.execute("mkdir -p " .. base .. "/data " .. run .. "/handoff")
  T.writef(base .. "/lookout.conf", "config lookout 'main'\n\toption profile 'generic'\n\toption run_dir '" .. run .. "'\n")
  if opts.key ~= false then T.writef(base .. "/data/key", "k3y\n") end
  for k, v in pairs(opts.files or {}) do
    T.writef(run .. "/" .. k, v[1])
    if v[2] then os.execute("touch -d @" .. (os.time() - v[2]) .. " " .. run .. "/" .. k) end
  end
  local e = { "LOOKOUT_BASE=" .. base, "REQUEST_METHOD=" .. (opts.method or "POST"), "QUERY_STRING=op=" .. op, "CONTENT_LENGTH=" .. #body }
  if not opts.noheader then e[#e + 1] = "HTTP_X_LOOKOUT=1" end
  if opts.cookie then e[#e + 1] = "HTTP_COOKIE='" .. opts.cookie .. "'" end
  if opts.proto then e[#e + 1] = "HTTP_X_FORWARDED_PROTO=" .. opts.proto end
  if opts.ctype then e[#e + 1] = "CONTENT_TYPE='" .. opts.ctype .. "'" end
  if opts.origin then e[#e + 1] = "HTTP_ORIGIN='" .. opts.origin .. "'" end
  T.writef(tmp .. "/body", body)
  local t0 = os.time()
  local out = T.sh("env -i PATH=$PATH " .. table.concat(e, " ") .. " lua " .. T.ROOT .. "/router/api.lua < " .. tmp .. "/body 2>&1")
  local left = T.sh("ls " .. run .. "/handoff")
  os.execute("rm -rf " .. tmp)
  return out, os.time() - t0, left
end
local HC = "Set%-Cookie: lookout_key=k3y; Path=/; Max%-Age=31536000; HttpOnly; SameSite=Strict\r\n"

T.test("api: login sets an HttpOnly, SameSite=Strict cookie; a wrong key waits and fails", function()
  local out = post("login", '{"key":"k3y"}')
  T.match(out, "^Status: 200 OK"); T.match(out, HC)
  T.match(post("login", '{"key":" k3y\\n"}'), HC, "surrounding space ignored")
  T.match(post("login", '{"key":"k3y"}', { proto = "https" }), "SameSite=Strict; Secure\r\n", "Secure behind an HTTPS tunnel")
  T.match(post("login", '{"key":"k3y"}', { origin = "https://dash.example.com" }), "SameSite=Strict; Secure\r\n", "Secure when the page is https (uhttpd passes Origin)")
  T.match(post("login", '{"key":"k3y"}', { origin = "http://192.168.1.1:8080" }), HC, "not Secure on plain http")
  local bad, took = post("login", '{"key":"k3x"}')
  T.match(bad, "^Status: 401"); T.ok(not bad:find("Set-Cookie", 1, true), "no cookie"); T.ok(took >= 1, "delay after a failure")
  T.match(post("login", '{"key":"k3"}'), "^Status: 401", "a prefix is not the key")
  T.match(post("login", '{"key":""}'), "^Status: 401")
  T.match(post("login", '{"key":"k3y"}', { key = false }), "^Status: 503", "no key file yet")
  T.match(post("login", '{"key":"k3y"}', { method = "GET" }), "^Status: 405")
end)

T.test("api: every POST needs X-Lookout: 1 or a JSON content type (both force a CORS preflight)", function()
  local out = post("login", '{"key":"k3y"}', { noheader = true })
  T.match(out, "^Status: 403"); T.ok(not out:find("Set-Cookie", 1, true))
  T.match(features('{"per_device_domains":true}', { noheader = true }).out, "^Status: 403")
  T.match(post("rename", '{"mac":"02:00:5e:00:00:01","name":"x"}', { noheader = true, cookie = "lookout_key=k3y" }), "^Status: 403")
  -- what a cross-site form can send: no preflight, so refused
  for _, ct in ipairs({ "text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x" }) do
    T.match(post("login", '{"key":"k3y"}', { noheader = true, ctype = ct }), "^Status: 403", ct)
  end
  -- uhttpd drops X-Lookout from the CGI environment; the page's JSON content type carries the check there
  T.match(post("login", '{"key":"k3y"}', { noheader = true, ctype = "application/json" }), "^Status: 200 OK")
  T.match(post("login", '{"key":"k3y"}', { noheader = true, ctype = "Application/JSON; charset=utf-8" }), "^Status: 200 OK")
end)

T.test("api: logout clears the cookie", function()
  local out = post("logout", "{}", { cookie = "lookout_key=k3y" })
  T.match(out, "^Status: 200 OK")
  T.match(out, "Set%-Cookie: lookout_key=; Path=/; Max%-Age=0; HttpOnly; SameSite=Strict\r\n")
end)

T.test("api: a LuCI handoff code signs in once, within 60 s", function()
  local code = string.rep("ab", 16)
  local out, _, left = post("login", '{"handoff":"' .. code .. '"}', { files = { ["handoff/" .. code] = { "" } } })
  T.match(out, "^Status: 200 OK"); T.match(out, HC)
  T.eq(left, "", "used up")
  out, _, left = post("login", '{"handoff":"' .. code .. '"}', { files = { ["handoff/" .. code] = { "", 120 } } })
  T.match(out, "^Status: 401", "expired"); T.eq(left, "", "an expired code is removed too")
  T.match(post("login", '{"handoff":"' .. code .. '"}'), "^Status: 401", "unknown code")
  T.match(post("login", '{"handoff":"../../data/key"}'), "^Status: 401", "not a code")
end)

T.test("api: a wrong cookie waits before 401", function()
  local t0 = os.time()
  T.match(api({ QUERY_STRING = "op=state", HTTP_COOKIE = "lookout_key=guess" }), "^Status: 401")
  T.ok(os.time() - t0 >= 1, "delay")
end)
