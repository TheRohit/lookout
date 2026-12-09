-- The other lookouts on the network (lib/lookout/peers.lua, hello-ask.lua, api.lua op=hello):
-- what a node says about itself and to whom, how a peer's answer is checked, what is kept and
-- for how long, that nothing is sent or heard outside the LAN networks, and what a hostile
-- device on the LAN can make this node do (nothing beyond a bounded number of small datagrams).
local T = ...
local sys = require "lookout.sys"
local json = require "luci.jsonc"

-- a new copy of the module (its state is the module's): one for each node of a simulated LAN
local function fresh()
  package.loaded["lookout.peers"] = nil
  local m = require "lookout.peers"
  package.loaded["lookout.peers"] = nil
  return m
end
local P = fresh()

local ID = "0123456789abcdef"
local NONE = {}   -- in hello({ field = NONE }): leave the field out
local function hello(over)
  local h = { lookout = 1, id = ID, name = "attic", model = "Example AX3000", mode = "ap", port = 8080, path = "/" }
  for k, v in pairs(over or {}) do if v == NONE then h[k] = nil else h[k] = v end end
  return h
end

------------------------------------------------------------------ what a hello may hold
T.test("check_hello: a well-formed hello is taken, field by field", function()
  T.same(P.check_hello(hello()), { id = ID, name = "attic", model = "Example AX3000", mode = "ap", port = 8080, path = "/" })
  T.eq(P.check_hello(hello({ id = "ABCDEF0123456789" })).id, "abcdef0123456789", "ids are lower-case")
  T.eq(P.check_hello(hello({ path = NONE })).path, "/", "no path: the root")
  local h = P.check_hello(hello({ model = NONE }))
  T.eq(h.model, nil)
  T.eq(P.check_hello(hello({ version = "0.9.4" })).version, nil, "a version an older node still sends is not passed on")
  T.eq(P.check_hello(hello({ name = "Dachgeschoß 2" })).name, "Dachgeschoß 2", "UTF-8 names")
  -- fields this version does not know are not an error, and are not passed on
  local x = P.check_hello(hello({ devices = { "aa:bb" }, url = "http://example.com/", key = "s3cret" }))
  T.eq(x.devices, nil); T.eq(x.url, nil); T.eq(x.key, nil)
end)

T.test("check_hello: anything unexpected refuses the whole hello", function()
  local function no(over, why) local h, w = P.check_hello(hello(over)); T.eq(h, nil, why); T.eq(w, why) end
  T.eq(P.check_hello(nil), nil); T.eq(P.check_hello("x"), nil); T.eq(P.check_hello({}), nil); T.eq(P.check_hello({ 1, 2 }), nil)
  no({ lookout = 2 }, "not_hello"); no({ lookout = "1" }, "not_hello")
  no({ id = 12345 }, "id"); no({ id = "abc" }, "id"); no({ id = string.rep("a", 33) }, "id"); no({ id = "0123456789abcdeg" }, "id")
  no({ id = "0123456789abcde\n" }, "id")
  no({ name = "" }, "name"); no({ name = 5 }, "name"); no({ name = { "x" } }, "name"); no({ name = string.rep("n", 65) }, "name")
  -- markup, quotes, control characters, characters that reorder the line, broken UTF-8
  no({ name = "<img src=x onerror=alert(1)>" }, "name"); no({ name = 'a"b' }, "name"); no({ name = "a`b" }, "name"); no({ name = "a\\b" }, "name")
  no({ name = "a\nb" }, "name"); no({ name = "a\0b" }, "name"); no({ name = "a\27[31mb" }, "name"); no({ name = "a\127" }, "name")
  no({ name = "abc\226\128\174txt.exe" }, "name"); no({ name = "x\194\133y" }, "name"); no({ name = "caf\233" }, "name"); no({ name = "\255\254" }, "name")
  no({ model = "<b>" }, "model"); no({ model = 7 }, "model"); no({ model = string.rep("m", 65) }, "model"); no({ model = "" }, "model")
  no({ mode = "gateway" }, "mode"); no({ mode = NONE }, "mode"); no({ mode = true }, "mode")
  no({ port = 0 }, "port"); no({ port = 65536 }, "port"); no({ port = 80.5 }, "port"); no({ port = "8080" }, "port"); no({ port = -1 }, "port")
  no({ port = 1 / 0 }, "port"); no({ port = NONE }, "port")
  -- the path is a plain path on that node: no other host, no query, no going up
  for _, p in ipairs({ "//example.com/", "/a/../b", "/..", "/a?b=c", "/a#b", "/a b", "a", "", "/\\example.com", "/a%2f", "/@example.com", "/a:b", string.rep("/a", 33), 5 }) do
    no({ path = p }, "path")
  end
end)

T.test("parse_hello: text of the wrong size or shape is refused before it is looked at", function()
  T.eq(P.parse_hello(json.stringify(hello())).name, "attic")
  T.eq(P.parse_hello(nil), nil); T.eq(P.parse_hello(""), nil); T.eq(P.parse_hello(42), nil)
  T.eq(P.parse_hello("not json"), nil); T.eq(P.parse_hello("[1,2,3]"), nil); T.eq(P.parse_hello('"lookout"'), nil); T.eq(P.parse_hello("null"), nil)
  local big = json.stringify(hello({ pad = string.rep("x", P.MAX_HELLO) }))
  local h, why = P.parse_hello(big)
  T.eq(h, nil); T.eq(why, "size")
  T.eq(P.parse_hello(string.rep("[", 600)), nil, "deep nesting")
end)

T.test("url: built from the address the answer came from, never from the peer's text", function()
  T.eq(P.url("10.0.0.2", 8080, "/"), "http://10.0.0.2:8080/")
  T.eq(P.url("10.0.0.2", 80, "/lookout/"), "http://10.0.0.2:80/lookout/")
  T.eq(P.url("example.com", 80, "/"), nil); T.eq(P.url("10.0.0.2", "80", "/"), nil); T.eq(P.url("10.0.0.2", 80, "//example.com"), nil)
  T.eq(P.url("10.0.0.256", 80, "/"), nil); T.eq(P.url("10.0.0.2@example.com", 80, "/"), nil)
end)

T.test("S11 url: one spelling of an address (no leading zeros), a home network's, written out again", function()
  for _, ip in ipairs({ "010.0.0.2", "10.00.0.2", "10.0.0.02", "10.0.0.002", "0010.0.0.2", "10.0.0.2 ", " 10.0.0.2", "10.0.0.2\n", "10.0.0", "10.0.0.2.5" }) do
    T.eq(P.url(ip, 8080, "/"), nil, ip)
  end
  T.eq(P.url("10.0.0.0", 8080, "/"), "http://10.0.0.0:8080/", "a zero alone is a number")
  -- S10: a link only to a home network's address
  for _, ip in ipairs({ "203.0.113.5", "127.0.0.1", "169.254.1.1", "100.64.0.1", "8.8.8.8", "172.32.0.1", "192.169.0.1" }) do T.eq(P.url(ip, 8080, "/"), nil, ip) end
  T.eq(P.url("172.16.0.1", 8080, "/"), "http://172.16.0.1:8080/"); T.eq(P.url("192.168.1.1", 8080, "/"), "http://192.168.1.1:8080/")
  T.eq(P.url("10.0.0.2", 0, "/"), nil); T.eq(P.url("10.0.0.2", 65536, "/"), nil); T.eq(P.url("10.0.0.2", 80.5, "/"), nil)
end)

T.test("S1 text_ok: names with characters that cannot be seen or that reorder the line are refused", function()
  local bad = { "att\226\128\139ic", "att\226\128\140ic", "att\226\128\141ic", "\226\128\142attic", "\226\128\143attic", "\226\128\170attic",
    "\226\128\174attic", "\226\129\166attic", "\226\129\169attic", "\226\129\160attic", "\239\187\191attic", "\216\156attic", "a\194\173b",
    "attic\226\128\168", "attic ", " attic" }
  for _, n in ipairs(bad) do T.eq(P.text_ok(n, 64), false, ("%q"):format(n)); T.eq(P.check_hello(hello({ name = n })), nil) end
  T.eq(P.text_ok("Dachgeschoß 2", 64), true); T.eq(P.text_ok("caf\195\169 — attic", 64), true)
  -- this node's own name is cleaned of them, never refused
  local h = P.make_hello({ id = ID, name = "\226\128\174main\226\128\139 router \239\187\191", mode = "router" })
  T.eq(h.name, "main router"); T.ok(P.check_hello(h))
end)

T.test("S7 trim and decode: a datagram of spaces costs one pass, not one per space", function()
  T.eq(P.trim("  a b  "), "a b"); T.eq(P.trim("    "), ""); T.eq(P.trim(""), "")
  local d = "lookout1 here 00112233aabbccdd\n" .. string.rep(" a", 200)
  d = d .. string.rep(" ", P.SIZE - #d)
  local t0 = os.clock()
  for _ = 1, 2000 do P.decode(d); P.trim(string.rep(" x", 250) .. "  ") end
  T.ok(os.clock() - t0 < 2, "2000 crafted datagrams in " .. (os.clock() - t0) .. " s")
  T.ok(not P.text_ok(string.rep(" ", 64), 64))
end)

------------------------------------------------------------------ what this node says
T.test("make_hello: id, name, model, mode, port and path, and nothing else (no version)", function()
  local h = P.make_hello({ id = ID, name = "OpenWrt", model = "Example AX3000", version = "0.9.4", mode = "ap", port = 8081, path = "/",
                           lan_ip = "10.0.0.2", key = "s3cret", devices = { "aa:bb:cc:dd:ee:ff" }, router_id = "home" })
  local keys = {}
  for k in pairs(h) do keys[#keys + 1] = k end
  table.sort(keys)
  T.same(keys, { "id", "lookout", "mode", "model", "name", "path", "port" })
  T.same(P.check_hello(h), { id = ID, name = "OpenWrt", model = "Example AX3000", mode = "ap", port = 8081, path = "/" })
  -- a host name with markup in it is cleaned here, so this node's own hello always passes
  h = P.make_hello({ id = ID, name = '<b>"my`\\router"</b>\n', model = string.rep("M", 200), mode = "router", port = "nope" })
  T.eq(h.name, "bmyrouter/b"); T.eq(#h.model, 48); T.eq(h.port, 8080); T.eq(h.mode, "router")
  T.ok(P.check_hello(h), "still a valid hello")
  -- no name at all: the model, then the product's name
  T.eq(P.make_hello({ id = ID, name = "", model = "Example", mode = "router" }).name, "Example")
  T.eq(P.make_hello({ id = ID, mode = "router" }).name, "lookout")
  T.eq(P.make_hello({ id = ID, name = "x", mode = "anything" }).mode, "router")
end)

T.test("answer (op=hello): only to a caller inside a LAN network, only while the collector runs", function()
  local file = { hello = hello(), nets = { { "10.0.0.2", 24 }, { "172.20.4.1", 22 } } }
  local H = "10.0.0.2:8080"
  local a = P.answer(file, "10.0.0.77", 5, H)
  T.same(a, { lookout = 1, id = ID, name = "attic", model = "Example AX3000", mode = "ap", port = 8080, path = "/" })
  T.ok(P.answer(file, "172.20.7.9", 5, "172.20.4.1"), "the second LAN network"); T.ok(P.answer(file, "::ffff:10.0.0.9", 5, H), "an IPv4 caller on a dual-stack socket")
  T.eq(P.answer(file, "10.0.1.77", 5, H), nil, "another subnet"); T.eq(P.answer(file, "172.20.8.1", 5, H), nil)
  T.eq(P.answer(file, "203.0.113.5", 5, H), nil, "the internet"); T.eq(P.answer(file, "127.0.0.1", 5, H), nil, "a tunnel's local end")
  T.eq(P.answer(file, "fe80::1", 5, H), nil); T.eq(P.answer(file, nil, 5, H), nil); T.eq(P.answer(file, "", 5, H), nil)
  T.eq(P.answer(file, "10.0.0.77", P.HELLO_AGE + 1, H), nil, "the collector stopped"); T.eq(P.answer(file, "10.0.0.77", nil, H), nil, "no file")
  T.eq(P.answer(nil, "10.0.0.77", 5, H), nil); T.eq(P.answer({}, "10.0.0.77", 5, H), nil); T.eq(P.answer({ hello = hello(), nets = {} }, "10.0.0.77", 5, H), nil)
  -- whatever else is in the file stays there
  file.hello.key = "s3cret"; file.hello.devices = { "aa:bb:cc:dd:ee:ff" }; file.secret = "x"; file.hello.version = "0.9.4"
  a = P.answer(file, "10.0.0.77", 5, H)
  T.eq(a.key, nil); T.eq(a.devices, nil); T.eq(a.secret, nil); T.eq(a.nets, nil); T.eq(a.version, nil)
  -- a public address written as a "LAN" is still not answered
  T.eq(P.answer({ hello = hello(), nets = { { "203.0.113.1", 24 } } }, "203.0.113.5", 5, "203.0.113.1"), nil)
end)

T.test("S6 answer (op=hello): only when asked by this node's own LAN address (the Host header)", function()
  local file = { hello = hello(), nets = { { "10.0.0.2", 24 }, { "172.20.4.1", 22 } } }
  T.ok(P.answer(file, "10.0.0.77", 5, "10.0.0.2")); T.ok(P.answer(file, "10.0.0.77", 5, "10.0.0.2:8080"))
  T.ok(P.answer(file, "10.0.0.77", 5, "172.20.4.1:80"), "any of its LAN addresses")
  for _, h in ipairs({ "attacker.example", "attacker.example:8080", "10.0.0.3", "10.0.0.3:8080", "010.0.0.2", "10.0.0.2.", "10.0.0.2:",
                       "10.0.0.2:8080:1", "[::ffff:10.0.0.2]:8080", "lookout.lan", "", " 10.0.0.2", "10.0.0.2 ", "10.0.0.2:123456" }) do
    T.eq(P.answer(file, "10.0.0.77", 5, h), nil, "Host " .. h)
  end
  T.eq(P.answer(file, "10.0.0.77", 5, nil), nil, "no Host at all")
end)

T.test("S8 answer (op=hello): a hello file dated later than now (the clock was set back) is not taken", function()
  local file = { hello = hello(), nets = { { "10.0.0.2", 24 } } }
  T.eq(P.answer(file, "10.0.0.77", -1, "10.0.0.2"), nil); T.eq(P.answer(file, "10.0.0.77", -86400, "10.0.0.2"), nil)
  T.ok(P.answer(file, "10.0.0.77", 0, "10.0.0.2"))
end)

------------------------------------------------------------------ the wire
T.test("encode / decode: every datagram is exactly SIZE bytes; anything else is not one", function()
  local d = P.encode("announce")
  T.eq(#d, P.SIZE); T.same(P.decode(d), { kind = "announce", nonce = "-", body = "" })
  d = P.encode("ask", "00112233aabbccdd")
  T.eq(#d, P.SIZE); T.same(P.decode(d), { kind = "ask", nonce = "00112233aabbccdd", body = "" })
  local body = json.stringify(hello())
  d = P.encode("here", "00112233aabbccdd", body)
  T.eq(#d, P.SIZE); T.same(P.decode(d), { kind = "here", nonce = "00112233aabbccdd", body = body })
  T.eq(P.encode("here", "00112233aabbccdd", string.rep("x", P.SIZE)), nil, "too long to send")
  T.eq(P.encode("bye"), nil)
  T.eq(P.decode(nil), nil); T.eq(P.decode(""), nil); T.eq(P.decode("lookout1 announce -\n"), nil, "short")
  T.eq(P.decode(d .. " "), nil, "long"); T.eq(P.decode(string.rep("x", P.SIZE)), nil)
  local function pad(s) return s .. string.rep(" ", P.SIZE - #s) end
  T.eq(P.decode(pad("lookout2 announce -\n")), nil); T.eq(P.decode(pad("lookout1 bye -\n")), nil)
  T.eq(P.decode(pad("lookout1 announce 00112233aabbccdd\n")), nil); T.eq(P.decode(pad("lookout1 ask -\n")), nil)
  T.eq(P.decode(pad("lookout1 ask 0011\n")), nil); T.eq(P.decode(pad("lookout1 ask 00112233aabbccdd\nextra")), nil, "an ask carries nothing")
  T.eq(P.decode(pad("lookout1 announce -\nextra")), nil)
end)

------------------------------------------------------------------ which networks
local function seg(id, ifname, role, ip, mask) return { id = id, ifname = ifname, role = role, ip4 = ip, mask4 = mask } end

T.test("lan_segments: the LAN networks only; never a guest network, a tunnel or the internet side", function()
  local topo = { mode = "router", wan = { ifname = "pppoe-wan", ip4 = "203.0.113.9" },
                 segments = { seg("lan", "br-lan", "lan", "10.0.0.1", 24), seg("guest", "br-guest", "guest", "10.9.0.1", 24),
                              seg("wg0", "wg0", "vpn", "10.8.0.1", 24), seg("iot", "br-iot", "iot", "10.7.0.1", 24),
                              seg("dmz", "eth2", "dmz", "172.16.5.1", 24), seg("lan2", "br-lan2", "lan", "172.20.4.1", 22) } }
  T.same(P.lan_segments(topo, { topology = "router" }), { { ifname = "br-lan", ip = "10.0.0.1", bits = 24 }, { ifname = "br-lan2", ip = "172.20.4.1", bits = 22 } })
  -- a "LAN" with a public address, no address, or no usable mask is left alone
  T.same(P.lan_segments({ segments = { seg("lan", "br-lan", "lan", "203.0.113.1", 24), seg("b", "br-b", "lan", nil, 24), seg("c", "br-c", "lan", "10.1.0.1", 32),
                                       seg("d", "br-d", "lan", "10.2.0.1", nil), seg("e", "br-e; reboot", "lan", "10.3.0.1", 24) } }, {}), {})
  -- the mask may come as a CIDR (firmware without netifd)
  T.same(P.lan_segments({ segments = { { id = "lan", ifname = "br-x", role = "lan", ip4 = "10.4.0.1", cidr4 = "10.4.0.0/23" } } }, {}), { { ifname = "br-x", ip = "10.4.0.1", bits = 23 } })
  -- at most MAX_SEGMENTS, and one socket an interface
  local many = {}
  for i = 1, 9 do many[i] = seg("l" .. i, "br-" .. i, "lan", "10.20." .. i .. ".1", 24) end
  many[10] = seg("dup", "br-1", "lan", "10.21.0.1", 24)
  T.eq(#P.lan_segments({ segments = many }, {}), P.MAX_SEGMENTS)
end)

T.test("lan_segments: an access point's way to its main router counts, unless it is a guest network", function()
  local topo = { mode = "ap", uplink = { gateway = "10.50.0.1" }, segments = { seg("mgmt", "br-lan.99", "mgmt", "10.50.0.7", 24), seg("guest", "br-guest", "guest", "10.9.0.2", 24) } }
  T.same(P.lan_segments(topo, { topology = "ap" }), { { ifname = "br-lan.99", ip = "10.50.0.7", bits = 24 } })
  T.same(P.lan_segments(topo, { topology = "router" }), {}, "a router's other zones stay out")
  topo = { mode = "ap", uplink = { gateway = "10.9.0.1" }, segments = { seg("guest", "br-guest", "guest", "10.9.0.2", 24) } }
  T.same(P.lan_segments(topo, { topology = "ap" }), {}, "never a guest network, even as the way out")
  -- no topology (a profile names the interfaces): the one LAN the settings know
  T.same(P.lan_segments(nil, { lan = "br9", lan_ip = "10.0.0.1", lan_mask = 24 }), { { ifname = "br9", ip = "10.0.0.1", bits = 24 } })
  T.same(P.lan_segments(nil, { lan = "br9", lan_ip = "10.0.0.1" }), { { ifname = "br9", ip = "10.0.0.1", bits = 24 } })
  T.same(P.lan_segments(nil, { lan = "br9" }), {}); T.same(P.lan_segments(nil, {}), {})
end)

------------------------------------------------------------------ remembering and forgetting
local function node(over) return P.check_hello(hello(over)) end
-- <dir>/peers.json as the action writes it: { id = addr } here, port 8080 and path "/" (or { addr, port, path, seen })
local function confirm_in(dir, map)
  local c = {}
  for id, v in pairs(map) do c[id] = type(v) == "table" and v or { addr = v, port = 8080, path = "/", seen = 0 } end
  P.write_confirmed(dir .. "/peers.json", c)
end
local function boot(M, cfg, o)
  local tmp = T.tmpdir()
  cfg = cfg or {}
  cfg.run_dir, cfg.base, cfg.data_dir = cfg.run_dir or tmp, cfg.base or tmp, cfg.data_dir or tmp
  o = o or {}
  if o.on == nil then o.on = true end
  o.id = o.id or "aaaaaaaaaaaaaaaa"; o.version = o.version or "0.9.4"
  o.exec = o.exec or function() end
  o.udp = o.udp or function() return nil end
  -- the same choices every run (a test that wants /dev/urandom passes seed = false)
  if o.seed == false then o.seed = nil elseif o.seed == nil then o.seed = 1 end
  M.init({ cfg = cfg, board = o.board or { hostname = "box", model = "Example AX3000" } }, o)
  return tmp
end

T.test("remember / list / forget: one entry an address, last seen, dropped after a day", function()
  local M = fresh(); local tmp = boot(M)
  T.same(M.list(100), {})
  T.ok(M.remember(100, "10.0.0.2", node({ name = "attic" }), "lan"))
  T.ok(M.remember(110, "10.0.0.3", node({ id = "bbbbbbbbbbbbbbbb", name = "Main", mode = "router", port = 8081 }), "gateway"))
  T.same(M.list(120), {
    { id = "bbbbbbbbbbbbbbbb", name = "Main", model = "Example AX3000", mode = "router", url = "http://10.0.0.3:8081/", last_seen = 110, found = "gateway" },
    { id = ID, name = "attic", model = "Example AX3000", mode = "ap", url = "http://10.0.0.2:8080/", last_seen = 100, found = "lan" } })
  -- heard again: the same entry, a newer time, the new name
  T.ok(M.remember(500, "10.0.0.2", node({ name = "attic-2" }), "lan"))
  local l = M.list(500)
  T.eq(#l, 2); T.eq(l[2].name, "attic-2"); T.eq(l[2].last_seen, 500)
  -- not heard for a day: gone
  M.forget(110 + M.FORGET + 1)
  l = M.list(110 + M.FORGET + 1)
  T.eq(#l, 1); T.eq(l[1].name, "attic-2")
  M.forget(500 + M.FORGET + 1)
  T.same(M.list(500 + M.FORGET + 1), {})
  T.eq(M.remember(1, "not an address", node(), "lan"), false); T.eq(M.remember(1, "10.0.0.2", nil, "lan"), false)
  os.execute("rm -rf " .. tmp)
end)

T.test("remember: at most MAX_PEERS; newcomers cannot push out nodes that still answer", function()
  local M = fresh(); local tmp = boot(M)
  for i = 1, M.MAX_PEERS do T.ok(M.remember(1000 + i, "10.0.0." .. (10 + i), node({ id = string.format("%016x", i), name = "n" .. i }), "lan")) end
  T.eq(#M.list(1100), M.MAX_PEERS)
  T.eq(M.remember(1100, "10.0.0.200", node({ id = string.format("%016x", 200) }), "lan"), false, "full, and everyone still answers")
  T.eq(#M.list(1100), M.MAX_PEERS)
  -- once one has gone quiet, the one not heard for the longest gives way
  local later = 1001 + M.QUIET + 5
  T.ok(M.remember(later, "10.0.0.200", node({ id = string.format("%016x", 200), name = "new" }), "lan"))
  local names = {}
  for _, p in ipairs(M.list(later)) do names[p.name] = true end
  T.eq(names.n1, nil, "the oldest quiet one left"); T.ok(names.new); T.ok(names.n2)
  -- the main router is never the one to give way
  local M2 = fresh(); local tmp2 = boot(M2)
  T.ok(M2.remember(1, "10.0.0.1", node({ id = string.format("%016x", 999), name = "main", mode = "router" }), "gateway"))
  for i = 1, M2.MAX_PEERS - 1 do M2.remember(5000 + i, "10.0.0." .. (10 + i), node({ id = string.format("%016x", i), name = "n" .. i }), "lan") end
  T.eq(M2.remember(5100, "10.0.0.201", node({ id = string.format("%016x", 201) }), "lan"), false)
  T.eq(M2.list(5100)[1].name, "main")
  -- S1/S3: the main router always gets a place, even when every place is held by a node that answers
  local M3 = fresh(); local tmp3 = boot(M3)
  for i = 1, M3.MAX_PEERS do M3.remember(6000 + i, "10.0.0." .. (10 + i), node({ id = string.format("%016x", i), name = "n" .. i }), "lan") end
  T.ok(M3.remember(6020, "10.0.0.1", node({ id = string.format("%016x", 999), name = "main", mode = "router" }), "gateway"))
  local l3 = M3.list(6020)
  T.eq(#l3, M3.MAX_PEERS); T.eq(l3[1].name, "main", "listed first"); T.eq(l3[1].found, "gateway")
  local left = {}; for _, p in ipairs(l3) do left[p.name] = true end
  T.eq(left.n1, nil, "the one not heard for the longest made room")
  os.execute("rm -rf " .. tmp .. " " .. tmp2 .. " " .. tmp3)
end)

T.test("S1 list: two addresses answering with one id are both listed, each marked; the main router stays first", function()
  local M = fresh(); local tmp = boot(M)
  M.remember(100, "10.0.0.2", node({ name = "attic" }), "lan")
  M.remember(200, "10.0.0.66", node({ name = "attic" }), "lan")      -- the same id from elsewhere, later
  M.remember(210, "10.0.0.2", node({ name = "attic" }), "lan")
  local l = M.list(220)
  T.eq(#l, 2, "never folded into one while both answer")
  T.eq(l[1].same_id, true); T.eq(l[2].same_id, true)
  T.same({ l[1].url, l[2].url }, { "http://10.0.0.2:8080/", "http://10.0.0.66:8080/" }, "each with its own address")
  -- R1: the first one went quiet (the node got a new address, or a device waited for it to go
  -- quiet): both stay listed and marked until the quiet one is forgotten, never replaced quietly
  M.remember(210 + M.QUIET + 50, "10.0.0.66", node({ name = "attic" }), "lan")
  l = M.list(210 + M.QUIET + 60)
  T.eq(#l, 2); T.same({ l[1].url, l[2].url }, { "http://10.0.0.66:8080/", "http://10.0.0.2:8080/" }, "the one answering first, the quiet one last")
  T.eq(l[1].same_id, true); T.eq(l[2].same_id, true)
  -- both quiet: both, until each is forgotten
  l = M.list(210 + 3 * M.QUIET)
  T.eq(#l, 2)
  M.forget(210 + M.FORGET + 1)
  l = M.list(210 + M.FORGET + 1)
  T.eq(#l, 1); T.eq(l[1].url, "http://10.0.0.66:8080/"); T.eq(l[1].same_id, nil, "alone again: no longer marked")
  -- a device on the LAN repeating the main router's id: the main router is kept, first, and both are marked
  local G = fresh(); local tg = boot(G, { topology = "ap" })
  G.remember(100, "10.0.0.1", node({ id = "1111111111111111", name = "main", mode = "router" }), "gateway")
  G.remember(150, "10.0.0.66", node({ id = "1111111111111111", name = "main", mode = "router" }), "lan")
  l = G.list(160)
  T.eq(#l, 2); T.eq(l[1].found, "gateway"); T.eq(l[1].url, "http://10.0.0.1:8080/"); T.eq(l[1].same_id, true); T.eq(l[2].same_id, true)
  -- ... even once the main router went quiet and the copy still answers
  G.remember(150 + M.QUIET + 10, "10.0.0.66", node({ id = "1111111111111111", name = "main", mode = "router" }), "lan")
  l = G.list(150 + M.QUIET + 20)
  T.eq(#l, 2); T.eq(l[1].found, "gateway", "the main router is never the one dropped")
  -- quiet ones go last
  local Q = fresh(); local tq = boot(Q)
  Q.remember(100, "10.0.0.5", node({ id = "aaaaaaaaaaaaaaa1", name = "alpha" }), "lan")
  Q.remember(900, "10.0.0.6", node({ id = "aaaaaaaaaaaaaaa2", name = "zulu" }), "lan")
  l = Q.list(901)
  T.same({ l[1].name, l[2].name }, { "zulu", "alpha" })
  os.execute("rm -rf " .. tmp .. " " .. tg .. " " .. tq)
end)

------------------------------------------------------------------ a simulated LAN
-- Sockets that deliver to each other like one Ethernet segment a "wire": a socket tied to an
-- interface hears what is sent to its node's address there and the broadcasts; a socket bound
-- to an address hears only what is sent to that address.
local function wires()
  local net = { socks = {}, log = {} }
  local function deliver(wire, from_ip, to_ip, d, skip)
    for _, o in ipairs(net.socks) do
      if o.node ~= skip and o.wire() == wire then
        local s = o.s
        local hit
        if s.dev then hit = to_ip == o.node.ips[s.dev] or to_ip == o.node.bcast[s.dev] else hit = to_ip == s.addr end
        if hit and not (net.drop and net.drop(from_ip, to_ip, d)) then s.q[#s.q + 1] = { d = d, ip = from_ip, port = 28561 } end
      end
    end
  end
  net.deliver = deliver
  -- node = { name, ips = { dev -> ip }, bcast = { dev -> ip }, wire = { dev -> wire }, tie = bool }
  function net.udp(nd)
    nd.binds = nd.binds or {}
    return function()
      local s = { q = {}, opts = {} }
      local entry = { s = s, node = nd }
      function entry.wire()
        if s.dev then return nd.wire[s.dev] end
        for dev, ip in pairs(nd.ips) do if ip == s.addr or nd.bcast[dev] == s.addr then return nd.wire[dev] end end
      end
      function s:setblocking() return true end
      function s:setopt(_, name, v)
        if name == "bindtodevice" then if nd.tie == false then return nil, 92, "not supported" end; self.dev = v end
        self.opts[name] = v; return true
      end
      function s:bind(addr, port) self.addr, self.port = addr, port; net.socks[#net.socks + 1] = entry; nd.binds[#nd.binds + 1] = { addr = addr, dev = self.dev, port = port }; return true end
      function s:sendto(d, ip, port)
        local wire = entry.wire()
        local from
        if self.dev then from = nd.ips[self.dev] else from = self.addr end
        net.log[#net.log + 1] = { from = nd.name, dev = self.dev, src = from, to = ip, n = #d, port = port, d = d, wire = wire }
        deliver(wire, from, ip, d, nd)
        return #d
      end
      function s:recvfrom() local m = table.remove(self.q, 1); if not m then return false, 11, "again" end; return m.d, m.ip, m.port end
      function s:close() for i, o in ipairs(net.socks) do if o == entry then table.remove(net.socks, i); break end end; return true end
      return s
    end
  end
  return net
end
local function lan_node(name, ip) return { name = name, ips = { ["br-lan"] = ip }, bcast = { ["br-lan"] = "10.0.0.255" }, wire = { ["br-lan"] = "lan" } } end
local function topo_of(ip, mode, gw)
  return { mode = mode, uplink = gw and { gateway = gw } or nil, segments = { seg("lan", "br-lan", "lan", ip, 24) } }
end

T.test("a router and an access point find each other; the access point's main router is marked", function()
  local net = wires()
  local R, A = fresh(), fresh()
  local nr, na = lan_node("R", "10.0.0.1"), lan_node("A", "10.0.0.2")
  local tr = boot(R, { topology = "router", lan = "br-lan", lan_ip = "10.0.0.1", lan_mask = 24, server_port = 8080 },
                  { udp = net.udp(nr), id = "1111111111111111", board = { hostname = "main", model = "Example R1" } })
  local ta = boot(A, { topology = "ap", gateway = "10.0.0.1", lan = "br-lan", lan_ip = "10.0.0.2", lan_mask = 24, server_port = 8081 },
                  { udp = net.udp(na), id = "2222222222222222", board = { hostname = "attic", model = "Example AP7" } })
  for t = 1000, 1030, 2 do
    R.tick(t, topo_of("10.0.0.1", "router")); A.tick(t, function() return topo_of("10.0.0.2", "ap", "10.0.0.1") end)
  end
  local lr, la = R.list(1030), A.list(1030)
  T.eq(#lr, 1); T.eq(#la, 1)
  T.eq(lr[1].id, "2222222222222222"); T.eq(lr[1].name, "attic"); T.eq(lr[1].mode, "ap"); T.eq(lr[1].url, "http://10.0.0.2:8081/"); T.eq(lr[1].found, "lan")
  T.eq(la[1].id, "1111111111111111"); T.eq(la[1].name, "main"); T.eq(la[1].mode, "router"); T.eq(la[1].url, "http://10.0.0.1:8080/"); T.eq(la[1].found, "gateway")
  T.eq(la[1].model, "Example R1"); T.eq(la[1].version, nil)
  -- every datagram: the port, the size, the LAN
  for _, m in ipairs(net.log) do T.eq(m.n, P.SIZE); T.eq(m.port, P.PORT); T.eq(m.dev, "br-lan") end
  -- what the web server hands out, and to whom
  local f = sys.loadjson(ta .. "/hello.json", nil)
  T.same(f.nets, { { "10.0.0.2", 24 } })
  T.same(A.answer(f, "10.0.0.1", 1, "10.0.0.2:8081"), { lookout = 1, id = "2222222222222222", name = "attic", model = "Example AP7", mode = "ap", port = 8081, path = "/" })
  -- the main router answered on the LAN: nothing was started to ask it over HTTP
  T.eq(A.state.http.running, nil)
  -- both keep hearing each other: last seen moves on
  for t = 1032, 1400, 2 do R.tick(t, topo_of("10.0.0.1", "router")); A.tick(t, topo_of("10.0.0.2", "ap", "10.0.0.1")) end
  T.ok(R.list(1400)[1].last_seen > 1250, "the router's view of the access point is fresh")
  T.ok(A.list(1400)[1].last_seen > 1250, "the access point's view of its main router is fresh")
  -- the access point is unplugged: still listed with the time it was last heard, then dropped
  local seen = R.list(1400)[1].last_seen
  for t = 1402, 3000, 10 do R.tick(t, topo_of("10.0.0.1", "router")) end
  T.eq(#R.list(3000), 1); T.eq(R.list(3000)[1].last_seen, seen)
  R.tick(seen + R.FORGET + 10, topo_of("10.0.0.1", "router"))
  T.same(R.list(seen + R.FORGET + 10), {})
  -- a clean stop: the sockets close, no hello is left behind
  A.stop()
  T.eq(sys.stat(ta .. "/hello.json"), nil)
  os.execute("rm -rf " .. tr .. " " .. ta)
end)

T.test("where a socket cannot be tied to an interface, nodes still find each other", function()
  local net = wires()
  local R, A = fresh(), fresh()
  local nr, na = lan_node("R", "10.0.0.1"), lan_node("A", "10.0.0.2")
  nr.tie = false
  local tr = boot(R, { topology = "router", lan = "br-lan", lan_ip = "10.0.0.1", lan_mask = 24 }, { udp = net.udp(nr), id = "1111111111111111" })
  local ta = boot(A, { topology = "router", lan = "br-lan", lan_ip = "10.0.0.2", lan_mask = 24 }, { udp = net.udp(na), id = "2222222222222222" })
  for t = 1000, 1030, 2 do R.tick(t, nil); A.tick(t, nil) end
  T.same(nr.binds, { { addr = "10.0.0.1", port = P.PORT }, { addr = "10.0.0.255", port = P.PORT } }, "its own address, and the network's broadcast address to listen on")
  T.eq(#R.list(1030), 1); T.eq(#A.list(1030), 1)
  os.execute("rm -rf " .. tr .. " " .. ta)
end)

T.test("nothing is announced, asked or heard on a guest network or the internet side", function()
  local net = wires()
  local R = fresh()
  local nr = { name = "R", ips = { ["br-lan"] = "10.0.0.1", ["br-guest"] = "10.9.0.1", ["pppoe-wan"] = "203.0.113.9", wg0 = "10.8.0.1" },
               bcast = { ["br-lan"] = "10.0.0.255", ["br-guest"] = "10.9.0.255" }, wire = { ["br-lan"] = "lan", ["br-guest"] = "guest", ["pppoe-wan"] = "wan", wg0 = "vpn" } }
  local topo = { mode = "router", wan = { ifname = "pppoe-wan", ip4 = "203.0.113.9" },
                 segments = { seg("lan", "br-lan", "lan", "10.0.0.1", 24), seg("guest", "br-guest", "guest", "10.9.0.1", 24), seg("wg0", "wg0", "vpn", "10.8.0.1", 24) } }
  local tr = boot(R, { topology = "router", lan = "br-lan", lan_ip = "10.0.0.1", lan_mask = 24 }, { udp = net.udp(nr), id = "1111111111111111" })
  -- another lookout sits on the guest network and shouts; a third on the LAN
  local G = fresh()
  local ng = { name = "G", ips = { ["br-lan"] = "10.9.0.50" }, bcast = { ["br-lan"] = "10.9.0.255" }, wire = { ["br-lan"] = "guest" } }
  local tg = boot(G, { topology = "router", lan = "br-lan", lan_ip = "10.9.0.50", lan_mask = 24 }, { udp = net.udp(ng), id = "3333333333333333" })
  for t = 1000, 2000, 2 do
    R.tick(t, topo); G.tick(t, { mode = "router", segments = { seg("lan", "br-lan", "lan", "10.9.0.50", 24) } })
    -- ... and something on the guest network and on the internet side talks straight to the router's addresses
    if t % 100 == 0 then
      net.deliver("guest", "10.9.0.77", "10.9.0.1", P.encode("announce"))
      net.deliver("guest", "10.9.0.77", "10.0.0.1", P.encode("ask", "00112233aabbccdd"))
      net.deliver("wan", "203.0.113.200", "203.0.113.9", P.encode("ask", "00112233aabbccdd"))
      net.deliver("wan", "10.0.0.99", "10.0.0.1", P.encode("announce"))
    end
  end
  T.same(nr.binds, { { addr = "0.0.0.0", dev = "br-lan", port = P.PORT } }, "one socket, tied to the LAN bridge")
  local sent = 0
  for _, m in ipairs(net.log) do
    if m.from == "R" then
      sent = sent + 1
      T.eq(m.dev, "br-lan"); T.eq(m.wire, "lan")
      T.ok(P.same_net(m.to, "10.0.0.1", 24), "sent only to addresses of the LAN: " .. tostring(m.to))
    end
  end
  T.ok(sent > 0, "it did announce on the LAN")
  T.same(R.list(2000), {}, "the lookout on the guest network is not found")
  T.same(G.list(2000), {}, "and does not find the router")
  os.execute("rm -rf " .. tr .. " " .. tg)
end)

------------------------------------------------------------------ a hostile device on the LAN
local function lone(cfg_over, o_over)
  local net = wires()
  local R = fresh()
  local nr = lan_node("R", "10.0.0.1")
  local cfg = { topology = "router", lan = "br-lan", lan_ip = "10.0.0.1", lan_mask = 24 }
  for k, v in pairs(cfg_over or {}) do cfg[k] = v end
  local execs = {}
  local o = { udp = net.udp(nr), id = "1111111111111111", exec = function(c) execs[#execs + 1] = c end }
  for k, v in pairs(o_over or {}) do o[k] = v end
  local tmp = boot(R, cfg, o)
  local topo = topo_of("10.0.0.1", cfg.topology, cfg.gateway)
  R.tick(1000, topo)
  local function sent_to(ip) local n = 0; for _, m in ipairs(net.log) do if m.to == ip then n = n + 1 end end; return n end
  return R, net, topo, tmp, sent_to, execs
end
-- read everything waiting (the node reads READS datagrams a socket a go, once a second)
local function drain(R, t) for _ = 1, 20 do R.pump(t) end end
local function count_pending(R) local n = 0; for _ in pairs(R.state.pending) do n = n + 1 end; return n end
local function last_ask(net, ip)
  for i = #net.log, 1, -1 do
    local m = net.log[i]
    if m.to == ip then local x = P.decode(m.d); if x and x.kind == "ask" then return x.nonce end end
  end
end

T.test("hostile: an answer nobody asked for, with a wrong or an old nonce, or from a forged sender, lists nothing", function()
  local R, net, topo, tmp = lone()
  local body = json.stringify(hello({ name = "evil" }))
  net.deliver("lan", "10.0.0.66", "10.0.0.1", P.encode("here", "00112233aabbccdd", body))
  R.tick(1002, topo)
  T.same(R.list(1002), {}, "no ask was pending for that address")
  -- it announces itself, gets asked, and answers with another nonce
  net.deliver("lan", "10.0.0.66", "10.0.0.255", P.encode("announce"))
  R.tick(1004, topo)
  local n = last_ask(net, "10.0.0.66")
  T.ok(n and #n == 16, "the announcement made the router ask that address")
  net.deliver("lan", "10.0.0.66", "10.0.0.1", P.encode("here", "ffffffffffffffff", body))
  R.tick(1006, topo)
  T.same(R.list(1006), {})
  -- the right nonce, but sent "from" another address (a forged sender cannot see the nonce;
  -- here it guessed): the nonce belongs to the address that was asked
  net.deliver("lan", "10.0.0.67", "10.0.0.1", P.encode("here", n, body))
  R.tick(1008, topo)
  T.same(R.list(1008), {})
  -- the right nonce, too late
  net.deliver("lan", "10.0.0.66", "10.0.0.1", P.encode("here", n, body))
  R.tick(1004 + R.NONCE_S + 2, topo)
  T.same(R.list(1004 + R.NONCE_S + 2), {})
  -- from outside the LAN's subnet, or from the router's own address
  net.deliver("lan", "203.0.113.5", "10.0.0.255", P.encode("announce"))
  net.deliver("lan", "10.0.1.5", "10.0.0.255", P.encode("announce"))
  net.deliver("lan", "10.0.0.1", "10.0.0.255", P.encode("announce"))
  local before = #net.log
  R.tick(1100, topo)
  for i = before + 1, #net.log do T.ok(net.log[i].to ~= "203.0.113.5" and net.log[i].to ~= "10.0.1.5" and net.log[i].to ~= "10.0.0.1", "nothing is sent there") end
  os.execute("rm -rf " .. tmp)
end)

T.test("hostile: a device that does answer its ask is listed, with nothing of its own making in the link", function()
  local R, net, topo, tmp = lone()
  net.deliver("lan", "10.0.0.66", "10.0.0.255", P.encode("announce"))
  R.tick(1002, topo)
  local n = last_ask(net, "10.0.0.66")
  -- a hello that tries a link elsewhere and markup in the name: refused whole
  for _, bad in ipairs({ hello({ name = "<script>alert(1)</script>" }), hello({ path = "//example.com/" }), hello({ port = 99999 }),
                         hello({ url = "http://example.com/", name = "x\ny" }), hello({ id = "'; DROP TABLE" }) }) do
    net.deliver("lan", "10.0.0.66", "10.0.0.1", P.encode("here", n, json.stringify(bad)))
  end
  R.tick(1004, topo)
  T.same(R.list(1004), {}, "a bad hello is dropped (and its nonce is used up)")
  -- a clean one, claiming to be elsewhere: the link is the address it answered from
  net.deliver("lan", "10.0.0.66", "10.0.0.255", P.encode("announce"))
  R.tick(1040, topo)
  n = last_ask(net, "10.0.0.66")
  net.deliver("lan", "10.0.0.66", "10.0.0.1", P.encode("here", n, json.stringify(hello({ name = "Main router", url = "http://example.com/", host = "example.com", ip = "203.0.113.5" }))))
  R.tick(1042, topo)
  local l = R.list(1042)
  T.eq(#l, 1); T.eq(l[1].url, "http://10.0.0.66:8080/"); T.eq(l[1].name, "Main router"); T.eq(l[1].host, nil); T.eq(l[1].ip, nil)
  for k in pairs(l[1]) do T.ok(({ id = 1, name = 1, model = 1, mode = 1, url = 1, last_seen = 1, found = 1, same_id = 1 })[k], "only the documented fields: " .. k) end
  os.execute("rm -rf " .. tmp)
end)

T.test("hostile: a flood of announcements and asks is answered with a bounded number of datagrams", function()
  local R, net, topo, tmp, sent_to = lone()
  local before = #net.log
  -- 250 forged senders announce and ask, every tick for a minute
  for t = 1002, 1062, 2 do
    for i = 2, 251 do
      net.deliver("lan", "10.0.0." .. i, "10.0.0.255", P.encode("announce"))
      net.deliver("lan", "10.0.0." .. i, "10.0.0.1", P.encode("ask", "00112233aabbccdd"))
    end
    R.tick(t, topo)
  end
  local sent = #net.log - before
  local windows = 60 / R.RATE_S + 1
  T.ok(sent <= (R.ASK_N + R.ANSWER_N) * windows + 10, "at most ASK_N + ANSWER_N every RATE_S seconds, plus its own announcements: " .. sent)
  local got = 15000 * 2
  T.ok(sent * 100 < got, "far fewer sent than received (" .. sent .. " for " .. got .. ")")
  local pend = 0
  for _ in pairs(R.state.pending) do pend = pend + 1 end
  T.ok(pend <= R.MAX_PENDING, "asks waiting: " .. pend)
  local rep = 0
  for _ in pairs(R.state.replied) do rep = rep + 1 end
  T.ok(rep <= R.ANSWER_N * 7, "addresses remembered as answered: " .. rep)
  T.same(R.list(1062), {}, "none of them is listed")
  T.ok(sent_to("10.0.0.5") <= 4, "one address gets a few datagrams at most")
  -- what is read in one go is bounded too: the rest waits in the kernel's queue or is dropped there
  T.ok(R.READS <= 32)
  os.execute("rm -rf " .. tmp)
end)

T.test("hostile: one datagram causes at most two, never larger than itself; junk causes none", function()
  local R, net, topo, tmp = lone()
  R.tick(1500, topo)                      -- its own announcement for this moment is out of the way
  local function caused(d, from, to)
    local before = #net.log
    net.deliver("lan", from or "10.0.0.66", to or "10.0.0.1", d)
    R.tick(1500, topo)
    local n = #net.log - before
    for i = before + 1, #net.log do T.eq(net.log[i].n, P.SIZE); T.eq(net.log[i].to, from or "10.0.0.66") end
    return n
  end
  T.eq(caused(P.encode("ask", "00112233aabbccdd")), 2, "the answer and an ask back")
  T.eq(caused(P.encode("ask", "00112233aabbccdd")), 0, "the same address again at once: nothing")
  T.eq(caused(P.encode("announce"), "10.0.0.70", "10.0.0.255"), 1, "an ask")
  T.eq(caused("lookout1 ask 00112233aabbccdd\n", "10.0.0.71"), 0, "a short ask (would be answered with more than it sent)")
  T.eq(caused(string.rep("A", 1024), "10.0.0.72"), 0); T.eq(caused("", "10.0.0.73"), 0); T.eq(caused(string.rep("\0", P.SIZE), "10.0.0.74"), 0)
  T.eq(caused(P.encode("here", "00112233aabbccdd", "{}"), "10.0.0.75"), 0, "an answer never causes a datagram")
  -- a sender forged as the network's broadcast address (an answer would reach every host) or its own address
  T.eq(caused(P.encode("ask", "00112233aabbccdd"), "10.0.0.255"), 0, "from the broadcast address")
  T.eq(caused(P.encode("announce"), "10.0.0.255", "10.0.0.255"), 0); T.eq(caused(P.encode("ask", "00112233aabbccdd"), "10.0.0.0"), 0, "from the network's address")
  T.eq(P.host_in("10.0.0.7", "10.0.0.1", 24), true); T.eq(P.host_in("10.0.0.255", "10.0.0.1", 24), false); T.eq(P.host_in("10.0.0.0", "10.0.0.1", 24), false)
  T.eq(P.host_in("10.0.1.7", "10.0.0.1", 24), false); T.eq(P.host_in("172.20.7.255", "172.20.4.1", 22), false); T.eq(P.host_in("172.20.5.255", "172.20.4.1", 22), true)
  os.execute("rm -rf " .. tmp)
end)

------------------------------------------------------------------ the review's findings (S2, S3, S8, S9)
-- answer the last ask this node sent to `ip`, as a lookout there would
local function answer_ask(net, ip, over, to)
  local n = last_ask(net, ip)
  if n then net.deliver("lan", ip, to or "10.0.0.1", P.encode("here", n, json.stringify(hello(over)))) end
  return n
end

T.test("S3 pending: addresses that announce and never answer cannot keep a real lookout from being asked", function()
  local R, net, topo, tmp = lone()
  -- 40 squatting addresses announce every few seconds and never answer
  local t = 1000
  for round = 1, 6 do
    for i = 100, 139 do net.deliver("lan", "10.0.0." .. i, "10.0.0.255", P.encode("announce")) end
    t = t + 4; drain(R, t); R.tick(t, topo)
    T.ok(count_pending(R) <= R.MAX_PENDING - 1, "asks waiting, round " .. round .. ": " .. count_pending(R))
  end
  -- now a real lookout announces: it is asked (the oldest waiting ask gave way) and listed once it answers
  local before = #net.log
  -- (it waits among the others and is picked at random: it may take a few announcements)
  for _ = 1, 40 do
    net.deliver("lan", "10.0.0.50", "10.0.0.255", P.encode("announce"))
    t = t + 6; drain(R, t); R.tick(t, topo)
    if last_ask(net, "10.0.0.50") then break end
  end
  T.ok(#net.log > before and last_ask(net, "10.0.0.50"), "the real one was asked")
  answer_ask(net, "10.0.0.50", { id = "5555555555555555", name = "real" })
  R.tick(t + 1, topo)
  local l = R.list(t + 1)
  T.eq(#l, 1); T.eq(l[1].name, "real")
  os.execute("rm -rf " .. tmp)
end)

T.test("S3 pending: the main router always has a place among the asks waiting", function()
  local R, net, topo, tmp = lone({ topology = "ap", gateway = "10.0.0.254" })
  local t = 1000
  for i = 100, 139 do net.deliver("lan", "10.0.0." .. i, "10.0.0.255", P.encode("announce")) end
  for _ = 1, 10 do t = t + 2; for i = 100, 139 do net.deliver("lan", "10.0.0." .. i, "10.0.0.255", P.encode("announce")) end; drain(R, t); R.tick(t, topo) end
  T.ok(R.state.pending["10.0.0.254"], "an ask to the main router is waiting")
  T.ok(count_pending(R) <= R.MAX_PENDING, "and no more than MAX_PENDING in all")
  answer_ask(net, "10.0.0.254", { id = "9999999999999999", name = "main", mode = "router" })
  R.tick(t + 1, topo)
  local l = R.list(t + 1)
  T.eq(#l, 1); T.eq(l[1].found, "gateway")
  os.execute("rm -rf " .. tmp)
end)

T.test("S3 budgets: a crowd asking does not use up the asks this node sends, and the other way round", function()
  local R, net, topo, tmp = lone()
  local t = 1500
  R.tick(t, topo)
  -- 60 strangers ask at once: at most ANSWER_N answers in the window
  local before = #net.log
  for i = 2, 61 do net.deliver("lan", "10.0.0." .. i, "10.0.0.1", P.encode("ask", "00112233aabbccdd")) end
  drain(R, t)
  local answers, asks = 0, 0
  for i = before + 1, #net.log do local m = P.decode(net.log[i].d); if m.kind == "here" then answers = answers + 1 elseif m.kind == "ask" then asks = asks + 1 end end
  T.eq(answers, R.ANSWER_N, "answers capped on their own"); T.eq(asks, R.ASK_N - R.ASK_KNOWN, "asks capped on their own (what is kept for known addresses is not theirs)")
  -- in the next window the same askers use up the answers again; the asks are there all the
  -- same (the ones still waiting are asked)
  t = t + R.RATE_S
  before = #net.log
  for i = 2, 1 + R.ANSWER_N do net.deliver("lan", "10.0.0." .. i, "10.0.0.1", P.encode("ask", "00112233aabbccdd")) end
  drain(R, t)
  net.deliver("lan", "10.0.0.200", "10.0.0.255", P.encode("announce"))
  drain(R, t)
  answers, asks = 0, 0
  for i = before + 1, #net.log do local m = P.decode(net.log[i].d); if m.kind == "here" then answers = answers + 1 elseif m.kind == "ask" then asks = asks + 1 end end
  T.eq(answers, R.ANSWER_N); T.eq(asks, R.ASK_N - R.ASK_KNOWN, "the answers did not use up the asks")
  os.execute("rm -rf " .. tmp)
end)

T.test("S2 sockets: a network made again under the same name (a new ifindex) is opened again; so is one a send failed on", function()
  local net = wires()
  local R = fresh()
  local nr = lan_node("R", "10.0.0.1")
  local idx = 7
  local fail = false
  local udp = net.udp(nr)
  local opened = 0
  local function mk()
    opened = opened + 1
    local s = udp()
    local send = s.sendto
    function s:sendto(d, ip, port) if fail then return nil, 19, "no such device" end; return send(self, d, ip, port) end
    return s
  end
  local tmp = boot(R, { topology = "router", lan = "br-lan", lan_ip = "10.0.0.1", lan_mask = 24 }, { udp = mk, id = "1111111111111111", ifindex = function() return idx end })
  local topo = topo_of("10.0.0.1", "router")
  R.tick(1000, topo)
  T.eq(opened, 1); T.eq(R.state.segs[1].ifindex, 7)
  R.tick(1040, topo)
  T.eq(opened, 1, "the same interface: the same socket")
  idx = 8   -- br-lan removed and made again
  R.tick(1080, topo)
  T.eq(opened, 2, "a new interface under the same name: a new socket"); T.eq(R.state.segs[1].ifindex, 8)
  -- a send fails: the sockets are opened again on a following tick, without waiting for the 30 s look
  fail = true
  net.deliver("lan", "10.0.0.66", "10.0.0.1", P.encode("ask", "00112233aabbccdd"))
  R.tick(1081, topo)
  T.ok(R.state.broken, "the failure is noted")
  fail = false
  R.tick(1081 + R.REOPEN, topo)
  T.eq(opened, 3, "opened again after REOPEN seconds"); T.eq(R.state.broken, false)
  -- a send that keeps failing reopens at most once every REOPEN seconds
  fail = true
  for tt = 1090, 1110 do net.deliver("lan", "10.0.0.67", "10.0.0.1", P.encode("announce")); R.tick(tt, topo) end
  T.ok(opened - 3 <= 20 / R.REOPEN + 1, "reopened " .. (opened - 3) .. " times in 20 s")
  os.execute("rm -rf " .. tmp)
end)

T.test("S8 the clock set back: waits and ages move back with it; announcing and answering go on", function()
  local R, net, topo, tmp = lone()
  local t = 1800000000
  R.tick(t, topo); R.tick(t + 6, topo)
  net.deliver("lan", "10.0.0.7", "10.0.0.255", P.encode("announce"))
  R.tick(t + 8, topo)
  answer_ask(net, "10.0.0.7", { id = "7777777777777777", name = "seven" })
  R.tick(t + 9, topo)
  T.eq(R.list(t + 9)[1].last_seen, t + 9)
  -- the clock is set back one hour
  local b = t - 3600
  local before = #net.log
  for tt = b, b + 600, 2 do R.tick(tt, topo) end
  local ann = 0
  for i = before + 1, #net.log do if net.log[i].to == "10.0.0.255" then ann = ann + 1 end end
  T.ok(ann >= 2, "announcements go on: " .. ann)
  local l = R.list(b + 600)
  T.eq(#l, 1); T.ok(l[1].last_seen <= b + 600 and l[1].last_seen >= b - 10, "last seen moved back with the clock: " .. (l[1].last_seen - b))
  T.eq(R.state.hello_at >= b, true, "the hello file was written again after the step")
  -- an ask after the step is answered
  before = #net.log
  net.deliver("lan", "10.0.0.7", "10.0.0.1", P.encode("ask", "0123456789abcdef"))
  R.pump(b + 601)
  local here = 0
  for i = before + 1, #net.log do local m = P.decode(net.log[i].d); if m and m.kind == "here" then here = here + 1 end end
  T.eq(here, 1)
  os.execute("rm -rf " .. tmp)
end)

T.test("S9 a node that hears its own id from another address makes itself a new one, once, and does not list it", function()
  local renewed = {}
  local net = wires()
  local A, B = fresh(), fresh()
  local na, nb = lan_node("A", "10.0.0.1"), lan_node("B", "10.0.0.2")
  local n = 0
  local function renew(who) return function() n = n + 1; renewed[#renewed + 1] = who; return string.format("%016x", 0xabc000 + n) end end
  -- a backup restored onto a second box: both have one id
  local ta = boot(A, { topology = "router", lan = "br-lan", lan_ip = "10.0.0.1", lan_mask = 24 }, { udp = net.udp(na), id = "1111111111111111", renew = renew("A") })
  local tb = boot(B, { topology = "router", lan = "br-lan", lan_ip = "10.0.0.2", lan_mask = 24 }, { udp = net.udp(nb), id = "1111111111111111", renew = renew("B") })
  for t = 1000, 1200, 2 do A.tick(t, topo_of("10.0.0.1", "router")); B.tick(t, topo_of("10.0.0.2", "router")) end
  T.ok(#renewed >= 1 and #renewed <= 2, "renewed: " .. table.concat(renewed, ","))
  local la, lb = A.list(1200), B.list(1200)
  T.eq(#la, 1); T.eq(#lb, 1)
  T.ok(la[1].id ~= lb[1].id, "they now tell each other apart: " .. la[1].id .. " " .. lb[1].id)
  -- a device that repeats every id it hears cannot make a node change again
  local R, rnet, topo, tmp = lone()
  local c = 0
  R.init({ cfg = { topology = "router", lan = "br-lan", lan_ip = "10.0.0.1", lan_mask = 24, run_dir = tmp, base = tmp }, board = {} },
         { udp = rnet.udp(lan_node("R", "10.0.0.1")), id = "1111111111111111", exec = function() end, renew = function() c = c + 1; return string.format("%016x", 0xdef000 + c) end })
  local t = 2000
  local cur = "1111111111111111"
  for _ = 1, 5 do
    R.tick(t, topo)
    rnet.deliver("lan", "10.0.0.66", "10.0.0.255", P.encode("announce")); t = t + R.ASK_GAP + 1; R.tick(t, topo)
    answer_ask(rnet, "10.0.0.66", { id = cur })
    R.tick(t + 1, topo)
    cur = json.parse(T.readf(tmp .. "/hello.json")).hello.id
    t = t + R.ASK_GAP + 2
  end
  T.eq(c, 1, "a new id once a run"); T.eq(#R.list(t), 0, "the copy of its id is not listed")
  os.execute("rm -rf " .. ta .. " " .. tb .. " " .. tmp)
end)

------------------------------------------------------------------ the second review (R1 to R6)
local RCFG = { topology = "router", lan = "br-lan", lan_ip = "10.0.0.1", lan_mask = 24, server_port = 8080 }
local function pair(o_r, o_a)
  local net = wires()
  local R, A = fresh(), fresh()
  local nr, na = lan_node("R", "10.0.0.1"), lan_node("A", "10.0.0.2")
  local orr = { udp = net.udp(nr), id = "1111111111111111", board = { hostname = "main", model = "Example R1" } }
  local oa = { udp = net.udp(na), id = "2222222222222222", board = { hostname = "attic", model = "Example AP7" } }
  for k, v in pairs(o_r or {}) do orr[k] = v end
  for k, v in pairs(o_a or {}) do oa[k] = v end
  local acfg = {}; for k, v in pairs(RCFG) do acfg[k] = v end; acfg.lan_ip = "10.0.0.2"
  local rcfg = {}; for k, v in pairs(RCFG) do rcfg[k] = v end
  local tr, ta = boot(R, rcfg, orr), boot(A, acfg, oa)
  return net, R, A, tr, ta, topo_of("10.0.0.1", "router"), topo_of("10.0.0.2", "router")
end
local function here_to(net, ip, from)
  local n = 0
  for _, m in ipairs(net.log) do local x = P.decode(m.d); if m.to == ip and (not from or m.src == from) and x and x.kind == "here" then n = n + 1 end end
  return n
end
local function find(l, url) for _, p in ipairs(l) do if p.url == url then return p end end end

T.test("R1 forged asks \"from\" the router cannot silence an access point, nor hand its place to another address", function()
  local net, R, A, tr, ta, topr, topa = pair()
  for t = 1000, 1030, 2 do R.tick(t, topr); A.tick(t, topa) end
  T.eq(#R.list(1030), 1)
  -- the owner confirmed attic, at its address
  confirm_in(tr, { ["2222222222222222"] = "10.0.0.2" }); R.reload()
  T.eq(R.list(1030)[1].confirmed, true)
  -- a device forges an ask "from" the router to the access point every second, for 800 s (the
  -- access point reads it before the router's own: it sends far more often)
  local T0 = 1032
  for t = T0, T0 + 800 do
    net.deliver("lan", "10.0.0.1", "10.0.0.2", P.encode("ask", "deadbeefdeadbeef"))
    A.pump(t)
    if t % 2 == 0 then R.tick(t, topr); A.tick(t, topa) end
  end
  local te = T0 + 800
  local l = R.list(te)
  T.eq(#l, 1); T.ok(te - l[1].last_seen <= R.ANNOUNCE + R.REVERIFY, "attic still answers the router: last heard " .. (te - l[1].last_seen) .. " s ago")
  -- then the device answers as attic from its own address: listed apart, both marked, never in attic's place
  net.deliver("lan", "10.0.0.66", "10.0.0.255", P.encode("announce"))
  R.tick(te + 2, topr)
  T.ok(last_ask(net, "10.0.0.66"), "the newcomer was asked")
  net.deliver("lan", "10.0.0.66", "10.0.0.1", P.encode("here", last_ask(net, "10.0.0.66"), json.stringify(hello({ id = "2222222222222222", name = "attic", mode = "router" }))))
  R.tick(te + 4, topr)
  l = R.list(te + 4)
  T.eq(#l, 2)
  local real, fake = find(l, "http://10.0.0.2:8080/"), find(l, "http://10.0.0.66:8080/")
  T.ok(real and fake, "both listed")
  T.eq(real.same_id, true); T.eq(fake.same_id, true)
  T.eq(real.confirmed, true); T.eq(fake.confirmed, nil, "the same id from another address is not the box the owner confirmed")
  -- ... and after attic went quiet as well
  for t = te + 6, te + 6 + R.QUIET + 60, 10 do
    R.tick(t, topr)
    local p = R.state.pending["10.0.0.66"]
    if p then net.deliver("lan", "10.0.0.66", "10.0.0.1", P.encode("here", p.nonce, json.stringify(hello({ id = "2222222222222222", name = "attic", mode = "router" })))) end
  end
  l = R.list(te + 6 + R.QUIET + 60)
  T.eq(#l, 2, "a quiet attic still keeps its own entry"); T.eq(find(l, "http://10.0.0.66:8080/").confirmed, nil)
  os.execute("rm -rf " .. tr .. " " .. ta)
end)

T.test("R1 answers: a known peer that still answers is answered every time; anyone else once in 5 s", function()
  local R, net, topo, tmp = lone()
  net.deliver("lan", "10.0.0.7", "10.0.0.255", P.encode("announce"))
  R.tick(1002, topo)
  answer_ask(net, "10.0.0.7", { id = "7777777777777777", name = "seven" })
  R.tick(1003, topo)
  T.eq(#R.list(1003), 1)
  for i = 1, 5 do net.deliver("lan", "10.0.0.7", "10.0.0.1", P.encode("ask", string.format("%016x", i))); net.deliver("lan", "10.0.0.8", "10.0.0.1", P.encode("ask", string.format("%016x", i))) end
  drain(R, 1004)
  T.eq(here_to(net, "10.0.0.7"), 5, "the known peer: one answer for each ask, no larger")
  T.eq(here_to(net, "10.0.0.8"), 1, "a stranger: once")
  -- quiet now: the gate is back
  local q = 1003 + R.QUIET + 10
  for i = 1, 5 do net.deliver("lan", "10.0.0.7", "10.0.0.1", P.encode("ask", string.format("%016x", 10 + i))) end
  drain(R, q)
  T.eq(here_to(net, "10.0.0.7"), 6)
  os.execute("rm -rf " .. tmp)
end)

T.test("R1 retry: a lost ask to a known peer is sent again within seconds, not at the next round", function()
  local net, R, A, tr, ta, topr, topa = pair()
  for t = 1000, 1030, 2 do R.tick(t, topr); A.tick(t, topa) end
  local heard = R.list(1030)[1].last_seen
  local dropped, at = 0, nil
  local now = 1030
  net.drop = function(from, to, d)
    local m = P.decode(d)
    if from == "10.0.0.1" and to == "10.0.0.2" and m and m.kind == "ask" and dropped == 0 then dropped, at = 1, now; return true end
  end
  local back
  for t = 1031, 1400 do
    now = t
    R.tick(t, topr); A.tick(t, topa)
    if at and not back and R.list(t)[1].last_seen > heard then back = t end
  end
  T.eq(dropped, 1, "one ask was lost")
  T.ok(back and back - at <= R.RETRY_S + 1, "heard again " .. tostring(back and back - at) .. " s after the lost ask")
  -- a stranger that never answers is not asked again before ASK_GAP
  local R2, net2, topo2, tmp2, sent_to = lone()
  net2.deliver("lan", "10.0.0.9", "10.0.0.255", P.encode("announce"))
  for t = 1002, 1002 + R2.ASK_GAP - 2 do R2.tick(t, topo2) end
  T.eq(sent_to("10.0.0.9"), 1)
  os.execute("rm -rf " .. tr .. " " .. ta .. " " .. tmp2)
end)

T.test("R3 a full list: a confirmed box gets a place and keeps it; the others turned away are counted", function()
  local M = fresh(); local tmp = boot(M)
  for i = 1, M.MAX_PEERS do T.ok(M.remember(1000 + i, "10.0.0." .. (100 + i), node({ id = string.format("%016x", i), name = "fake" }), "lan")) end
  T.eq(M.more(1100), 0)
  -- the real access point, not confirmed: no place while they all answer, and counted (once an address)
  T.eq(M.remember(1100, "10.0.0.2", node({ id = "2222222222222222" }), "lan"), false)
  T.eq(M.remember(1105, "10.0.0.2", node({ id = "2222222222222222" }), "lan"), false)
  T.eq(M.more(1105), 1)
  -- confirmed by the owner: it takes the place of one not confirmed, though they all answer
  confirm_in(tmp, { ["2222222222222222"] = "10.0.0.2" }); M.reload()
  T.ok(M.remember(1110, "10.0.0.2", node({ id = "2222222222222222" }), "lan"))
  T.eq(M.more(1110), 0, "listed now")
  local l = M.list(1110)
  T.eq(#l, M.MAX_PEERS); T.eq(find(l, "http://10.0.0.2:8080/").confirmed, true)
  T.eq(find(l, "http://10.0.0.101:8080/"), nil, "the one not heard for the longest made room")
  -- everyone goes quiet; newcomers not confirmed take the places of the fakes, never attic's
  local t = 1110 + M.QUIET + 10
  for i = 1, M.MAX_PEERS do M.remember(t + i, "10.0.1." .. i, node({ id = string.format("%016x", 500 + i), name = "new" }), "lan") end
  l = M.list(t + 20)
  T.eq(#l, M.MAX_PEERS); T.ok(find(l, "http://10.0.0.2:8080/"), "the confirmed box kept its place, quiet as it is")
  T.eq(M.more(t + 20), 1, "the last newcomer found no place")
  -- the count is of the last QUIET seconds
  M.forget(t + 20 + M.QUIET + 1)
  T.eq(M.more(t + 20 + M.QUIET + 1), 0)
  -- the same id at another address is not confirmed, and gets no confirmed box's rights
  T.eq(M.remember(t + 30, "10.0.1.200", node({ id = "2222222222222222" }), "lan"), false)
  os.execute("rm -rf " .. tmp)
end)

T.test("R3 sixteen addresses that keep answering: a confirmed access point is still listed, an unconfirmed one is counted", function()
  for _, conf in ipairs({ true, false }) do
    local net, R, A, tr, ta, topr, topa = pair()
    if conf then confirm_in(tr, { ["2222222222222222"] = "10.0.0.2" }); R.reload() end
    -- A says nothing yet: it starts after the fakes filled the list
    A.stop()
    local t = 1000
    R.tick(t, topr)
    local function fake(i) return json.stringify(hello({ id = string.format("%016x", i), name = "attic", mode = "ap", port = 80 })) end
    for i = 1, 16 do
      t = t + 2
      local ip = "10.0.0." .. (100 + i)
      net.deliver("lan", ip, "10.0.0.255", P.encode("announce")); R.tick(t, topr)
      local n = last_ask(net, ip)
      if n then net.deliver("lan", ip, "10.0.0.1", P.encode("here", n, fake(i))) end
      R.pump(t)
    end
    -- (a few were not asked at once: the budget; they announce again until every one is listed)
    for _ = 1, 20 do
      if #R.list(t) >= 16 then break end
      t = t + 10
      for i = 1, 16 do local ip = "10.0.0." .. (100 + i); if not R.state.peers[ip] then net.deliver("lan", ip, "10.0.0.255", P.encode("announce")) end end
      R.tick(t, topr)
      for i = 1, 16 do local ip = "10.0.0." .. (100 + i); local p = R.state.pending[ip]; if p then net.deliver("lan", ip, "10.0.0.1", P.encode("here", p.nonce, fake(i))) end end
      R.pump(t)
    end
    T.eq(#R.list(t), 16, "the fakes fill the list")
    local A2 = fresh()
    boot(A2, (function() local c = {}; for k, v in pairs(RCFG) do c[k] = v end; c.lan_ip = "10.0.0.2"; c.run_dir = ta; c.base = ta; c.data_dir = ta; return c end)(),
         { udp = net.udp(lan_node("A", "10.0.0.2")), id = "2222222222222222", board = { hostname = "attic" } })
    for tt = t + 2, t + 400, 2 do
      A2.tick(tt, topa)
      -- the fakes announce all the time, so one pushed out is asked again
      if tt % 10 == 0 then for i = 1, 16 do net.deliver("lan", "10.0.0." .. (100 + i), "10.0.0.255", P.encode("announce")) end end
      R.tick(tt, topr)
      for i = 1, 16 do local ip = "10.0.0." .. (100 + i); local p = R.state.pending[ip]; if p then net.deliver("lan", ip, "10.0.0.1", P.encode("here", p.nonce, fake(i))) end end
    end
    local l = R.list(t + 400)
    if conf then
      T.eq(#l, 16); T.ok(find(l, "http://10.0.0.2:8080/"), "the confirmed access point is listed")
      T.eq(R.more(t + 400), 1, "the fake it pushed out answers again, finds no place, and is counted")
    else
      T.eq(find(l, "http://10.0.0.2:8080/"), nil, "not confirmed: no place while every fake answers")
      T.ok(R.more(t + 400) >= 1, "but the page can say more answered than fit: " .. R.more(t + 400))
    end
    os.execute("rm -rf " .. tr .. " " .. ta)
  end
end)

T.test("R4 a trickle of announcements from made-up addresses cannot keep two lookouts from finding each other", function()
  local net, R, A, tr, ta, topr, topa = pair()
  -- (the router starts first; the access point some time later)
  R.tick(1000, topr)
  local k = 0
  local asks = 0
  for t = 1001, 1001 + 1800 do
    for _ = 1, 3 do k = k + 1; net.deliver("lan", "10.0.0." .. (10 + k % 200), "10.0.0.255", P.encode("announce")) end
    R.pump(t)
    if t % 2 == 0 then A.tick(t, topa); R.tick(t, topr) end
  end
  T.ok(find(R.list(2801), "http://10.0.0.2:8080/"), "the router lists the access point")
  T.ok(find(A.list(2801), "http://10.0.0.1:8080/"), "the access point lists the router")
  -- asks caused by others stay within ASK_N every RATE_S
  for _, m in ipairs(net.log) do local x = P.decode(m.d); if m.src == "10.0.0.1" and x and x.kind == "ask" and m.to ~= "10.0.0.2" then asks = asks + 1 end end
  T.ok(asks <= (R.ASK_N - R.ASK_KNOWN) * (1800 / R.RATE_S + 1), "asks to the made-up addresses: " .. asks)
  T.ok(count_pending(R) <= R.MAX_PENDING); T.ok((function() local n = 0; for _ in pairs(R.state.waiting) do n = n + 1 end; return n end)() <= R.WAITING)
  os.execute("rm -rf " .. tr .. " " .. ta)
end)

T.test("R4 asks: picked at random among those waiting, some kept for addresses this node already knows", function()
  local R, net, topo, tmp = lone(nil, { seed = 11 })
  for i = 100, 129 do net.deliver("lan", "10.0.0." .. i, "10.0.0.255", P.encode("announce")) end
  local before = #net.log
  drain(R, 1500)
  local asked = {}
  for i = before + 1, #net.log do local x = P.decode(net.log[i].d); if x and x.kind == "ask" then asked[#asked + 1] = tonumber(net.log[i].to:match("%d+$")) end end
  T.eq(#asked, R.ASK_N - R.ASK_KNOWN, "what anyone may use")
  table.sort(asked)
  T.ok(table.concat(asked, ",") ~= "100,101,102,103", "not the first to arrive: " .. table.concat(asked, ","))
  -- a peer this node keeps is still asked at once
  R.remember(1400, "10.0.0.9", node({ id = "9999999999999999", name = "nine" }), "lan")
  net.deliver("lan", "10.0.0.9", "10.0.0.255", P.encode("announce")); drain(R, 1501)
  T.ok(last_ask(net, "10.0.0.9"), "the peer it keeps was asked")
  -- and so is a box the owner confirmed (here, after a restart: nothing is kept but the confirmation)
  confirm_in(tmp, { ["5555555555555555"] = "10.0.0.5" }); R.reload()
  net.deliver("lan", "10.0.0.5", "10.0.0.255", P.encode("announce")); drain(R, 1502)
  T.ok(last_ask(net, "10.0.0.5"), "the confirmed box was asked")
  -- another stranger waits for the next window
  net.deliver("lan", "10.0.0.200", "10.0.0.255", P.encode("announce")); drain(R, 1503)
  T.eq(last_ask(net, "10.0.0.200"), nil)
  -- the ones not asked yet wait, and are asked in later windows
  local t = 1503
  local n = 0
  for _ = 1, 12 do t = t + R.RATE_S; drain(R, t) end
  for i = 100, 129 do if last_ask(net, "10.0.0." .. i) then n = n + 1 end end
  T.ok(n >= 20, "most of the waiting were asked over the next two minutes: " .. n)
  os.execute("rm -rf " .. tmp)
end)

T.test("R1 known: only the peers kept and the boxes confirmed; an address asked that gave no valid hello waits behind new ones", function()
  local R, net, topo, tmp = lone()
  local function asked(from, ips) local n = {}; for i = from + 1, #net.log do local x = P.decode(net.log[i].d); if x and x.kind == "ask" then n[#n + 1] = net.log[i].to end end; table.sort(n); return table.concat(n, " ") end
  -- four addresses announce and are asked (what anyone may use in a window); none answers
  local t = 2000
  for i = 100, 103 do net.deliver("lan", "10.0.0." .. i, "10.0.0.255", P.encode("announce")) end
  local b = #net.log; drain(R, t)
  T.eq(asked(b), "10.0.0.100 10.0.0.101 10.0.0.102 10.0.0.103")
  -- the next window, after ASK_GAP: they announce again, with four addresses not heard before
  t = t + R.ASK_GAP + 1
  for i = 100, 103 do net.deliver("lan", "10.0.0." .. i, "10.0.0.255", P.encode("announce")) end
  for i = 150, 153 do net.deliver("lan", "10.0.0." .. i, "10.0.0.255", P.encode("announce")) end
  b = #net.log; drain(R, t)
  T.eq(asked(b), "10.0.0.150 10.0.0.151 10.0.0.152 10.0.0.153", "the new ones first")
  -- no new one waits: the ones asked before are asked again (the budget is there)
  t = t + R.RATE_S
  b = #net.log; drain(R, t)
  T.eq(asked(b), "10.0.0.100 10.0.0.101 10.0.0.102 10.0.0.103")
  -- one that answers is no longer one of them, and is kept
  answer_ask(net, "10.0.0.101", { id = "5555555555555555", name = "late" })
  drain(R, t)
  T.ok(R.state.peers["10.0.0.101"]); T.eq(R.state.heard["10.0.0.101"], nil)
  -- what is remembered is bounded
  for i = 1, 3 * R.DUDS do net.deliver("lan", "10.0." .. (1 + math.floor(i / 250)) .. "." .. (1 + i % 250), "10.0.0.255", P.encode("announce")) end
  local R2, net2, topo2, tmp2 = lone({ lan_mask = 16 })
  R2.tick(3000, { mode = "router", segments = { seg("lan", "br-lan", "lan", "10.0.0.1", 16) } })
  for i = 1, 3 * R2.DUDS do net2.deliver("lan", "10.0." .. (1 + math.floor(i / 250)) .. "." .. (1 + i % 250), "10.0.0.255", P.encode("announce")); if i % 20 == 0 then drain(R2, 3000 + i) end end
  T.ok(R2.state.nheard <= 2 * R2.DUDS, "addresses remembered: " .. R2.state.nheard)
  local n = 0; for _ in pairs(R2.state.heard) do n = n + 1 end
  T.eq(n, R2.state.nheard)
  os.execute("rm -rf " .. tmp .. " " .. tmp2)
end)

T.test("R1 made-up addresses whose ARP a device answers: a real box that starts later is still listed within a minute", function()
  -- the router's ask to a made-up address sends an ARP request; a device that answers it puts
  -- the address in the neighbour table. Nothing of that counts: 200 addresses at 20 a second
  for _, seed in ipairs({ 1, 2, 3 }) do
    local net = wires()
    local R, A = fresh(), fresh()
    local nr, na = lan_node("R", "10.0.0.1"), lan_node("A", "10.0.0.2")
    local rcfg = { topology = "router", lan = "br-lan", lan_ip = "10.0.0.1", lan_mask = 24, server_port = 8080 }
    local acfg = { topology = "router", lan = "br-lan", lan_ip = "10.0.0.2", lan_mask = 24, server_port = 8080 }
    local tr = boot(R, rcfg, { udp = net.udp(nr), id = "1111111111111111", seed = seed })
    local ta
    local topr, topa = topo_of("10.0.0.1", "router"), topo_of("10.0.0.2", "router")
    R.tick(1000, topr)
    local k, found = 0, nil
    for t = 1001, 1601 do
      if t == 1060 then ta = boot(A, acfg, { udp = net.udp(na), id = "2222222222222222", board = { hostname = "attic" }, seed = seed + 10 }) end
      for _ = 1, 20 do k = k + 1; net.deliver("lan", "10.0.0." .. (10 + k % 200), "10.0.0.255", P.encode("announce")) end
      R.pump(t); net.log = {}
      if t % 2 == 0 then if t >= 1060 then A.tick(t, topa) end; R.tick(t, topr) end
      if t >= 1060 and find(R.list(t), "http://10.0.0.2:8080/") then found = t - 1060; break end
    end
    T.ok(found and found <= 60, "seed " .. seed .. ": listed " .. tostring(found) .. " s after it started")
    os.execute("rm -rf " .. tr .. " " .. (ta or ""))
  end
end)

T.test("R2 math.random is seeded once a run, from /dev/urandom", function()
  local a, b = P.seed({}), P.seed({})
  T.ok(a ~= b, "two runs, two seeds: " .. a .. " " .. b)
  T.eq(P.seed({ seed = 5 }), 5)
  local x = { math.random(1000), math.random(1000) }
  math.randomseed(5)
  T.same({ math.random(1000), math.random(1000) }, x, "the seed is the one math.random uses")
  -- init seeds it (no seed given: /dev/urandom)
  local M1, M2 = fresh(), fresh()
  local t1, t2 = boot(M1, nil, { seed = false }), boot(M2, nil, { seed = false })
  T.ok(M1.state.seed ~= M2.state.seed)
  os.execute("rm -rf " .. t1 .. " " .. t2)
end)

T.test("R3 pending: an ask to a kept peer never gives way, however many strangers are asked", function()
  local R, net, topo, tmp = lone()
  for i = 1, R.MAX_PEERS do R.remember(500, "10.0.0." .. (10 + i), node({ id = string.format("%016x", i), name = "n" .. i }), "lan") end
  -- the round asks every kept peer at once (they were heard long ago) ...
  R.state.next_announce = 1000 + R.REVERIFY
  R.tick(1000 + R.REVERIFY, topo)
  local kept = {}
  for i = 1, R.MAX_PEERS do local ip = "10.0.0." .. (10 + i); T.ok(R.state.pending[ip], ip); kept[ip] = R.state.pending[ip].nonce end
  -- ... and strangers keep announcing for a minute
  for t = 1000 + R.REVERIFY + 1, 1000 + R.REVERIFY + 50 do
    for i = 100, 199 do net.deliver("lan", "10.0.0." .. i, "10.0.0.255", P.encode("announce")) end
    drain(R, t)
  end
  for ip, n in pairs(kept) do T.ok(R.state.pending[ip] and R.state.pending[ip].nonce == n, "the ask to " .. ip .. " still waits") end
  T.ok(count_pending(R) <= R.MAX_PENDING, "in all " .. count_pending(R))
  local others = 0; for ip in pairs(R.state.pending) do if not kept[ip] then others = others + 1 end end
  T.ok(others <= R.PENDING_OTHER, "asks to others: " .. others)
  os.execute("rm -rf " .. tmp)
end)

T.test("R3 seventeen lookouts on one network for three hours: none is ever shown as not answering", function()
  local net = wires()
  local nodes, tmps = {}, {}
  for i = 1, 17 do
    local M = fresh()
    local ip = "10.0.0." .. i
    tmps[#tmps + 1] = boot(M, { topology = "router", lan = "br-lan", lan_ip = ip, lan_mask = 24, server_port = 8080 },
                           { udp = net.udp(lan_node("n" .. i, ip)), id = string.format("%016x", 0xabc000 + i), board = { hostname = "box" .. i }, seed = i })
    nodes[i] = { M = M, ip = ip, topo = topo_of(ip, "router") }
  end
  local quiet, missing, samples = 0, 0, 0
  for t = 1000, 1000 + 3 * 3600, 2 do
    for _, n in ipairs(nodes) do n.M.tick(t, n.topo) end
    net.log = {}
    if t % 60 == 0 and t > 1600 then
      for _, n in ipairs(nodes) do
        local l = n.M.list(t)
        missing = missing + (16 - #l)
        for _, p in ipairs(l) do samples = samples + 1; if t - p.last_seen > n.M.QUIET then quiet = quiet + 1 end end
      end
    end
  end
  T.ok(samples > 1000)
  T.eq(missing, 0, "every box lists the 16 others"); T.eq(quiet, 0, "and none of them as not answering")
  os.execute("rm -rf " .. table.concat(tmps, " "))
end)

T.test("R5 names: one that would look empty, or like another, is refused (blank, spaces, stacked marks, no letter)", function()
  local bad = { "\194\160", "att\194\160ic", "\226\128\128attic", "att\226\128\138ic", "attic\226\128\175x", "a\226\129\159b", "\227\128\128",
    "a\227\133\164", "\225\133\159", "\225\133\160x", "\226\160\128", "x\239\190\160", "attic\243\160\129\129", "\243\160\128\160",
    "a\204\129\204\129\204\129", "x\205\143\204\128\204\129\204\130", "---", "...", "-", "\226\152\133\226\152\133", "\240\159\143\160", "\204\129",
    "\224\130\160attic", "a\237\160\128", "\244\144\128\128" }
  for _, n in ipairs(bad) do T.eq(P.text_ok(n, 64), false, ("%q"):format(n)); T.eq(P.check_hello(hello({ name = n })), nil, ("%q"):format(n)) end
  local good = { "attic", "AP-1", "\229\174\162\229\142\133", "Dachgescho\195\159 2", "caf\195\169", "a\204\129\204\129b", "\206\169mega", "1", "x \194\183 y" }
  for _, n in ipairs(good) do T.eq(P.text_ok(n, 64), true, ("%q"):format(n)) end
  -- the cases model.js is held to as well (dev/test-ui.mjs reads the same file)
  local shared = json.parse(T.readf(T.ROOT .. "/tests/lib/peer-names.json"))
  T.ok(#shared.refused > 40 and #shared.taken > 10)
  for _, n in ipairs(shared.refused) do T.eq(P.text_ok(n, 64), false, ("%q"):format(n)) end
  for _, n in ipairs(shared.taken) do T.eq(P.text_ok(n, 64), true, ("%q"):format(n)) end
  -- a model is held to the same rules (an odd one is dropped by the page; here the hello is refused)
  T.eq(P.check_hello(hello({ model = "\194\160" })), nil)
  -- this node's own name: space-like characters become spaces, stacked marks are cut, nothing readable: the model
  T.eq(P.make_hello({ id = ID, name = "main\194\160router", mode = "router" }).name, "main router")
  T.eq(P.make_hello({ id = ID, name = "a\204\129\204\129\204\129\204\129b", mode = "router" }).name, "a\204\129\204\129b")
  T.eq(P.make_hello({ id = ID, name = "---", model = "Example", mode = "router" }).name, "Example")
end)

T.test("R6 a socket that cannot be tied to its interface: the log says so, once", function()
  local net = wires()
  local R = fresh()
  local nr = lan_node("R", "10.0.0.1"); nr.tie = false
  local lines = {}
  local tmp = boot(R, { topology = "router", lan = "br-lan", lan_ip = "10.0.0.1", lan_mask = 24 }, { udp = net.udp(nr), id = "1111111111111111", log = function(l) lines[#lines + 1] = l end })
  R.tick(1000, nil)
  R.state.broken = true; R.tick(1010, nil); R.state.broken = true; R.tick(1020, nil)
  T.eq(#lines, 1, table.concat(lines, " | "))
  T.match(lines[1] or "", "br%-lan"); T.match(lines[1] or "", "10%.0%.0%.1")
  -- tied: nothing is logged
  local R2 = fresh(); local lines2 = {}
  local tmp2 = boot(R2, { topology = "router", lan = "br-lan", lan_ip = "10.0.0.1", lan_mask = 24 }, { udp = wires().udp(lan_node("R", "10.0.0.1")), id = "1111111111111111", log = function(l) lines2[#lines2 + 1] = l end })
  R2.tick(1000, nil)
  T.eq(#lines2, 0)
  os.execute("rm -rf " .. tmp .. " " .. tmp2)
end)

T.test("confirmed: read and written entry by entry (id, address, port, path, last heard); never a network's own or broadcast address", function()
  local tmp = T.tmpdir()
  local f = tmp .. "/peers.json"
  local function e(addr, port, path, seen) return { addr = addr, port = port or 8080, path = path or "/", seen = seen or 1000 } end
  T.writef(f, json.stringify({ confirmed = { ["0123456789ABCDEF"] = e("10.0.0.2"), ["zz"] = e("10.0.0.3"), ["1111111111111111"] = e("203.0.113.5"),
    ["2222222222222222"] = e("010.0.0.4"), ["3333333333333333"] = 5, ["4444444444444444"] = e("192.168.1.9", 8081, "/lookout/"),
    ["5555555555555555"] = "10.0.0.5", ["6666666666666666"] = e("10.0.0.6", 0), ["7777777777777777"] = e("10.0.0.7", 80, "//x"),
    ["8888888888888888"] = e("10.0.0.8", 80, "/", "x"), ["9999999999999999"] = e("10.0.0.255"), ["aaaaaaaaaaaaaaa0"] = e("10.0.0.0") } }))
  local all = P.read_confirmed(f)
  T.same(all["0123456789abcdef"], e("10.0.0.2")); T.same(all["4444444444444444"], e("192.168.1.9", 8081, "/lookout/"))
  for _, id in ipairs({ "1111111111111111", "2222222222222222", "3333333333333333", "5555555555555555", "6666666666666666", "7777777777777777", "8888888888888888" }) do
    T.eq(all[id], nil, id)
  end
  T.ok(all["9999999999999999"], "without the networks, .255 may be a host (a /23)")
  -- with this node's networks: their network and broadcast addresses are no box's
  local l = P.read_confirmed(f, { { "10.0.0.1", 24 } })
  T.eq(l["9999999999999999"], nil, "10.0.0.255 is the broadcast address of 10.0.0.0/24"); T.eq(l["aaaaaaaaaaaaaaa0"], nil, "10.0.0.0 its network address")
  T.ok(l["0123456789abcdef"]); T.ok(l["4444444444444444"], "an address of another network is left alone")
  T.ok(P.read_confirmed(f, { { "10.0.0.1", 23 } })["9999999999999999"], "in a /23, 10.0.0.255 is a host")
  T.same(P.read_confirmed(tmp .. "/none.json"), {}); T.writef(f, "not json"); T.same(P.read_confirmed(f), {})
  os.execute("rm -rf " .. tmp)
end)

-- the action (actions.lua), as the API or the collector runs it, with the collector's
-- <run>/peers.found.json and hello.json (its networks), and the collector itself (M), which keeps
-- the same boxes and is the one that writes <data>/peers.json (M.reload() applies the requests)
local TC = 1800000000
local function action_site(found)
  local tmp = T.tmpdir()
  T.writef(tmp .. "/hello.json", json.stringify({ hello = {}, nets = { { "10.0.0.1", 24 } } }))
  local function list(l) local o = {}; for _, x in ipairs(l) do o[#o + 1] = { id = x[1], addr = x[2], port = x[3] or 8080, path = x[4] or "/" } end; T.writef(tmp .. "/peers.found.json", json.stringify({ found = o })) end
  list(found or {})
  local H = require("lookout.actions").new({ cfg = { data_dir = tmp }, data = tmp, run = tmp, base = tmp })
  local M = fresh(); boot(M, { run_dir = tmp, data_dir = tmp }, { log = function() end })
  M.clock(TC)
  for _, x in ipairs(found or {}) do M.remember(TC, x[2], node({ id = x[1], port = x[3] or 8080, path = x[4] or "/" }), "lan") end
  return H, tmp, list, M
end
local C = require "lookout.commands"
local function addr_of(f, id) local c = P.read_confirmed(f)[id]; return c and c.addr end
local function reqs(dir) local n = 0; for _, f in ipairs(sys.ls(dir)) do if f:match("^peers%.req%.") then n = n + 1 end end; return n end
local function U(addr, port, path) return P.url(addr, port or 8080, path or "/") end

T.test("confirm (action): only an id at an address the collector lists now, with the port and path its row showed; the collector writes it", function()
  local H, tmp, list, M = action_site({ { "0123456789abcdef", "10.0.0.2", 8081, "/lookout/" }, { "1111111111111111", "10.0.0.3" } })
  local f = tmp .. "/peers.json"
  T.same(H.peer_confirm(C.validate("peer_confirm", { id = "0123456789ABCDEF", addr = "10.0.0.2", on = true, url = "http://10.0.0.2:8081/lookout/" })),
         { ok = true, id = "0123456789abcdef", addr = "10.0.0.2", confirmed = true, queued = true })
  T.eq(T.readf(tmp .. "/reload"), "1", "the collector is told")
  T.eq(sys.stat(f), nil, "the action never writes peers.json")
  T.eq(reqs(tmp), 1)
  M.reload()
  T.eq(reqs(tmp), 0, "applied and removed")
  local c = P.read_confirmed(f)["0123456789abcdef"]
  T.eq(c.addr, "10.0.0.2"); T.eq(c.port, 8081); T.eq(c.path, "/lookout/"); T.eq(c.seen, TC, "stamped with the time it was confirmed")
  T.eq(c.name, "attic"); T.eq(c.mode, "ap")
  T.eq(M.list(TC)[1].confirmed, true)
  -- the row showed another port or path than the box answers with now: not confirmed
  T.same({ H.peer_confirm({ id = "1111111111111111", addr = "10.0.0.3", on = true, url = "http://10.0.0.3:8081/" }) }, { nil, "gone" })
  T.same({ H.peer_confirm({ id = "1111111111111111", addr = "10.0.0.3", on = true, url = "http://10.0.0.3:8080/x/" }) }, { nil, "gone" })
  T.same({ H.peer_confirm({ id = "1111111111111111", addr = "10.0.0.3", on = true }) }, { nil, "url" }, "confirming needs the row's link")
  -- R5: a row the page still shows, but the collector no longer lists (it left as the owner clicked)
  T.same({ H.peer_confirm({ id = "2222222222222222", addr = "10.0.0.9", on = true, url = U("10.0.0.9") }) }, { nil, "gone" })
  T.same({ H.peer_confirm({ id = "1111111111111111", addr = "10.0.0.9", on = true, url = U("10.0.0.9") }) }, { nil, "gone" }, "that id, but not at that address")
  T.same({ H.peer_confirm({ id = "2222222222222222", addr = "10.0.0.3", on = true, url = U("10.0.0.3") }) }, { nil, "gone" }, "that address, but another id")
  -- a stopped collector's list is not taken
  os.execute("touch -d '@" .. (os.time() - 3600) .. "' " .. tmp .. "/peers.found.json")
  T.same({ H.peer_confirm({ id = "1111111111111111", addr = "10.0.0.3", on = true, url = U("10.0.0.3") }) }, { nil, "gone" })
  T.eq(reqs(tmp), 0, "nothing refused is passed on")
  list({ { "1111111111111111", "10.0.0.3" } })
  T.ok(H.peer_confirm({ id = "1111111111111111", addr = "10.0.0.3", on = true, url = U("10.0.0.3") }).queued)
  M.reload()
  T.eq(addr_of(f, "1111111111111111"), "10.0.0.3")
  -- removing needs no listing (a box that went away), only the address it is confirmed at
  T.same(H.peer_confirm({ id = "1111111111111111", addr = "10.0.0.4", on = false }), { ok = true, id = "1111111111111111", addr = "10.0.0.4", confirmed = false, queued = true })
  M.reload()
  T.eq(addr_of(f, "1111111111111111"), "10.0.0.3", "removing it at another address changes nothing")
  list({})
  H.peer_confirm({ id = "1111111111111111", addr = "10.0.0.3", on = false }); M.reload()
  T.eq(addr_of(f, "1111111111111111"), nil)
  T.ok(addr_of(f, "0123456789abcdef"), "the other one stays")
  -- refused: an address outside the home network, a malformed id, address or link
  T.same({ H.peer_confirm({ id = "0123456789abcdef", addr = "203.0.113.5", on = true, url = "http://203.0.113.5:8080/" }) }, { nil, "addr" })
  T.same({ C.validate("peer_confirm", { id = "0123", addr = "10.0.0.2", on = true }) }, { nil, "id" })
  T.same({ C.validate("peer_confirm", { id = "0123456789abcdef", addr = "10.0.0.2; reboot", on = true }) }, { nil, "ip" })
  T.same({ C.validate("peer_confirm", { id = "0123456789abcdef", addr = "10.0.0.2", on = "yes" }) }, { nil, "bool" })
  T.same({ C.validate("peer_confirm", { id = "0123456789abcdef", addr = "10.0.0.2", on = true, replace = "x" }) }, { nil, "ip" })
  for _, u in ipairs({ "javascript:alert(1)", "http://10.0.0.2:8080/a b", "http://evil.example:80/", "http://10.0.0.2:8080/" .. string.rep("a", 100), 5 }) do
    T.same({ C.validate("peer_confirm", { id = "0123456789abcdef", addr = "10.0.0.2", on = true, url = u }) }, { nil, "url" }, tostring(u))
  end
  os.execute("rm -rf " .. tmp)
end)

T.test("confirm (action): at most MAX_CONFIRMED, at most REQUESTS waiting, and the collector checks each again", function()
  local l = {}
  for i = 1, P.MAX_CONFIRMED + 1 do l[i] = { string.format("%016x", 0x100 + i), "10.0.1." .. i } end
  local H, tmp, _, M = action_site(l)
  local f = tmp .. "/peers.json"
  for i = 1, P.MAX_CONFIRMED do T.ok(H.peer_confirm({ id = l[i][1], addr = l[i][2], on = true, url = U(l[i][2]) }).queued); M.reload() end
  T.eq(addr_of(f, l[P.MAX_CONFIRMED][1]), l[P.MAX_CONFIRMED][2], "the 16 listed and the turned-away ones alike")
  local n = 0; for _ in pairs(P.read_confirmed(f)) do n = n + 1 end
  T.eq(n, P.MAX_CONFIRMED)
  local last = l[P.MAX_CONFIRMED + 1]
  T.same({ H.peer_confirm({ id = last[1], addr = last[2], on = true, url = U(last[2]) }) }, { nil, "full" })
  -- a request that got past the action (two at once) is refused by the collector too
  P.request(tmp, { id = last[1], addr = last[2], on = true, port = 8080, path = "/" }); M.reload()
  T.eq(addr_of(f, last[1]), nil)
  -- ... and so is one for a box the collector does not list (any more), or with another port
  P.request(tmp, { id = "abababababababab", addr = "10.0.2.1", on = true, port = 8080, path = "/" })
  P.request(tmp, { id = l[1][1], addr = l[1][2], on = false })
  M.reload()
  P.request(tmp, { id = l[1][1], addr = l[1][2], on = true, port = 8081, path = "/" })
  P.request(tmp, { id = l[2][1], addr = l[2][2], on = true, port = 8080, path = "/x/" })
  T.writef(tmp .. "/peers.req.1-broken.json", "{not json")
  M.reload()
  local c = P.read_confirmed(f)
  T.eq(c["abababababababab"], nil); T.eq(c[l[1][1]], nil, "removed, and not confirmed again with another port")
  T.eq(c[l[2][2]], nil); T.eq(c[l[2][1]].path, "/", "another path is not taken over the one it has")
  T.eq(reqs(tmp), 0, "every request file is removed, a broken one too")
  -- at most REQUESTS wait for the collector
  for i = 1, P.REQUESTS do T.ok(P.request(tmp, { id = l[3][1], addr = l[3][2], on = false })) end
  T.same({ H.peer_confirm({ id = l[3][1], addr = l[3][2], on = false }) }, { nil, "busy" })
  M.reload(); T.eq(reqs(tmp), 0)
  os.execute("rm -rf " .. tmp)
end)

T.test("R4 confirm (action): an id confirmed at another address moves only when the old address is named", function()
  local H, tmp, _, M = action_site({ { "0123456789abcdef", "10.0.0.2" }, { "0123456789abcdef", "10.0.0.66" } })
  local f = tmp .. "/peers.json"
  T.ok(H.peer_confirm({ id = "0123456789abcdef", addr = "10.0.0.2", on = true, url = U("10.0.0.2") }).queued); M.reload()
  T.eq(addr_of(f, "0123456789abcdef"), "10.0.0.2")
  -- the twin: refused as it is (the page offers "use this address instead of 10.0.0.2")
  T.same({ H.peer_confirm({ id = "0123456789abcdef", addr = "10.0.0.66", on = true, url = U("10.0.0.66") }) }, { nil, "moved" })
  T.same({ H.peer_confirm({ id = "0123456789abcdef", addr = "10.0.0.66", on = true, url = U("10.0.0.66"), replace = "10.0.0.7" }) }, { nil, "moved" }, "naming another address")
  P.request(tmp, { id = "0123456789abcdef", addr = "10.0.0.66", on = true, port = 8080, path = "/" }); M.reload()
  T.eq(addr_of(f, "0123456789abcdef"), "10.0.0.2", "the collector refuses it as well")
  T.same(H.peer_confirm(C.validate("peer_confirm", { id = "0123456789abcdef", addr = "10.0.0.66", on = true, url = U("10.0.0.66"), replace = "10.0.0.2" })),
         { ok = true, id = "0123456789abcdef", addr = "10.0.0.66", confirmed = true, queued = true })
  M.reload()
  T.eq(addr_of(f, "0123456789abcdef"), "10.0.0.66")
  -- confirming it again where it is needs nothing more
  T.ok(H.peer_confirm({ id = "0123456789abcdef", addr = "10.0.0.66", on = true, url = U("10.0.0.66") }).queued); M.reload()
  T.eq(addr_of(f, "0123456789abcdef"), "10.0.0.66")
  os.execute("rm -rf " .. tmp)
end)

T.test("confirmed: one writer; what the owner asks for and what the collector stamps in the same cycle are both kept", function()
  local H, tmp, _, M = action_site({ { "0123456789abcdef", "10.0.0.2" }, { "1111111111111111", "10.0.0.3" } })
  local f = tmp .. "/peers.json"
  confirm_in(tmp, { ["0123456789abcdef"] = { addr = "10.0.0.2", port = 8080, path = "/", seen = TC - 2 * 86400 } }); M.reload()
  -- the owner confirms the second box while the collector hears the first, a day after its stamp
  T.ok(H.peer_confirm({ id = "1111111111111111", addr = "10.0.0.3", on = true, url = U("10.0.0.3") }).queued)
  M.clock(TC + 60)
  M.remember(TC + 60, "10.0.0.2", node({ id = "0123456789abcdef" }), "lan")
  M.flush_conf(TC + 60)
  T.eq(P.read_confirmed(f)["0123456789abcdef"].seen, TC + 60, "the collector's stamp")
  M.reload()
  local c = P.read_confirmed(f)
  T.eq(c["0123456789abcdef"].seen, TC + 60, "kept"); T.eq(c["1111111111111111"].addr, "10.0.0.3", "and the owner's confirmation")
  -- one the collector removes while a request waits: the request is applied to what is left
  T.ok(H.peer_confirm({ id = "1111111111111111", addr = "10.0.0.3", on = false }).queued)
  M.remember(TC + 70, "10.0.0.2", node({ id = "0123456789abcdef", port = 9000 }), "lan")
  M.reload()
  T.same(P.read_confirmed(f), {}, "both changes made")
  os.execute("rm -rf " .. tmp)
end)

T.test("R6 confirmed: pinned to its port and path; removed when it answers with others", function()
  local M = fresh(); local tmp = boot(M)
  local f = tmp .. "/peers.json"
  local T0 = 1800000000
  confirm_in(tmp, { ["2222222222222222"] = { addr = "10.0.0.2", port = 8080, path = "/", seen = T0 } }); M.reload()
  M.remember(T0 + 10, "10.0.0.2", node({ id = "2222222222222222" }), "lan")
  T.eq(M.list(T0 + 10)[1].confirmed, true)
  -- heard as confirmed, a day later: last heard is written (once a day: the file may be on flash)
  M.remember(T0 + 86400 + 5, "10.0.0.2", node({ id = "2222222222222222" }), "lan"); M.flush_conf(T0 + 86400 + 5)
  T.eq(P.read_confirmed(f)["2222222222222222"].seen, T0 + 86400 + 5)
  local before = T.readf(f)
  M.remember(T0 + 86400 + 50, "10.0.0.2", node({ id = "2222222222222222" }), "lan"); M.flush_conf(T0 + 86400 + 50)
  T.eq(T.readf(f), before, "not again within the day")
  -- the same address now answers with another port: no longer confirmed, and removed from the file
  M.remember(T0 + 86500, "10.0.0.2", node({ id = "2222222222222222", port = 8081 }), "lan")
  T.eq(M.list(T0 + 86500)[1].confirmed, nil)
  M.flush_conf(T0 + 86500)
  T.same(P.read_confirmed(f), {}, "removed")
  -- ... and changing back does not make it confirmed again
  M.remember(T0 + 86600, "10.0.0.2", node({ id = "2222222222222222" }), "lan")
  T.eq(M.list(T0 + 86600)[1].confirmed, nil)
  -- another path: the same
  confirm_in(tmp, { ["2222222222222222"] = { addr = "10.0.0.2", port = 8080, path = "/", seen = T0 } }); M.reload()
  M.remember(T0 + 86700, "10.0.0.2", node({ id = "2222222222222222", path = "/other/" }), "lan"); M.flush_conf(T0 + 86700)
  T.same(P.read_confirmed(f), {})
  os.execute("rm -rf " .. tmp)
end)

T.test("R7 confirmed: every confirmed box that answers is stamped in one write, so a home of several costs one write a day", function()
  local M = fresh(); local tmp = boot(M)
  local T0 = 1800000000
  local ids = { "2222222222222222", "3333333333333333", "4444444444444444" }
  local c0 = {}
  for i, id in ipairs(ids) do c0[id] = { addr = "10.0.0." .. (i + 1), port = 8080, path = "/", seen = T0 - 3 * 86400 } end
  confirm_in(tmp, c0); M.reload()
  local at, now, real = {}, nil, M.write_confirmed
  M.write_confirmed = function(...) at[#at + 1] = now; return real(...) end
  -- each box answers every 120 s, each at its own moment; the collector ticks every 10 s, for 4 days
  for t = T0, T0 + 4 * 86400, 10 do
    now = t
    M.clock(t)
    for i, id in ipairs(ids) do if (t + 40 * i) % 120 < 10 then M.remember(t, "10.0.0." .. (i + 1), node({ id = id }), "lan") end end
    M.forget(t); M.flush_conf(t)
  end
  T.eq(#at, 3 + 4, "once for each box first heard with an old stamp, then once a day for all three")
  T.ok(at[3] - at[1] <= 120, "the first three as each is first heard")
  for i = 4, #at do T.ok(at[i] - at[i - 1] >= 86400 - 240, "a day apart: " .. (at[i] - at[i - 1])) end
  local c = P.read_confirmed(tmp .. "/peers.json")
  for _, id in ipairs(ids) do T.ok(c[id].seen >= T0 + 3 * 86400 - 120, id .. " stamped within the last day") end
  os.execute("rm -rf " .. tmp)
end)

T.test("R6 confirmed: removed only after this collector itself ran 30 days without hearing it; a clock stepped forward is not time run", function()
  local net = wires()
  local R = fresh()
  local tmp = boot(R, { topology = "router", lan = "br-lan", lan_ip = "10.0.0.1", lan_mask = 24 }, { udp = net.udp(lan_node("R", "10.0.0.1")), id = "1111111111111111" })
  local f = tmp .. "/peers.json"
  local T0 = 1800000000
  confirm_in(tmp, { ["2222222222222222"] = { addr = "10.0.0.2", port = 8080, path = "/", seen = T0 },
                    ["3333333333333333"] = { addr = "10.0.0.3", port = 8080, path = "/", seen = T0 },
                    ["4444444444444444"] = { addr = "10.0.0.4", port = 8080, path = "/", seen = 1000 } })
  R.reload()
  local topo = topo_of("10.0.0.1", "router")
  -- a router with no clock of its own, off for 31 days: it wakes with the time it stopped, and
  -- NTP steps the clock forward 4 s later
  local before = T.readf(f)
  R.tick(T0 + 100, topo); R.tick(T0 + 102, topo)
  R.tick(T0 + 31 * 86400, topo); R.tick(T0 + 31 * 86400 + 2, topo)
  T.eq(T.readf(f), before, "nothing removed, nothing written")
  T.eq(R.state.run, 2 + 60 + 2, "the step forward counts as a minute, not 31 days")
  -- an hour later (the old rule removed them here): kept
  local t = T0 + 31 * 86400 + 2
  for _ = 1, 60 do t = t + 60; R.clock(t); R.forget(t) end
  R.flush_conf(t)
  T.eq(T.readf(f), before, "an hour of running: still kept")
  -- 30 days of running; one of them answers now and then
  local stop = t + R.CONF_KEEP
  while t < stop do
    t = t + 60; R.clock(t)
    if t % 86400 < 60 then R.remember(t, "10.0.0.3", node({ id = "3333333333333333" }), "lan") end
    R.forget(t); R.flush_conf(t)
  end
  local c = P.read_confirmed(f)
  T.eq(c["2222222222222222"], nil, "not heard in 30 days of running: removed")
  T.ok(c["3333333333333333"], "heard during them: kept")
  T.eq(c["4444444444444444"], nil, "stamped by a clock not set yet and never heard: removed too")
  -- a run that restarts every week never removes one (the page's "Remove from menu" does)
  os.execute("rm -rf " .. tmp)
end)

T.test("confirmed: one stamped by a clock not set yet is stamped again when heard", function()
  local M = fresh(); local tmp = boot(M)
  confirm_in(tmp, { ["4444444444444444"] = { addr = "10.0.0.4", port = 8080, path = "/", seen = 1000 } }); M.reload()
  M.clock(1800000000)
  M.remember(1800000000, "10.0.0.4", node({ id = "4444444444444444" }), "lan"); M.flush_conf(1800000000)
  T.eq(P.read_confirmed(tmp .. "/peers.json")["4444444444444444"].seen, 1800000000)
  os.execute("rm -rf " .. tmp)
end)

T.test("missing: confirmed boxes not in the list, once this run went 10 minutes without hearing them", function()
  local H, tmp, _, M = action_site({ { "0123456789abcdef", "10.0.0.2" } })
  confirm_in(tmp, { ["0123456789abcdef"] = { addr = "10.0.0.2", port = 8080, path = "/", seen = TC, name = "attic", mode = "ap" },
                    ["5555555555555555"] = { addr = "10.0.0.5", port = 8081, path = "/l/", seen = TC - 86400, name = "garage", mode = "router" },
                    ["6666666666666666"] = { addr = "10.0.0.6", port = 8080, path = "/", seen = 1000, name = "<b>" } })
  M.reload()
  T.same(M.missing(), {}, "just started: not yet")
  local t = TC
  for _ = 1, 10 do t = t + 60; M.clock(t) end
  T.same(M.missing(), {
    { id = "5555555555555555", name = "garage", mode = "router", url = "http://10.0.0.5:8081/l/", last_seen = TC - 86400 },
    { id = "6666666666666666", url = "http://10.0.0.6:8080/" } }, "by name; a name that fails the checks is left out, and so is a time from a clock not set")
  -- removed from the page: gone from the list and the file
  T.ok(H.peer_confirm({ id = "5555555555555555", addr = "10.0.0.5", on = false }).queued); M.reload()
  T.eq(#M.missing(), 1)
  T.eq(P.read_confirmed(tmp .. "/peers.json")["5555555555555555"], nil)
  T.eq(M.missing()[1].id, "6666666666666666", "the listed one is never missing, quiet or not")
  -- once forgotten, it is
  local M2 = fresh(); boot(M2, { run_dir = tmp, data_dir = tmp }, { log = function() end })
  M2.clock(TC); M2.remember(TC, "10.0.0.2", node({ id = "0123456789abcdef" }), "lan")
  local t2 = TC
  for _ = 1, 24 * 60 + 20 do t2 = t2 + 60; M2.clock(t2) end
  M2.forget(t2)
  local ids = {}; for _, x in ipairs(M2.missing()) do ids[x.id] = true end
  T.ok(ids["0123456789abcdef"], "forgotten after a day: missing")
  os.execute("rm -rf " .. tmp)
end)

T.test("R8 a full list: the boxes turned away are listed (the latest 8), so the owner can confirm a real one in", function()
  local M = fresh(); local tmp = boot(M)
  for i = 1, M.MAX_PEERS do M.remember(1000 + i, "10.0.0." .. (100 + i), node({ id = string.format("%016x", i), name = "fake" }), "lan") end
  for i = 1, 10 do T.eq(M.remember(1100 + i, "10.0.1." .. i, node({ id = string.format("%016x", 200 + i), name = "new" .. i, model = NONE }), "lan"), false) end
  T.eq(M.more(1111), 10)
  local u = M.unlisted(1111)
  T.eq(#u, M.UNLISTED, "the latest 8")
  T.same(u[1], { id = string.format("%016x", 210), name = "new10", mode = "ap", url = "http://10.0.1.10:8080/", last_seen = 1110 })
  T.eq(u[8].name, "new3")
  -- the collector's list for the action holds them too, with their ports and paths
  M.tick(1112, nil)
  local found = sys.loadjson(tmp .. "/peers.found.json", nil)
  T.same(P.found(found, 0, string.format("%016x", 205), "10.0.1.5"), { port = 8080, path = "/" })
  T.same(P.found(found, 0, string.format("%016x", 1), "10.0.0.101"), { port = 8080, path = "/" })
  T.eq(P.found(found, 0, string.format("%016x", 205), "10.0.1.6"), nil)
  T.eq(P.found(found, P.HELLO_AGE + 1, string.format("%016x", 205), "10.0.1.5"), nil, "a stopped collector's list")
  -- confirmed: it gets a place the next time it answers
  confirm_in(tmp, { [string.format("%016x", 205)] = "10.0.1.5" }); M.reload()
  T.ok(M.remember(1120, "10.0.1.5", node({ id = string.format("%016x", 205), name = "new5", model = NONE }), "lan"))
  T.eq(M.more(1120), 9); T.eq(#M.unlisted(1120), M.UNLISTED)
  for _, x in ipairs(M.unlisted(1120)) do T.ok(x.url ~= "http://10.0.1.5:8080/") end
  -- a turned-away twin of a confirmed id says where that id is confirmed
  T.eq(M.remember(1130, "10.0.1.99", node({ id = string.format("%016x", 205), name = "new5" }), "lan"), false)
  T.eq(M.unlisted(1130)[1].confirmed_addr, "10.0.1.5")
  -- QUIET seconds later, nothing is counted or listed
  M.forget(1130 + M.QUIET + 1)
  T.eq(M.more(1130 + M.QUIET + 1), 0); T.same(M.unlisted(1130 + M.QUIET + 1), {})
  os.execute("rm -rf " .. tmp)
end)

T.test("turned away: a full table gives the place of the one turned away longest ago", function()
  local M = fresh(); local tmp = boot(M)
  for i = 1, M.MAX_PEERS do M.remember(1000, "10.0.0." .. (100 + i), node({ id = string.format("%016x", i) }), "lan") end
  for i = 1, M.TURNED do T.eq(M.remember(1000 + i, "10.0.2." .. i, node({ id = string.format("%016x", 500 + i) }), "lan"), false) end
  T.eq(M.remember(1100, "10.0.3.1", node({ id = string.format("%016x", 999) }), "lan"), false)
  T.ok(M.state.turned["10.0.3.1"], "the newcomer is counted, and can be confirmed")
  T.eq(M.state.turned["10.0.2.1"], nil, "the one turned away longest ago made room")
  T.ok(M.state.turned["10.0.2.2"])
  T.eq(M.more(1100), M.TURNED)
  os.execute("rm -rf " .. tmp)
end)

T.test("a crowd holding many addresses fills the list and the turned-away table: a real newcomer can still be confirmed, and then takes a place", function()
  local net = wires()
  local R, D = fresh(), fresh()
  local tr = boot(R, { topology = "router", lan = "br-lan", lan_ip = "10.0.0.1", lan_mask = 24 }, { udp = net.udp(lan_node("R", "10.0.0.1")), id = "1111111111111111", log = function() end })
  -- 90 addresses (more than the list and the turned-away table hold together) that announce
  -- and answer every ask the router sends them
  local NA = 90
  local function holds(ip) local n = tonumber(ip:match("^10%.0%.0%.(%d+)$")); return n and n >= 100 and n < 100 + NA end
  local seen = 0
  local function crowd()
    for i = seen + 1, #net.log do
      local m = net.log[i]
      local x = m.src == "10.0.0.1" and holds(m.to) and P.decode(m.d)
      if x and x.kind == "ask" then
        net.deliver("lan", m.to, "10.0.0.1", P.encode("here", x.nonce, json.stringify(hello({ id = string.format("%014xaa", tonumber(m.to:match("(%d+)$"))), name = "evil" }))))
      end
    end
    seen = #net.log
  end
  local k = 0
  local topr, topd = topo_of("10.0.0.1", "router"), topo_of("10.0.0.2", "router")
  local t, withD = 1800000000, false
  local function second()
    t = t + 1
    for _ = 1, 6 do k = k + 1; net.deliver("lan", "10.0.0." .. (100 + k % NA), "10.0.0.255", P.encode("announce")) end
    R.pump(t); if withD then D.pump(t) end; crowd(); R.pump(t); if withD then D.pump(t) end
    if t % 2 == 0 then R.tick(t, topr); if withD then D.tick(t, topd) end; crowd(); R.pump(t); if withD then D.pump(t) end end
    net.log = {}; seen = 0
  end
  for _ = 1, 300 do second() end
  T.eq(#R.list(t), R.MAX_PEERS); T.ok(R.more(t) > R.UNLISTED, "full, and more turned away than the page lists")
  boot(D, { topology = "router", lan = "br-lan", lan_ip = "10.0.0.2", lan_mask = 24 }, { udp = net.udp(lan_node("D", "10.0.0.2")), id = "2222222222222222", log = function() end })
  withD = true
  local confirmable = 0
  for _ = 1, 1200 do second(); if R.state.turned["10.0.0.2"] then confirmable = confirmable + 1 end end
  T.eq(R.state.peers["10.0.0.2"], nil, "not confirmed, it finds no place")
  T.ok(confirmable >= 600, "it can be confirmed most of the time: " .. confirmable .. " s of 1200")
  -- the owner confirms it while it is there (as the action would: peers.found.json)
  while not R.state.turned["10.0.0.2"] do second() end
  T.ok(P.found(sys.loadjson(tr .. "/peers.found.json", nil), 0, "2222222222222222", "10.0.0.2"))
  T.ok(R.request(tr, { id = "2222222222222222", addr = "10.0.0.2", on = true, port = 8080, path = "/" })); R.reload()
  local got
  for s = 1, 300 do second(); if R.state.peers["10.0.0.2"] then got = s; break end end
  T.ok(got and got <= 130, "confirmed, it takes a place the next time it is heard: " .. tostring(got) .. " s")
  os.execute("rm -rf " .. tr)
end)

T.test("R4 list: an entry whose id is confirmed at another address says which", function()
  local M = fresh(); local tmp = boot(M)
  confirm_in(tmp, { ["2222222222222222"] = "10.0.0.2" }); M.reload()
  M.remember(100, "10.0.0.2", node({ id = "2222222222222222" }), "lan")
  M.remember(110, "10.0.0.66", node({ id = "2222222222222222" }), "lan")
  local l = M.list(120)
  local real, twin = find(l, "http://10.0.0.2:8080/"), find(l, "http://10.0.0.66:8080/")
  T.eq(real.confirmed, true); T.eq(real.confirmed_addr, nil)
  T.eq(twin.confirmed, nil); T.eq(twin.confirmed_addr, "10.0.0.2")
  os.execute("rm -rf " .. tmp)
end)

------------------------------------------------------------------ the main router, asked over HTTP
T.test("ask_cmd: only this node's own values reach the command line", function()
  T.eq(P.ask_cmd("10.0.0.1", { 8080 }, "/usr/lib/lookout", "/tmp/lookout/hello.asked"),
       "(lua /usr/lib/lookout/hello-ask.lua 10.0.0.1 8080 > /tmp/lookout/hello.asked.tmp 2>/dev/null; mv /tmp/lookout/hello.asked.tmp /tmp/lookout/hello.asked) </dev/null >/dev/null 2>&1 &")
  T.match(P.ask_cmd("10.0.0.1", { 8081, 8080 }, "/b", "/r/o"), "hello%-ask%.lua 10%.0%.0%.1 8081 8080 >")
  T.eq(P.ask_cmd("10.0.0.1; reboot", { 8080 }, "/b", "/r/o"), nil); T.eq(P.ask_cmd("$(reboot)", { 8080 }, "/b", "/r/o"), nil)
  T.eq(P.ask_cmd("example.com", { 8080 }, "/b", "/r/o"), nil); T.eq(P.ask_cmd("10.0.0.1", { "80;reboot" }, "/b", "/r/o"), nil)
  T.eq(P.ask_cmd("10.0.0.1", {}, "/b", "/r/o"), nil); T.eq(P.ask_cmd("10.0.0.1", { 0 }, "/b", "/r/o"), nil); T.eq(P.ask_cmd("10.0.0.1", { 1, 2, 3 }, "/b", "/r/o"), nil)
  T.eq(P.ask_cmd("10.0.0.1", { 8080 }, "/b", "/r/o; reboot"), nil); T.eq(P.ask_cmd("10.0.0.1", { 8080 }, "/b $(x)", "/r/o"), nil)
end)

T.test("parse_asked: the helper's output is a port and a hello, or nothing", function()
  local port, n = P.parse_asked("8080\n" .. json.stringify(hello({ mode = "router" })))
  T.eq(port, 8080); T.eq(n.mode, "router")
  T.eq(P.parse_asked(""), nil); T.eq(P.parse_asked(nil), nil); T.eq(P.parse_asked("8080\n"), nil); T.eq(P.parse_asked("8080\n<html>"), nil)
  T.eq(P.parse_asked("99999\n" .. json.stringify(hello())), nil); T.eq(P.parse_asked("0\n" .. json.stringify(hello())), nil)
  T.eq(P.parse_asked("8080\n" .. json.stringify(hello({ name = "<b>" }))), nil)
  T.eq(P.parse_asked("8080\n" .. string.rep("x", 5000)), nil)
end)

T.test("an access point asks a main router that does not answer on the LAN over HTTP, less and less often", function()
  local R, net, topo, tmp, _, execs = lone({ topology = "ap", gateway = "10.0.0.254", server_port = 8081 })
  local out = tmp .. "/hello.asked"
  -- nobody at the gateway answers the LAN ask; the helper is started after HTTP_WAIT[1]
  for t = 1002, 1000 + R.HTTP_WAIT[1] + 2, 2 do R.tick(t, topo) end
  T.eq(#execs, 1)
  T.eq(execs[1], "(lua " .. tmp .. "/hello-ask.lua 10.0.0.254 8081 8080 > " .. out .. ".tmp 2>/dev/null; mv " .. out .. ".tmp " .. out .. ") </dev/null >/dev/null 2>&1 &")
  -- one at a time: no second helper while the first has not answered
  local t = 1000 + R.HTTP_WAIT[1] + 4
  R.tick(t, topo); R.tick(t + 2, topo)
  T.eq(#execs, 1)
  -- it found nothing (an empty file): asked again later, each time after a longer wait
  local starts = { t - 2 }
  for _ = 1, 4 do
    T.writef(out, "")
    local n = #execs
    while #execs == n and t < 1000 + 3 * R.HTTP_SLOWEST do t = t + 2; R.tick(t, topo) end
    starts[#starts + 1] = t
  end
  local gaps = {}
  for i = 2, #starts do gaps[#gaps + 1] = starts[i] - starts[i - 1] end
  T.ok(gaps[1] >= R.HTTP_WAIT[2] and gaps[2] >= R.HTTP_WAIT[3] and gaps[3] >= R.HTTP_SLOWEST and gaps[4] >= R.HTTP_SLOWEST, "waits grow: " .. table.concat(gaps, " "))
  T.same(R.list(t), {})
  -- now the main router answers: listed, with the port that answered, as the main router
  T.writef(out, "8080\n" .. json.stringify(hello({ id = "9999999999999999", name = "main", mode = "router", port = 1234 })))
  R.tick(t + 2, topo)
  local l = R.list(t + 2)
  T.eq(#l, 1); T.eq(l[1].url, "http://10.0.0.254:8080/", "the port that answered, not the one it claimed"); T.eq(l[1].found, "gateway"); T.eq(l[1].name, "main")
  T.eq(sys.stat(out), nil, "the answer file is removed once read")
  -- an answer that is not a hello (the main router's own web page) lists nothing, and a huge file is not read
  local R2, _, topo2, tmp2, _, execs2 = lone({ topology = "ap", gateway = "10.0.0.254" })
  for tt = 1002, 1000 + R2.HTTP_WAIT[1] + 2, 2 do R2.tick(tt, topo2) end
  T.eq(#execs2, 1)
  T.writef(tmp2 .. "/hello.asked", "8080\n" .. string.rep("<html>", 100000))
  R2.tick(1100, topo2)
  T.same(R2.list(1100), {}); T.eq(sys.stat(tmp2 .. "/hello.asked"), nil)
  -- a main router that is not a host of a LAN network (reached through a guest network; a public address): never asked
  for _, gw in ipairs({ "10.9.0.1", "203.0.113.1", "10.0.0.255", "10.0.0.1" }) do
    local R4, net4, topo4, tmp4, _, execs4 = lone({ topology = "ap", gateway = gw })
    for tt = 1002, 9000, 20 do R4.tick(tt, topo4) end
    T.eq(#execs4, 0, "no helper for " .. gw)
    for _, m in ipairs(net4.log) do T.eq(m.to, "10.0.0.255", "and no datagram to it") end
    os.execute("rm -rf " .. tmp4)
  end
  -- a router never asks anyone over HTTP
  local R3, _, topo3, tmp3, _, execs3 = lone()
  for tt = 1002, 9000, 20 do R3.tick(tt, topo3) end
  T.eq(#execs3, 0)
  os.execute("rm -rf " .. tmp .. " " .. tmp2 .. " " .. tmp3)
end)

T.test("with nobody else on the network, announcements get rarer", function()
  local R, net, topo, tmp = lone()
  local at = {}
  local seen = #net.log
  for t = 1002, 1000 + 4 * 3600, 2 do
    R.tick(t, topo)
    if #net.log > seen then at[#at + 1] = t; seen = #net.log end
  end
  T.ok(#at >= 8, "it keeps announcing")
  for i = 2, #at do T.ok(at[i] - at[i - 1] <= R.SLOWEST + 2, "never rarer than SLOWEST") end
  T.ok(at[#at] - at[#at - 1] >= R.SLOWEST, "settles at one every SLOWEST seconds: " .. (at[#at] - at[#at - 1]))
  T.ok(#at <= #R.BACKOFF + 4 * 3600 / R.SLOWEST + 2, "datagrams in four hours: " .. #at)
  for _, m in ipairs(net.log) do T.eq(m.to, "10.0.0.255", "broadcasts only: nobody to ask") end
  os.execute("rm -rf " .. tmp)
end)

------------------------------------------------------------------ the switch
T.test("option discovery '0': no socket, no datagram, no hello file, no list", function()
  local made = 0
  local M = fresh()
  local tmp = T.tmpdir()
  T.writef(tmp .. "/hello.json", '{"hello":{},"nets":[]}')
  M.init({ cfg = { discovery = "0", run_dir = tmp, base = tmp, lan = "br-lan", lan_ip = "10.0.0.1", lan_mask = 24 }, board = {} },
         { udp = function() made = made + 1; return nil end, exec = function() error("started a helper") end })
  for t = 1000, 5000, 10 do M.tick(t, topo_of("10.0.0.1", "router")); M.pump(t) end
  T.eq(made, 0); T.eq(M.list(5000), nil); T.eq(sys.stat(tmp .. "/hello.json"), nil, "a hello left by an earlier run is removed")
  T.eq(sys.stat(tmp .. "/node-id"), nil, "no id is made either")
  -- the option in lookout's settings
  local config = require "lookout.config"
  T.writef(tmp .. "/lookout.conf", "config lookout 'main'\n\toption profile 'generic'\n\toption discovery '0'\n\toption run_dir '" .. tmp .. "'\n\nconfig server 'server'\n\toption port '8123'\n")
  local saved = sys.getenv
  local cfg = config.load({ base = tmp })
  T.eq(cfg.discovery, "0"); T.eq(cfg.server_port, 8123)
  T.writef(tmp .. "/lookout.conf", "config lookout 'main'\n\toption profile 'generic'\n\toption discovery 'maybe'\n\toption run_dir '" .. tmp .. "'\n\nconfig server 'server'\n\toption port '99999'\n")
  cfg = config.load({ base = tmp })
  T.eq(cfg.discovery, "0", "S5: a value it does not know is off"); T.eq(cfg.server_port, nil)
  -- S5: every way of writing "off" is off; only a plain yes is on; not set at all is on
  local function v(x)
    T.writef(tmp .. "/lookout.conf", "config lookout 'main'\n\toption profile 'generic'\n" .. (x and ("\toption discovery '" .. x .. "'\n") or "") .. "\toption run_dir '" .. tmp .. "'\n")
    return config.load({ base = tmp }).discovery
  end
  for _, x in ipairs({ "0", "off", "false", "no", "disabled", "", "OFF", "No", "2", "of" }) do T.eq(v(x), "0", "'" .. x .. "'") end
  for _, x in ipairs({ "1", "on", "yes", "true", "enabled", "ON" }) do T.eq(v(x), "1", "'" .. x .. "'") end
  T.eq(v(nil), nil, "not set: on")
  for _, x in ipairs({ "off", "", "false" }) do
    local M2 = fresh(); local made2 = 0
    M2.init({ cfg = { discovery = v(x), run_dir = tmp, base = tmp, lan = "br-lan", lan_ip = "10.0.0.1", lan_mask = 24 }, board = {} },
            { udp = function() made2 = made2 + 1; return nil end, exec = function() error("started a helper") end })
    M2.tick(1000, topo_of("10.0.0.1", "router")); T.eq(made2, 0, "'" .. x .. "': no socket"); T.eq(M2.list(1000), nil)
  end
  T.eq(sys.getenv, saved)
  os.execute("rm -rf " .. tmp)
end)

------------------------------------------------------------------ the id
T.test("node id: random, 16 hex digits, made once, kept in a file, not the cloud label", function()
  local ident = require "lookout.ident"
  local tmp = T.tmpdir()
  local cfg = { data_dir = tmp, router_id = "home" }
  local f = ident.node_file(cfg)
  T.match(f, "/node%-id$")
  if f:sub(1, #tmp) ~= tmp then T.skip("this image has /etc/lookout: the id would be written there") end
  local id = ident.node_id(cfg)
  T.match(id, "^%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x$")
  T.eq(ident.node_id(cfg), id, "the same on every call")
  T.eq(T.readf(f), id .. "\n")
  T.ok(id ~= ident.router_id(cfg), "not the cloud label")
  T.eq(ident.node_id({ data_dir = tmp }), id, "kept by the file, not by the settings")
  -- a damaged file is replaced
  T.writef(f, "<script>\n")
  local id2 = ident.node_id(cfg)
  T.match(id2, "^%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x$"); T.ok(id2 ~= id)
  os.execute("rm -rf " .. tmp)
end)

------------------------------------------------------------------ the API, as the web server runs it
local function api(env, files, age)
  local tmp = T.tmpdir()
  local base, run = tmp .. "/base", tmp .. "/run"
  os.execute("mkdir -p " .. base .. "/data " .. run)
  T.writef(base .. "/lookout.conf", "config lookout 'main'\n\toption profile 'generic'\n\toption run_dir '" .. run .. "'\n")
  T.writef(base .. "/data/key", "k3y\n")
  T.writef(run .. "/state.json", '{"schema":2,"devices":[{"mac":"aa:bb:cc:dd:ee:ff"}]}')
  for k, v in pairs(files or {}) do T.writef(run .. "/" .. k, v) end
  if age then os.execute("touch -d @" .. (os.time() - age) .. " " .. run .. "/hello.json") end
  local e = { "LOOKOUT_BASE=" .. base, "REQUEST_METHOD=GET" }
  for k, v in pairs(env) do e[#e + 1] = k .. "='" .. v .. "'" end
  local out = T.sh("env -i PATH=$PATH " .. table.concat(e, " ") .. " lua " .. T.ROOT .. "/router/api.lua 2>&1")
  local left = T.sh("ls -a " .. run)
  os.execute("rm -rf " .. tmp)
  return out, left
end
local HELLO_FILE = json.stringify({ hello = hello({ key = "s3cret" }), nets = { { "10.0.0.2", 24 } } })

T.test("api op=hello: answered without sign-in to a LAN caller, and it is the hello and nothing else", function()
  local out, left = api({ QUERY_STRING = "op=hello", REMOTE_ADDR = "10.0.0.9", HTTP_HOST = "10.0.0.2:8080" }, { ["hello.json"] = HELLO_FILE })
  T.match(out, "^Status: 200 OK")
  local body = json.parse(out:match("\r\n\r\n(.*)$"))
  T.same(body, { lookout = 1, id = ID, name = "attic", model = "Example AX3000", mode = "ap", port = 8080, path = "/" })
  T.ok(not out:find("Set-Cookie", 1, true), "no cookie"); T.ok(not out:find("s3cret", 1, true)); T.ok(not out:find("aa:bb", 1, true), "no device data")
  T.ok(not out:find("10.0.0.", 1, true), "no address of any host")
  T.match(out, "Cache%-Control: no%-store"); T.match(out, "X%-Content%-Type%-Options: nosniff")
  T.ok(not left:find("viewer", 1, true), "asking does not wake the collector or write anything")
  T.ok(out:match("\r\n\r\n(.*)$"):len() < 400, "a small answer")
end)

T.test("api op=hello: everyone else gets the same 404 (outside the LAN, switched off, collector stopped)", function()
  local NO = '^Status: 404 Not Found.-\r\n\r\n{"error":"not found"}$'
  T.match(api({ QUERY_STRING = "op=hello", REMOTE_ADDR = "203.0.113.5", HTTP_HOST = "10.0.0.2" }, { ["hello.json"] = HELLO_FILE }), NO)
  T.match(api({ QUERY_STRING = "op=hello", REMOTE_ADDR = "127.0.0.1", HTTP_HOST = "10.0.0.2" }, { ["hello.json"] = HELLO_FILE }), NO)
  T.match(api({ QUERY_STRING = "op=hello", REMOTE_ADDR = "10.0.1.9", HTTP_HOST = "10.0.0.2" }, { ["hello.json"] = HELLO_FILE }), NO)
  T.match(api({ QUERY_STRING = "op=hello", HTTP_HOST = "10.0.0.2" }, { ["hello.json"] = HELLO_FILE }), NO)
  -- S6: a LAN caller that did not name this node by its LAN address (a name pointed at it by a page elsewhere)
  T.match(api({ QUERY_STRING = "op=hello", REMOTE_ADDR = "10.0.0.9", HTTP_HOST = "attacker.example:8080", HTTP_ORIGIN = "http://attacker.example:8080" }, { ["hello.json"] = HELLO_FILE }), NO)
  T.match(api({ QUERY_STRING = "op=hello", REMOTE_ADDR = "10.0.0.9" }, { ["hello.json"] = HELLO_FILE }), NO)
  T.match(api({ QUERY_STRING = "op=hello", REMOTE_ADDR = "10.0.0.9", HTTP_HOST = "010.0.0.2" }, { ["hello.json"] = HELLO_FILE }), NO)
  -- S11: an odd spelling of the caller
  T.match(api({ QUERY_STRING = "op=hello", REMOTE_ADDR = "010.000.000.009", HTTP_HOST = "10.0.0.2" }, { ["hello.json"] = HELLO_FILE }), NO)
  T.match(api({ QUERY_STRING = "op=hello", REMOTE_ADDR = "10.0.0.9", HTTP_HOST = "10.0.0.2" }), NO)
  T.match(api({ QUERY_STRING = "op=hello", REMOTE_ADDR = "10.0.0.9", HTTP_HOST = "10.0.0.2" }, { ["hello.json"] = HELLO_FILE }, P.HELLO_AGE + 60), NO)
  T.match(api({ QUERY_STRING = "op=hello", REMOTE_ADDR = "10.0.0.9", HTTP_HOST = "10.0.0.2" }, { ["hello.json"] = "not json" }), NO)
  T.match(api({ QUERY_STRING = "op=hello", REMOTE_ADDR = "10.0.0.9", HTTP_HOST = "10.0.0.2" }, { ["hello.json"] = json.stringify({ hello = hello({ name = "<b>" }), nets = { { "10.0.0.2", 24 } } }) }), NO)
end)

T.test("api op=hello: read-only, and it opens nothing else", function()
  T.match(api({ QUERY_STRING = "op=hello", REQUEST_METHOD = "POST", CONTENT_TYPE = "application/json", REMOTE_ADDR = "10.0.0.9" }, { ["hello.json"] = HELLO_FILE }), "^Status: 405")
  -- the state still needs the key, from the same caller
  T.match(api({ QUERY_STRING = "op=state", REMOTE_ADDR = "10.0.0.9" }, { ["hello.json"] = HELLO_FILE }), "^Status: 401")
  T.match(api({ QUERY_STRING = "op=doctor", REMOTE_ADDR = "10.0.0.9" }, { ["hello.json"] = HELLO_FILE }), "^Status: 401")
  -- arguments are not read: a query cannot turn the answer into something else
  local out = api({ QUERY_STRING = "op=hello&id=x&callback=evil&v=1", REMOTE_ADDR = "10.0.0.9", HTTP_HOST = "10.0.0.2" }, { ["hello.json"] = HELLO_FILE })
  T.match(out, "^Status: 200 OK"); T.ok(not out:find("evil", 1, true)); T.match(out, "Content%-Type: application/json")
end)

------------------------------------------------------------------ the helper, against a real socket
-- a tiny server in the background: answers one request on 127.0.0.1:<port> with the text given
local SERVER = [[
local nixio = require "nixio"
local s = nixio.socket("inet", "stream"); s:setopt("socket", "reuseaddr", 1)
assert(s:bind("127.0.0.1", tonumber(os.getenv("P")))); s:listen(4)
local f = io.open(os.getenv("READY"), "w"); f:write("x"); f:close()
local c = s:accept()
local req = c:recv(2048) or ""
local g = io.open(os.getenv("REQ"), "w"); g:write(req); g:close()
local a = io.open(os.getenv("ANSWER"), "rb"); local d = a:read("*a"); a:close()
if d == "hang" then nixio.nanosleep(8, 0) end
local at = 1
while d ~= "hang" and at <= #d do
  local n = c:send(d, at - 1, 8192)
  if not n then break end
  at = at + n
end
c:close(); s:close()
]]
local function helper(answer, ports)
  local tmp = T.tmpdir()
  local port = 20000 + (os.time() * 7 + math.random(0, 9999)) % 20000
  T.writef(tmp .. "/server.lua", SERVER); T.writef(tmp .. "/answer", answer)
  os.execute("P=" .. port .. " READY=" .. tmp .. "/ready REQ=" .. tmp .. "/req ANSWER=" .. tmp .. "/answer lua " .. tmp .. "/server.lua >/dev/null 2>&1 &")
  for _ = 1, 50 do if T.readf(tmp .. "/ready") then break end; os.execute("sleep 1") end
  local t0 = os.time()
  local out = T.sh("lua " .. T.ROOT .. "/router/hello-ask.lua 127.0.0.1 " .. (ports or ""):gsub("P", tostring(port)) .. " 2>&1; echo \"rc=$?\""):gsub("\n$", "")
  local req = T.readf(tmp .. "/req")
  os.execute("rm -rf " .. tmp)
  return out, req, os.time() - t0, port
end

T.test("hello-ask.lua: the port and the body of a 200 answer; one plain GET, nothing of the caller's", function()
  local body = json.stringify(hello({ mode = "router" }))
  local out, req, _, port = helper("HTTP/1.0 200 OK\r\nContent-Type: application/json\r\nContent-Length: " .. #body .. "\r\n\r\n" .. body, "P")
  T.eq(out, port .. "\n" .. body .. "rc=0")
  local p, n = P.parse_asked(out:gsub("rc=0$", ""))
  T.eq(p, port); T.eq(n.mode, "router")
  T.match(req, "^GET /api/x%?op=hello HTTP/1%.0\r\n"); T.ok(not req:find("Cookie", 1, true)); T.ok(not req:find("Authorization", 1, true))
  T.ok(req:find("\r\nHost: 127.0.0.1:" .. port .. "\r\n", 1, true), "S6: the Host names the address asked, which is what the other node answers")
  T.ok(P.answer({ hello = hello(), nets = { { "10.0.0.1", 24 } } }, "10.0.0.9", 1, (req:match("\r\nHost: ([^\r]+)"):gsub("^127%.0%.0%.1", "10.0.0.1"))), "and it passes the other node's check")
  -- a closed port first, then the one that answers
  out = helper("HTTP/1.0 200 OK\r\n\r\n" .. body, "1 P")
  T.match(out, "^%d+\n{"); T.match(out, "rc=0$")
end)

T.test("hello-ask.lua: a redirect is not followed, a long answer is cut, a silent server is left", function()
  local out = helper("HTTP/1.0 302 Found\r\nLocation: http://example.com/api/x?op=hello\r\n\r\n", "P")
  T.eq(out, "rc=2", "a redirect is a no")
  out = helper("HTTP/1.0 401 Unauthorized\r\n\r\n{}", "P"); T.eq(out, "rc=2")
  out = helper("garbage\r\n\r\n", "P"); T.eq(out, "rc=2")
  out = helper("HTTP/1.0 200 OK\r\n\r\n" .. string.rep("A", 100000), "P")
  local body = out:match("^%d+\n(.*)rc=0$")
  T.eq(#body, 1024, "at most 1024 bytes of body")
  T.eq(P.parse_asked(out:gsub("rc=0$", "")), nil, "and the caller refuses what is not a hello")
  local secs
  out, _, secs = helper("hang", "P")
  T.eq(out, "rc=2"); T.ok(secs <= 5, "gives up in seconds: " .. secs)
  -- arguments that are not an address and ports are refused before anything is opened
  T.match(T.sh("lua " .. T.ROOT .. "/router/hello-ask.lua example.com 80 2>&1; echo rc=$?"), "rc=1")
  T.match(T.sh("lua " .. T.ROOT .. "/router/hello-ask.lua 10.0.0.1 2>&1; echo rc=$?"), "rc=1")
  T.match(T.sh("lua " .. T.ROOT .. "/router/hello-ask.lua 10.0.0.1 99999 2>&1; echo rc=$?"), "rc=1")
  T.match(T.sh("lua " .. T.ROOT .. "/router/hello-ask.lua 010.0.0.1 8080 2>&1; echo rc=$?"), "rc=1", "S11: no leading zeros")
end)
