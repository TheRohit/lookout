-- packaging/: the tarball renderer (Airtel scripts byte-identical to the pre-phase-6 ones), the
-- generic tarball scripts, and the OpenWrt package files (syntax, config, keep list, CGI entry).
-- The package itself is built and installed by dev/build-packages.sh and dev/smoke-packages.sh.
local T = ...
local REPO = T.ROOT
local PK = REPO .. "/packaging"
local FILES = PK .. "/openwrt/lookout/files"
local function q(s) return "'" .. tostring(s):gsub("'", "'\\''") .. "'" end
local function md5(p) return (T.sh("md5sum " .. q(p)):match("^(%x+)")) end
local function render(profile)
  local d = T.tmpdir()
  local o = T.sh("sh " .. q(PK .. "/tarball/render.sh") .. " " .. profile .. " " .. q(d) .. " 2>&1; echo rc=$?")
  return d, o
end

-- md5 of the Airtel scripts as they were at 8ba41c3 (router/lib/lookout/vendor/airtel/tarball/).
-- The router runs these; a change here must be deliberate (update the sum in the same commit).
local AIRTEL = {
  ["install.sh"] = "818ffc093a4a55908887b3543f18fb93",
  ["start.sh"] = "7e2d5bcb0089fd9975abf6234c274971",
  ["stop.sh"] = "15f196149a12ba56df2f8583d3876ebd",
  ["uninstall.sh"] = "e96f22dcec8027ee451d237d7c2fe800",
  ["lookout.conf"] = "f6b22794dde09376e0085eab0ff45e52",
  ["rename-from-netdash.sh"] = "b8071427ceade5d3d506464e9510a9bc",   -- 2026-12-07: busybox-minimal fixes (PATH walk, no md5sum/cmp needed, programs precondition); step 9 acts as a viewer; 16 MB precondition; --check writes nothing to flash
}

T.test("render airtel-aot5222zy: byte-identical to the scripts the router runs today", function()
  local d, o = render("airtel-aot5222zy")
  T.match(o, "rc=0")
  for f, sum in pairs(AIRTEL) do T.eq(md5(d .. "/" .. f), sum, f) end
  T.eq(T.sh("ls -l " .. q(d) .. " | awk '/\\.sh$/ {print $1}' | sort -u"), "-rwxr-xr-x\n", "scripts executable")
end)

-- every shell script that runs on the Airtel router, checked for programs its busybox lacks
-- (tests/lib/minpath.lua): no `command -v`, dirname, du, sort, md5sum, cmp, readlink, mktemp, ...
-- The rename script may name md5sum after `have md5sum` (a PATH walk with fallbacks).
T.test("router-side scripts: nothing the Airtel busybox lacks", function()
  local MP = require "minpath"
  local d = render("airtel-aot5222zy")
  local g = render("generic-tarball")
  local files = {
    d .. "/install.sh", d .. "/start.sh", d .. "/stop.sh", d .. "/uninstall.sh", d .. "/rename-from-netdash.sh",
    g .. "/install.sh", g .. "/start.sh", g .. "/stop.sh", g .. "/uninstall.sh", PK .. "/tarball/lookout.sh",
    REPO .. "/router/adblock.sh", REPO .. "/router/turso-send.sh", REPO .. "/router/lib/lookout/vendor/airtel/cf-dns.sh",
  }
  local bad = {}
  for _, f in ipairs(files) do
    for _, x in ipairs(MP.offenders(T.readf(f) or "", { "have md5sum", "^%s*TOOLS=" })) do bad[#bad + 1] = f:match("[^/]+/[^/]+$") .. ":" .. x end
  end
  T.eq(table.concat(bad, "\n"), "", "calls to programs the Airtel busybox lacks")
end)

T.test("render generic-tarball: valid shell, no template left, no Airtel pieces", function()
  local d, o = render("generic-tarball")
  T.match(o, "rc=0")
  for _, f in ipairs({ "install.sh", "start.sh", "stop.sh", "uninstall.sh" }) do
    local s = T.readf(d .. "/" .. f)
    T.ok(s, f)
    T.eq(T.sh("sh -n " .. q(d .. "/" .. f) .. " 2>&1; echo $?"), "0\n", f .. " syntax")
    T.ok(not s:find("@@", 1, true) and not s:find("#@", 1, true), f .. ": template markers left")
    for _, w in ipairs({ "/tmp/app", "cf-dns", "192.168.1.", "br0", "net" .. "dash" }) do T.ok(not s:find(w, 1, true), f .. " mentions " .. w) end
  end
  T.eq(T.readf(d .. "/rename-from-netdash.sh"), nil, "no rename tool")
  T.match(T.readf(d .. "/install.sh"), "_init%-token")
  T.match(T.readf(d .. "/start.sh"), "uhttpd %-f %-S %-D %-h %$B/www %-x /api")
  local conf = require("lookout.config").parse_conf(T.readf(d .. "/lookout.conf"))
  T.eq(conf[2].type, "setup"); T.eq(conf[2].o.state, "new")
  T.same(conf[3].o.listen, { "lan" })
end)

T.test("render: unknown profile, missing value and unbalanced blocks are errors", function()
  local _, o = render("nope")
  T.match(o, "unknown profile nope"); T.match(o, "rc=1")
  local d = T.tmpdir()
  T.writef(d .. "/t.in", "a @@MISSING_VALUE@@\n")
  T.match(T.sh("awk -f " .. q(PK .. "/tarball/render.awk") .. " " .. q(d .. "/t.in") .. " 2>&1; echo rc=$?"), "no value for MISSING_VALUE.*rc=1")
  T.writef(d .. "/u.in", "#@if X\na\n")
  T.match(T.sh("X=1 awk -f " .. q(PK .. "/tarball/render.awk") .. " " .. q(d .. "/u.in") .. " 2>&1; echo rc=$?"), "missing #@endif.*rc=1")
  T.writef(d .. "/v.in", "#@if X\nx-on\n#@if !Y\ny-off\n#@else\ny-on\n#@endif\n#@else\nx-off\n#@endif\nv=@@V@@ @@ not-a-name @@\n")
  T.eq(T.sh("X=1 Y=0 V='a&b\\1' awk -f " .. q(PK .. "/tarball/render.awk") .. " " .. q(d .. "/v.in")), "x-on\ny-off\nv=a&b\\1 @@ not-a-name @@\n")
  T.eq(T.sh("X=0 Y=1 V= awk -f " .. q(PK .. "/tarball/render.awk") .. " " .. q(d .. "/v.in")), "x-off\nv= @@ not-a-name @@\n")
end)

T.test("package files: shell syntax", function()
  for _, f in ipairs({ FILES .. "/lookout.init", FILES .. "/lookout.defaults", FILES .. "/lookout.cli", FILES .. "/stamp-index.sh",
                       PK .. "/tarball/render.sh", PK .. "/tarball/lookout.sh", REPO .. "/build.sh", REPO .. "/dev/build-packages.sh",
                       REPO .. "/dev/smoke-packages.sh", REPO .. "/dev/openwrt-test/smoke-package.sh", REPO .. "/dev/openwrt-test/smoke-tarball.sh",
                       FILES .. "/lookout-tunnel.init", FILES .. "/tunnel-run" }) do
    T.eq(T.sh("sh -n " .. q(f) .. " 2>&1; echo $?"), "0\n", f)
  end
end)

T.test("remote fakes: shell syntax", function()
  local fx = REPO .. "/tests/fixtures/remote"
  for _, f in ipairs({ "bin/apk", "bin/opkg", "bin/fakepkg.sh", "bin/tailscale", "bin/tailscaled", "bin/curl", "bin/uclient-fetch",
                       "init/tailscale", "init/cloudflared", "init/lookout-tunnel", "init/recorder", "sandbox-bin/uci", "sandbox-bin/ip", "sandbox-bin/uname", "sandbox-bin/logread" }) do
    T.eq(T.sh("sh -n " .. q(fx .. "/" .. f) .. " 2>&1; echo $?"), "0\n", f)
  end
  T.ok(T.sh("[ -x " .. q(FILES .. "/tunnel-run") .. " ] && echo x") == "x\n", "tunnel-run is executable")
end)

T.test("package files: everything the Makefile installs exists", function()
  local mk = T.readf(PK .. "/openwrt/lookout/Makefile")
  local n = 0
  for f in mk:gmatch("pkgfiles/([%w%._%-]+)") do n = n + 1; T.ok(T.readf(FILES .. "/" .. f), "files/" .. f) end
  local m = 0
  for f in mk:gmatch("%$%(PKG_BUILD_DIR%)/([%w%-_]+%.%a+)") do m = m + 1; T.ok(T.readf(REPO .. "/router/" .. f), "router/" .. f) end
  T.ok(m >= 7, "router files referenced: " .. m)
  T.ok(n >= 7, "pkgfiles referenced")
  T.match(mk, "DEPENDS:=%+lua %+luci%-lib%-jsonc %+luci%-lib%-nixio %+iw %+uhttpd")
  T.match(mk, "PKGARCH:=all")
  T.match(mk, "USERID:=lookout=")
  T.eq(T.readf(FILES .. "/lookout.keep"), "/etc/config/lookout\n/etc/lookout/\n/etc/tailscale/\n")
  T.match(T.readf(PK .. "/VERSION"), "^%d+%.%d+%.%d+\n$")
end)

T.test("package files: lookout-icons and luci-app-lookout", function()
  local json = require "luci.jsonc"
  local main = T.readf(PK .. "/openwrt/lookout/Makefile")
  T.match(main, "rm %-f %$%(1%)/usr/share/lookout/www/icons%.js", "the main package carries no brand logos")
  local ic = T.readf(PK .. "/openwrt/lookout-icons/Makefile")
  T.match(ic, "DEPENDS:=%+lookout"); T.match(ic, "PKGARCH:=all")
  T.match(ic, "/usr/share/lookout/www/icons%.js")
  local L = PK .. "/openwrt/luci-app-lookout"
  local mk = T.readf(L .. "/Makefile")
  T.match(mk, "DEPENDS:=%+lookout %+luci%-base %+rpcd"); T.match(mk, "PKGARCH:=all")
  for f in mk:gmatch("%$%(PKG_BUILD_DIR%)/([%w%-_]+%.?%a*)") do T.ok(T.readf(L .. "/files/" .. f), "files/" .. f) end
  local menu = json.parse(T.readf(L .. "/files/menu.json"))
  T.eq(menu["admin/status/lookout"].action.path, "lookout/dashboard")
  T.same(menu["admin/status/lookout"].depends.acl, { "luci-app-lookout" })
  local acl = json.parse(T.readf(L .. "/files/acl.json"))["luci-app-lookout"]
  T.same(acl.write, { ubus = { lookout = { "handoff" } } }, "one call, nothing else")
  T.eq(acl.read, nil)
  T.ok(T.readf(L .. "/files/dashboard.js"):find("method: 'handoff'", 1, true), "the view calls lookout.handoff")
  local plug = L .. "/files/rpcd-lookout"
  T.eq(T.sh("sh -n " .. q(plug) .. " && echo ok"), "ok\n")
  T.ok(json.parse(T.sh("sh " .. q(plug) .. " list")).handoff, "list answers JSON")
  T.match(T.sh("sh " .. q(plug) .. " call frob"), '"unknown method"')
end)

T.test("package files: default UCI config (plan 6.2) parses and has safe defaults", function()
  local C = require "lookout.config"
  local secs = C.parse_conf(T.readf(FILES .. "/lookout.config"))
  local by = {}
  for _, s in ipairs(secs) do if s.name then by[s.name] = s end end
  T.eq(by.main.o.data_dir, "/srv/lookout"); T.eq(by.main.o.run_dir, "/tmp/lookout"); T.eq(by.main.o.profile, "auto")
  T.eq(by.setup.o.state, "new")
  T.same(by.server.o.listen, { "lan" }); T.eq(by.server.o.port, "8080"); T.eq(by.server.o.user, "lookout"); T.eq(by.server.o.server, "own")
  T.eq(by.features.o.capture, "0"); T.eq(by.features.o.per_device_domains, "0")
  T.eq(by.tailscale.o.enabled, "0"); T.eq(by.cloudflare.o.enabled, "0")
  T.match(by.geo.o.url, "^https://")
  for _, s in ipairs(secs) do if s.type == "sink" then T.eq(s.o.enabled, "0", "sinks off") end end
  -- what lookoutd reads from it
  local flat = C.parse_uci_show("lookout.main=lookout\nlookout.main.data_dir='/srv/lookout'\n")
  T.eq(flat[1].o.data_dir, "/srv/lookout")
end)

T.test("package files: stamp-index.sh versions every script and stylesheet but icons.js", function()
  local d = T.tmpdir()
  os.execute("cp " .. q(REPO .. "/router/www") .. "/* " .. q(d) .. "/")
  T.eq(T.sh("sh " .. q(FILES .. "/stamp-index.sh") .. " " .. q(d) .. " 2>&1; echo $?"), "0\n")
  local html = T.readf(d .. "/index.html")
  local n = 0
  for f, v in html:gmatch('src="([%w%-_]+%.js)%?v=(%x+)"') do n = n + 1; T.eq(v, md5(d .. "/" .. f):sub(1, 8), f) end
  T.ok(n >= 5, "scripts stamped: " .. n)
  T.ok(not html:gsub('src="icons%.js"', ""):find('src="[%w%-_]+%.js"'), "an unstamped local script is left")
  T.ok(html:find('src="icons.js"', 1, true), "icons.js (the optional lookout-icons package) keeps its plain address")
  T.match(html, 'href="views%.css%?v=%x+"')
end)

T.test("package files: the CGI entry runs api.lua from the bundle it sits in", function()
  local d = T.tmpdir()
  os.execute("mkdir -p " .. q(d .. "/www/api") .. " && cp " .. q(FILES .. "/api-cgi") .. " " .. q(d .. "/www/api/x"))
  T.writef(d .. "/api.lua", 'io.write("bundle api ", (debug.getinfo(1, "S").source))\n')
  T.eq(T.sh("lua " .. q(d .. "/www/api/x")), "bundle api @" .. d .. "/api.lua")
end)
