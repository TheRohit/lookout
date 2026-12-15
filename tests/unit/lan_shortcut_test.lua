-- lan_shortcut.lua: http://lookout.lan/ on port 80 opens the dashboard, which keeps its own port.
-- The pure side (the exact handler file uhttpd's json_script reads, what counts as ours, what a
-- uhttpd.main can be given it) and the write path against a fake uci/uhttpd: only our file and our
-- own list value are ever touched, and an answer that is not the one asked for is put back.
local T = ...
local LS = require "lookout.lan_shortcut"
local S = require "lookout.settings"

local FILE = "/etc/lookout-lan-redirect.v1.json"
local CFG = { lan_ip = "192.168.1.1", server_port = 8080 }

local BASE = [[
config uhttpd 'main'
	list listen_http '0.0.0.0:80'
	list listen_http '[::]:80'
	option redirect_https '0'
	option home '/www'
]]

local function secs(text) return S.parse(text) end
local function with_list(text) return text .. "\tlist json_script '" .. FILE .. "'\n" end

T.test("lan_shortcut: the handler file, the target and ownership by content", function()
  local want = '{"request":[["if",["and",["eq","REQUEST_METHOD","GET"],' ..
    '["eq","HTTP_HOST",["lookout.lan","lookout.lan:80"]],["eq","SERVER_PORT","80"],' ..
    '["eq","REQUEST_URI","/"]],["redirect","http://lookout.lan:8080/",302]]]}\n'
  T.eq(LS.json(8080), want)
  T.eq(LS.target(9090), "http://lookout.lan:9090/")
  T.eq(LS.target(nil), "http://lookout.lan:8080/")
  -- the file is a JSON object with a `request` list: what uhttpd's -H reader parses
  local ok, jsonc = pcall(require, "luci.jsonc")
  if ok then
    local doc = jsonc.parse(want)
    T.eq(type(doc), "table")
    T.eq(type(doc.request), "table")
    T.eq(doc.request[1][1], "if")
  end

  T.eq(LS.port_of(want), 8080)
  T.eq(LS.port_of(LS.json(9090)), 9090)
  T.eq(LS.port_of(want:gsub(",302", ",301")), nil, "an edited status is not ours")
  T.eq(LS.port_of(want .. " "), nil, "one added byte is an edit")
  T.eq(LS.port_of(nil), nil)
  T.eq(LS.port_of(""), nil)
  T.eq(LS.port_of('{"request":[]}\n'), nil, "someone else's handler is not ours")
end)

T.test("lan_shortcut: only our exact list value counts as listed", function()
  T.eq(LS.listed(nil), false)
  T.eq(LS.listed(secs(BASE)[1]), false)
  T.ok(LS.listed(secs(with_list(BASE))[1]))
  T.eq(LS.listed(secs(BASE .. "\tlist json_script '/etc/other.json'\n")[1]), false)
  T.eq(LS.listed(secs(BASE .. "\toption json_script '/etc/other.json'\n")[1]), false,
       "a one-string option is not a list we put something in")
end)

T.test("lan_shortcut: status is what is configured, and stale when it differs from what we write", function()
  local off = LS.status_from(secs(BASE), { ip = "192.168.1.1", port = 8080 })
  T.eq(off.supported, true); T.eq(off.on, false); T.eq(off.stale, nil); T.eq(off.why, nil)

  local on = LS.status_from(secs(with_list(BASE)), { ip = "192.168.1.1", port = 8080, file = LS.json(8080) })
  T.eq(on.supported, true); T.eq(on.on, true); T.eq(on.stale, nil)

  local moved = LS.status_from(secs(with_list(BASE)), { ip = "192.168.1.1", port = 9090, file = LS.json(8080) })
  T.eq(moved.on, true); T.eq(moved.stale, true, "the dashboard port changed under the file")

  local orphan = LS.status_from(secs(BASE), { ip = "192.168.1.1", port = 8080, file = LS.json(8080) })
  T.eq(orphan.on, false); T.eq(orphan.stale, true, "the file is there but the list does not hold it")

  local missing = LS.status_from(secs(with_list(BASE)), { ip = "192.168.1.1", port = 8080 })
  T.eq(missing.on, false); T.eq(missing.stale, true, "the list holds it but the file is gone")
end)

T.test("lan_shortcut: the reasons it cannot be offered", function()
  local ip = "192.168.1.1"
  local function why(t, o)
    o = o or { ip = ip }
    return LS.status_from(secs(t), o).why
  end
  T.eq(why(""), "lanshort_unsupported")
  T.eq(why("config uhttpd 'main'\n\tlist listen_http '0.0.0.0:8081'\n"), "lanshort_noport")
  local https = BASE:gsub("redirect_https '0'", "redirect_https '1'")
  T.eq(why(https), "lanshort_https")
  T.eq(why(BASE .. "\toption json_script '/etc/one.json'\n"), "lanshort_config")
  T.eq(why(BASE, { ip = ip, port = 80 }), "lanshort_port", "the dashboard is already on 80")
  T.eq(why(BASE, { port = 8080 }), "lanshort_no_ip")
  T.eq(why(BASE, { ip = "192.168.001.1" }), "lanshort_no_ip")
  T.eq(why(BASE .. "\nconfig uhttpd 'main'\n\tlist listen_http '0.0.0.0:80'\n"), "lanshort_unsupported",
       "two sections named main is not a stock uhttpd")
  T.eq(why(BASE .. "\nconfig uhttpd 'extra'\n\tlist listen_http '0.0.0.0:80'\n"), "lanshort_config",
       "another instance is left to itself")
end)

-- a fake router: /etc/config/uhttpd and our file edited the way the uci lines say, a uhttpd that
-- answers on 80 and on the dashboard port, and a reload that can fail or change nothing
local function fake(o)
  o = o or {}
  local text = o.uci or BASE
  local file = o.file
  local dash = o.dash or 8080
  local cmds, asks = {}, {}
  local pending, reloads = nil, 0
  local loaded = o.file and LS.port_of(o.file)

  local function main(t)
    for _, s in ipairs(S.parse(t)) do if s.name == "main" then return s end end
  end
  local function listed(t)
    local s = main(t)
    if not s then return false end
    local v = s.o.json_script
    for _, x in ipairs(type(v) == "table" and v or { v }) do if x == FILE then return true end end
    return false
  end
  local function apply(op)
    if op == "add" then
      if listed(text) then return end
      local lines, at, inmain = {}, nil, false
      for line in (text .. "\n"):gmatch("([^\n]*)\n") do
        lines[#lines + 1] = line
        if line:match("^config%s") then inmain = line:match("^config%s+uhttpd%s+'main'%s*$") ~= nil end
        if inmain then at = #lines end
      end
      if at then table.insert(lines, at + 1, "\tlist json_script '" .. FILE .. "'") end
      text = table.concat(lines, "\n")
    else
      local out = {}
      for line in (text .. "\n"):gmatch("([^\n]*)\n") do
        if line:match("^%s*list%s+json_script%s+'(.-)'%s*$") ~= FILE then out[#out + 1] = line end
      end
      text = table.concat(out, "\n")
    end
  end

  local sys = {}
  function sys.sleep() end
  function sys.exists(p) return p == "/etc/init.d/uhttpd" or p == "/etc/config/uhttpd" end
  function sys.readf(p)
    if p == "/etc/config/uhttpd" then return text end
    if p == FILE then return file end
  end
  function sys.writef(p, d)
    cmds[#cmds + 1] = "write " .. p
    if p ~= FILE then return false end
    file = d
    return true
  end
  function sys.remove(p)
    cmds[#cmds + 1] = "rm " .. p
    if p ~= FILE then return nil end
    file = nil
    return true
  end
  function sys.sh(c)
    if c == "uci -q changes uhttpd && echo clean" then
      return (o.dirty and "uhttpd.main.home='/www'\n" or "") .. "clean\n"
    end
    return ""
  end
  function sys.exec(c)
    cmds[#cmds + 1] = c
    if c:match("^uci add_list uhttpd%.main%.json_script='") then pending = "add"; return 0 end
    if c:match("^uci del_list uhttpd%.main%.json_script='") then pending = "del"; return 0 end
    if c == "uci -q revert uhttpd.main.json_script" then pending = nil; return 0 end
    if c == "uci commit uhttpd" then
      if o.fail_commit then return 1 end
      if pending then apply(pending); pending = nil end
      return 0
    end
    if c == LS.RELOAD or c == LS.RESTART then
      reloads = reloads + 1
      if reloads <= (o.fail_reloads or 0) or (o.reload_ok == false and reloads == 1) then return 1 end
      if c == LS.RESTART or not listed(text) or not loaded then
        loaded = listed(text) and LS.port_of(file) or nil
      end
      return 0
    end
    return 1
  end
  function sys.ask(host, port, raw)
    local name = raw:match("Host: ([^\r\n]+)")
    asks[#asks + 1] = name .. " " .. port
    if o.stopped then return nil end
    if reloads > 0 and (o.wait or 0) > 0 then o.wait = o.wait - 1; return nil end
    if o.admin_dies and reloads > 0 and port == 80 and name ~= LS.NAME then return nil end
    local live = o.stuck and dash or loaded
    if port == 80 then
      if name == LS.NAME and live and not o.shadowed then
        return "HTTP/1.1 302 Found\r\nLocation: " .. LS.target(live) .. "\r\nContent-Length: 0\r\n\r\n"
      end
      return "HTTP/1.1 302 Found\r\nLocation: /cgi-bin/luci/\r\nContent-Length: 0\r\n\r\n"
    end
    if port == dash then return "HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok" end
  end

  local st = { cmds = cmds, asks = asks }
  function st.text() return text end
  function st.file() return file end
  function st.listed() return listed(text) end
  function st.reloads() return reloads end
  return sys, st
end

T.test("lan_shortcut: turning it on writes one file and one list value, then checks the answers", function()
  local sys, s = fake()
  T.eq(LS.status(sys, CFG).on, false)
  T.eq(LS.set(sys, CFG, true), true)
  T.eq(s.file(), LS.json(8080), "the file holds exactly the handler this module writes")
  T.ok(s.listed())
  local joined = table.concat(s.cmds, "\n")
  T.match(joined, "uci add_list uhttpd%.main%.json_script='/etc/lookout%-lan%-redirect%.v1%.json'")
  T.match(joined, "uci commit uhttpd")
  T.match(joined, "init%.d/uhttpd reload")
  T.same(s.asks, { "192.168.1.1 80", "lookout.lan 80", "192.168.1.1 80", "lookout.lan:8080 8080" },
         "the admin address before, then the name, the admin address and the dashboard after")
  T.eq(LS.status(sys, CFG).on, true)

  local n = #s.cmds
  T.eq(LS.set(sys, CFG, true), true)
  T.eq(#s.cmds, n, "already on: no command")
end)

T.test("lan_shortcut: already configured must still work before reporting success", function()
  for _, o in ipairs({ { stopped = true }, { shadowed = true }, { dash = 9090 } }) do
    o.uci, o.file = with_list(BASE), LS.json(8080)
    local sys, st = fake(o)
    local ok, why = LS.set(sys, CFG, true)
    T.eq(ok, nil); T.eq(why, o.stopped and "lanshort_stopped" or "lanshort_verify")
    T.same(st.cmds, {})
  end
end)

T.test("lan_shortcut: a delayed reload, failed commit and stopped admin service", function()
  local sys, st = fake({ wait = 2 })
  T.ok(LS.set(sys, CFG, true))
  T.eq(st.reloads(), 1)
  local bad, b = fake({ fail_commit = true })
  local _, why = LS.set(bad, CFG, true)
  T.eq(why, "lanshort_write")
  T.ok(not b.listed() and not b.file() and b.reloads() == 0)
  local stopped, s = fake({ stopped = true, uci = with_list(BASE), file = LS.json(8080) })
  T.ok(LS.set(stopped, {}, false))
  T.ok(not s.listed() and not s.file() and s.reloads() == 0)
end)

T.test("lan_shortcut: a new dashboard port rewrites the file and adds no second list value", function()
  local sys, s = fake({ uci = with_list(BASE), file = LS.json(8080), dash = 9090 })
  local cfg = { lan_ip = "192.168.1.1", server_port = 9090 }
  T.eq(LS.status(sys, cfg).stale, true)
  T.eq(LS.set(sys, cfg, true), true)
  T.eq(s.file(), LS.json(9090))
  T.match(table.concat(s.cmds, "\n"), "init%.d/uhttpd restart", "changed file, same handler argument")
  T.eq(select(2, s.text():gsub("list json_script", "")), 1)
  T.ok(not table.concat(s.cmds, "\n"):find("add_list", 1, true))
end)

T.test("lan_shortcut: a stale file that is not listed is listed without being rewritten", function()
  local sys, s = fake({ file = LS.json(8080) })
  T.eq(LS.status(sys, CFG).stale, true)
  T.eq(LS.set(sys, CFG, true), true)
  T.ok(s.listed())
  for _, c in ipairs(s.cmds) do T.ok(c ~= "write " .. FILE, "no rewrite needed: " .. c) end
end)

T.test("lan_shortcut: an answer that is not the redirect puts the list value and file back", function()
  local sys, s = fake({ shadowed = true })
  local v, why = LS.set(sys, CFG, true)
  T.eq(v, nil); T.eq(why, "lanshort_verify")
  T.match(table.concat(s.cmds, "\n"), "uci del_list uhttpd%.main%.json_script")
  T.eq(s.listed(), false)
  T.eq(s.file(), nil, "a failed enable leaves nothing behind")
  T.eq(LS.status(sys, CFG).on, false)
end)

T.test("lan_shortcut: a reload that fails, and an admin page that stops answering, are undone", function()
  local sys, s = fake({ reload_ok = false })
  local v, why = LS.set(sys, CFG, true)
  T.eq(v, nil); T.eq(why, "lanshort_restart")
  T.eq(s.listed(), false); T.eq(s.file(), nil)
  T.eq(s.reloads(), 2, "the undo reloads again")

  local sys2, s2 = fake({ admin_dies = true })
  local v2, why2 = LS.set(sys2, CFG, true)
  T.eq(v2, nil); T.eq(why2, "lanshort_recovery")
  T.eq(s2.listed(), false); T.eq(s2.file(), nil)
end)

T.test("lan_shortcut: rollback retries the restored service once, without replaying UCI", function()
  for _, failures in ipairs({ 2, 3 }) do
    local sys, st = fake({ fail_reloads = failures })
    local v, why = LS.set(sys, CFG, true)
    T.eq(v, nil); T.eq(why, failures == 2 and "lanshort_restart" or "lanshort_recovery")
    T.eq(st.reloads(), 3); T.eq(st.listed(), false); T.eq(st.file(), nil)
    T.eq(select(2, table.concat(st.cmds, "\n"):gsub("uci commit uhttpd", "")), 2)
  end
  for _, value in ipairs({ false, "edited" }) do
    local sys, st = fake({ uci = with_list(BASE), file = value or nil, fail_reloads = 1 })
    local _, why = LS.set(sys, CFG, false)
    T.eq(why, "lanshort_recovery"); T.eq(st.listed(), false); T.eq(st.file(), value or nil)
    T.eq(st.reloads(), 2)
  end
end)

T.test("lan_shortcut: a file that is not ours, pending edits and a stopped server are refused", function()
  local sys, s = fake({ file = '{"request":[]}\n' })
  local v, why = LS.set(sys, CFG, true)
  T.eq(v, nil); T.eq(why, "lanshort_taken"); T.same(s.cmds, {})

  local edited = "{not a valid rule"
  local broken, b = fake({ uci = with_list(BASE), file = edited })
  T.ok(LS.status(broken, CFG).on and not LS.status(broken, CFG).supported)
  T.ok(LS.set(broken, CFG, false), "the reserved reference can still be detached")
  T.ok(not b.listed() and b.file() == edited, "do not delete or overwrite an edited file")

  local sys2, s2 = fake({ dirty = true })
  _, why = LS.set(sys2, CFG, true)
  T.eq(why, "lanshort_pending"); T.same(s2.cmds, {}, "nothing is written before the pending edits are gone")

  local sys3, s3 = fake({ stopped = true })
  _, why = LS.set(sys3, CFG, true)
  T.eq(why, "lanshort_stopped"); T.same(s3.cmds, {})

  local sys4, s4 = fake()
  _, why = LS.set(sys4, { vendor = { "vendor_hook" }, lan_ip = "192.168.1.1" }, true)
  T.eq(why, "lanshort_unsupported"); T.same(s4.cmds, {})
  local sys5 = fake()
  sys5.exists = function() return false end
  T.eq(LS.status(sys5, CFG).why, "lanshort_unsupported")

  local sys6, s6 = fake()
  _, why = LS.set(sys6, { lan_ip = "192.168.1.1", server_port = 80 }, true)
  T.eq(why, "lanshort_port"); T.same(s6.cmds, {})
end)

T.test("lan_shortcut: turning it off removes our value and file, and keeps other handlers", function()
  local sys, s = fake({ uci = with_list(BASE .. "\tlist json_script '/etc/other.json'\n"),
                        file = LS.json(8080) })
  T.eq(LS.set(sys, CFG, false), true)
  T.eq(s.listed(), false)
  T.eq(s.file(), nil)
  T.match(s.text(), "json_script '/etc/other%.json'")
  T.ok(not s.text():find("lookout-lan-redirect", 1, true))
  for _, c in ipairs(s.cmds) do
    T.ok(not c:find("other.json", 1, true), "another handler is left alone: " .. c)
  end
  T.eq(LS.status(sys, CFG).on, false)

  local n = #s.cmds
  T.eq(LS.set(sys, CFG, false), true)
  T.eq(#s.cmds, n, "already off: no command")
end)

T.test("lan_shortcut: turning it off works when the file has gone, and puts itself back on failure", function()
  local sys, s = fake({ uci = with_list(BASE) })
  T.eq(LS.set(sys, CFG, false), true)
  T.eq(s.listed(), false)

  -- A file nobody lists might still be loaded until the active process reloads.
  local sys0, s0 = fake({ file = LS.json(8080) })
  T.eq(LS.set(sys0, CFG, false), true)
  T.eq(s0.file(), nil)
  T.eq(s0.reloads(), 1)

  local sys2, s2 = fake({ uci = with_list(BASE), file = LS.json(8080), stuck = true })
  local v, why = LS.set(sys2, CFG, false)
  T.eq(v, nil); T.eq(why, "lanshort_verify")
  T.ok(s2.listed(), "the list value is back")
  T.eq(s2.file(), LS.json(8080), "and so is the file")
  T.eq(LS.status(sys2, CFG).on, true)
end)

-- Exercise -H in the real package, independent of the fake above. A private test web root
-- on loopback; never change the image’s admin config or start a service on the host.
T.test("lan_shortcut: real uhttpd redirects only the exact HTTP entry point", function()
  if not T.readf("/.dockerenv") or not T.readf("/etc/openwrt_release") then T.skip("OpenWrt container only") end
  local sys = require "lookout.sys"
  if sys.ask("127.0.0.1", 80, nil, { wait = 1 }) then T.skip("port 80 already in use") end
  local dir = T.tmpdir()
  T.writef(dir .. "/index.html", "admin page")
  T.writef(dir .. "/rule.json", LS.json(9090))
  local pid = tonumber(T.sh("uhttpd -f -h " .. dir .. " -p 127.0.0.1:80 -H " .. dir .. "/rule.json </dev/null >/dev/null 2>&1 & echo $!"))
  local ok, err = pcall(function()
    local function request(host, path)
      return sys.ask("127.0.0.1", 80, "GET " .. path .. " HTTP/1.0\r\nHost: " .. host .. "\r\n\r\n", { wait = 1 }) or ""
    end
    for _ = 1, 20 do if sys.ask("127.0.0.1", 80, nil, { wait = 1 }) then break end; sys.sleep(0.1) end
    for _, host in ipairs({ "lookout.lan", "lookout.lan:80" }) do
      local reply = request(host, "/")
      T.match(reply, "^HTTP/%d%.%d 302 ")
      T.match(reply, "Location: http://lookout%.lan:9090/\r\n")
    end
    T.match(request("127.0.0.1", "/"), "admin page")
    T.match(request("lookout.lan.example", "/"), "admin page")
    T.match(request("lookout.lan", "/index.html"), "admin page")
    T.match(request("lookout.lan", "/?q=1"), "admin page")
  end)
  if pid then sys.kill(pid, 15) end
  os.execute("rm -rf " .. dir)
  if not ok then error(err) end
end)
