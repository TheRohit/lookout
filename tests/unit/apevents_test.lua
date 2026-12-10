-- The live join/leave feed, the pure parts (lib/lookout/apevents.lua): the stream parser (HTTP head,
-- uhttpd's chunking, lines, events, every cap), what is kept (probes dropped unread), the mapping to
-- join / leave with a reason, the per-second limit, the spool file and the replay rule. The fixture
-- is the real stream of an Archer C6 v2 (tests/fixtures/aps/README.md).
local T = ...
local EV = require "lookout.apevents"
local json = require("lookout.sys").json

local BODY = T.readf(T.fixture("aps/live-stream.txt"))
local HEAD11 = "HTTP/1.1 200 OK\r\nConnection: Keep-Alive\r\nTransfer-Encoding: chunked\r\nKeep-Alive: timeout=20\r\nContent-Type: text/event-stream\r\n\r\n"
local HEAD10 = "HTTP/1.0 200 OK\r\nConnection: close\r\nContent-Type: text/event-stream\r\n\r\n"
-- uhttpd on HTTP/1.1: one chunk per event
local function chunked(body)
  local out = {}
  for ev in body:gmatch("(.-\n\n)") do out[#out + 1] = string.format("%X\r\n%s\r\n", #ev, ev) end
  return table.concat(out)
end
local function run(text, size, o)
  local p, got = EV.parser(o), {}
  local i = 1
  while i <= #text do
    for _, e in ipairs(p:feed(text:sub(i, i + size - 1))) do got[#got + 1] = e end
    i = i + size
  end
  return got, p
end
local function types(l) local o = {}; for _, e in ipairs(l) do o[#o + 1] = e.type end; return o end
local KEPT = { "auth", "assoc", "sta-authorized", "disassoc", "disassoc", "inactive-deauth", "disassoc" }

T.test("apevents: the real stream, chunked as uhttpd sends it, split at every size: the same events, no probe", function()
  local whole = HEAD11 .. chunked(BODY)
  for _, size in ipairs({ 1, 2, 3, 5, 7, 13, 64, 500, 4096, #whole }) do
    local got, p = run(whole, size)
    T.same(types(got), KEPT, "split every " .. size)
    T.eq(p.state, "stream"); T.eq(p.status, 200); T.eq(p.chunked, true); T.eq(EV.answer(p), "stream")
    T.eq(p.events, 11, "every event counted, kept or not")
  end
  -- HTTP/1.0: not chunked, the same events
  local got = run(HEAD10 .. BODY, 17)
  T.same(types(got), KEPT)
  T.eq(got[3].data, '{"address":"02:00:5e:40:00:11","ifname":"phy1-ap0","auth-alg":"psk"}')
  -- \r\n line ends and a head ending in \n\n are read too
  got = run("HTTP/1.0 200 OK\nContent-Type: text/event-stream\n\n" .. BODY:gsub("\n", "\r\n"), 9)
  T.same(types(got), KEPT)
end)

T.test("apevents: a probe's data is never kept, not even while its event is read", function()
  local p = EV.parser()
  p:feed(HEAD10 .. "event: probe\ndata: " .. ('{"address":"02:00:5e:40:00:21","x":"' .. string.rep("a", 900) .. '"}'))
  T.eq(p.data, nil, "nothing gathered for it"); T.eq(p.drop, true)
  T.eq(p.line, "", "not even its unfinished line")
  local out = p:feed("\n\n")
  T.same(out, {}); T.eq(p.line, ""); T.eq(p.data, nil)
  -- an unknown type the same way; a kept one after it is whole
  out = p:feed("event: beacon-report\ndata: {\"address\":\"02:00:5e:40:00:21\"}\n\nevent: sta-authorized\ndata: {\"address\":\"02:00:5e:40:00:11\"}\n\n")
  T.same(types(out), { "sta-authorized" })
end)

T.test("apevents: lines and events past their caps are dropped, memory stays bounded", function()
  local p = EV.parser({ max_line = 256, max_event = 128 })
  T.same(p:feed(HEAD10), {})
  -- a data line longer than max_line, fed in pieces without a newline: never held whole
  p:feed("event: sta-authorized\ndata: ")
  for _ = 1, 1000 do p:feed(string.rep("x", 1000)); T.ok(#p.line <= 256) end
  local out = p:feed("\n\nevent: disassoc\ndata: {\"address\":\"02:00:5e:40:00:11\"}\n\n")
  T.same(types(out), { "disassoc" }, "the long one dropped with its event, the next one whole")
  T.eq(p.skipped, 1)
  -- several data lines adding up past max_event: dropped
  out = p:feed("event: sta-authorized\n" .. string.rep("data: " .. string.rep("y", 60) .. "\n", 3) .. "\n")
  T.same(out, {})
  -- a head that never ends
  local q = EV.parser({ max_head = 512 })
  for _ = 1, 10 do q:feed(string.rep("X-Long: yes\r\n", 10)) end
  T.eq(q.state, "bad"); T.eq(EV.answer(q), "invalid"); T.same(q:feed("event: x\n\n"), {}, "nothing after")
  T.ok(#q.head <= 512 + 130, "no more than one feed past the cap")
end)

T.test("apevents: garbage, broken chunks and other answers", function()
  local function state(text) local _, p = run(text, 7); return p.state, EV.answer(p) end
  T.eq(state("SSH-2.0-dropbear\r\n\r\n"), "bad")
  T.eq(state("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n\r\n<html>"), "bad", "not an event stream")
  T.eq(select(2, state(HEAD11 .. "zz\r\nevent: x\r\n")), "invalid", "a chunk size that is not hex")
  T.eq(select(2, state(HEAD11 .. string.rep("1", 80))), "invalid", "a chunk size line that never ends")
  T.eq(select(2, state(HEAD11 .. "5\r\nabcdeXY")), "invalid", "a chunk not closed by CRLF")
  T.eq(select(2, state(HEAD11 .. "FFFFFFFFFF\r\n")), "invalid", "a chunk too large to be real")
  -- random bytes inside a good stream: no event comes out of them, nothing raises
  math.randomseed(7)
  local junk = {}
  for i = 1, 20000 do junk[i] = string.char(math.random(0, 255)) end
  local got, p = run(HEAD10 .. table.concat(junk), 333)
  for _, e in ipairs(got) do T.ok(EV.KEEP[e.type], "only kept types") end
  T.ok(#p.line <= EV.MAX_LINE)
  -- the stream ending: uhttpd closes it when hostapd's object goes (Wi-Fi turned off)
  local _, p2 = run(HEAD11 .. chunked(BODY) .. "0\r\n\r\n", 50)
  T.eq(p2.state, "end")
end)

T.test("apevents: refusals as uhttpd sends them (HTTP 200 with JSON), and HTTP errors", function()
  local function ans(text) local _, p = run(text, 11); return (EV.answer(p)) end
  local J = "HTTP/1.1 200 OK\r\nConnection: Keep-Alive\r\nTransfer-Encoding: chunked\r\nKeep-Alive: timeout=20\r\nContent-Type: application/json\r\n\r\n"
  -- the real Archer without ":subscribe", and a session that is gone: the same answer
  T.eq(ans(J .. '2A\r\n{"code":-13,"message":"Permission denied"}\r\n0\r\n\r\n'), "denied")
  T.eq(ans(J .. '20\r\n{"code":4,"message":"Not found"}\r\n0\r\n\r\n'), "missing")
  T.eq(ans(J .. '2A\r\n{"code":-13,"message":"Permission'), nil, "not known before the body is whole")
  T.eq(ans("HTTP/1.0 200 OK\r\nContent-Type: application/json\r\n\r\n{\"code\":-13,\"message\":\"Permission denied\"}"), "denied")
  T.eq(ans("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n"), "denied")
  T.eq(ans("HTTP/1.1 401 Unauthorized\r\n\r\n"), "denied")
  T.eq(ans("HTTP/1.1 404 Not Found\r\n\r\n"), "unsupported")
  T.eq(ans("HTTP/1.1 307 Temporary Redirect\r\nLocation: https://x/\r\n\r\n"), "https_only")
  T.eq(ans(J .. string.format("%X\r\n%s\r\n", 2000, string.rep(" ", 2000))), "invalid", "a refusal body past its cap")
end)

T.test("apevents: join / leave with a reason, from the event types; probe and unknown types are nothing", function()
  local function m(t, d, ifn) return EV.map(t, d, ifn or "phy1-ap0") end
  local P = '{"address":"02:00:5E:40:00:11","ifname":"phy1-ap0"}'
  T.same(m("sta-authorized", '{"address":"02:00:5e:40:00:11","ifname":"phy1-ap0","auth-alg":"psk"}'), { k = "join", m = "02:00:5e:40:00:11", e = "sta-authorized" })
  T.eq(m("assoc", P).k, "try"); T.eq(m("auth", P).k, "try"); T.eq(m("reassoc", P).k, "try")
  T.same(m("deauth", P), { k = "leave", m = "02:00:5e:40:00:11", r = "left", e = "deauth" })
  T.eq(m("inactive-deauth", P).r, "out_of_range")
  T.eq(m("disassoc", P).k, "leave"); T.eq(m("disassoc", P).r, nil, "hostapd sends it for any station it frees: no reason")
  T.eq(m("sta-deauth", P).r, "left"); T.eq(m("sta-disassoc", P).k, "leave")
  T.eq(m("probe", P), nil); T.eq(m("beacon-report", P), nil); T.eq(m("message", P), nil)
  T.eq(m("sta-authorized", '{"address":"nope"}'), nil, "no MAC: nothing")
  T.eq(m("sta-authorized", P, "phy0-ap0"), nil, "an event naming another interface")
  T.ok(m("sta-authorized", '{"address":"02:00:5e:40:00:11"}'), "no ifname in it: the stream's")
  T.eq(m("sta-authorized", '{"address":"02:00:5e:40:00:11","x":[[[[[[[[[[]]]]]]]]]]}'), nil, "a body full of tables is not parsed")
  T.eq(m("sta-authorized", "not json"), nil); T.eq(m("sta-authorized", string.rep(" ", 3000) .. "{}"), nil)
  -- every kept type of the fixture maps; the probes would not
  for _, e in ipairs(run(HEAD10 .. BODY, 4096)) do T.ok(m(e.type, e.data), e.type) end
end)

T.test("apevents: at most n events in any second; the rest are counted", function()
  local l = EV.limiter(10, 1)
  local n = 0
  for i = 1, 100 do if l:take(5 + i / 1000) then n = n + 1 end end
  T.eq(n, 10); T.eq(l.dropped, 90)
  T.eq(l:take(6.2), true, "a second later: room again")
end)

T.test("apevents: the spool, read back field by field", function()
  local doc = { v = 1, id = "0a0b0c0d", boot = 123456, pid = 99, up = 500.5, t = 1796480000, state = "on", ifaces = { ["phy1-ap0"] = "on", ["bad if"] = "on", ["phy0-ap0"] = "nope" },
                seq = 3, dropped = 2, events = { { s = 2, u = 499, t = 1796479999, k = "leave", m = "02:00:5e:40:00:11", i = "phy1-ap0", r = "left", e = "deauth" },
                  { s = 1, u = 498, k = "join", m = "02:00:5e:40:00:11", i = "phy1-ap0" }, { s = 3, u = 500, k = "probe", m = "02:00:5e:40:00:21", i = "phy1-ap0" },
                  { s = 4, u = 500, k = "join", m = "02:00:5E:40:00:11", i = "phy1-ap0" }, { s = 5, u = 500, k = "leave", m = "02:00:5e:40:00:11", i = "phy1-ap0", r = "kicked?" } } }
  local d = EV.decode(EV.encode(doc), "0a0b0c0d")
  T.same(d.ifaces, { ["phy1-ap0"] = "on" })
  T.same({ d.events[1].s, d.events[2].s, d.events[3].s }, { 1, 2, 5 }, "in order; a probe or an unnormalised MAC dropped")
  T.eq(d.events[3].r, nil, "an unknown reason dropped")
  T.eq(EV.decode(EV.encode(doc), "other"), nil, "another access point's file")
  T.eq(EV.decode("{"), nil); T.eq(EV.decode(string.rep(" ", EV.MAX_SPOOL + 1)), nil)
  T.eq(EV.decode(json.stringify({ v = 1, id = "x", up = 1 })), nil, "no boot")
  T.eq(EV.decode(json.stringify({ v = 1, id = "x", boot = 1, up = 1, state = "weird" })).state, "off")
end)

T.test("apevents: an event is taken once, only after the reader started and while it is recent", function()
  local o = { boot = 7, now = 1000, since = 900, max_age = 120 }
  T.eq(EV.accept(nil, { s = 1, u = 950 }, o), true)
  T.eq(EV.accept(nil, { s = 1, u = 850 }, o), false, "older than the reader: a file found at start is not news")
  T.eq(EV.accept(nil, { s = 1, u = 870 }, { boot = 7, now = 1000, max_age = 120 }), false, "too old")
  T.eq(EV.accept({ boot = 7, seq = 5, u = 990 }, { s = 5, u = 990 }, o), false, "taken already")
  T.eq(EV.accept({ boot = 7, seq = 5, u = 990 }, { s = 6, u = 991 }, o), true)
  -- the listener started again (its sequence starts again): by the router's clock
  T.eq(EV.accept({ boot = 6, seq = 50, u = 990 }, { s = 1, u = 985 }, o), false)
  T.eq(EV.accept({ boot = 6, seq = 50, u = 990 }, { s = 1, u = 995 }, o), true)
end)

T.test("apevents: the subscribe request carries the session in a header, nothing else", function()
  local r = EV.request("192.168.1.250", 80, "hostapd.phy1-ap0", string.rep("a", 32))
  T.match(r, "^GET /ubus/subscribe/hostapd%.phy1%-ap0 HTTP/1%.1\r\n")
  T.ok(r:find("\r\nAuthorization: Bearer " .. string.rep("a", 32) .. "\r\n", 1, true))
  T.eq(r:sub(-4), "\r\n\r\n")
end)
