local T = ...
local sys = require "lookout.sys"
local edge = require "lookout.edge"
local admin = "lookout_key=admin"
local function site(fn)
  return function()
    local base = T.tmpdir()
    local run = base .. "/run"
    os.execute("mkdir -p " .. base .. "/data " .. run)
    T.writef(base .. "/lookout.conf", "config lookout 'main'\n option profile 'generic'\n option run_dir '" .. run .. "'\n")
    T.writef(base .. "/data/key", "admin\n")
    T.writef(run .. "/state.json", '{"schema":2}')
    local api = assert(loadfile(T.ROOT .. "/router/api.lua"))("module", { base = base, sleep = function() end })
    local function call(op, cookie, body, opts)
      local e = { REQUEST_METHOD = body and "POST" or "GET", QUERY_STRING = "op=" .. op,
        CONTENT_TYPE = "application/json", CONTENT_LENGTH = #(body or ""), HTTP_COOKIE = cookie }
      for k, v in pairs(opts or {}) do e[k] = v end
      local req = edge.request(function(k) return e[k] end, function() return body end)
      return api(req)
    end
    local sleep = sys.sleep
    sys.sleep = function() end
    local ok, err = pcall(fn, call, base, run)
    sys.sleep = sleep
    os.execute("rm -rf " .. base)
    if not ok then error(err, 0) end
  end
end

local function invite(call)
  local response = call("mobile_invite", admin, "{}")
  T.eq(response.status, "200 OK")
  T.eq(#response.json.code, 32)
  T.eq(response.cookies, nil)
  return sys.json.stringify({ code = response.json.code })
end

local function pair(call)
  local body = invite(call)
  local r = call("mobile_pair", nil, body)
  T.eq(r.status, "200 OK")
  T.match(r.json.key, "^m%.%x+%.%x+$")
  T.eq(#r.json.key, 99)
  T.eq(r.cookies, nil)
  T.match(call("mobile_pair", nil, body).status, "^401")
  return "lookout_key=" .. r.json.key
end

T.test("mobile: only GET state accepts a phone credential", site(function(call)
  local phone = pair(call)
  local r = call("state", phone)
  T.match(r.status, "^200"); T.eq(r.cookies, nil)
  T.match(call("state&rev=" .. r.headers.ETag, phone).status, "^204")
  T.match(call("state", phone, "{}").status, "^401")
  T.match(call("state", "nd_key=" .. phone:sub(13)).status, "^401") -- rename-shim
  T.match(call("state", phone:sub(1,-2) .. (phone:sub(-1) == "f" and "0" or "f")).status, "^401")
  T.match(call("login", nil, sys.json.stringify({ key = phone:sub(13) })).status, "^401")
  for _, op in ipairs({ "ins", "doctor", "device_icons", "remote" }) do
    T.match(call(op, phone).status, "^401", op)
  end
  for _, op in ipairs({ "mobile_invite", "mobile_revoke", "rename", "features" }) do
    T.match(call(op, phone, "{}").status, "^401", op)
  end
  T.match(call("status", phone, nil, { SCRIPT_NAME = "/api/remote", PATH_INFO = "/status" }).status, "^401")
end))

T.test("mobile: revoke and changing the dashboard key invalidate phones and outstanding invites", site(function(call, base)
  local a, b, pending = pair(call), pair(call), invite(call)
  T.ok(a ~= b)
  T.eq(call("state", a).status, "200 OK")
  T.eq(call("state", b).status, "200 OK")
  T.eq(call("mobile_revoke", admin, "{}").status, "200 OK")
  T.match(call("state", a).status, "^401")
  T.match(call("state", b).status, "^401")
  T.match(call("mobile_pair", nil, pending).status, "^401")
  local new, code = pair(call), invite(call)
  T.writef(base .. "/data/key", "other")
  T.match(call("state", new).status, "^401")
  T.match(call("mobile_pair", nil, code).status, "^401")
  T.eq(call("state", "lookout_key=other").status, "200 OK")
end))

T.test("mobile: method, setup, content type, time and storage checks", site(function(call, base, run)
  T.match(call("mobile_invite", nil, "{}").status, "^401")
  T.match(call("mobile_revoke", nil, "{}").status, "^401")
  T.match(call("mobile_pair").status, "^405")
  T.match(call("mobile_invite", admin).status, "^405")
  T.match(call("mobile_revoke", admin).status, "^405")
  local code = invite(call)
  T.match(call("mobile_pair", nil, code, { CONTENT_TYPE = "text/plain" }).status, "^403")
  T.match(call("mobile_pair", nil, '{"code":"../"}').status, "^401")
  T.eq(sys.lstat(base .. "/mobile/signing-key").modestr, "rw-------")
  T.eq(sys.lstat(run .. "/websetup").modestr, "rwx------")
  os.execute("touch -d @" .. (sys.time()-60) .. " " .. run .. "/websetup/mobile-*")
  T.match(call("mobile_pair", nil, code).status, "^401")
  local token = invite(call)
  os.execute("touch -d @" .. (sys.time()+300) .. " " .. run .. "/websetup/mobile-*")
  T.match(call("mobile_pair", nil, token).status, "^401")
  local phone, pending = pair(call), invite(call)
  T.writef(base .. "/lookout.conf", "config setup 'setup'\n option state 'new'\n")
  T.match(call("mobile_pair", nil, pending).status, "^403")
  T.match(call("mobile_invite", admin, "{}").status, "^403")
  T.match(call("state", phone).status, "^403")
end))

T.test("mobile: refuse unsafe signing paths and files", site(function(call, base)
  local mobile = base .. "/mobile"
  os.execute("ln -s " .. base .. "/data " .. mobile)
  T.match(call("mobile_invite", admin, "{}").status, "^503")
  T.match(call("mobile_revoke", admin, "{}").status, "^503")
  T.ok(not sys.lstat(base .. "/data/signing-key"))
  sys.remove(mobile)
  local phone = pair(call)
  os.execute("ln " .. mobile .. "/signing-key " .. base .. "/copy")
  T.match(call("state", phone).status, "^401")
  sys.remove(mobile .. "/signing-key")
  os.execute("ln -s " .. base .. "/copy " .. mobile .. "/signing-key")
  T.match(call("state", phone).status, "^401")
  T.match(call("mobile_invite", admin, "{}").status, "^503")
  local before = sys.readf(base .. "/copy")
  T.eq(call("mobile_revoke", admin, "{}").status, "200 OK")
  T.eq(sys.readf(base .. "/copy"), before)
end))

T.test("mobile: competing CGI exchanges yield just one phone credential", site(function(call, base)
  local code = invite(call)
  T.writef(base .. "/post", code)
  local cmd = "env -i PATH=$PATH LOOKOUT_BASE=" .. base .. " QUERY_STRING=op=mobile_pair REQUEST_METHOD=POST CONTENT_TYPE=application/json CONTENT_LENGTH=" .. #code .. " lua " .. T.ROOT .. "/router/api.lua < " .. base .. "/post"
  os.execute(cmd .. " > " .. base .. "/r1 & " .. cmd .. " > " .. base .. "/r2 & wait")
  local responses = { T.readf(base .. "/r1"), T.readf(base .. "/r2") }
  table.sort(responses)
  T.match(responses[1], "^Status: 200 OK")
  T.match(responses[2], "^Status: 401")
  local phone = responses[1]:match('"key":"([^"]+)"')
  T.eq(call("state", "lookout_key=" .. phone).status, "200 OK")
end))
