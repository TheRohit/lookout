-- landns.lua: the optional lookout.lan DNS name (Settings › Router). The pure side (what counts
-- as a conflict, what uci would change and put back) and the write path against a fake uci/dnsmasq:
-- only lookout's own named section is ever touched, and a failed restart is rolled back.
local T = ...
local LN = require "lookout.landns"
local S = require "lookout.settings"
local function secs(text) return S.parse(text) end

T.test("landns: a backwards clock step invalidates both refresh timers", function()
  for _, seconds in ipairs({ 5, 10, 60 }) do
    T.ok(not LN.recent(100, nil, seconds))
    T.ok(not LN.recent(100, 101, seconds))
    T.ok(LN.recent(100, 100, seconds))
    T.ok(LN.recent(100, 101 - seconds, seconds))
    T.ok(not LN.recent(100, 100 - seconds, seconds))
  end
end)

local function managed(ip)
  return "\nconfig domain 'lookout_lan'\n\toption name 'lookout.lan'\n\toption ip '" .. ip ..
         "'\n\toption lookout_ip '" .. ip .. "'\n"
end

local BASE = [[
config dnsmasq
	option domainneeded '1'
	option port '53'

config dhcp 'lan'
	option interface 'lan'
	option start '100'
	option limit '150'
]]

T.test("landns: the dashboard URL, including a non-default port", function()
  T.eq(LN.url("lookout.lan", 8080), "http://lookout.lan:8080/")
  T.eq(LN.url("lookout.lan", 80), "http://lookout.lan/")
  T.eq(LN.url("lookout.lan", nil), "http://lookout.lan:8080/")
  T.eq(LN.url("lookout.lan", 0), "http://lookout.lan:8080/")
  T.eq(LN.url("lookout.lan", 70000), "http://lookout.lan:8080/")
  T.eq(LN.url("lookout.lan", 8443), "http://lookout.lan:8443/")
end)

T.test("landns: own section, other claimants and /etc/hosts", function()
  local none = secs(BASE)
  T.eq(LN.own(none), nil)
  T.same(LN.claimants(none), {})

  local own = secs(BASE .. managed("192.168.1.1"))
  T.ok(LN.own_ok(LN.own(own)))
  T.same(LN.claimants(own), {}, "our own section is not a conflict")

  local foreign = secs(BASE .. "\nconfig domain 'nas'\n\toption name 'lookout.lan'\n\toption ip '192.168.1.9'\n")
  T.eq(#LN.claimants(foreign), 1)
  T.eq(LN.claimants(foreign)[1].key, "nas")
  T.eq(LN.claimants(foreign)[1].ip, "192.168.1.9")
  T.eq(LN.own_ok(LN.own(foreign)), false)

  -- other UCI ways to name it: a static host, a cname, a dnsmasq address or server line
  T.eq(#LN.claimants(secs(BASE .. "\nconfig host 'x'\n\toption name 'lookout.lan'\n\toption ip '192.168.1.9'\n")), 1)
  T.eq(#LN.claimants(secs(BASE .. "\nconfig cname 'x'\n\toption cname 'lookout.lan'\n\toption target 'other.lan'\n")), 1)
  T.eq(#LN.claimants(secs(BASE .. "\nconfig dnsmasq\n\tlist address '/lookout.lan/192.168.1.9'\n")), 1)
  T.eq(#LN.claimants(secs(BASE .. "\nconfig dnsmasq\n\tlist server '/lookout.lan/192.168.1.9'\n")), 1)
  T.eq(#LN.claimants(secs(BASE .. "\nconfig domain 'x'\n\toption name 'other.lan'\n")), 0, "another name is not a conflict")

  -- a section we made but someone turned into another name, or another type: not ours to edit
  local moved = secs(BASE .. "\nconfig domain 'lookout_lan'\n\toption name 'something.lan'\n\toption ip '192.168.1.1'\n")
  T.eq(LN.own_ok(LN.own(moved)), false)
  local retyped = secs(BASE .. "\nconfig host 'lookout_lan'\n\toption name 'lookout.lan'\n\toption ip '192.168.1.1'\n")
  T.eq(LN.own_ok(LN.own(retyped)), false)

  T.ok(LN.hosts_claim("127.0.0.1 localhost\n192.168.1.1 lookout.lan router\n"))
  T.ok(LN.hosts_claim("# lookout.lan\n192.168.1.1 lookout.lan\n"))
  T.ok(not LN.hosts_claim("192.168.1.1 router.lan lookout.lan.example\n"))
  T.ok(not LN.hosts_claim("# 192.168.1.1 lookout.lan\n"))
end)

T.test("landns: the plan adds, updates and removes only its own section", function()
  local base = secs(BASE)
  local p = LN.plan(base, { on = true, ip = "192.168.1.1", port = 8080 })
  T.ok(p and p.changed)
  T.same(p.changes, { "uci set dhcp.lookout_lan=domain", "uci set dhcp.lookout_lan.name='lookout.lan'",
                      "uci set dhcp.lookout_lan.ip='192.168.1.1'", "uci set dhcp.lookout_lan.lookout_ip='192.168.1.1'", "uci commit dhcp" })
  T.same(p.revert, { "uci delete dhcp.lookout_lan", "uci commit dhcp" })
  T.eq(p.url, "http://lookout.lan:8080/")

  local same = secs(BASE .. managed("192.168.1.1"))
  T.eq(LN.plan(same, { on = true, ip = "192.168.1.1" }).changed, false, "already correct: nothing to do")
  local changed = LN.plan(same, { on = true, ip = "192.168.1.20" })
  T.ok(changed.changed)
  T.match(changed.changes[3], "192.168.1.20")
  T.match(changed.revert[3], "192.168.1.1", "an update puts the old address back")

  local conflict = secs(BASE .. "\nconfig domain 'nas'\n\toption name 'lookout.lan'\n\toption ip '192.168.1.9'\n")
  local _, why = LN.plan(conflict, { on = true, ip = "192.168.1.1" })
  T.eq(why, "dnslan_conflict")
  _, why = LN.plan(conflict, { on = true, ip = "192.168.1.1", hosts = "192.168.1.1 lookout.lan\n" })
  T.eq(why, "dnslan_conflict")
  _, why = LN.plan(base, { on = true, ip = "not-an-address" })
  T.eq(why, "dnslan_no_ip")

  local moved = secs(BASE .. "\nconfig domain 'lookout_lan'\n\toption name 'other.lan'\n\toption ip '192.168.1.1'\n")
  _, why = LN.plan(moved, { on = true, ip = "192.168.1.1" })
  T.eq(why, "dnslan_taken", "never take over a section someone repurposed")
  _, why = LN.plan(moved, { on = false, ip = "192.168.1.1" })
  T.eq(why, "dnslan_taken", "and never delete it either")

  T.eq(LN.plan(base, { on = false, ip = "192.168.1.1" }).changed, false, "off when it is not there")
  local off = LN.plan(same, { on = false, ip = nil })
  T.ok(off and off.changed, "turning it off needs no LAN address")
  T.same(off.changes, { "uci delete dhcp.lookout_lan", "uci commit dhcp" })
  T.match(off.revert[1], "=domain")
  T.match(off.revert[2], "lookout%.lan")
  T.match(off.revert[3], "192%.168%.1%.1")
  -- a foreign claimant does not stop lookout removing its own section
  T.ok(LN.plan(secs(BASE .. managed("192.168.1.1") ..
                       "\nconfig domain 'nas'\n\toption name 'lookout.lan'\n\toption ip '192.168.1.9'\n"), { on = false, ip = "192.168.1.1" }).changed)
end)

T.test("landns: the status says what is there, and why it cannot be offered", function()
  local off = LN.status_from(secs(BASE), { ip = "192.168.1.1", port = 8080, running = true })
  T.eq(off.supported, true); T.eq(off.on, false); T.eq(off.url, "http://lookout.lan:8080/")

  local on = LN.status_from(secs(BASE .. managed("192.168.1.1")),
                            { ip = "192.168.1.1", port = 80, running = true })
  T.eq(on.on, true); T.eq(on.ip, "192.168.1.1"); T.eq(on.url, "http://lookout.lan/"); T.eq(on.stale, nil)

  local stale = LN.status_from(secs(BASE .. managed("192.168.1.9")),
                               { ip = "192.168.1.1", port = 8080, running = true })
  T.eq(stale.stale, true)

  local c = LN.status_from(secs(BASE .. "\nconfig domain 'nas'\n\toption name 'lookout.lan'\n\toption ip '192.168.1.9'\n"),
                           { ip = "192.168.1.1", port = 8080, running = true })
  T.eq(c.conflict.key, "nas"); T.eq(c.conflicts, 1)

  local h = LN.status_from(secs(BASE), { ip = "192.168.1.1", hosts = "192.168.1.1 lookout.lan\n" })
  T.eq(h.conflict.type, "hosts")

  local d = LN.status_from(secs("config dnsmasq\n\toption port '0'\n"), { ip = "192.168.1.1" })
  T.eq(d.dns_off, true)

  T.eq(LN.status_from(secs("config dhcp 'lan'\n\toption interface 'lan'\n"), { ip = "192.168.1.1" }).why, "dnslan_unsupported")
end)

-- a fake router: /etc/config/dhcp edited the way the uci lines in the plan say, a dnsmasq that is
-- started (or not), a restart that can fail, and the commands it ran
local function fake(o)
  o = o or {}
  local text = o.dhcp or BASE
  local running = o.running ~= false
  local pid, restarts, commits = 1234, 0, 0
  local pending = nil
  local cmds = {}
  local function strip_own(t)
    local out, skip = {}, false
    for line in (t .. "\n"):gmatch("([^\n]*)\n") do
      if line:match("^%s*config%s+domain%s+'lookout_lan'") then skip = true
      elseif skip and line:match("^%s*config%s") then skip = false end
      if not skip then out[#out + 1] = line end
    end
    return table.concat(out, "\n")
  end
  local sys = {}
  function sys.exists(p) return p == "/etc/init.d/dnsmasq" or (p == "/etc/config/dhcp" and text ~= nil) end
  function sys.sleep() end
  function sys.readf(p)
    if p == "/proc/" .. pid .. "/cmdline" then return "/usr/sbin/dnsmasq\0" end
    if p == "/proc/" .. pid .. "/stat" then return pid .. " (dnsmasq) S 1 0" end
    if p == "/proc/1/cmdline" then return "/sbin/procd\0" end
    if p == "/etc/config/dhcp" then
      if o.fail_readback and commits == 1 then return nil end
      return text
    end
    if p == "/etc/hosts" then return o.hosts or "127.0.0.1 localhost\n" end
  end
  function sys.time() return 1000 end
  function sys.sh(c)
    if c == "pidof dnsmasq" then return running and tostring(pid) or "" end
    if c == "uci -q changes dhcp && echo clean" then return o.dirty and "dhcp.lan.limit=40\nclean\n" or "clean\n" end
    return ""
  end
  function sys.loadjson(p, d)
    if p:match("lan_name%.json$") then return o.published or d end
    return d
  end
  function sys.exec(c)
    cmds[#cmds + 1] = c
    if c:match("init%.d/dnsmasq restart") then
      restarts = restarts + 1
      if o.restart_ok == false and restarts == 1 then return 1 end
      if not o.unchanged then pid = pid + 1 end
      running = true
      return 0
    end
    if c == "uci -q revert dhcp.lookout_lan" then pending = nil; return 0 end
    if c == "uci commit dhcp" and o.fail_commit then return 1 end
    local s = c:match("^uci set dhcp[.]lookout_lan[.]lookout_ip='(.*)'$"); if s then pending.marker = s; return 0 end
    s = c:match("^uci set dhcp[.]lookout_lan[.]name='(.*)'$"); if s then pending = pending or {}; pending.name = s; return 0 end
    s = c:match("^uci set dhcp[.]lookout_lan[.]ip='(.*)'$"); if s then pending = pending or {}; pending.ip = s; return 0 end
    if c == "uci set dhcp.lookout_lan=domain" then pending = pending or {}; return 0 end
    if c == "uci delete dhcp.lookout_lan" then pending = { del = true }; return 0 end
    if c == "uci commit dhcp" then
      commits = commits + 1
      text = strip_own(text)
      if pending and not pending.del then
        local own = secs(text)
        local old = LN.own(own)
        local name = pending.name or (old and old.o and old.o.name) or "lookout.lan"
        local ip = pending.ip or (old and old.o and old.o.ip) or "192.168.1.1"
        text = text:gsub("%s*$", "") .. "\n\nconfig domain 'lookout_lan'\n\toption name '" .. name .. "'\n\toption ip '" .. ip .. "'\n\toption lookout_ip '" .. pending.marker .. "'\n"
      end
      pending = nil
      return 0
    end
    return 1   -- anything else is a failed write
  end
  return sys, function() return cmds end, function() return text end
end

local CFG = { topology = "router", lan_ip = "192.168.1.1", server_port = 8080 }

T.test("landns: normal hosts allow enable; preexisting and edited records are never ours", function()
  T.eq(LN.status(fake(), CFG).conflict, nil)
  T.eq(LN.status(fake({ hosts = "192.168.1.25 lookout\n" }), CFG).conflict.type, "hosts")
  for _, entry in ipairs({
    "\nconfig domain 'lookout_lan'\n option name 'lookout.lan'\n option ip '192.168.1.1'\n",
    managed("192.168.1.1") .. " option instance 'custom'\n",
    (managed("192.168.1.1"):gsub("lookout_ip '192.168.1.1'", "lookout_ip '192.168.1.2'"))
  }) do
    local sys, cmds = fake({ dhcp = BASE .. entry })
    T.eq(LN.cleanup(sys, CFG), false)
    local _, why = LN.set(sys, CFG, true)
    T.eq(why, "dnslan_taken")
    T.same(cmds(), {})
  end
end)

T.test("landns: refuses pending edits and verifies a new daemon after restart", function()
  local sys, cmds = fake({ dirty = true })
  local _, why = LN.set(sys, CFG, true)
  T.eq(why, "dnslan_pending")
  T.same(cmds(), {})
  local bad, calls = fake({ fail_commit = true })
  _, why = LN.set(bad, CFG, true)
  T.eq(why, "dnslan_write")
  T.eq(calls()[#calls()], "uci -q revert dhcp.lookout_lan")
  local stuck = fake({ unchanged = true })
  _, why = LN.set(stuck, CFG, true)
  T.eq(why, "dnslan_recovery")
  T.eq(LN.status(stuck, CFG).on, false)
end)

T.test("landns: refuse ambiguous DNS instances and undo a commit after failed readback", function()
  local many, log = fake({ dhcp = BASE .. "\nconfig dnsmasq 'guest'\n" })
  local _, why = LN.set(many, CFG, true)
  T.eq(why, "dnslan_many")
  T.same(log(), {})
  for _, on in ipairs({ true, false }) do
    local sys, calls = fake({ fail_readback = true, dhcp = BASE .. (on and "" or managed(CFG.lan_ip)) })
    _, why = LN.set(sys, CFG, on)
    T.eq(why, "dnslan_write")
    T.eq(LN.status(sys, CFG).on, not on)
    T.match(calls()[#calls()], "dnsmasq restart")
  end
end)

T.test("landns: set writes uci, restarts DNS and answers the new view", function()
  local sys, cmds, text = fake()
  local v, why = LN.set(sys, CFG, true)
  T.eq(why, nil)
  T.eq(v.on, true); T.eq(v.ip, "192.168.1.1"); T.eq(v.url, "http://lookout.lan:8080/")
  T.match(text(), "config domain 'lookout_lan'")
  T.match(text(), "option name 'lookout.lan'")
  T.ok(#cmds() >= 5 and cmds()[#cmds()]:match("init%.d/dnsmasq restart") ~= nil)

  local v2 = LN.set(sys, CFG, false)
  T.eq(v2.on, false)
  T.ok(not text():find("lookout_lan", 1, true), "the section is gone")
end)

T.test("landns: set puts its own change back when uci or the restart fails", function()
  local sys, cmds, text = fake({ restart_ok = false })
  local v, why = LN.set(sys, CFG, true)
  T.eq(v, nil); T.eq(why, "dnslan_restart")
  T.ok(not text():find("lookout_lan", 1, true), "a failed enable leaves no record")
  T.match(table.concat(cmds(), "\n"), "uci delete dhcp%.lookout_lan", "and removes what it wrote")

  -- a restart that fails while turning it off puts the section back with its old address
  local sys2, _, text2 = fake({ restart_ok = false,
    dhcp = BASE .. managed("192.168.1.1") })
  local v2, why2 = LN.set(sys2, CFG, false)
  T.eq(v2, nil); T.eq(why2, "dnslan_restart")
  T.match(text2(), "config domain 'lookout_lan'")
  T.match(text2(), "option ip '192.168.1.1'")
end)

T.test("landns: unsupported and stopped DNS are refused without writing", function()
  local sys, cmds = fake({ running = false })
  local v, why = LN.set(sys, CFG, true)
  T.eq(v, nil); T.eq(why, "dnslan_stopped")
  T.same(cmds(), {})

  local sys2, _, text = fake()
  local v2, why2 = LN.set(sys2, CFG, true)
  T.eq(v2.on, true); T.eq(why2, nil)
  T.match(text(), "config dnsmasq")

  local ap = { topology = "ap", lan_ip = "192.168.1.1" }
  local st = LN.status(fake(), ap)
  T.eq(st.supported, false); T.eq(st.why, "dnslan_ap")
  local v3, why3 = LN.set(fake(), ap, true)
  T.eq(v3, nil); T.eq(why3, "dnslan_ap")

  local noip = { topology = "router" }
  T.eq(LN.status(fake(), noip).why, "dnslan_no_ip")

  local vendor = { topology = "router", lan_ip = "192.168.1.1" }
  local hw, log = fake()
  local _, refused = LN.set(hw, { vendor = { "vendor_hook" }, lan_ip = CFG.lan_ip }, true)
  T.eq(refused, "dnslan_unsupported")
  T.same(log(), {}, "vendor firmware is refused even with a dhcp config and init script")
  local custom = fake({ dhcp = BASE:gsub("config dnsmasq", "config dnsmasq\n option domain 'home.arpa'") })
  T.eq(LN.status(custom, { adguard_managed = true, lan_ip = CFG.lan_ip }).why, "dnslan_domain")
  T.eq(LN.status(custom, CFG).supported, true, "direct DNS does not need a forwarding rule")
  local sys3 = fake(); sys3.exists = function() return false end
  T.eq(LN.status(sys3, vendor).why, "dnslan_unsupported")

  -- DNS off in UCI (port 0) is not somewhere to add a name
  T.eq(LN.status(fake({ dhcp = "config dnsmasq\n\toption port '0'\n" }), vendor).why, "dnslan_disabled")
end)

T.test("landns: turning it off still works when the LAN address has gone", function()
  local sys, _, text = fake({ dhcp = BASE .. managed("192.168.1.1") })
  local view = LN.status(sys, { topology = "router", server_port = 8080 })
  T.ok(view.on and not view.supported, "the UI can still offer removal")
  local v, why = LN.set(sys, { topology = "router", server_port = 8080 }, false)
  T.eq(v ~= nil, true, tostring(why))
  T.ok(not text():find("lookout_lan", 1, true))
end)

T.test("landns: turning it off does not start a stopped DNS", function()
  local own = managed("192.168.1.1")
  local sys, cmds, text = fake({ running = false, dhcp = BASE .. own })
  local v = LN.set(sys, CFG, false)
  T.eq(v.on, false)
  T.ok(not text():find("lookout_lan", 1, true))
  for _, c in ipairs(cmds()) do T.ok(not c:match("init%.d/dnsmasq"), "no DNS start or restart: " .. c) end
end)

T.test("landns: the short address is a separate opt-in and is removed before DNS", function()
  local old = package.loaded["lookout.lan_shortcut"]
  local enabled, refuse, writes, stale = false, false, 0, false
  package.loaded["lookout.lan_shortcut"] = {
    status = function() return { supported = true, on = enabled, stale = stale } end,
    set = function(_, _, on)
      if refuse then return nil, "busy" end
      writes = writes + 1; enabled = on; stale = false; return true
    end
  }
  local ok, err = pcall(function()
    local sys = fake()
    local _, why = LN.set_shortcut(sys, CFG, true)
    T.eq(why, "dnslan_name_required")
    local st = LN.set(sys, CFG, true)
    T.ok(st.on and not st.shortcut.on and writes == 0)
    local record = sys.readf("/etc/config/dhcp")
    local direct = LN.set_shortcut(sys, CFG, true)
    T.ok(direct.shortcut.on and direct.url == "http://lookout.lan:8080/")
    T.eq(sys.readf("/etc/config/dhcp"), record, "enabling the shortcut never edits DNS")
    T.ok(not LN.set_shortcut(sys, CFG, false).shortcut.on)
    T.ok(LN.set_shortcut(sys, CFG, true).shortcut.on)
    refuse = true
    local failed, reason = LN.set(sys, CFG, false)
    T.ok(not failed and reason == "busy" and enabled)
    T.eq(sys.readf("/etc/config/dhcp"), record)
    refuse = false
    for _, o in ipairs({ { fail_commit = true }, { restart_ok = false }, { fail_readback = true } }) do
      o.dhcp = record
      local bad = fake(o)
      local result, code = LN.set(bad, CFG, false)
      T.eq(result, nil); T.eq(code, o.restart_ok == false and "dnslan_restart" or "dnslan_write")
      T.ok(enabled and LN.status(bad, CFG).on, "a clean DNS rollback restores the working shortcut")
    end
    for _, o in ipairs({ { stale = true }, { running = false }, { dhcp = BASE .. managed("192.168.1.9") } }) do
      enabled, stale = true, o.stale or false
      o.dhcp, o.fail_commit = o.dhcp or record, true
      local bad = fake(o)
      local _, code = LN.set(bad, CFG, false)
      T.eq(code, "dnslan_shortcut_removed")
      T.ok(not enabled and LN.status(bad, CFG).on, "unsafe redirect stays detached and the user is told")
    end
    enabled = true
    T.ok(not LN.set(sys, CFG, false).on and not enabled)
    stale = true
    T.ok(LN.set_shortcut(sys, CFG, false) and not stale, "remove a leftover list item")
    stale = true
    LN.cleanup(sys, CFG)
    T.ok(not stale, "uninstall clears residual shortcut state even after DNS was removed")
    for _, cfg in ipairs({ { lan_ip = CFG.lan_ip, server_port = 80 }, { lan_ip = "192.168.1.9" } }) do
      local other = fake({ dhcp = record })
      local v, code = LN.set_shortcut(other, cfg, true)
      T.ok(not v and code == (cfg.server_port == 80 and "lanshort_port" or "dnslan_stale"))
    end
  end)
  package.loaded["lookout.lan_shortcut"] = old
  if not ok then error(err) end
end)

T.test("landns: a failed status write drops stale data without masking a refusal", function()
  local sys = require "lookout.sys"
  local run = T.tmpdir()
  local path = run .. "/lan_name.json"
  T.writef(path, '{"on":true}')
  local h = require("lookout.actions").new({ cfg = { vendor = { "vendor_hook" } }, run = run })
  local write = sys.writef
  sys.writef = function(p, data) if p == path then return false end; return write(p, data) end
  local ok, result, why = pcall(h.lan_name_set, { on = true })
  sys.writef = write
  T.ok(ok); T.eq(result, nil); T.eq(why, "dnslan_unsupported")
  T.eq(LN.view(sys, CFG, run).pending, true)
end)

T.test("landns: the published view and the read-only op", function()
  local pub = { name = "lookout.lan", on = true, supported = true, ip = "192.168.1.1", port = 8080 }
  local sys = fake({ published = pub })
  local v = LN.view(sys, CFG, "/tmp/run")
  T.eq(v.on, true); T.eq(v.url, "http://lookout.lan:8080/")

  local none = LN.view(fake(), CFG, "/tmp/run")
  T.eq(none.pending, true); T.eq(none.name, "lookout.lan"); T.eq(none.url, "http://lookout.lan:8080/")

  -- a changed dashboard port is the router's now, never the one in an old file
  local p8080 = LN.view(fake({ published = pub }), { topology = "router", lan_ip = "192.168.1.1", server_port = 9090 }, "/tmp/run")
  T.eq(p8080.url, "http://lookout.lan:9090/"); T.eq(p8080.port, 9090)
end)

T.test("landns: the status file lists the live record, and cleanup removes only ours", function()
  local sys = fake({ dhcp = BASE .. managed("192.168.1.1") })
  local st = LN.status(sys, CFG)
  T.eq(st.on, true); T.eq(st.ip, "192.168.1.1"); T.eq(st.stale, nil); T.eq(st.supported, true)
  T.ok(LN.cleanup(sys, CFG))
  T.ok(not LN.status(sys, CFG).on)
  -- a section that is not ours is left alone
  local other = fake({ dhcp = BASE .. "\nconfig domain 'lookout_lan'\n\toption name 'other.lan'\n" })
  T.eq(LN.cleanup(other, CFG), false)
  T.match((other.readf and other.readf("/etc/config/dhcp")) or "", "other%.lan")
end)
