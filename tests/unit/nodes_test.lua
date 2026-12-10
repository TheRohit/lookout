-- Access points the owner named (lib/lookout/nodes.lua, actions.lua ap_add/ap_rename/ap_remove):
-- what a name, a MAC and an address may be, the settings sections read back, the ping round run
-- in the background and read back, when an access point counts as not answering and how often
-- it is asked, the events, the merge with the lookouts the owner confirmed, and that an access
-- point leaves the device list.
local T = ...
local sys = require "lookout.sys"
local C = require "lookout.commands"

local function fresh()
  package.loaded["lookout.nodes"] = nil
  local m = require "lookout.nodes"
  package.loaded["lookout.nodes"] = nil
  return m
end
local N = fresh()

------------------------------------------------------------------ what the owner may type
T.test("nodes: names follow the rules of another lookout's name, 48 bytes", function()
  T.eq(N.check_name("Upstairs"), "Upstairs")
  T.eq(N.check_name("  Dachgeschoß 2 "), "Dachgeschoß 2", "spaces at either end go; UTF-8 stays")
  for _, bad in ipairs({ "", "   ", "<b>x</b>", 'a"b', "a\nb", "a\0b", "tab\there", "x\226\128\174y", ("x"):rep(49), "---", 5, true }) do
    T.eq(N.check_name(bad), nil, "refused: " .. tostring(bad))
  end
  T.eq(N.check_name(("x"):rep(48)), ("x"):rep(48))
end)

T.test("nodes: a MAC is one device's (not empty, not a group address); an address is a home network's, one spelling", function()
  T.eq(N.mac_ok("02:00:5E:00:00:0A"), "02:00:5e:00:00:0a")
  for _, bad in ipairs({ "00:00:00:00:00:00", "ff:ff:ff:ff:ff:ff", "01:00:5e:00:00:01", "33:33:00:00:00:01", "02:00:5e:00:00", "02-00-5e-00-00-0a", "02:00:5e:00:00:0a; reboot" }) do
    T.eq(N.mac_ok(bad), nil, bad)
  end
  T.eq(N.addr_ok("10.0.0.2"), "10.0.0.2"); T.eq(N.addr_ok("172.16.5.4"), "172.16.5.4"); T.eq(N.addr_ok("192.168.7.9"), "192.168.7.9")
  for _, bad in ipairs({ "8.8.8.8", "203.0.113.5", "172.32.0.1", "010.0.0.2", "10.0.0.02", "10.0.0.256", "10.0.0.2 -c 99", "10.0.0", "::1" }) do
    T.eq(N.addr_ok(bad), nil, bad)
  end
  -- against this box's LAN: not its own address, not the network's or broadcast address
  T.eq(N.lan_ok("10.0.0.2", "10.0.0.1", 24), "10.0.0.2")
  T.same({ N.lan_ok("10.0.0.1", "10.0.0.1", 24) }, { nil, "self" })
  T.same({ N.lan_ok("10.0.0.0", "10.0.0.1", 24) }, { nil, "addr" })
  T.same({ N.lan_ok("10.0.0.255", "10.0.0.1", "255.255.255.0") }, { nil, "addr" })
  T.eq(N.lan_ok("10.0.1.0", "10.0.0.1", 16), "10.0.1.0", "inside a /16, .0 can be a host")
  T.eq(N.lan_ok("192.168.50.2", "10.0.0.1", 24), "192.168.50.2", "another home network (a management VLAN)")
  T.same({ N.lan_ok("203.0.113.5", "10.0.0.1", 24) }, { nil, "addr" })
end)

T.test("nodes: the settings sections are read back field by field; a bad one is dropped, at most MAX", function()
  local function sec(o) return { type = "ap", o = o } end
  local l = N.read_aps({
    sec({ id = "0a0b0c0d", name = "Upstairs", mac = "02:00:5E:00:00:0A", address = "10.0.0.2", source = "none" }),
    sec({ id = "1a1b1c1d", name = "Garage", address = "10.0.0.3" }),
    sec({ id = "2a2b2c2d", name = "<x>", mac = "02:00:5e:00:00:0b" }),          -- bad name
    sec({ id = "zz", name = "Shed", mac = "02:00:5e:00:00:0c" }),                -- bad id
    sec({ id = "3a3b3c3d", name = "Shed" }),                                     -- no MAC, no address
    sec({ id = "4a4b4c4d", name = "Copy", mac = "02:00:5e:00:00:0a" }),          -- the same MAC again
    sec({ id = "0a0b0c0d", name = "Same id", mac = "02:00:5e:00:00:0d" }),       -- the same id again
    { type = "lookout", o = { id = "5a5b5c5d", name = "Not an AP", mac = "02:00:5e:00:00:0e" } },
    sec({ id = "6a6b6c6d", name = "Porch", mac = "02:00:5e:00:00:0f", source = "ubus" }),
  })
  T.same(l, { { id = "0a0b0c0d", name = "Upstairs", mac = "02:00:5e:00:00:0a", address = "10.0.0.2", source = "none" },
              { id = "1a1b1c1d", name = "Garage", address = "10.0.0.3", source = "none" },
              { id = "6a6b6c6d", name = "Porch", mac = "02:00:5e:00:00:0f", source = "ubus", user = "lookout", port = 80, transport = "http" } })
  local many = {}
  for i = 1, 12 do many[i] = sec({ id = string.format("%08x", i), name = "AP " .. i, mac = string.format("02:00:5e:00:01:%02x", i) }) end
  T.eq(#N.read_aps(many), N.MAX)
end)

------------------------------------------------------------------ the ping round
T.test("nodes.where: a relaying repeater is asked at the address it was set up at, not a device's behind it", function()
  local RPT = "62:32:b1:70:93:88"
  local ap = { mac = RPT, address = "192.168.10.250" }
  -- (lookoutd's mac2ip keeps one address a MAC: here the laptop's, which still had the repeater's MAC)
  local ctx = { mac2ip = { [RPT] = "192.168.10.212" }, ip2mac = { ["192.168.10.212"] = RPT, ["192.168.10.250"] = RPT, ["192.168.10.226"] = RPT } }
  T.same({ N.where(ap, {}, ctx) }, { "192.168.10.250", "neigh" })
  T.same({ N.where({ mac = RPT }, { ip = "192.168.10.226" }, ctx) }, { "192.168.10.226", "neigh" }, "no address set: the last one it answered on")
  -- once the leases gave the laptop its own MAC (lans.unrelay) the repeater's MAC no longer holds .212
  ctx = { mac2ip = { [RPT] = "192.168.10.226" }, ip2mac = { ["192.168.10.212"] = "ea:9b:2f:51:92:15", ["192.168.10.250"] = RPT, ["192.168.10.226"] = RPT } }
  T.same({ N.where(ap, { ip = "192.168.10.212" }, ctx) }, { "192.168.10.250", "neigh" }, "not the last answer: another device holds it now")
  -- an address the MAC no longer holds is not taken: it moved
  ctx = { mac2ip = { [RPT] = "192.168.10.7" }, ip2mac = { ["192.168.10.7"] = RPT } }
  T.same({ N.where(ap, {}, ctx) }, { "192.168.10.7", "neigh" })
  -- the repeater's own entry gone (a reboot): its MAC's only address is the laptop's, which this
  -- router leased to the laptop; the address it was set up at is asked instead
  ctx = { mac2ip = { [RPT] = "192.168.10.212" }, ip2mac = { ["192.168.10.212"] = RPT }, lease4 = { ["ea:9b:2f:51:92:15"] = "192.168.10.212" } }
  T.same({ N.where(ap, {}, ctx) }, { "192.168.10.250", "set" })
end)

T.test("nodes: the ping line holds only checked addresses and this box's own path", function()
  local cmd = N.ping_cmd({ "10.0.0.2", "10.0.0.3" }, "/tmp/lookout/aps.ping")
  T.match(cmd, "^%(o=/tmp/lookout/aps%.ping; for i in 10%.0%.0%.2 10%.0%.0%.3; do ping %-c 1 %-W 1 %$i > %$o%.%$i 2>&1 & done; wait;")
  T.match(cmd, "mv %$o%.tmp %$o%) </dev/null >/dev/null 2>&1 &$", "in the background, never waited for")
  T.eq(N.ping_cmd({ "10.0.0.2; reboot" }, "/tmp/x"), nil)
  T.eq(N.ping_cmd({ "8.8.8.8" }, "/tmp/x"), nil, "home networks only")
  T.eq(N.ping_cmd({ "10.0.0.2" }, "/tmp/x y"), nil)
  T.eq(N.ping_cmd({}, "/tmp/x"), nil)
end)

T.test("nodes: ping's answer, busybox and iputils; no answer is false", function()
  local got = N.parse_ping(table.concat({
    "## 10.0.0.2", "PING 10.0.0.2 (10.0.0.2): 56 data bytes", "64 bytes from 10.0.0.2: seq=0 ttl=64 time=0.512 ms", "", "--- 10.0.0.2 ping statistics ---",
    "1 packets transmitted, 1 packets received, 0% packet loss",
    "## 10.0.0.3", "PING 10.0.0.3 (10.0.0.3): 56 data bytes", "--- 10.0.0.3 ping statistics ---", "1 packets transmitted, 0 packets received, 100% packet loss",
    "## 10.0.0.4", "PING 10.0.0.4 (10.0.0.4) 56(84) bytes of data.", "64 bytes from 10.0.0.4: icmp_seq=1 ttl=64 time=12.3 ms",
    "## 8.8.8.8", "64 bytes from 8.8.8.8: seq=0 ttl=64 time=4 ms",
    "## 10.0.0.5", "ping: sendto: Network unreachable" }, "\n"))
  T.same(got, { ["10.0.0.2"] = 0.512, ["10.0.0.3"] = false, ["10.0.0.4"] = 12.3, ["10.0.0.5"] = false })
end)

T.test("nodes: not answering after two misses in a row; asked less and less often; the events say when it changed", function()
  local a = { state = "unknown", fails = 0 }
  T.eq(N.answer(a, 100, 1.5, true, "Upstairs"), nil, "the first answer is no event")
  T.eq(a.state, "ok"); T.eq(a.next, 100 + N.EVERY); T.eq(a.latency, 1.5); T.eq(a.last_ok, 100)
  T.ok(not N.due(a, 105)); T.ok(N.due(a, 110))
  T.eq(N.answer(a, 110, 2, false, "Upstairs"), nil); T.eq(a.next, 110 + N.IDLE, "nobody looking: once a minute")
  T.ok(N.due(a, 120, true), "someone opened the dashboard: asked at the watched pace")
  T.eq(N.answer(a, 120, false, true, "Upstairs"), nil, "one miss is not an outage")
  T.eq(a.state, "ok"); T.eq(a.next, 120 + N.RETRY)
  T.eq(N.answer(a, 125, false, true, "Upstairs"), "Upstairs stopped answering.")
  T.eq(a.state, "down"); T.eq(a.why, "no_answer"); T.eq(a.down_since, 120, "down since the first miss"); T.eq(a.latency, nil)
  local waits = {}
  local t = 125
  for _ = 1, 6 do waits[#waits + 1] = a.next - t; t = a.next; T.eq(N.answer(a, t, false, true, "Upstairs"), nil, "said once") end
  T.same(waits, { 10, 30, 60, 120, 300, 300 }, "backing off to every 5 minutes")
  T.eq(N.answer(a, t + 1, 3, true, "Upstairs"), nil, "one answer is not back yet")
  T.eq(a.state, "down"); T.eq(a.next, t + 1 + N.RETRY, "asked again soon")
  T.eq(N.answer(a, t + 6, 3, true, "Upstairs"), "Upstairs is back after " .. N.fmt_dur(t + 6 - 120) .. ".")
  T.eq(a.state, "ok"); T.eq(a.fails, 0); T.eq(a.down_since, nil)
  -- one that never answered: no "stopped", and its first answer is no "back"
  local b = { state = "unknown", fails = 0 }
  N.answer(b, 0, false, true, "Shed"); T.eq(N.answer(b, 5, false, true, "Shed"), nil); T.eq(b.state, "down")
  T.eq(N.answer(b, 15, 1, true, "Shed"), nil); T.eq(N.answer(b, 20, 1, true, "Shed"), nil); T.eq(b.state, "ok")
  T.eq(N.fmt_dur(30), "a minute"); T.eq(N.fmt_dur(600), "10 min"); T.eq(N.fmt_dur(7200), "2 h"); T.eq(N.fmt_dur(3 * 86400), "3 d")
end)

-- a collector's view: settings, neighbour table, a fake ping that answers for `up`
local function rig(conf, o)
  o = o or {}
  local M = fresh()
  local tmp = T.tmpdir()
  local L = { cfg = { run_dir = tmp, base = tmp, lan_ip = "10.0.0.1", topology = o.topology }, mac2ip = o.mac2ip or {}, ip2mac = o.ip2mac or {},
              board = { hostname = "gateway", model = "Example AX3000" } }
  local R = { cmds = {}, events = {}, saved = {}, up = o.up or {}, tmp = tmp, L = L, M = M, clock = 0 }
  M.init(L, { on = true, settings = function() return R.conf end, leases = function() return o.leases or {} end,
              mono = function() return R.clock end, save = not o.realsave and function(id, mac) R.saved[#R.saved + 1] = { id, mac }; return not R.locked end or nil,
              event = function(who, kind, text) R.events[#R.events + 1] = { who, kind, text } end,
              exec = function(cmd) R.cmds[#R.cmds + 1] = cmd
                -- run the round at once: every address asked answers when it is in `up`
                local out, ips, lines = cmd:match("^%(o=(%S+);"), cmd:match("for i in ([%d%. ]+); do ping"), {}
                for ip in ips:gmatch("%S+") do
                  lines[#lines + 1] = "## " .. ip
                  if R.up[ip] then lines[#lines + 1] = "64 bytes from " .. ip .. ": seq=0 ttl=64 time=" .. R.up[ip] .. " ms" end
                end
                if not o.slow then T.writef(out, table.concat(lines, "\n") .. "\n") end
              end })
  R.conf = conf
  M.reload()
  -- a cycle at t (the uptime clock runs with it unless told otherwise)
  R.tick = function(t, lk, mono) R.clock = mono or t; M.tick(t, true, lk) end
  return R
end
local function sec(o) return { type = "ap", o = o } end
local UP1 = sec({ id = "0a0b0c0d", name = "Upstairs", mac = "02:00:5e:00:00:0a", address = "10.0.0.2" })

T.test("nodes (collector): the round runs in the background and is read back the next cycle", function()
  local R = rig({ UP1, sec({ id = "1a1b1c1d", name = "Garage", address = "10.0.0.3" }) },
                { mac2ip = { ["02:00:5e:00:00:0a"] = "10.0.0.12" }, ip2mac = { ["10.0.0.12"] = "02:00:5e:00:00:0a" }, up = { ["10.0.0.12"] = 0.7 } })
  local M = R.M
  R.tick(1000)
  T.eq(#R.cmds, 1)
  T.match(R.cmds[1], "for i in 10%.0%.0%.12 10%.0%.0%.3;", "the address the neighbour table has now, not the one it was added with")
  T.match(R.cmds[1], "^%(o=" .. R.tmp:gsub("%p", "%%%0") .. "/aps%.ping%.1;", "a numbered file each round")
  local l = M.list(1000)
  T.eq(l[2].state, "unknown", "not asked yet")
  R.tick(1002)   -- the answers: read, no new round (nothing due)
  T.eq(#R.cmds, 1)
  l = M.list(1002)
  -- (ssh: this router has dropbear's client, as the test images do)
  local ssh = (require("nixio.fs").stat("/usr/bin/dbclient") and require("nixio.fs").stat("/usr/bin/dropbearkey")) and true or nil
  T.same(l[1], { id = "self", kind = "router", name = "gateway", model = "Example AX3000", ip4 = "10.0.0.1", self = true, source = "self", state = "ok", last_ok = 1002, ssh = ssh })
  T.same(l[2], { id = "0a0b0c0d", ap_id = "0a0b0c0d", kind = "ap", name = "Upstairs", mac = "02:00:5e:00:00:0a", ip4 = "10.0.0.12", source = "manual", via = "ping", state = "ok", last_ok = 1002, latency_ms = 0.7 })
  T.eq(l[3].state, "unknown", "one miss: not judged yet"); T.eq(l[3].ip4, "10.0.0.3"); T.eq(l[3].mac, nil)
  R.tick(1008); R.tick(1009)
  T.eq(M.list(1009)[3].state, "down"); T.eq(M.list(1009)[3].why, "no_answer")
  T.same(R.events, {}, "it never answered: nothing to say")
  T.same(M.health(), { { id = "ap_down", level = "warn", since = 1009, text = "Garage is not answering.", fix = "Check that it has power and is still connected to the network." } },
         "since: when it became one not answering; the fix names no router (this box may be an access point)")
  os.execute("rm -rf " .. R.tmp)
end)

T.test("nodes (collector): stopped answering and back are events; an answer from its address by another device is no answer", function()
  local R = rig({ UP1 }, { mac2ip = { ["02:00:5e:00:00:0a"] = "10.0.0.2" }, ip2mac = { ["10.0.0.2"] = "02:00:5e:00:00:0a" }, up = { ["10.0.0.2"] = 1 } })
  local M, L = R.M, R.L
  R.tick(0); R.tick(2)
  T.eq(M.list(2)[2].state, "ok")
  -- its entry leaves the neighbour table: it is asked where it last answered
  L.mac2ip, L.ip2mac = {}, {}
  R.tick(12)
  T.match(R.cmds[2], "for i in 10%.0%.0%.2;")
  -- ... and another device answers there (the access point moved): that is no answer
  L.ip2mac = { ["10.0.0.2"] = "02:00:5e:00:00:99" }
  R.tick(14)
  T.eq(M.list(14)[2].state, "ok", "one miss")
  R.tick(19)
  T.eq(#R.cmds, 2, "no address left to ask: that one is another device's now")
  T.eq(M.list(19)[2].state, "ok", "not yet: within NOADDR_S of its last answer")
  R.tick(33)
  local n = M.list(33)[2]
  T.eq(n.state, "down"); T.eq(n.why, "no_address")
  T.same(R.events, { { "router", "ap", "Access point Upstairs stopped answering." } })
  -- it is back at another address
  L.mac2ip, L.ip2mac = { ["02:00:5e:00:00:0a"] = "10.0.0.7" }, { ["10.0.0.7"] = "02:00:5e:00:00:0a" }
  R.up["10.0.0.7"] = 2
  R.tick(400); R.tick(402)
  T.eq(M.list(402)[2].state, "down", "one answer: not back yet")
  R.tick(408); R.tick(410)
  T.eq(M.list(410)[2].ip4, "10.0.0.7"); T.eq(M.list(410)[2].state, "ok")
  T.eq(R.events[2][3], "Access point Upstairs is back after 6 min.")
  T.same(M.health(), {})
  os.execute("rm -rf " .. R.tmp)
end)

T.test("nodes (collector): an address from the leases, else where it last answered; none for long reads as not found", function()
  local R = rig({ UP1, sec({ id = "2a2b2c2d", name = "Shed", mac = "02:00:5e:00:00:0b" }) },
                { leases = { { mac = "02:00:5e:00:00:0b", ip = "10.0.0.40" } }, up = { ["10.0.0.40"] = 3, ["10.0.0.2"] = 1 } })
  local M = R.M
  R.tick(0)
  T.match(R.cmds[1], "for i in 10%.0%.0%.2 10%.0%.0%.40;", "no neighbour entry: its added address, and the lease")
  R.tick(2)
  T.eq(M.list(2)[3].ip4, "10.0.0.40"); T.eq(M.list(2)[3].state, "ok")
  -- one with nothing to go on
  local R2 = rig({ sec({ id = "2a2b2c2d", name = "Shed", mac = "02:00:5e:00:00:0b" }) })
  R2.tick(0); T.eq(#R2.cmds, 0); T.eq(R2.M.list(0)[2].state, "unknown")
  R2.tick(N.NOADDR_S + 1)
  T.eq(R2.M.list(N.NOADDR_S + 1)[2].state, "down"); T.eq(R2.M.list(N.NOADDR_S + 1)[2].why, "no_address")
  os.execute("rm -rf " .. R.tmp .. " " .. R2.tmp)
end)

T.test("nodes (collector): a round that never finishes is given up; at most one round at a time; at most MAX asked", function()
  local many = {}
  for i = 1, 12 do many[i] = sec({ id = string.format("%08x", i), name = "AP " .. i, address = "10.0.0." .. (10 + i) }) end
  local R = rig(many, { slow = true })
  local M = R.M
  R.tick(0)
  local n = 0; for _ in R.cmds[1]:match("for i in ([%d%. ]+); do"):gmatch("%S+") do n = n + 1 end
  T.eq(n, N.MAX)
  R.tick(5); T.eq(#R.cmds, 1, "still running")
  R.tick(N.ROUND_S + 1); T.eq(#R.cmds, 1, "given up: a miss each")
  T.eq(R.M.state.aps["00000001"].fails, 1)
  R.tick(N.ROUND_S + 1 + N.RETRY); T.eq(#R.cmds, 2, "a new round")
  os.execute("rm -rf " .. R.tmp)
end)

T.test("nodes: none named and no lookout confirmed: no nodes at all; off in replay and one-shot", function()
  local R = rig({})
  T.eq(R.M.list(0, {}), nil)
  T.eq(R.M.list(0, { { id = "0123456789abcdef", name = "attic", mode = "ap", url = "http://10.0.0.5:8080/", last_seen = 0 } }), nil, "found, not confirmed")
  local M = fresh()
  M.init({ cfg = { run_dir = R.tmp, base = R.tmp, oneshot = true } }, { settings = function() return { UP1 } end })
  T.eq(M.list(0), nil); M.tick(0, true); T.same(M.health(), {})
  os.execute("rm -rf " .. R.tmp)
end)

------------------------------------------------------------------ lookouts and the device list
T.test("nodes: a confirmed lookout is a node of its own kind; it wins over the owner's entry for the same MAC or address", function()
  local self = { id = "self", kind = "router", name = "gw", self = true, source = "self", state = "ok" }
  local aps = { { id = "0a0b0c0d", name = "Upstairs", mac = "02:00:5e:00:00:0a", ip4 = "10.0.0.2", state = "ok", latency_ms = 0.8, last_ok = 90 },
                { id = "1a1b1c1d", name = "Garage", address = "10.0.0.3", ip4 = "10.0.0.3", state = "down", why = "no_answer" } }
  local lk = { { id = "0123456789abcdef", name = "attic", model = "Example AX3000", mode = "ap", url = "http://10.0.0.2:8080/", last_seen = 95, confirmed = true },
               { id = "1111111111111111", name = "garage-ap", mode = "ap", url = "http://10.0.0.3:8080/", last_seen = 0, confirmed = true },
               { id = "2222222222222222", name = "spare", mode = "router", url = "http://10.0.0.9:8080/", last_seen = 95, confirmed = true },
               { id = "3333333333333333", name = "stranger", mode = "ap", url = "http://10.0.0.8:8080/", last_seen = 95 } }
  local l = N.merge(self, aps, lk, { t = 100, ip2mac = { ["10.0.0.2"] = "02:00:5e:00:00:0a" } })
  T.eq(#l, 4, "this box, three confirmed lookouts; the unconfirmed one is not a node")
  T.same(l[2], { id = "0123456789abcdef", ap_id = "0a0b0c0d", kind = "ap", name = "Upstairs", model = "Example AX3000", mac = "02:00:5e:00:00:0a", ip4 = "10.0.0.2",
                 source = "lookout", via = "ping", state = "ok", last_ok = 95, latency_ms = 0.8 })
  T.eq(l[3].source, "lookout"); T.eq(l[3].name, "Garage", "the owner's name"); T.eq(l[3].ap_id, "1a1b1c1d"); T.eq(l[3].state, "down")
  T.same(l[4], { id = "2222222222222222", kind = "router", name = "spare", ip4 = "10.0.0.9", source = "lookout", via = "ping", state = "ok", last_ok = 95 })
  -- a router-mode lookout the owner named as an access point is one: kind ap, so it is listed and managed
  l = N.merge(self, { { id = "4a4b4c4d", name = "Loft", mac = "02:00:5e:00:00:44", ip4 = "10.0.0.9", state = "unknown" } }, lk, { t = 100, ip2mac = {} })
  T.eq(l[4].id, "2222222222222222"); T.eq(l[4].kind, "ap"); T.eq(l[4].ap_id, "4a4b4c4d"); T.eq(l[4].name, "Loft")
  -- a lookout pinged: its own answers, not what peers.lua heard
  l = N.merge(self, {}, lk, { t = 100, ip2mac = {}, runs = { ["lk:2222222222222222"] = { state = "down", why = "no_answer", last_ok = 40 } } })
  T.eq(l[4].state, "down"); T.eq(l[4].last_ok, 40)
  -- without the lookouts: the owner's entries are manual nodes
  l = N.merge(self, aps, {}, { t = 100, ip2mac = {} })
  T.eq(l[2].source, "manual"); T.eq(l[3].source, "manual"); T.eq(l[3].mac, nil)
  l = N.merge(self, { { id = "1a1b1c1d", name = "Garage", address = "10.0.0.3", ip4 = "10.0.0.3", state = "ok" } }, {}, { t = 100, ip2mac = { ["10.0.0.3"] = "02:00:5e:00:00:99" } })
  T.eq(l[2].mac, nil, "a MAC-less entry never takes the MAC at its address: that may be a phone by now")
  -- a lookout not heard for 10 minutes
  l = N.merge(self, {}, { { id = "0123456789abcdef", name = "attic", mode = "ap", url = "http://10.0.0.2:8080/", last_seen = 100, confirmed = true } }, { t = 800, ip2mac = {} })
  T.eq(l[2].state, "down"); T.eq(l[2].why, "no_answer")
end)

T.test("nodes: an access point leaves the device list by its MAC (not by an address); the Wi-Fi station counts agree", function()
  local doc = { devices = { { mac = "02:00:5e:00:00:0a", ip4 = "10.0.0.2", link = { type = "wifi", ifname = "wl0" } }, { mac = "02:00:5e:00:00:01", ip4 = "10.0.0.20" }, { mac = "02:00:5e:00:00:02", ip4 = "10.0.0.3" } },
                offline = { { mac = "02:00:5e:00:00:0a" }, { mac = "02:00:5e:00:00:03" } },
                radios = { { bss = { { ifname = "wl0", stations = 3 }, { ifname = "wl1", stations = 1 } } } } }
  N.attach(doc, { { id = "self", self = true, ip4 = "10.0.0.1" }, { id = "0a0b0c0d", mac = "02:00:5e:00:00:0a", ip4 = "10.0.0.2" }, { id = "1a1b1c1d", ip4 = "10.0.0.3" } })
  T.same(doc.devices, { { mac = "02:00:5e:00:00:01", ip4 = "10.0.0.20" }, { mac = "02:00:5e:00:00:02", ip4 = "10.0.0.3" } }, "the one at a typed address stays: it may be another device")
  T.eq(doc.radios[1].bss[1].stations, 2, "the access point was a station of wl0"); T.eq(doc.radios[1].bss[2].stations, 1)
  T.same(doc.offline, { { mac = "02:00:5e:00:00:03" } })
  T.eq(#doc.nodes, 3)
  local d2 = { devices = { { mac = "a" } }, offline = {} }
  N.attach(d2, nil); T.eq(d2.nodes, nil); T.eq(#d2.devices, 1)
end)

T.test("nodes: an access point's other MACs leave the device list only on evidence (its answer, its address, its name, no address at all)", function()
  local AP = "60:32:b1:70:93:89"
  local nodes = function() return { { id = "self", self = true, ip4 = "192.168.1.1" }, { id = "0a0b0c0d", ap_id = "0a0b0c0d", mac = AP, ip4 = "192.168.1.250" } } end
  local function run(devs, own, radios, off)
    local doc = { devices = devs, offline = off or {}, radios = radios or {} }
    local ns = nodes()
    N.attach(doc, ns, own)
    local left = {}
    for _, d in ipairs(doc.devices) do left[#left + 1] = d.mac end
    return left, ns[2].macs, doc
  end
  -- the owner's case: MAC + 1 seen with no IPv4 address and no name (its WAN port talking IPv6)
  local l, m = run({ { mac = "60:32:b1:70:93:8a", link = { type = "unknown" } }, { mac = "02:00:5e:00:00:01", ip4 = "192.168.1.20" } })
  T.same(l, { "02:00:5e:00:00:01" }); T.same(m, { "60:32:b1:70:93:8a" }, "listed as the box's own")
  -- its own address, from another MAC; its own host name (its answer); a BSSID it reports; a MAC a feeder lists
  T.same(run({ { mac = "60:32:b1:70:93:8b", ip4 = "192.168.1.250" } }), {})
  T.same(run({ { mac = "62:32:b1:70:93:88", ip4 = "192.168.1.31", host = "OpenWrt" } }, { ["0a0b0c0d"] = { host = "openwrt" } }), {}, "locally administered bit ignored")
  T.same(run({ { mac = "60:32:b1:70:93:99", ip4 = "192.168.1.31" } }, nil, { { node = "0a0b0c0d", bss = { { ifname = "phy1-ap0", bssid = "60:32:b1:70:93:99" } } } }), {}, "a BSSID: any distance")
  T.same(run({ { mac = "aa:bb:cc:00:00:01", ip4 = "192.168.1.32" } }, { ["0a0b0c0d"] = { macs = { ["aa:bb:cc:00:00:01"] = true } } }), {})
  -- genuine devices stay: an address and a name of their own; too far; a Wi-Fi station; named by the owner; another vendor
  T.same(run({ { mac = "60:32:b1:70:93:8a", ip4 = "192.168.1.40", host = "Archer-C6-2" } }), { "60:32:b1:70:93:8a" }, "another box from the same batch")
  T.same(run({ { mac = "60:32:b1:70:93:8a", ip4 = "192.168.1.11" } }), {}, "right next to it, an address of its own, no name at all: its WAN port")
  T.same(run({ { mac = "60:32:b1:70:93:8c", ip4 = "192.168.1.40" } }), { "60:32:b1:70:93:8c" }, "an address of its own, three apart, no evidence")
  T.same(run({ { mac = "60:32:b1:70:93:8a", ip4 = "192.168.1.40", mdns = { name = "Kitchen plug" } } }), { "60:32:b1:70:93:8a" }, "a name it announces")
  T.same(run({ { mac = "60:32:b1:70:93:8e" } }), { "60:32:b1:70:93:8e" }, "more than SIB_NEAR apart")
  T.same(run({ { mac = "60:32:b1:70:93:8a", link = { type = "wifi", ifname = "wl0" } } }), { "60:32:b1:70:93:8a" }, "a Wi-Fi station is a device")
  T.same(run({ { mac = "60:32:b1:70:93:8a", name = "Spare AP" } }), { "60:32:b1:70:93:8a" }, "the owner named it")
  T.same(run({ { mac = "60:32:b2:70:93:8a" } }), { "60:32:b2:70:93:8a" }, "another prefix")
  T.same(run({ { mac = "60:32:b1:70:93:8a", ip4 = "192.168.1.40", host = "Phone" } }, { ["0a0b0c0d"] = { host = "OpenWrt" } }), { "60:32:b1:70:93:8a" })
  -- folded once, its offline entry goes too (an offline entry has no link and often no address)
  local _, _, doc = run({}, nil, nil, { { mac = "60:32:b1:70:93:8a" }, { mac = "60:32:b1:70:93:8c", ip4 = "192.168.1.41" } })
  T.same(doc.offline, { { mac = "60:32:b1:70:93:8c", ip4 = "192.168.1.41" } })
end)

T.test("nodes: a device on a feeder's wired port is wired behind that access point; the router's port rate is not its own", function()
  local doc = { devices = { { mac = "02:00:5e:00:00:31", ip4 = "10.0.0.31", link = { type = "wired", port = "lan1" }, down_bps = 9e6, up_bps = 1e6, rate_src = "port" },
                            { mac = "02:00:5e:00:00:32", ip4 = "10.0.0.32", link = { type = "unknown" }, down_bps = 2e6, up_bps = 1e5, rate_src = "flows" },
                            { mac = "02:00:5e:00:00:33", ip4 = "10.0.0.33", link = { type = "wifi", ifname = "wl0" } } }, offline = {}, radios = {} }
  local ports = { { name = "lan1", up = true, uplink = true, n = 0, macs = {} }, { name = "lan2", up = true, speed_mbps = 1000, n = 2, macs = { "02:00:5e:00:00:31", "02:00:5e:00:00:32", "02:00:5e:00:00:33" } } }
  N.attach(doc, { { id = "self", self = true }, { id = "lk1", ap_id = "0a0b0c0d", mac = "02:00:5e:00:00:0a", ports = ports } })
  T.same(doc.devices[1].link, { type = "wired", node = "0a0b0c0d", port = "lan2", speed_mbps = 1000 }); T.eq(doc.devices[1].rate_src, nil); T.eq(doc.devices[1].down_bps, nil)
  T.eq(doc.devices[2].link.node, "0a0b0c0d"); T.eq(doc.devices[2].rate_src, "flows", "its own connection counters stay")
  T.same(doc.devices[3].link, { type = "wifi", ifname = "wl0" }, "a Wi-Fi station is not taken for a cabled one")
end)

-- boxes plugged into boxes (nodes.chain, nodes.owner): A, B, C each run lookout; the MACs are the
-- boxes' own and their wired devices'
local function box(key, mac, behind, o)
  o = o or {}
  local ports = { { name = "lan1", up = true, uplink = o.noup == nil or nil, n = 0, macs = {} } }
  for port, l in pairs(behind or {}) do
    ports[#ports + 1] = { name = port, up = true, speed_mbps = 1000, n = o.n or #l, macs = o.noup and {} or l }
  end
  table.sort(ports, function(a, b) return a.name < b.name end)
  return { id = key, ap_id = key, mac = mac, state = o.state or "ok", ports = ports }
end
local MA, MB, MC, MD = "02:00:5e:00:00:a1", "02:00:5e:00:00:b1", "02:00:5e:00:00:c1", "02:00:5e:00:00:d1"
local DEV = "02:00:5e:00:01:01"
local function chained(list, devs, own)
  N.reset_held()
  local doc = { ts = 1000, devices = devs or {}, offline = {}, radios = {} }
  local ns = { { id = "self", self = true } }
  for _, n in ipairs(list) do ns[#ns + 1] = n end
  N.attach(doc, ns, own)
  local by = {}
  for _, n in ipairs(doc.nodes) do by[n.id] = n end
  return doc, by
end

T.test("nodes: a chain of three boxes: each under the nearest one that lists it; the device goes to the deepest", function()
  -- A hears B, C and the device; B hears C and the device; C hears the device
  local A = box("0000000a", MA, { lan2 = { MB, MC, DEV } })
  local B = box("0000000b", MB, { lan3 = { MC, DEV } })
  local C = box("0000000c", MC, { lan4 = { DEV } })
  local doc, by = chained({ A, B, C }, { { mac = DEV, ip4 = "10.0.0.50", link = { type = "wired", port = "lan1" } } })
  T.eq(by["0000000a"].parent, nil)
  T.same(by["0000000b"].parent, { node = "0000000a", port = "lan2" })
  T.same(by["0000000c"].parent, { node = "0000000b", port = "lan3" })
  T.same(doc.devices[1].link, { type = "wired", node = "0000000c", port = "lan4", speed_mbps = 1000 })
end)

T.test("nodes: no chain when two list each other, when the nearest is not clear, in a ring, or the claimant's list is not current", function()
  local _, by = chained({ box("0000000a", MA, { lan2 = { MB } }), box("0000000b", MB, { lan2 = { MA } }) })
  T.eq(by["0000000a"].parent, nil, "mutual"); T.eq(by["0000000b"].parent, nil, "mutual")
  -- A and B both list C, neither lists the other
  _, by = chained({ box("0000000a", MA, { lan2 = { MC } }), box("0000000b", MB, { lan2 = { MC } }), box("0000000c", MC) })
  T.eq(by["0000000c"].parent, nil, "two claimants, no nearest")
  -- a ring: A lists B, B lists C, C lists A
  _, by = chained({ box("0000000a", MA, { lan2 = { MB } }), box("0000000b", MB, { lan2 = { MC } }), box("0000000c", MC, { lan2 = { MA } }) })
  T.eq(by["0000000a"].parent, nil); T.eq(by["0000000b"].parent, nil); T.eq(by["0000000c"].parent, nil)
  -- the claimant's list is an old one (stale): not taken for a chain
  _, by = chained({ box("0000000a", MA, { lan2 = { MB } }, { state = "stale" }), box("0000000b", MB) })
  T.eq(by["0000000b"].parent, nil)
  -- a box that found no port to this router sends counts only (feeder.ports_of): nothing to place
  _, by = chained({ box("0000000a", MA, { lan2 = { MB } }, { noup = true }), box("0000000b", MB) })
  T.eq(by["0000000b"].parent, nil)
  -- a box on Wi-Fi to this router has no uplink port, and its wired ports still count
  local wa = box("0000000a", MA, { lan2 = { MB } }); table.remove(wa.ports, 1)
  _, by = chained({ wa, box("0000000b", MB) })
  T.same(by["0000000b"].parent, { node = "0000000a", port = "lan2" })
end)

T.test("nodes: a box is found by its other MACs too; four levels are drawn as three", function()
  local B2 = "02:00:5e:00:00:b9"
  local _, by = chained({ box("0000000a", MA, { lan2 = { B2 } }), box("0000000b", MB) }, nil, { ["0000000b"] = { macs = { [B2] = true } } })
  T.same(by["0000000b"].parent, { node = "0000000a", port = "lan2" }, "a MAC the box lists as its own")
  -- A > B > C > D, a device on D: the parent stays the real one (the page draws three levels), the device D's
  local doc
  doc, by = chained({ box("0000000a", MA, { lan2 = { MB, MC, MD, DEV } }), box("0000000b", MB, { lan2 = { MC, MD, DEV } }),
                      box("0000000c", MC, { lan2 = { MD, DEV } }), box("0000000d", MD, { lan2 = { DEV } }) }, { { mac = DEV, ip4 = "10.0.0.50", link = { type = "wired", port = "lan1" } } })
  T.eq(by["0000000c"].parent.node, "0000000b")
  T.eq(by["0000000d"].parent.node, "0000000c")
  T.eq(doc.devices[1].link.node, "0000000d")
end)

T.test("nodes: a parent whose list is old, a port that lists only part, a device that moved between two boxes", function()
  local function dv() return { { mac = DEV, ip4 = "10.0.0.50", link = { type = "wired", port = "lan1" } } } end
  -- A (stale, its last list kept) above B (ok): the device both list is B's
  local doc, by = chained({ box("0000000a", MA, { lan2 = { MB, DEV } }, { state = "stale" }), box("0000000b", MB, { lan2 = { DEV } }) }, dv())
  T.eq(by["0000000b"].parent, nil); T.eq(doc.devices[1].link.node, "0000000b")
  -- A hears 80 behind lan2 and lists 64, B's own MAC not among them: no parent, the device still B's
  doc, by = chained({ box("0000000a", MA, { lan2 = { DEV } }, { n = 80 }), box("0000000b", MB, { lan2 = { DEV } }) }, dv())
  T.eq(by["0000000b"].parent, nil); T.eq(doc.devices[1].link.node, "0000000b")
  -- held on A, then listed by A and B (unrelated, A's bridge not aged out yet): nobody's, the hold does not decide
  N.reset_held()
  local function at(ts, a, b)
    local x = { ts = ts, devices = dv(), offline = {}, radios = {} }
    N.attach(x, { { id = "self", self = true }, box("0000000a", MA, { lan2 = a }), box("0000000b", MB, { lan2 = b }) })
    return x.devices[1].link.node
  end
  T.eq(at(1000, { DEV }, {}), "0000000a")
  T.eq(at(1010, { DEV }, { DEV }), nil)
  T.eq(at(1020, {}, { DEV }), "0000000b")
  -- no time in the document: nothing is held
  N.reset_held()
  local x = { devices = dv(), offline = {}, radios = {} }
  N.attach(x, { { id = "self", self = true }, box("0000000a", MA, { lan2 = { DEV } }) })
  x = { devices = dv(), offline = {}, radios = {} }
  N.attach(x, { { id = "self", self = true }, box("0000000a", MA, { lan2 = {} }) })
  T.eq(x.devices[1].link.node, nil)
end)

T.test("nodes: a device two unrelated boxes list belongs to neither; a wired device stays behind its box for a while", function()
  local d = { mac = DEV, ip4 = "10.0.0.50", link = { type = "wired", port = "lan1" } }
  local doc = chained({ box("0000000a", MA, { lan2 = { DEV } }), box("0000000b", MB, { lan2 = { DEV } }) }, { d })
  T.same(doc.devices[1].link, { type = "wired", port = "lan1" }, "two claims, no chain: this router's")
  N.reset_held()
  -- held: listed at 1000, not at 1500 (the box's bridge forgot it), gone at 2000 (past HOLD_S)
  local function at(ts, listed, port)
    local a = box("0000000a", MA, listed and { lan2 = { DEV } } or { lan2 = {} })
    local x = { ts = ts, devices = { { mac = DEV, ip4 = "10.0.0.50", link = { type = "wired", port = port or "lan1" } },
                                     { mac = MA, ip4 = "10.0.0.2", link = { type = "wired", port = "lan1" } } }, offline = {}, radios = {} }
    N.attach(x, { { id = "self", self = true }, a })
    return x.devices[1].link
  end
  T.eq(at(1000, true).node, "0000000a")
  T.eq(at(1500, false).node, "0000000a", "kept: the box still reports its ports")
  T.eq(at(1600, false, "lan3").node, nil, "heard on another port of this router: moved")
  T.eq(at(1700, true).node, "0000000a")
  T.eq(at(1700 + N.HOLD_S + 1, false).node, nil, "past the hold")
end)

------------------------------------------------------------------ the actions
local ARP = "IP address       HW type     Flags       HW address            Mask     Device\n" ..
            "10.0.0.50        0x1         0x2         02:00:5e:00:00:50     *        br-lan\n" ..
            "10.0.0.51        0x1         0x0         00:00:00:00:00:00     *        br-lan\n" ..
            "10.0.0.52        0x1         0x2         02:00:5e:00:00:0a     *        br-lan\n"
local function action_site(conf)
  local tmp = T.tmpdir()
  T.writef(tmp .. "/lookout.conf", conf or "config lookout 'main'\n\toption profile 'generic'\n")
  local H = require("lookout.actions").new({ cfg = { base = tmp, data_dir = tmp, run_dir = tmp, lan_ip = "10.0.0.1", lan_mask = "24" }, base = tmp, data = tmp, run = tmp, arp = ARP })
  return H, tmp
end
local function aps_in(tmp)
  local S = require "lookout.settings"
  return N.read_aps(S.sections(S.load(tmp, { backend = "file" }), "ap"))
end

T.test("ap actions: arguments are checked before anything runs (the spool's check too)", function()
  T.same({ C.validate("ap_add", { name = "<b>x</b>", mac = "02:00:5e:00:00:0a" }) }, { nil, "name" })
  T.same({ C.validate("ap_add", { name = "Rohit's", mac = "02:00:5e:00:00:0a" }) }, { nil, "name" }, "the settings file holds no quote")
  T.same({ C.validate("ap_add", { name = "Upstairs", mac = "02:00:5e:00:00:0a; reboot" }) }, { nil, "mac" })
  T.same({ C.validate("ap_add", { name = "Upstairs", addr = "010.0.0.2" }) }, { nil, "ip" }, "one spelling")
  T.same({ C.validate("ap_add", { name = "Upstairs", addr = "10.0.0.2 -c 9" }) }, { nil, "ip" })
  T.same({ C.validate("ap_rename", { id = "../../x", name = "a" }) }, { nil, "id" })
  T.same(C.validate("ap_remove", { id = "0A0B0C0D" }), { id = "0a0b0c0d" })
  T.same(C.validate("ap_add", { name = " Upstairs ", mac = "02:00:5E:00:00:0A", extra = "x" }), { name = "Upstairs", mac = "02:00:5e:00:00:0a" }, "unknown arguments dropped")
  T.eq(C.LIST.ap_add, "lookout.actions"); T.eq(C.LIST.ap_rename, "lookout.actions"); T.eq(C.LIST.ap_remove, "lookout.actions")
end)

T.test("ap actions: add, rename and remove write one `config ap` section each and tell the collector", function()
  local H, tmp = action_site()
  local r = H.ap_add(C.validate("ap_add", { name = "Upstairs", mac = "02:00:5e:00:00:0a", addr = "10.0.0.2" }))
  T.ok(r.ok); T.eq(r.name, "Upstairs"); T.ok(N.id_ok(r.id), "an id of 8 hex digits")
  T.eq(T.readf(tmp .. "/reload"), "1")
  T.same(aps_in(tmp), { { id = r.id, name = "Upstairs", mac = "02:00:5e:00:00:0a", address = "10.0.0.2", source = "none" } })
  T.match(T.readf(tmp .. "/lookout.conf"), "config ap 'ap_" .. r.id .. "'\n\toption id '" .. r.id .. "'\n\toption name 'Upstairs'\n\toption mac '02:00:5e:00:00:0a'\n\toption address '10.0.0.2'\n\toption source 'none'")
  local r2 = H.ap_add({ name = "Garage", addr = "10.0.0.3" })
  T.eq(#aps_in(tmp), 2)
  T.same({ H.ap_add({ name = "Again", mac = "02:00:5e:00:00:0a" }) }, { nil, "exists" })
  T.same({ H.ap_add({ name = "Again", addr = "10.0.0.3" }) }, { nil, "exists" })
  T.same({ H.ap_add({ name = "Again", addr = "10.0.0.2" }) }, { nil, "exists" }, "the address the other was added with")
  T.same({ H.ap_add({ name = "Mine" }) }, { nil, "need" })
  T.same({ H.ap_add({ name = "Mine", mac = "01:00:5e:00:00:01" }) }, { nil, "mac" })
  T.same({ H.ap_add({ name = "Mine", addr = "203.0.113.5" }) }, { nil, "addr" })
  T.same({ H.ap_add({ name = "Mine", addr = "10.0.0.255" }) }, { nil, "addr" })
  T.same({ H.ap_add({ name = "Mine", addr = "10.0.0.1" }) }, { nil, "self" })
  T.same(H.ap_rename({ id = r.id, name = "Landing" }), { ok = true, id = r.id, name = "Landing" })
  T.eq(aps_in(tmp)[1].name, "Landing"); T.eq(aps_in(tmp)[1].mac, "02:00:5e:00:00:0a", "the rest kept")
  T.same({ H.ap_rename({ id = "ffffffff", name = "x" }) }, { nil, "gone" })
  -- Change address (the Access points page): a home network address, not this router's or another one's
  T.same(H.ap_addr({ id = r.id, addr = "10.0.0.9" }), { ok = true, id = r.id, addr = "10.0.0.9" })
  T.eq(aps_in(tmp)[1].address, "10.0.0.9"); T.eq(aps_in(tmp)[1].name, "Landing", "the rest kept")
  T.same({ H.ap_addr({ id = r.id, addr = "10.0.0.3" }) }, { nil, "exists" }, "Garage's")
  T.same({ H.ap_addr({ id = r.id, addr = "10.0.0.1" }) }, { nil, "self" })
  T.same({ H.ap_addr({ id = r.id, addr = "203.0.113.5" }) }, { nil, "addr" })
  T.same({ H.ap_addr({ id = "ffffffff", addr = "10.0.0.8" }) }, { nil, "gone" })
  T.same(H.ap_remove({ id = r2.id }), { ok = true, id = r2.id, removed = true })
  T.same({ H.ap_remove({ id = r2.id }) }, { nil, "gone" })
  T.eq(#aps_in(tmp), 1)
  T.match(T.readf(tmp .. "/lookout.conf"), "^config lookout 'main'\n\toption profile 'generic'\n", "the rest of the file as it was")
  for i = 2, N.MAX do T.ok(H.ap_add({ name = "AP " .. i, mac = string.format("02:00:5e:00:01:%02x", i) }), "add " .. i) end
  T.same({ H.ap_add({ name = "One too many", mac = "02:00:5e:00:02:01" }) }, { nil, "full" })
  os.execute("rm -rf " .. tmp)
end)

T.test("ap actions: a section the owner typed by hand (unnamed) is renamed and removed too; the collector reads what was written", function()
  local H, tmp = action_site("config lookout 'main'\n\nconfig ap\n\toption id '0a0b0c0d'\n\toption name 'Hand made'\n\toption mac '02:00:5e:00:00:0a'\n")
  T.same(H.ap_rename({ id = "0a0b0c0d", name = "Hall" }), { ok = true, id = "0a0b0c0d", name = "Hall" })
  T.match(T.readf(tmp .. "/lookout.conf"), "config ap 'ap_0a0b0c0d'")
  local M = fresh()
  local S = require "lookout.settings"
  M.init({ cfg = { run_dir = tmp, base = tmp } }, { on = true, exec = function() end, settings = function() return S.sections(S.load(tmp, { backend = "file" }), "ap") end })
  T.eq(M.list(0)[2].name, "Hall")
  T.ok(H.ap_remove({ id = "0a0b0c0d" }))
  M.reload(); T.eq(M.list(0), nil)
  os.execute("rm -rf " .. tmp)
end)

------------------------------------------------------------------ the review's cases (round B, second pass)
local APMAC, PHONE = "02:00:5e:00:00:0a", "02:00:5e:00:00:77"

T.test("review 1: an access point added by address latches the MAC that first answers there, and follows it", function()
  local R = rig({ sec({ id = "1a1b1c1d", name = "Upstairs", address = "10.0.0.9" }) }, { ip2mac = { ["10.0.0.9"] = APMAC }, up = { ["10.0.0.9"] = 1 } })
  local M, L = R.M, R.L
  R.tick(0); R.tick(2)
  T.same(R.saved, { { "1a1b1c1d", APMAC } }, "written to its section")
  T.eq(M.list(2)[2].mac, APMAC); T.eq(M.list(2)[2].state, "ok")
  -- the access point is off; DHCP gives 10.0.0.9 to a phone, which answers
  L.mac2ip, L.ip2mac = { [PHONE] = "10.0.0.9" }, { ["10.0.0.9"] = PHONE }
  R.tick(12)
  T.eq(#R.cmds, 1, "the phone's address is not asked: it is not this access point")
  R.tick(40)
  local n = M.list(40)[2]
  T.eq(n.state, "down"); T.eq(n.why, "no_address"); T.eq(n.mac, APMAC, "its own MAC, not the phone's")
  local doc = { devices = { { mac = PHONE, ip4 = "10.0.0.9" } }, offline = {} }
  M.attach(doc, M.list(40)); T.eq(#doc.devices, 1, "the phone stays in Devices")
  T.same(R.events, { { "router", "ap", "Access point Upstairs stopped answering." } })
  -- the access point is back at another address: its MAC is followed there
  L.mac2ip, L.ip2mac = { [PHONE] = "10.0.0.9", [APMAC] = "10.0.0.31" }, { ["10.0.0.9"] = PHONE, ["10.0.0.31"] = APMAC }
  R.up["10.0.0.31"] = 1
  R.tick(100); R.tick(102); R.tick(108); R.tick(110)
  T.eq(M.list(110)[2].ip4, "10.0.0.31"); T.eq(M.list(110)[2].state, "ok")
  os.execute("rm -rf " .. R.tmp)
end)

T.test("review 1: ap_add by address takes the MAC the neighbour table holds for it; one box is not added twice", function()
  local H, tmp = action_site()
  local r = H.ap_add({ name = "Hall", addr = "10.0.0.50" })
  T.eq(aps_in(tmp)[1].mac, "02:00:5e:00:00:50"); T.eq(aps_in(tmp)[1].address, "10.0.0.50")
  T.same({ H.ap_add({ name = "Hall 2", mac = "02:00:5e:00:00:50" }) }, { nil, "exists" }, "the same box by its MAC")
  H.ap_add({ name = "Shed", addr = "10.0.0.51" })
  T.eq(aps_in(tmp)[2].mac, nil, "an incomplete neighbour entry is no MAC")
  T.same({ H.ap_add({ name = "Shed 2", mac = "02:00:5e:00:00:51", addr = "10.0.0.51" }) }, { nil, "exists" }, "added by address, then by MAC at that address")
  H.ap_add({ name = "Loft", mac = APMAC, addr = "10.0.0.60" })
  T.same({ H.ap_add({ name = "Loft 2", addr = "10.0.0.52" }) }, { nil, "exists" }, "added by MAC, then by an address the neighbour table puts that MAC at")
  T.ok(r)
  os.execute("rm -rf " .. tmp)
end)

T.test("review 4: a flapping link makes no stream of events; at most EVENTS_HOUR an hour", function()
  -- answer and miss in turn: neither two misses nor two answers in a row
  local a, evs = { state = "unknown", fails = 0 }, 0
  N.answer(a, 0, 1, true, "X")
  for i = 1, 400 do if N.answer(a, i * 10, i % 2 == 0 and 1 or false, true, "X") then evs = evs + 1 end end
  T.eq(evs, 0); T.eq(a.state, "ok")
  -- a real outage and recovery over and over: the events stop at the hourly cap
  local R = rig({ UP1 }, { mac2ip = { [APMAC] = "10.0.0.2" }, ip2mac = { ["10.0.0.2"] = APMAC }, up = { ["10.0.0.2"] = 1 } })
  local t = 0
  for _ = 1, 20 do   -- 160 s down, 160 s up
    R.up["10.0.0.2"] = (R.up["10.0.0.2"] == nil) and 1 or nil
    for _ = 1, 20 do t = t + 2; R.tick(t); t = t + 6; R.tick(t) end
  end
  T.ok(t < 3600, "within the hour")
  T.eq(#R.events, N.EVENTS_HOUR + 1, "and one closing line")
  T.eq(R.events[#R.events][3], "Access point Upstairs keeps dropping; its changes are not logged for the rest of this hour.")
  os.execute("rm -rf " .. R.tmp)
end)

T.test("review 6: a confirmed lookout is pinged like the access points; its own outage is an event and in the banner", function()
  local lk = { { id = "2222222222222222", name = "spare", mode = "router", url = "http://10.0.0.9:8080/", last_seen = 0, confirmed = true },
               { id = "3333333333333333", name = "stranger", mode = "ap", url = "http://10.0.0.8:8080/", last_seen = 0 } }
  local R = rig({}, { up = { ["10.0.0.9"] = 4 } })
  local M = R.M
  R.tick(0, lk); T.match(R.cmds[1], "for i in 10%.0%.0%.9;", "confirmed ones only")
  R.tick(2, lk)
  T.eq(M.list(2, lk)[2].state, "ok"); T.eq(M.list(2, lk)[2].latency_ms, 4)
  R.up["10.0.0.9"] = nil
  R.tick(12, lk); R.tick(14, lk); R.tick(19, lk); R.tick(21, lk)
  T.eq(M.list(21, lk)[2].state, "down")
  T.same(R.events, { { "router", "lookout", "Router spare stopped answering." } }, "a router's event is a lookout's, not an access point's")
  T.eq(M.health()[1].text, "spare is not answering.")
  os.execute("rm -rf " .. R.tmp)
end)

T.test("review low: the uptime clock times the outages, so a clock set at boot changes nothing", function()
  local R = rig({ sec({ id = "2a2b2c2d", name = "Shed", mac = "02:00:5e:00:00:0b" }) })
  -- the wall clock jumps by years at the first sync; the uptime clock moves 4 s
  R.tick(0, nil, 0); R.tick(1765000000, nil, 4)
  T.eq(R.M.list(1765000000)[2].state, "unknown", "no 'not found' after 4 s of uptime")
  R.tick(1765000040, nil, 44); T.eq(R.M.list(1765000040)[2].why, "no_address")
  local a = { state = "unknown", fails = 0 }
  N.answer(a, 100, 1, true, "X", 1000); N.answer(a, 105, false, true, "X", 1005); N.answer(a, 110, false, true, "X", 1765000000)
  N.answer(a, 400, 1, true, "X", 1765000300)
  T.eq(N.answer(a, 405, 1, true, "X", 1765000305), "X is back after 5 min.", "timed on the uptime clock")
  T.eq(a.last_ok, 1765000305, "last_ok stays a wall-clock time for the page")
  os.execute("rm -rf " .. R.tmp)
end)

T.test("review low: a round's late answer never reads as the next round's; a failed settings read keeps the list", function()
  local R = rig({ UP1 }, { mac2ip = { [APMAC] = "10.0.0.2" }, ip2mac = { ["10.0.0.2"] = APMAC }, slow = true })
  R.tick(0); R.tick(N.ROUND_S + 1); R.tick(N.ROUND_S + 1 + N.RETRY)
  T.match(R.cmds[2], "aps%.ping%.2;")
  T.writef(R.tmp .. "/aps.ping.1", "## 10.0.0.2\n64 bytes from 10.0.0.2: seq=0 ttl=64 time=1 ms\n")
  R.tick(N.ROUND_S + 3 + N.RETRY)
  T.eq(R.M.state.aps["0a0b0c0d"].fails, 1, "round 1's file is not round 2's answer")
  R.conf = nil
  local saved = R.M.state.conf
  R.M.reload()   -- the settings fail to read
  T.eq(R.M.state.conf, saved)
  os.execute("rm -rf " .. R.tmp)
end)

T.test("review low: the banner keeps its time when one of several comes back, so a dismissed banner stays dismissed", function()
  local R = rig({ UP1, sec({ id = "1a1b1c1d", name = "Garage", mac = "02:00:5e:00:00:0b", address = "10.0.0.3" }) },
                { mac2ip = { [APMAC] = "10.0.0.2" }, ip2mac = { ["10.0.0.2"] = APMAC } })
  R.tick(0); R.tick(2); R.tick(8); R.tick(10)
  local h = R.M.health()[1]
  T.eq(h.text, "Garage and Upstairs are not answering."); T.eq(h.since, 10)
  R.up["10.0.0.2"] = 1
  R.tick(20); R.tick(22); R.tick(26); R.tick(28); R.tick(60); R.tick(62)
  T.eq(R.M.health()[1].text, "Garage is not answering."); T.eq(R.M.health()[1].since, 10, "one came back: the same banner")
  os.execute("rm -rf " .. R.tmp)
end)

T.test("review 7b, low: a blocked device is not marked; a MAC with a bad address keeps the MAC; a rename survives a hand-edited quote", function()
  local H, tmp = action_site()
  T.writef(tmp .. "/blocked.json", '{"02:00:5e:00:00:0c":true}')
  T.same({ H.ap_add({ name = "Den", mac = "02:00:5e:00:00:0c" }) }, { nil, "blocked" })
  T.ok(H.ap_add({ name = "Den", addr = "10.0.0.50" }))
  local r = H.ap_add({ name = "Porch", mac = "02:00:5e:00:00:0d", addr = "203.0.113.5" })
  T.ok(r and r.ok, "the page sends the device's address with its MAC; a bad one is left out")
  T.eq(aps_in(tmp)[2].address, nil)
  os.execute("rm -rf " .. tmp)
  local H2, tmp2 = action_site("config lookout 'main'\n\nconfig ap 'ap_0a0b0c0d'\n\toption id '0a0b0c0d'\n\toption name 'Hall'\n\toption mac '02:00:5e:00:00:0a'\n\toption note \"Bob's\"\n")
  T.same(H2.ap_rename({ id = "0a0b0c0d", name = "Landing" }), { ok = true, id = "0a0b0c0d", name = "Landing" })
  T.match(T.readf(tmp2 .. "/lookout.conf"), "option name 'Landing'")
  os.execute("rm -rf " .. tmp2)
end)

------------------------------------------------------------------ the re-review's cases (round B, third pass)
T.test("re-review N1: the banner names who is down; past three it says what they are", function()
  local R = rig({})
  local A = R.M.state.aps
  A["lk:a"] = { state = "down", name = "Main router", kind = "router" }
  T.eq(R.M.health()[1].text, "Main router is not answering.")
  A.x1 = { state = "down", name = "Den", kind = "ap" }
  T.eq(R.M.health()[1].text, "Den and Main router are not answering.")
  A.x2 = { state = "down", name = "Attic", kind = "ap" }
  T.eq(R.M.health()[1].text, "Attic, Den and Main router are not answering.")
  A.x3 = { state = "down", name = "Hall", kind = "ap" }
  T.eq(R.M.health()[1].text, "4 access points and routers are not answering.")
  A["lk:a"] = nil; A.x4 = { state = "ok", name = "Loft", kind = "ap" }
  A.x5 = { state = "down", name = "Porch", kind = "ap" }
  T.eq(R.M.health()[1].text, "4 access points are not answering.")
  os.execute("rm -rf " .. R.tmp)
end)

T.test("re-review N2: a MAC another access point has is never latched; full counts the entries read", function()
  local R = rig({ UP1, sec({ id = "1a1b1c1d", name = "Garage", address = "10.0.0.9" }) },
                { mac2ip = { [APMAC] = "10.0.0.9" }, ip2mac = { ["10.0.0.9"] = APMAC }, up = { ["10.0.0.9"] = 1 } })
  R.tick(0); R.tick(2)
  T.same(R.saved, {}, "Upstairs' MAC answering at Garage's address: not latched to Garage")
  T.eq(R.M.list(2)[3].mac, nil)
  -- seven entries and a hand-made duplicate of one: room for the eighth
  local conf = { "config lookout 'main'\n" }
  for i = 1, 7 do conf[#conf + 1] = string.format("config ap 'ap_0000000%d'\n\toption id '0000000%d'\n\toption name 'AP %d'\n\toption mac '02:00:5e:00:01:0%d'\n", i, i, i, i) end
  conf[#conf + 1] = "config ap 'ap_000000ff'\n\toption id '000000ff'\n\toption name 'Copy'\n\toption mac '02:00:5e:00:01:01'\n"
  local H, tmp = action_site(table.concat(conf, "\n"))
  T.ok(H.ap_add({ name = "Eighth", mac = "02:00:5e:00:01:08" }))
  T.same({ H.ap_add({ name = "Ninth", mac = "02:00:5e:00:01:09" }) }, { nil, "full" })
  os.execute("rm -rf " .. tmp .. " " .. R.tmp)
end)

T.test("re-review N2, N6: the collector's latch write takes the settings lock, skips a MAC already written, waits while an action holds it", function()
  local R = rig({ sec({ id = "1a1b1c1d", name = "Garage", address = "10.0.0.9" }) },
                { realsave = true, ip2mac = { ["10.0.0.9"] = APMAC }, up = { ["10.0.0.9"] = 1 } })
  T.writef(R.tmp .. "/lookout.conf", "config lookout 'main'\n\nconfig ap 'ap_1a1b1c1d'\n\toption id '1a1b1c1d'\n\toption name 'Garage'\n\toption address '10.0.0.9'\n")
  os.execute("mkdir " .. R.tmp .. "/aps.lock")   -- an Add in progress
  R.tick(0); R.tick(2)
  T.ok(not T.readf(R.tmp .. "/lookout.conf"):find("option mac"), "not written over an action in progress")
  T.eq(R.M.list(2)[2].mac, APMAC, "latched all the same")
  os.execute("rmdir " .. R.tmp .. "/aps.lock")
  R.tick(4)
  T.match(T.readf(R.tmp .. "/lookout.conf"), "option mac '02:00:5e:00:00:0a'")
  -- the lock: busy while held; a stale one (a crash) is taken
  os.execute("mkdir " .. R.tmp .. "/aps.lock")
  T.same({ N.locked(R.tmp, function() return 1 end, 2) }, { nil, "busy" })
  os.execute("touch -d '@1' " .. R.tmp .. "/aps.lock")
  T.same({ N.locked(R.tmp, function() return 1, 2 end, 2) }, { 1, 2 })
  T.ok(not io.open(R.tmp .. "/aps.lock/"), "released")
  T.same({ pcall(N.locked, R.tmp, function() error("x", 0) end) }, { false, "x" })
  T.ok(not io.open(R.tmp .. "/aps.lock/"), "released after an error")
  -- an action waits for the collector's write rather than writing over it
  local H, tmp = action_site()
  os.execute("mkdir " .. tmp .. "/aps.lock")
  T.same({ H.ap_add({ name = "Hall", mac = APMAC }) }, { nil, "busy" })
  os.execute("rm -rf " .. tmp .. " " .. R.tmp)
end)

T.test("re-review N3: at the cap one closing line; when the hour is over, the line that makes Logs true again", function()
  local R = rig({ UP1 }, { mac2ip = { [APMAC] = "10.0.0.2" }, ip2mac = { ["10.0.0.2"] = APMAC }, up = { ["10.0.0.2"] = 1 } })
  local t = 0
  for k = 1, 9 do   -- 160 s down, 160 s up, ...: the 7th change hits the cap
    if k % 2 == 1 then R.up["10.0.0.2"] = nil else R.up["10.0.0.2"] = 1 end
    for _ = 1, 20 do t = t + 2; R.tick(t); t = t + 6; R.tick(t) end
  end
  T.eq(#R.events, N.EVENTS_HOUR + 1)
  T.eq(R.M.state.aps["0a0b0c0d"].state, "down", "it ends down")
  T.eq(R.events[N.EVENTS_HOUR][3], "Access point Upstairs is back after 4 min.", "the last change logged: back")
  -- the hour is over: Logs are made true again
  R.tick(t + 3700); R.tick(t + 3702)
  T.eq(R.events[#R.events][3], "Access point Upstairs is not answering.")
  T.eq(#R.events, N.EVENTS_HOUR + 2)
  os.execute("rm -rf " .. R.tmp)
end)

T.test("re-review N4: the lookouts pinged are the ones listed", function()
  local secs, lks = {}, {}
  for i = 1, 8 do secs[i] = sec({ id = string.format("%08x", i), name = "AP" .. i, address = "10.0.2." .. i }) end
  for i = 1, 40 do lks[i] = { id = string.format("%016x", i), confirmed = true, mode = i % 2 == 0 and "ap" or "router", name = "LK" .. i, url = "http://10.0.3." .. i .. ":80/", last_seen = 0 } end
  local R = rig(secs)
  R.tick(0, lks)
  local listed = {}
  for _, n in ipairs(R.M.list(0, lks)) do if n.ip4 then listed[n.ip4] = true end end
  local asked = 0
  for ip in R.cmds[1]:match("for i in ([%d%. ]+); do ping"):gmatch("%S+") do asked = asked + 1; T.ok(listed[ip] or ip:match("^10%.0%.2%."), ip .. " is listed") end
  T.eq(asked, 8 + N.LK_MAX)
  local l = R.M.list(0, lks)
  T.eq(#l, 1 + 8 + N.LK_MAX)
  local named = 0; for _, n in ipairs(l) do if n.ap_id then named = named + 1 end end
  T.eq(named, 8, "every named access point keeps its place")
  os.execute("rm -rf " .. R.tmp)
end)

T.test("re-review N5: the lookouts are listed once a cycle", function()
  local src = T.readf("router/lookoutd.lua")
  local n = 0; for _ in src:gmatch("PE%.list%(t%)") do n = n + 1 end
  T.eq(n, 1)
end)

T.test("re-review N6: one box flapping does not raise a dismissed banner again within 30 min; another going down does", function()
  local R = rig({ UP1, sec({ id = "1a1b1c1d", name = "Garage", mac = "02:00:5e:00:00:0b", address = "10.0.0.3" }) },
                { mac2ip = { [APMAC] = "10.0.0.2", ["02:00:5e:00:00:0b"] = "10.0.0.3" }, ip2mac = { ["10.0.0.2"] = APMAC, ["10.0.0.3"] = "02:00:5e:00:00:0b" },
                  up = { ["10.0.0.3"] = 1 } })
  R.tick(0); R.tick(2); R.tick(8); R.tick(10)
  T.eq(R.M.health()[1].since, 10)
  R.up["10.0.0.2"] = 1
  R.tick(40); R.tick(42); R.tick(48); R.tick(50)
  T.same(R.M.health(), {}, "back")
  R.up["10.0.0.2"] = nil
  R.tick(110); R.tick(112); R.tick(118); R.tick(120)
  T.eq(R.M.health()[1].since, 10, "down again 70 s later: the same banner")
  R.up["10.0.0.3"] = nil
  R.tick(180); R.tick(182); R.tick(188); R.tick(190)
  T.ok(R.M.health()[1].since > 10, "another one: a new banner")
  os.execute("rm -rf " .. R.tmp)
end)
