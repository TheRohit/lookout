-- api.lua as httpd.lua runs it: config from lookout.conf / run_dir/config.json, the key
-- cookie under the new name, and the old nd_key cookie accepted once and replaced (rename-shim).
local T = ...

local function api(env)
  local tmp = T.tmpdir()
  local base, run = tmp .. "/base", tmp .. "/run"
  os.execute("mkdir -p " .. base .. "/data " .. run)
  T.writef(base .. "/lookout.conf", "config lookout 'main'\n\toption profile 'airtel-aot5222zy'\n\toption run_dir '" .. run .. "'\n")
  T.writef(base .. "/data/key", "k3y\n")
  T.writef(run .. "/state.json", '{"v":1,"devices":[]}')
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
