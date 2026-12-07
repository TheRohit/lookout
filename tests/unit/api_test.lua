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
  T.match(out, "Set%-Cookie: lookout_key=k3y; Path=/; Max%-Age=31536000; SameSite=Strict\r\n")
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
