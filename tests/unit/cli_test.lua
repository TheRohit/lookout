-- router/cli.lua (the `lookout` command) against a temporary tarball-style install: settings in
-- <base>/lookout.conf (the test images have no /etc/config/lookout), no service to restart.
local T = ...
local REPO = T.ROOT
local function q(s) return "'" .. tostring(s):gsub("'", "'\\''") .. "'" end

local CONF = [[
# test settings
config lookout 'main'
	option profile 'generic'
	option run_dir '%s/run'

config setup 'setup'                   # comment kept
	option state 'new'

config server 'server'
	option port '8099'
	list listen '127.0.0.1'
	list listen '::1'
]]

local function base(conf)
  local d = T.tmpdir()
  os.execute("cp -R " .. q(REPO .. "/router/lib") .. " " .. q(d .. "/lib") .. " && mkdir -p " .. q(d .. "/run"))
  T.writef(d .. "/lookout.conf", (conf or CONF):format(d))
  return d
end
-- run the CLI; returns stdout+stderr and the exit code
local function cli(d, args)
  local o = T.sh("cd " .. q(d) .. " && LOOKOUT_BASE=" .. q(d) .. " lua " .. q(REPO .. "/router/cli.lua") .. " " .. args .. " 2>&1; echo \"rc=$?\"")
  local rc = tonumber(o:match("rc=(%d+)%s*$"))
  return (o:gsub("rc=%d+%s*$", "")), rc
end

T.test("the MCP server: one-time output, private verifier, rotation and revocation", function()
  local d = base()
  local path = d .. "/mcp.sha256"
  local function issue(action)
    local out, rc = cli(d, "mcp " .. action)
    T.eq(rc, 0)
    local config = require("luci.jsonc").parse(out:match("{.*}")).mcpServers.lookout
    local token = config.headers.Authorization:match("^Bearer (%x+)$")
    T.ok(out:find("URL: " .. config.url .. "\nAuthorization: Bearer " .. token, 1, true))
    T.eq(config.url, "http://127.0.0.1:8099/api/mcp")
    T.eq(#token, 32)
    T.eq(T.readf(path), require("lookout.sync.sha256").hex(token) .. ":" .. require("lookout.mcp_access").all)
    T.eq(T.sh("ls -l " .. q(path) .. " | cut -c1-10"), "-rw-------\n")
    return token
  end
  local token = issue("enable")
  T.eq(cli(d, "mcp status"), "The MCP server is on.\nShared groups: " .. require("lookout.mcp_access").all .. "\n")
  local out, rc = cli(d, "mcp enable")
  T.eq(rc, 1); T.ok(not out:find(token, 1, true))
  T.ok(issue("rotate") ~= token)
  local before = T.readf(path):sub(1,64)
  T.match(cli(d,"mcp allow devices,wifi"), "devices,wifi")
  T.eq(T.readf(path),before .. ":devices,wifi")
  local _,bad=cli(d,"mcp allow devices,wrong"); T.eq(bad,1)
  T.eq(cli(d, "mcp disable"), "The MCP server is off.\n")
  T.eq(T.readf(path), nil)
  os.execute("rm -rf " .. q(d))
end)

T.test("mcp configuration uses the cached LAN address for a wildcard listener", function()
  local d = base((CONF:gsub("127.0.0.1", "0.0.0.0")))
  T.writef(d .. "/run/config.json", '{"lan_ip":"192.168.42.1"}')
  local out, rc = cli(d, "mcp enable")
  T.eq(rc, 0); T.match(out, "local commands, see https://")
  T.eq(require("luci.jsonc").parse(out:match("{.*}")).mcpServers.lookout.url, "http://192.168.42.1:8099/api/mcp")
  os.remove(d .. "/run/config.json")
  T.match(cli(d, "mcp rotate"), "<router address>")
  os.execute("rm -rf " .. q(d))
end)

T.test("UCI without the web account leaves the verifier owner-only", function()
  local d = base()
  -- Simulate a UCI install entirely in the temporary directory.
  T.writef(d .. "/bootstrap.lua", [[
    package.path = "./lib/?.lua;" .. package.path
    local sys = require "lookout.sys"
    local read = sys.readf
    sys.readf = function(p) if p == "/etc/passwd" then return "" end; return read(p) end
    require("lookout.settings").UCI = "./lookout.conf"
    require("lookout.mcp_access").path = function() return "./mcp.sha256" end
  ]])
  local out = T.sh("cd " .. q(d) .. " && LUA_INIT=@bootstrap.lua LOOKOUT_BASE=. lua " .. q(REPO .. "/router/cli.lua") .. " mcp enable >/dev/null; echo $?")
  T.eq(out, "0\n")
  T.eq(T.sh("ls -l " .. q(d .. "/mcp.sha256") .. " | cut -c1-10"), "-rw-------\n")
  os.execute("rm -rf " .. q(d))
end)

T.test("_get and _listen read lookout.conf (literal IPv4 and IPv6 addresses)", function()
  local d = base()
  T.eq(cli(d, "_get server.port"), "8099\n")
  local _, rc = cli(d, "_get server.nothing"); T.eq(rc, 1)
  local o, rc2 = cli(d, "_listen")
  T.eq(rc2, 0); T.eq(o, "127.0.0.1:8099\n[::1]:8099\n")
  T.eq(cli(d, "url"), "http://127.0.0.1:8099/\nhttp://[::1]:8099/\n")
end)

T.test("_listen: an interface with no address is reported, not guessed", function()
  local d = base(CONF:gsub("list listen '127.0.0.1'\n\tlist listen '::1'", "list listen 'nosuch0'"))
  local o, rc = cli(d, "_listen")
  T.eq(rc, 1); T.match(o, "no address found for listen 'nosuch0'")
  local o2 = cli(d, "_listen")
  T.ok(not o2:find(":8099", 1, true), "no address printed")
end)

T.test("_listen: a device name (the wizard's \"Use as\" on a port) gives that device's address", function()
  local d = base(CONF:gsub("list listen '127.0.0.1'\n\tlist listen '::1'", "list listen 'lo'"))
  local o, rc = cli(d, "_listen")
  T.eq(rc, 0); T.eq(o, "127.0.0.1:8099\n")
end)

T.test("setup code: created once, mode 600, shown, reset; state edited in place", function()
  local d = base()
  local tok = d .. "/data/setup-token"
  local _, rc = cli(d, "_init-token"); T.eq(rc, 0)
  local t1 = (T.readf(tok) or ""):match("^([0-9A-HJKMNP-TV-Z]+)\n$")
  T.ok(t1 and #t1 == 26, "128-bit code, 26 Crockford base32 characters")
  T.eq(T.sh("ls -l " .. q(tok) .. " | cut -c1-10"), "-rw-------\n")
  cli(d, "_init-token")
  T.eq(T.readf(tok), t1 .. "\n", "not replaced while one exists")
  local SC = require "lookout.setupcode"
  T.eq(cli(d, "setup --show-token"), SC.pretty(t1) .. "\n", "printed lower case in groups of five")
  local o = cli(d, "setup")   -- no terminal: the state and where to go
  T.match(o, "setup state: new"); T.match(o, "lookout setup %-%-auto")
  -- finish setup by hand, then reset
  T.writef(d .. "/lookout.conf", T.readf(d .. "/lookout.conf"):gsub("option state 'new'", "option state 'complete'"))
  T.match(cli(d, "setup"), "setup state: complete")
  -- a wizard session claimed with the old code (12 h) ends with the reset
  os.execute("mkdir -p " .. q(d .. "/run/websetup"))
  local sid = SC.session_new(d .. "/run/websetup"); T.ok(SC.session_ok(d .. "/run/websetup", sid))
  local o2, rc2 = cli(d, "setup --reset")
  T.eq(rc2, 0); T.match(o2, "back in setup mode")
  T.ok(not SC.session_ok(d .. "/run/websetup", sid), "the reset ends setup sessions")
  local t2 = SC.read(tok)
  T.ok(t2 and t2 ~= t1, "new code")
  T.ok(o2:find("#setup=" .. SC.pretty(t2), 1, true), o2)
  local conf = T.readf(d .. "/lookout.conf")
  T.match(conf, "config setup 'setup'                   # comment kept\n\toption state 'new'\n", "edited in place, comments kept")
  T.match(conf, "^# test settings\n")
end)

T.test("setup --reset without a setup section adds one; no section means an existing install (complete)", function()
  local d = base("config lookout 'main'\n\toption run_dir '%s/run'\n")
  T.match(cli(d, "setup"), "setup state: complete")
  local _, rc = cli(d, "_init-token"); T.eq(rc, 0)
  T.eq(T.readf(d .. "/data/setup-token"), nil, "no code for a complete install")
  cli(d, "setup --reset")
  T.match(T.readf(d .. "/lookout.conf"), "config setup 'setup'\n\toption state 'new'\n$")
end)

T.test("update: a development copy, then a check against a fake download site", function()
  local d = base()
  local o, rc = cli(d, "update")
  T.eq(rc, 0); T.match(o, "development copy")
  T.writef(d .. "/VERSION", "0.9.8-r1\n")
  o = cli(d, "update"); T.match(o, "not checked yet")
  -- a download program that serves <d>/web/<host>/<path> (fetch.lua's wget form: -q -T 30 -O out url)
  os.execute("mkdir -p " .. q(d .. "/stub") .. " " .. q(d .. "/web/s.test/latest") .. " " .. q(d .. "/web/s.test/v0.9.9"))
  T.writef(d .. "/stub/wget", "#!/bin/sh\nwhile [ $# -gt 1 ]; do [ \"$1\" = -O ] && o=$2; shift; done\nu=${1#*://}\n[ -f " .. q(d .. "/web") .. "/$u ] || exit 8\ncp " .. q(d .. "/web") .. "/$u \"$o\"\n")
  os.execute("chmod +x " .. q(d .. "/stub/wget"))
  T.writef(d .. "/web/s.test/latest/VERSION", "0.9.9\n")
  T.writef(d .. "/web/s.test/v0.9.9/CHANGELOG.md", "# Changelog\n\n## 0.9.9: next\n\n- a new thing\n\n## 0.9.8\n\n- old\n")
  local env = "LOOKOUT_FETCH_PATH=" .. q(d .. "/stub") .. " LOOKOUT_UPDATE_SITE=http://s.test LOOKOUT_UPDATE_RAW=http://r.test "
  o, rc = T.sh("cd " .. q(d) .. " && " .. env .. "LOOKOUT_BASE=" .. q(d) .. " lua " .. q(REPO .. "/router/cli.lua") .. " update check --json 2>&1; echo \"rc=$?\""), nil
  rc = tonumber(o:match("rc=(%d+)%s*$")); o = o:gsub("rc=%d+%s*$", "")
  T.eq(rc, 0, o)
  local v = require("luci.jsonc").parse(o)
  T.eq(v.status, "ok"); T.eq(v.current, "0.9.8"); T.eq(v.latest, "0.9.9"); T.eq(v.newer, true)
  T.eq(v.notes[1].sections[1].items[1], "a new thing")
  T.ok(T.readf(d .. "/run/update.json"), "the answer is kept for the dashboard")
  o = cli(d, "update"); T.match(o, "latest:    0%.9%.9")
  T.ok(o:find("install.sh | LOOKOUT_KIND=generic LOOKOUT_DIR=" .. d .. " sh", 1, true), "the command names this standalone install")
  -- the site gone: an error, the last good answer still shown
  os.execute("rm -rf " .. q(d .. "/web"))
  o = T.sh("cd " .. q(d) .. " && " .. env .. "LOOKOUT_BASE=" .. q(d) .. " lua " .. q(REPO .. "/router/cli.lua") .. " update check 2>&1; echo \"rc=$?\"")
  T.match(o, "did not answer"); T.match(o, "latest:    0%.9%.9"); T.match(o, "rc=1")
  local _, bad = cli(d, "update now"); T.eq(bad, 2)
end)

T.test("version, key, unknown commands and options", function()
  local d = base()
  T.eq(cli(d, "version"), "lookout dev\n")
  T.writef(d .. "/VERSION", "0.6.0-r1\n")
  T.eq(cli(d, "version"), "lookout 0.6.0-r1\n")
  local _, rc = cli(d, "key"); T.eq(rc, 1)
  local k = cli(d, "key --new"):match("^(%x+)\n$")
  T.ok(k and #k == 24, "24 hex characters, as install.sh makes them")
  T.eq(cli(d, "key"), k .. "\n")
  local _, r2 = cli(d, "frobnicate"); T.eq(r2, 2)
  local _, r3 = cli(d, "status --bogus"); T.eq(r3, 2)
  T.match(cli(d, "help"), "doctor %[%-%-json%]")
end)

T.test("status runs with nothing started", function()
  local d = base()
  local o, rc = cli(d, "status")
  T.eq(rc, 0)
  T.match(o, "setup:      new"); T.match(o, "collector:  not running %(starts when setup is complete%)")
  T.match(o, "open:       http://127.0.0.1:8099/")
end)

T.test("doctor: clear message and basic checks while lib/lookout/doctor.lua is missing", function()
  local d = base()
  os.remove(d .. "/lib/lookout/doctor.lua")
  local o = cli(d, "doctor")
  T.match(o, "detection engine %(lib/lookout/doctor.lua%) is not part of this build yet")
  T.match(o, "basic checks:"); T.match(o, "ok%s+lua%s+Lua 5.1")
end)

T.test("doctor: renders a report from doctor.run() (plan 16.9 shape) and --json", function()
  local d = base()
  T.writef(d .. "/lib/lookout/doctor.lua", [[
local M = {}
function M.run(ctx)
  assert(ctx.cfg and ctx.sys, "ctx")
  return { v = 1, router = { model = "Test Router", release = "OpenWrt 25.12.6", profile = { id = "generic", confidence = "generic" } },
           topology = "router", tier = "full",
           checks = { { id = "wifi.stations", status = "ok", summary = "Reading 2 devices." },
                      { id = "capture.tool", status = "unavailable", summary = "Packet capture needs tcpdump.",
                        fix = { text = "Install it.", cmd = "apk add tcpdump-mini" } } } }
end
return M
]])
  local o, rc = cli(d, "doctor")
  T.eq(rc, 1, "a missing capability is a non-zero exit")
  T.match(o, "Router:   Test Router, OpenWrt 25.12.6")
  T.match(o, "ok%s+wifi.stations%s+Reading 2 devices.")
  T.match(o, "missing%s+capture.tool%s+Packet capture needs tcpdump.")
  T.match(o, "fix: Install it."); T.match(o, "apk add tcpdump%-mini")
  local j = cli(d, "doctor --json")
  T.eq(require("lookout.sys").json.parse(j).router.model, "Test Router")
end)

T.test("doctor: the real engine runs against this system and prints a report", function()
  local d = base()
  local o = cli(d, "doctor")
  T.no_match = T.no_match or function(a, pat) assert(not tostring(a):find(pat), "unexpected " .. pat) end
  T.no_match(o, "basic checks"); T.no_match(o, "doctor failed")
  local j = cli(d, "doctor --json")
  local rep = require("lookout.sys").json.parse(j)
  T.eq(type(rep.checks), "table", "report has checks")
end)

T.test("doctor: a doctor.lua that fails to load is reported, basic checks still run", function()
  local d = base()
  T.writef(d .. "/lib/lookout/doctor.lua", "error('half written')\n")
  local o = cli(d, "doctor")
  T.match(o, "detection engine failed to load"); T.match(o, "basic checks:")
end)

T.test("_handoff: the setup code during setup, then a one-time sign-in code api.lua accepts", function()
  local d = base()
  local json = require "luci.jsonc"
  cli(d, "_init-token")
  local o, rc = cli(d, "_handoff")
  local j = json.parse(o)
  T.eq(rc, 0); T.eq(j.setup, true); T.eq(j.port, 8099)
  T.eq(j.code .. "\n", T.readf(d .. "/data/setup-token"), "the setup code, for the wizard")
  -- setup finished: no key yet, then a key
  T.writef(d .. "/lookout.conf", (T.readf(d .. "/lookout.conf"):gsub("option state 'new'", "option state 'complete'")))
  o, rc = cli(d, "_handoff")
  T.eq(rc, 1); T.match(json.parse(o).error, "no access key")
  cli(d, "key --new")
  o, rc = cli(d, "_handoff")
  j = json.parse(o)
  T.eq(rc, 0); T.eq(j.port, 8099); T.match(j.code, "^%x+$"); T.eq(#j.code, 32)
  T.ok(T.readf(d .. "/run/handoff/" .. j.code), "code file written")
  T.eq(T.sh("ls -ld " .. q(d .. "/run/handoff") .. " | cut -c1-10"), "drwx------\n")
  local login = T.sh("cd " .. q(d) .. " && echo '{\"handoff\":\"" .. j.code .. "\"}' > body && env -i PATH=$PATH LOOKOUT_BASE=" .. q(d) ..
    " REQUEST_METHOD=POST QUERY_STRING=op=login HTTP_X_LOOKOUT=1 CONTENT_LENGTH=" .. (#j.code + 15) .. " lua " .. q(REPO .. "/router/api.lua") .. " < body")
  T.match(login, "^Status: 200 OK"); T.match(login, "HttpOnly")
  T.eq(T.readf(d .. "/run/handoff/" .. j.code), nil, "used once")
end)

-- _vpn_clean and _uninstall (package removal): the per-device VPN's rules, tables, firewall and
-- network sections, records and device list go; the owner's own sections stay. uci and ip are
-- fakes on PATH here (a config dir of the test's own; ip only records), so nothing of the
-- container changes.
local function vpn_site()
  local d = base(CONF ..
    "\nconfig vpn 'c1'\n\toption name 'Home VPN'\n\toption owner 'lookout'\n\toption iface 'lkvpn1'\n\toption dns4 '10.2.0.1'\n" ..
    "\nconfig vpn 'c3'\n\toption name 'Work'\n\toption iface 'lkvpn3'\n\nconfig vpn_main 'vpn'\n\toption installed '1'\n")
  T.writef(d .. "/lookout.conf", T.readf(d .. "/lookout.conf"):gsub("config lookout 'main'\n", "config lookout 'main'\n\toption data_dir '" .. d .. "/data'\n", 1))
  os.execute("mkdir -p " .. q(d .. "/fake/config") .. " " .. q(d .. "/fake/save") .. " " .. q(d .. "/data"))
  T.writef(d .. "/fake/uci", "#!/bin/sh\nexec /sbin/uci -c " .. q(d .. "/fake/config") .. " -t " .. q(d .. "/fake/save") .. " \"$@\"\n")
  T.writef(d .. "/fake/ip", "#!/bin/sh\necho \"ip $*\" >> " .. q(d .. "/fake/ip.log") .. "\nexit 1\n")
  T.writef(d .. "/fake/ubus", "#!/bin/sh\necho \"ubus $*\" >> " .. q(d .. "/fake/ubus.log") .. "\n")
  T.writef(d .. "/fake/nft", "#!/bin/sh\necho \"nft $*\" >> " .. q(d .. "/fake/nft.log") .. "\n")
  os.execute("chmod 755 " .. q(d .. "/fake/uci") .. " " .. q(d .. "/fake/ip") .. " " .. q(d .. "/fake/ubus") .. " " .. q(d .. "/fake/nft"))
  T.writef(d .. "/fake/config/firewall", "config zone 'lan'\n\toption name 'lan'\n\nconfig zone 'lookout_vpn'\n\toption name 'lookout_vpn'\n\tlist network 'lkvpn1'\n\n" ..
    "config forwarding 'lookout_vpn_lan'\n\toption src 'lan'\n\toption dest 'lookout_vpn'\n\nconfig forwarding 'lookout_vpn_f2'\n\toption src 'guest'\n\toption dest 'lookout_vpn'\n\n" ..
    "config zone 'myvpn'\n\toption name 'myvpn'\n")
  T.writef(d .. "/fake/config/network", "config interface 'lan'\n\toption proto 'static'\n\nconfig interface 'lkvpn1'\n\toption proto 'wireguard'\n\toption private_key 'x'\n\n" ..
    "config wireguard_lkvpn1 'lkvpn1_peer'\n\toption public_key 'y'\n\nconfig interface 'lkvpn10'\n\toption proto 'static'\n")
  T.writef(d .. "/data/vpn.json", '{"v":1,"devices":{"02:00:5e:00:00:0a":{"via":"c1"}}}')
  return d
end
local function fakecli(d, args)
  local o = T.sh("cd " .. q(d) .. " && PATH=" .. q(d .. "/fake") .. ":$PATH LOOKOUT_BASE=" .. q(d) .. " lua " .. q(REPO .. "/router/cli.lua") .. " " .. args .. " 2>&1; echo \"rc=$?\"")
  return (o:gsub("rc=%d+%s*$", "")), tonumber(o:match("rc=(%d+)%s*$"))
end

T.test("_vpn_clean removes the VPN's rules, tables, sections, records and device list", function()
  local d = vpn_site()
  local o, rc = fakecli(d, "_vpn_clean")
  T.eq(rc, 0); T.match(o, "VPN connections removed%.")
  local fw, net = T.readf(d .. "/fake/config/firewall"), T.readf(d .. "/fake/config/network")
  T.ok(not fw:find("lookout_vpn", 1, true), fw); T.match(fw, "'myvpn'"); T.match(fw, "'lan'")
  T.ok(not net:find("lkvpn1'", 1, true) and not net:find("lkvpn1_peer", 1, true), net); T.match(net, "'lkvpn10'", "only lookout's own names")
  local conf = T.readf(d .. "/lookout.conf")
  T.ok(not conf:find("config vpn", 1, true), "no vpn records"); T.match(conf, "config setup 'setup'", "the rest stays")
  T.eq(T.readf(d .. "/data/vpn.json"), nil)
  local ip = T.readf(d .. "/fake/ip.log") or ""
  for n = 1, 4 do T.match(ip, "ip rule del pref 81" .. n .. "0"); T.match(ip, "ip route flush table 78" .. n) end
  T.match(T.readf(d .. "/fake/ubus.log") or "", "ubus call network reload")
  -- again: nothing to say
  o = fakecli(d, "_vpn_clean")
  T.eq(o, "")
  os.execute("rm -rf " .. q(d))
end)

-- the boot guard's file is a fixed system path: only in a disposable container (root, and the
-- file not there before the test)
local GUARD = "/usr/share/nftables.d/ruleset-post/40-lookout-vpn.nft"
local function guard_ok() return T.sh("id -u"):match("^0") and not T.readf(GUARD) and T.readf("/etc/openwrt_release") end

T.test("_vpn_clean removes the VPN's boot guard file and table", function()
  if not guard_ok() then T.skip("needs a disposable OpenWrt container as root") end
  local d = vpn_site()
  os.execute("mkdir -p /usr/share/nftables.d/ruleset-post && echo 'table inet lookout_guard' > " .. GUARD)
  local o, rc = fakecli(d, "_vpn_clean")
  T.eq(rc, 0); T.match(o, "VPN connections removed%.")
  T.eq(T.readf(GUARD), nil, "the file")
  T.match(T.readf(d .. "/fake/nft.log") or "", "nft delete table inet lookout_guard", "its table")
  os.execute("rm -f " .. GUARD .. "; rm -rf " .. q(d))
end)

T.test("_uninstall takes the VPN connections too, and says so", function()
  local d = vpn_site()
  local guard = guard_ok()
  -- a guard file whose module part already failed: _uninstall removes it itself
  if guard then os.execute("mkdir -p /usr/share/nftables.d/ruleset-post && echo 'table inet lookout_guard' > " .. GUARD) end
  local o, rc = fakecli(d, "_uninstall")
  T.eq(rc, 0); T.match(o, "The VPN connections lookout added are removed")
  T.ok(not T.readf(d .. "/fake/config/firewall"):find("lookout_vpn", 1, true))
  T.ok(not T.readf(d .. "/lookout.conf"):find("config vpn", 1, true))
  T.match(o, "lookout removed%.")
  local nft = T.readf(d .. "/fake/nft.log") or ""
  T.match(nft, "nft delete table inet lookout\n"); T.match(nft, "nft delete table inet lookout_guard")
  if guard then T.eq(T.readf(GUARD), nil, "the boot guard file"); os.execute("rm -f " .. GUARD) end
  os.execute("rm -rf " .. q(d))
end)
