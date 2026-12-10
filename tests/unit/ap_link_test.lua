-- lib/lookout/aplink.lua and router/ap-poll.lua's SSH transport. The pure parts (the setup
-- command, the report's lines, what dbclient's errors mean, the proof) run anywhere; the live part
-- runs the test image's real dropbear (server and client), ubusd with the box's access list, and
-- tests/lib/fake-ap.uc for the radios, with the setup command pasted as the owner would. The
-- images have no radios and no bridge (no NET_ADMIN), so the report is pointed at a small fake
-- /sys/class/net (two AP interfaces, a client interface, a bridge with three ports and a
-- forwarding table) and at the test's own ubus socket: the only two edits made to the paste.
-- Live tests run only inside a container (/.dockerenv), as root: they add the lookoutap user and
-- /etc/lookout-ap, and take them off again at the end.
local T = ...
local L = require "lookout.aplink"
local A = require "lookout.aps"
local json = require "luci.jsonc"
local nixio = require "nixio"

local SECRET = "0123456789abcdef0123456789abcdef"
local PUB = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA09Uweugj+lDNuJ0addxaFC8BsZJhOkcYjfRU331YoS"
local MAC = "02:00:5e:30:ff:00"
local ROUTER = "00:11:22:33:44:55"

------------------------------------------------------------------ pure
T.test("setup command: checked input, short lines, one paste", function()
  T.eq(L.setup_command({ pub = PUB }), nil, "no secret")
  T.eq(L.setup_command({ pub = "ssh-rsa AAAAB3", secret = SECRET }), nil, "an ed25519 key only")
  T.eq(L.setup_command({ pub = PUB .. "\nrm -rf /", secret = SECRET }), nil, "one line")
  T.eq(L.setup_command({ pub = PUB, secret = "zz" .. SECRET:sub(3) }), nil, "hex secret")
  local cmd = L.setup_command({ pub = PUB, secret = SECRET })
  T.match(cmd, "^sh %-e <<'EOF'\n"); T.match(cmd, "\nEOF$")
  for _, c in ipairs({ cmd, L.removal_command() }) do
    for line in c:gmatch("[^\n]+") do T.ok(#line <= A.MAX_LINE, "line too long: " .. line) end
  end
  T.ok(cmd:find(PUB, 1, true) and cmd:find("S=" .. SECRET, 1, true), "key and secret")
  T.ok(cmd:find("no-pty,no-port-forwarding,no-agent-forwarding,no-X11-forwarding", 1, true), "no forwarding")
  T.ok(cmd:find('command="' .. L.REPORT .. '"', 1, true), "forced command")
  -- the report's own here-document ends once, the outer one once
  local n = 0; for _ in cmd:gmatch("\nREPORT\n") do n = n + 1 end; T.eq(n, 1)
  T.ok(json.parse(L.ACL).subscribe[1] == "hostapd.*", "ACL is JSON")
  -- a feeder's pairing command carries the same lines, only where dropbear and ubus are there
  local FC = require "lookout.feedc"
  local fc = FC.setup_command({ code = string.rep("a", 64), link = { pub = PUB, secret = SECRET } })
  for line in fc:gmatch("[^\n]+") do T.ok(#line <= A.MAX_LINE, "line too long: " .. line) end
  T.ok(fc:find("if [ -x /bin/ubus ] && command -v dropbearkey >/dev/null; then\nS=" .. SECRET, 1, true), "guarded")
  T.match(fc, "feeder a+ </dev/null\nEOF$")
  T.eq(FC.setup_command({ code = string.rep("a", 64), link = { pub = "x", secret = SECRET } }), nil)
  T.ok(FC.removal_command({ ssh = true }):find("rm -rf " .. L.HOME, 1, true))
  T.ok(not FC.removal_command():find(L.HOME, 1, true))
end)

local function hello(v, proofs) return "H " .. v .. " " .. table.concat(proofs or {}, " ") .. " \n" end
local SYS = 'S sysinfo - {"uptime":100,"memory":{"total":1000,"available":500},"load":[0,0,0]}\n'
local BOARD = 'S board - {"model":"Box","hostname":"ap","release":{"version":"25.12.6","target":"ath79/generic"}}\n'

T.test("parse: hello first, lines checked, caps", function()
  T.eq(select(2, L.parse("S sysinfo - {}\nEND\n")), "not lookout's report")
  T.eq(select(2, L.parse("")), "no answer")
  local p = string.rep("a", 64)
  local r = L.parse(hello(1, { p, "nothex" }) .. SYS .. BOARD
    .. 'S status phy0-ap0 {"ssid":"x"}\nS status bad;name {"ssid":"y"}\nS clients phy0-ap0 {"clients":{}}\nS weird - {}\nS info phy0-ap0 not json\n'
    .. "B br-lan 0011\nB br;x 00\nP br-lan 0x1 lan1\nP br-lan 2 lan2\nP br-lan 0x3 bad;name\nP other 0x1 lan9\nEND\n")
  T.ok(r and r.done, "parsed")
  T.same(r.proofs, { p }); T.eq(r.v, 1)
  T.same(r.order, { "phy0-ap0" })
  T.ok(r.ifaces["phy0-ap0"].status and r.ifaces["phy0-ap0"].clients and not r.ifaces["phy0-ap0"].info)
  T.ok(r.sysinfo and r.board, "system answers")
  T.same(r.bridges["br-lan"].ports, { [1] = "lan1", [2] = "lan2" })
  T.eq(r.bridges["br-lan"].fdb, "\0\17")
  T.eq(r.nbr, 1, "one bridge")
  -- too large, a line too long
  T.eq(select(2, L.parse(hello(1) .. string.rep("x", L.MAX_OUT))), "answer too large")
  -- at most MAX_IFACES interfaces
  local many = { hello(1) }
  for i = 1, 40 do many[#many + 1] = 'S status w' .. i .. ' {}\n' end
  T.eq(#L.parse(table.concat(many)).order, L.MAX_IFACES)
end)

T.test("classify: dbclient's words and the report's shape", function()
  local ok = L.parse(hello(1) .. SYS .. BOARD .. "END\n")
  T.eq(L.classify(0, "", ok), nil)
  T.eq(L.classify(1, "\ndbclient: Connection to lookoutap@1.2.3.4:22 exited: \n\nssh-ed25519 host key mismatch for 1.2.3.4 !\n", nil), "wrong_key")
  T.eq(L.classify(1, "Host '1.2.3.4' key unknown.\n dbclient: Connection to x exited: Not accepted automatically\n", nil), "wrong_key")
  T.eq(L.classify(1, "dbclient: Connection to x exited: No auth methods could be used.\n", nil), "auth")
  T.eq(L.classify(1, "dbclient: Connection to x exited: Connect failed: Connection refused\n", nil), "down")
  T.eq(L.classify(nil, "", nil), "down", "stopped at the deadline")
  T.eq(L.classify(127, "ash: /etc/lookout-ap/report: not found\n", nil), "auth", "report missing")
  T.eq(L.classify(0, "", L.parse(hello(1) .. SYS)), "invalid", "cut short")
  T.eq(L.classify(0, "", L.parse(hello(0) .. SYS .. BOARD .. "END\n")), "invalid", "another report format")
  T.eq(L.classify(0, "", nil, "not lookout's report"), "invalid")
end)

T.test("this router's client: new enough, and its arguments", function()
  T.eq(L.client_ok("Dropbear v2024.86\n"), true); T.eq(L.client_ok("Dropbear v2025.89\n"), true)
  T.eq(L.client_ok("Dropbear v2022.82\n"), false, "OpenWrt 23.05's: no known_hosts with -y")
  T.eq(L.client_ok(""), false); T.eq(L.client_ok(nil), false)
  local a = L.args({ key = "/k", port = 22, addr = "10.0.0.2", mode = "feed", since = 7, boot = "0BADF00D", dash = 8080 })
  T.eq(a[#a], "feed 7 0badf00d 8080")
  a = L.args({ key = "/k", addr = "10.0.0.2", mode = "feed" })
  T.eq(a[#a], "feed 0 -", "no cursor, no dashboard port")
  a = L.args({ key = "/k", addr = "10.0.0.2", mode = "poll", pair = true })
  T.eq(a[#a - 1], "lookoutap@10.0.0.2"); T.ok(table.concat(a, " "):find(" -y ", 1, true), "pairing: the key shown is accepted once")
end)

T.test("proof and known_hosts", function()
  local blob = PUB:match(" (%S+)$")
  local p = L.proof(SECRET, blob)
  T.match(p, "^%x+$"); T.eq(#p, 64)
  T.ok(L.proof_ok(SECRET, blob, { string.rep("0", 64), p }))
  T.ok(not L.proof_ok(SECRET, blob .. "x", { p }), "another key")
  T.ok(not L.proof_ok(SECRET:gsub("0", "1"), blob, { p }), "another secret")
  T.ok(not L.proof_ok(nil, blob, { p }))
  T.eq(L.known_host("10.0.0.2 " .. PUB .. "\n"), PUB)
  T.eq(L.known_host("10.0.0.2 ssh-ed25519 not;base64\n"), nil)
end)

T.test("ports: the bridge table, members and the uplink", function()
  local fdb = string.char(0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0)
           .. string.char(0xaa, 0xbb, 0xcc, 0, 0, 1, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0)
           .. string.char(0xaa, 0xbb, 0xcc, 0, 0, 2, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0)     -- a phone, on the Wi-Fi port
           .. string.char(0x02, 0, 0, 0, 0, 9, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0)           -- the box's own
  local rep = { bridges = { ["br-lan"] = { fdb = fdb, ports = { [1] = "lan1", [2] = "lan2", [3] = "phy0-ap0" } } },
                netdev = { lan1 = { carrier = true, speed = "1000F" }, lan2 = { carrier = true, speed = "100F" } } }
  local ps = L.ports(rep, ROUTER)
  T.eq(#ps, 2, "wired ports only")
  T.eq(ps[1].name, "lan1"); T.eq(ps[1].uplink, true); T.same(ps[1].macs, {})
  T.eq(ps[2].name, "lan2"); T.same(ps[2].macs, { "aa:bb:cc:00:00:01" }); T.eq(ps[2].speed_mbps, 100)
  -- the router not found: links only, no MACs (the whole network would read as behind the box)
  local none = L.ports(rep, "00:00:00:00:00:01")
  T.same(none[2].macs, {})
  T.eq(L.ports({ bridges = {} }, ROUTER), nil)
end)

T.test("event lines", function()
  T.same(L.event('E phy0-ap0 { "assoc": {"address":"aa:bb:cc:dd:ee:02"} }'),
    { k = "E", ifn = "phy0-ap0", type = "assoc", data = { address = "aa:bb:cc:dd:ee:02" } })
  T.eq(L.event('E phy0-ap0 { "a": {}, "b": {} }'), nil, "one notification a line")
  T.eq(L.event('E bad;if { "assoc": {} }'), nil)
  T.same(L.event("I phy1-ap0"), { k = "I", ifn = "phy1-ap0" })
  T.same(L.event("T 123.45"), { k = "T", up = 123.45 })
  T.same(L.event("H 1 abc"), { k = "H", v = 1 })
  T.eq(L.event("X unknown request"), nil)
end)

------------------------------------------------------------------ live
local E, why_not
local function sleep(s) nixio.nanosleep(math.floor(s), math.floor((s % 1) * 1e9)) end
local function have(c) return T.sh("command -v " .. c .. " 2>/dev/null") ~= "" end
local function bg(cmd, pidfile) os.execute("(" .. cmd .. ") >/dev/null 2>&1 & echo $! > " .. pidfile) end
local function pid(f) return tonumber((T.readf(f) or ""):match("%d+")) end
local function wait(cond, secs)
  for _ = 1, (secs or 5) * 10 do if cond() then return true end; sleep(0.1) end
  return false
end
local function port() return 30000 + (os.time() * 17 + math.random(0, 9999)) % 20000 end

local function fakesys(dir)
  os.execute("mkdir -p " .. dir .. "/phy0-ap0/phy80211 " .. dir .. "/phy1-ap0/phy80211 " .. dir .. "/phy0-sta0/phy80211 "
    .. dir .. "/br-lan/bridge " .. dir .. "/br-lan/brif/lan1 " .. dir .. "/br-lan/brif/lan2 " .. dir .. "/br-lan/brif/phy0-ap0")
  T.writef(dir .. "/br-lan/brif/lan1/port_no", "0x1\n"); T.writef(dir .. "/br-lan/brif/lan2/port_no", "0x2\n")
  T.writef(dir .. "/br-lan/brif/phy0-ap0/port_no", "0x3\n")
  T.writef(dir .. "/br-lan/brforward", string.char(0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0)
    .. string.char(0xaa, 0xbb, 0xcc, 0, 0, 1, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0))
  os.execute("chmod -R a+rX " .. dir)
end

local function setup()
  if E or why_not then return end
  if not T.readf("/.dockerenv") then why_not = "not in a container"; return end
  if T.sh("id -u"):match("^%d+") ~= "0" then why_not = "not root"; return end
  for _, c in ipairs({ "ubusd", "rpcd", "ucode", "dropbear", "dbclient", "dropbearkey" }) do if not have(c) then why_not = c .. " not installed"; return end end
  local tmp = T.tmpdir()
  local e = { tmp = tmp, sock = tmp .. "/ubus.sock", port = port(), pids = {}, sys = tmp .. "/sys" }
  -- (the box's user reaches the ubus socket and the fake /sys through it; pass stays root's)
  os.execute("chmod 755 " .. tmp .. "; mkdir -p " .. tmp .. "/run " .. tmp .. "/pass /var/run/ubus /var/lock /etc/dropbear; chmod 700 " .. tmp .. "/pass")
  local function start(name, cmd) bg(cmd, tmp .. "/" .. name .. ".pid"); e.pids[#e.pids + 1] = tmp .. "/" .. name .. ".pid" end
  E = e
  fakesys(e.sys)
  start("ubusd", "ubusd -s " .. e.sock)
  if not wait(function() return require("nixio.fs").stat(e.sock) ~= nil end) then why_not = "ubusd did not start"; return end
  local function listed(name) return T.sh("ubus -s " .. e.sock .. " list 2>/dev/null"):find(name, 1, true) end
  if os.execute("ucode -e \"require('uloop')\" >/dev/null 2>&1") == 0 then
    start("fake", "ucode " .. T.ROOT .. "/tests/lib/fake-ap.uc " .. e.sock)
    e.events = true
  elseif io.open("/usr/lib/rpcd/ucode.so") then
    e.link = "/usr/share/rpcd/ucode/zz-lookout-test-fake-ap.uc"
    os.execute("mkdir -p /usr/share/rpcd/ucode && ln -sf " .. T.ROOT .. "/tests/lib/fake-ap.uc " .. e.link)
  else why_not = "neither ucode uloop nor rpcd-mod-ucode"; return end
  start("rpcd", "rpcd -s " .. e.sock .. " -t 30")
  if not wait(function() return listed("hostapd.phy1-ap0") end) then why_not = "fake objects not published"; return end
  -- the box's host keys (a stock box makes them at first boot), its SSH server, this router's key
  for _, k in ipairs({ "ed25519", "rsa" }) do
    local f = "/etc/dropbear/dropbear_" .. k .. "_host_key"
    if not io.open(f) then os.execute("dropbearkey -t " .. k .. (k == "rsa" and " -s 1024" or "") .. " -f " .. f .. " >/dev/null 2>&1") end
  end
  start("dropbear", "dropbear -F -E -p 127.0.0.1:" .. e.port .. " -P " .. tmp .. "/db.pid")
  e.key = tmp .. "/pass/" .. L.KEY
  os.execute("dropbearkey -t ed25519 -f " .. e.key .. " >/dev/null 2>&1; chmod 600 " .. e.key)
  e.pub = T.sh("dropbearkey -y -f " .. e.key .. " | grep '^ssh-ed25519' | cut -d' ' -f1,2"):gsub("%s+$", "")
  if not L.pubkey_ok(e.pub) then why_not = "no router key"; return end
  if not wait(function() return T.sh("dbclient -y -T -o BatchMode=yes -p " .. e.port .. " nobody@127.0.0.1 x 2>&1 </dev/null"):find("auth", 1, true) end) then
    why_not = "dropbear did not start"; return
  end
end
local function env() setup(); if why_not then T.skip(why_not) end; return E end

-- the owner's paste, pointed at the test's ubus socket and fake /sys/class/net
local function paste(cmd)
  local e = E
  cmd = cmd:gsub("ubus %-S", "ubus -s " .. e.sock .. " -S"):gsub("ubus %-v", "ubus -s " .. e.sock .. " -v"):gsub("n=/sys/class/net", "n=" .. e.sys)
  T.writef(e.tmp .. "/paste.sh", cmd)
  return T.sh("sh " .. e.tmp .. "/paste.sh 2>&1; echo rc=$?")
end
local function setpair(id, s)
  local p = E.tmp .. "/pass/ap-" .. id .. ".pair"
  T.writef(p, s .. "\n"); os.execute("chmod 600 " .. p)
end
local function poll(aps, o)
  o = o or {}
  local e = E
  local job = { run = e.tmp .. "/run", pass_dir = e.tmp .. "/pass", deadline_s = o.deadline or 8, aps = aps,
                neigh = o.neigh or { ["127.0.0.1"] = MAC }, self_mac = ROUTER, dbclient = o.dbclient }
  T.writef(e.tmp .. "/job.json", json.stringify(job))
  local out = T.sh("lua " .. T.ROOT .. "/router/ap-poll.lua " .. e.tmp .. "/job.json 2>&1")
  local docs = {}
  for _, ap in ipairs(aps) do docs[ap.id] = json.parse(T.readf(e.tmp .. "/run/ap/" .. ap.id .. ".json") or "null") end
  return docs, out
end
local function ap(over)
  local a = { id = "attic", addr = "127.0.0.1", port = E.port, mac = MAC, transport = "ssh" }
  for k, v in pairs(over or {}) do a[k] = v end
  return a
end
local function n(t) local c = 0; for _ in pairs(t or {}) do c = c + 1 end; return c end

T.test("live: the setup command makes a read-only user with one key", function()
  local e = env()
  local cmd = L.setup_command({ pub = e.pub, secret = SECRET })
  T.writef("/etc/sysupgrade.conf", "/etc/keepme")
  T.match(paste(cmd), "lookout: access point ready\nrc=0\n$")
  T.match(paste(cmd), "rc=0\n$", "twice is fine")
  local pw = T.readf("/etc/passwd")
  local c = 0; for _ in pw:gmatch("\nlookoutap:") do c = c + 1 end
  T.eq(c, 1, "one user")
  T.match(pw, "\nlookoutap:x:9%d%d:9%d%d:lookout:/etc/lookout%-ap:/bin/ash")
  T.match(T.readf("/etc/shadow"), "\nlookoutap:%*:")
  T.eq(T.readf("/etc/sysupgrade.conf"), "/etc/keepme\n/etc/lookout-ap/\n" .. L.ACL_PATH .. "\n", "kept across upgrades, once")
  local st = require("nixio.fs").stat(L.HOME .. "/.ssh/authorized_keys")
  T.eq(st.uid, 0, "root owns the key file"); T.eq(st.modedec, 644)
  T.eq(T.sh("wc -l < " .. L.PROOF):match("%d+"), "2", "a proof per host key")
end)

T.test("live: the first poll pairs (the proof), pins the key, reads the box", function()
  local e = env()
  setpair("attic", SECRET)
  local docs, out = poll({ ap() })
  local d = docs.attic
  T.eq(out, "attic ok\n", out .. " " .. json.stringify(d))
  T.eq(d.state, "ok"); T.eq(d.transport, "ssh")
  T.eq(#d.radios, 2, "two radios"); T.eq(n(d.stations), 3, "stations")
  T.eq(d.node.model, "Example AX3000")
  T.eq(d.ports[1].name, "lan1"); T.eq(d.ports[1].uplink, true)
  T.same(d.ports[2].macs, { "aa:bb:cc:00:00:01" })
  T.ok(not io.open(e.tmp .. "/pass/ap-attic.pair"), "the secret is gone")
  T.match(T.readf(e.tmp .. "/pass/ap-attic.hostkey"), "^ssh%-ed25519 AAAA")
  T.ok(not io.open(e.tmp .. "/run/ap/attic.home/.ssh/known_hosts"), "known_hosts not left behind")
  -- pinned now: the next poll refuses any other key
  docs = poll({ ap() })
  T.eq(docs.attic.state, "ok")
end)

T.test("live: a box still read over HTTP proves the secret on the link beside it: pinned, its answer, the password goes", function()
  local e = env()
  setpair("loft", SECRET)
  local pw = e.tmp .. "/pass/ap-loft.pass"
  T.writef(pw, "00112233445566778899aabbccddeeff\n"); os.execute("chmod 600 " .. pw)
  -- (HTTP at a port where nothing listens: the old sign-in is gone from the box)
  local docs, out = poll({ { id = "loft", addr = "127.0.0.1", port = e.port + 1, mac = MAC, ssh_port = e.port } })
  T.eq(out, "loft ok\n", out)
  T.eq(docs.loft.transport, "ssh"); T.eq(n(docs.loft.stations), 3)
  T.match(T.readf(e.tmp .. "/pass/ap-loft.hostkey"), "^ssh%-ed25519 AAAA")
  T.ok(not io.open(e.tmp .. "/pass/ap-loft.pair"), "the secret is gone")
  T.ok(not io.open(pw), "the password goes")
  -- not proven (another secret): the HTTP answer stands, nothing pinned, the password stays
  setpair("den", SECRET:gsub("0", "f"))
  local pw2 = e.tmp .. "/pass/ap-den.pass"
  T.writef(pw2, "00112233445566778899aabbccddeeff\n"); os.execute("chmod 600 " .. pw2)
  docs, out = poll({ { id = "den", addr = "127.0.0.1", port = e.port + 1, mac = MAC, ssh_port = e.port } })
  T.eq(out, "den down\n", out); T.eq(docs.den.transport, nil)
  T.ok(not io.open(e.tmp .. "/pass/ap-den.hostkey")); T.ok(io.open(pw2), "the password stays")
end)

T.test("live: another key at the address is refused", function()
  local e = env()
  local good = T.readf(e.tmp .. "/pass/ap-attic.hostkey")
  T.writef(e.tmp .. "/pass/ap-attic.hostkey", PUB .. "\n")
  local docs = poll({ ap() })
  T.eq(docs.attic.state, "wrong_key")
  T.eq(docs.attic.stations, nil, "another key is not the box: its stations go")
  T.writef(e.tmp .. "/pass/ap-attic.hostkey", good)
end)

T.test("live: pairing with the wrong secret pins nothing", function()
  local e = env()
  setpair("cellar", SECRET:gsub("0", "f"))
  local docs = poll({ ap({ id = "cellar" }) })
  T.eq(docs.cellar.state, "wrong_key")
  T.ok(not io.open(e.tmp .. "/pass/ap-cellar.hostkey"), "nothing pinned")
  T.ok(io.open(e.tmp .. "/pass/ap-cellar.pair"), "the secret stays")
end)

T.test("live: refused, moved, no client, not set up, another router's key", function()
  local e = env()
  setpair("porch", SECRET)
  local docs = poll({ ap({ id = "porch", port = e.port + 1 }) })
  T.eq(docs.porch.state, "down")
  docs = poll({ ap({ id = "porch" }) }, { neigh = { ["127.0.0.1"] = "02:00:5e:30:ff:99" } })
  T.eq(docs.porch.state, "moved")
  docs = poll({ ap({ id = "porch" }) }, { dbclient = "/nonexistent/dbclient" })
  T.eq(docs.porch.state, "no_ssh")
  docs = poll({ ap({ id = "nothing" }) })
  T.eq(docs.nothing, nil, "no secret: nothing written (as a removed one)")
  -- the box knows another router's key only
  os.rename(e.key, e.key .. ".real")
  os.execute("dropbearkey -t ed25519 -f " .. e.key .. " >/dev/null 2>&1; chmod 600 " .. e.key)
  docs = poll({ ap() })
  T.eq(docs.attic.state, "auth", json.stringify(docs.attic))
  os.rename(e.key .. ".real", e.key)
end)

T.test("live: a feeder answers its feed over the same link (lookout _feed as the read-only user)", function()
  local e = env()
  local FD = require "lookout.feeder"
  local frun = e.tmp .. "/feedrun"
  os.execute("mkdir -p " .. frun .. " /opt/lookout")
  local f = FD.new({ boot = "0badf00d" })
  local doc = f:step({ t = os.time(), up = 100, stations = {}, radios = {}, board = { model = "Feeder AP" }, sample = {} })
  T.writef(frun .. "/feed.json", json.stringify(f:file()))
  os.execute("chmod -R a+rX " .. frun)
  local had = io.open("/opt/lookout/lookout")
  if had then had:close(); T.skip("a lookout is installed here") end
  T.writef("/opt/lookout/lookout", "#!/bin/sh\nLOOKOUT_BASE=" .. T.ROOT .. "/router LOOKOUT_RUN=" .. frun .. " exec lua " .. T.ROOT .. "/router/cli.lua \"$@\"\n")
  os.execute("chmod 755 /opt/lookout/lookout")
  local docs = poll({ ap({ via = "lookout" }) })
  os.execute("rm -rf /opt/lookout")
  local d = docs.attic
  T.eq(d.state, "ok", json.stringify(d)); T.eq(d.via, "lookout"); T.eq(d.transport, "ssh")
  T.eq(d.boot, "0badf00d"); T.eq(d.node.model, "Feeder AP")
  T.ok(doc, "a document")
  -- no lookout there (or one too old to answer): old
  docs = poll({ ap({ via = "lookout" }) })
  T.eq(docs.attic.state, "old")
end)

T.test("live: joins and leaves over the SSH events session", function()
  local e = env()
  if not e.events then T.skip("no ucode uloop: the fake objects cannot notify") end
  local job = { v = 1, run = e.tmp .. "/run", pass_dir = e.tmp .. "/pass", neigh = { ["127.0.0.1"] = MAC },
                aps = { { id = "attic", addr = "127.0.0.1", port = e.port, mac = MAC, ifaces = { "phy0-ap0", "phy1-ap0", "phy9-ap0" }, transport = "ssh" } } }
  local jf = e.tmp .. "/listen.json"
  T.writef(jf, json.stringify(job))
  bg("lua " .. T.ROOT .. "/router/ap-listen.lua " .. jf, e.tmp .. "/listen.pid")
  local spf = e.tmp .. "/run/ap/attic.live"
  local function spool() return json.parse(T.readf(spf) or "null") end
  T.ok(wait(function() local s = spool(); return s and s.state == "on" end, 10), "on: " .. tostring(T.readf(spf)))
  local s = spool()
  T.eq(s.ifaces["phy0-ap0"], "on"); T.eq(s.ifaces["phy9-ap0"], "missing", "not on the box")
  local function emit(ifn, ty, mac)
    os.execute("ubus -s " .. e.sock .. " call lookout_test emit '{\"ifname\":\"" .. ifn .. "\",\"type\":\"" .. ty .. "\",\"data\":{\"address\":\"" .. mac .. "\"}}' >/dev/null 2>&1")
  end
  emit("phy0-ap0", "probe", "aa:bb:cc:dd:ee:01")
  emit("phy0-ap0", "assoc", "aa:bb:cc:dd:ee:02")
  emit("phy1-ap0", "disassoc", "aa:bb:cc:dd:ee:03")
  T.ok(wait(function() local x = spool(); return x and #x.events >= 2 end, 5), "events: " .. tostring(T.readf(spf)))
  s = spool()
  T.eq(#s.events, 2, "the probe is dropped on the box")
  T.eq(s.events[1].m, "aa:bb:cc:dd:ee:02"); T.eq(s.events[1].i, "phy0-ap0")
  T.eq(s.events[2].m, "aa:bb:cc:dd:ee:03"); T.eq(s.events[2].i, "phy1-ap0")
  os.remove(jf)
  T.ok(wait(function() local x = spool(); return x and x.state == "off" end, 5), "off when the job goes")
  T.ok(wait(function() return not T.sh("ps w"):find("dbclient", 1, true) end, 5), "its SSH client stopped")
end)

T.test("live: the removal command takes the user and its key off", function()
  local e = env()
  T.match(paste(L.removal_command()), "lookout: access removed\nrc=0\n$")
  T.ok(not T.readf("/etc/passwd"):find("lookoutap", 1, true), "user gone")
  T.ok(not io.open(L.HOME .. "/report"), "report gone")
  T.ok(not T.readf("/etc/sysupgrade.conf"):find("lookout-ap", 1, true))
  local docs = poll({ ap() })
  T.eq(docs.attic.state, "auth")
end)

T.test("live: cleanup", function()
  if not E then T.skip(why_not or "no environment") end
  for _, f in ipairs(E.pids) do local p = pid(f); if p then nixio.kill(p, 15) end end
  local p = pid(E.tmp .. "/db.pid"); if p then nixio.kill(p, 15) end
  if E.link then os.remove(E.link) end
  os.execute("rm -rf " .. E.tmp .. " " .. L.HOME .. "; rm -f " .. L.ACL_PATH)
end)
