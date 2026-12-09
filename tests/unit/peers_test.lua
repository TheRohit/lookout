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
local function boot(M, cfg, o)
  local tmp = T.tmpdir()
  cfg = cfg or {}
  cfg.run_dir, cfg.base = cfg.run_dir or tmp, cfg.base or tmp
  o = o or {}
  if o.on == nil then o.on = true end
  o.id = o.id or "aaaaaaaaaaaaaaaa"; o.version = o.version or "0.9.4"
  o.exec = o.exec or function() end
  o.udp = o.udp or function() return nil end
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
  -- the first one went quiet (the node got a new address): only the one that answers now is shown
  M.remember(210 + M.QUIET + 50, "10.0.0.66", node({ name = "attic" }), "lan")
  l = M.list(210 + M.QUIET + 60)
  T.eq(#l, 1); T.eq(l[1].url, "http://10.0.0.66:8080/"); T.eq(l[1].same_id, nil)
  -- both quiet: the last heard
  l = M.list(210 + 3 * M.QUIET)
  T.eq(#l, 1); T.eq(l[1].url, "http://10.0.0.66:8080/")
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
        if hit then s.q[#s.q + 1] = { d = d, ip = from_ip, port = 28561 } end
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
local function lone(cfg_over)
  local net = wires()
  local R = fresh()
  local nr = lan_node("R", "10.0.0.1")
  local cfg = { topology = "router", lan = "br-lan", lan_ip = "10.0.0.1", lan_mask = 24 }
  for k, v in pairs(cfg_over or {}) do cfg[k] = v end
  local execs = {}
  local tmp = boot(R, cfg, { udp = net.udp(nr), id = "1111111111111111", exec = function(c) execs[#execs + 1] = c end })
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
  for _ = 1, 3 do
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
  T.eq(answers, R.ANSWER_N, "answers capped on their own"); T.eq(asks, R.ASK_N, "asks capped on their own")
  -- in the next window the same askers (already asked back) use up the answers again; an
  -- announcement is still asked
  t = t + R.RATE_S
  for i = 2, 1 + R.ANSWER_N do net.deliver("lan", "10.0.0." .. i, "10.0.0.1", P.encode("ask", "00112233aabbccdd")) end
  drain(R, t)
  net.deliver("lan", "10.0.0.200", "10.0.0.255", P.encode("announce"))
  drain(R, t)
  T.ok(last_ask(net, "10.0.0.200"), "the announcer was asked")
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
