-- Roaming (Round D): lib/lookout/roaming.lua on its own. The moves kept (24 h, caps, order), the
-- Logs lines (a run of moves is one line, the hourly limit), the signal per node in 5-min buckets,
-- the Wi-Fi page's counts, and the round trip through hist.json. apfeed_test.lua covers who
-- moved (owners, the rejoin window, devices with no address); aps_test.lua the owner rules
-- (JITTER, a stopped access point's devices held for GRACE).
local T = ...
local sys = require "lookout.sys"
local json = sys.json

local function fresh() package.loaded["lookout.roaming"] = nil; return require "lookout.roaming" end
local PHONE, TAB = "02:00:5e:00:00:77", "02:00:5e:00:00:78"
local A, B, C = "0a0b0c0d", "0e0f1011", "self"
local NAMES = { [A] = "Den", [B] = "Upstairs", self = "this router" }
-- a fresh module with its own hist.json table and a list of logged lines
local function rig(P)
  local M = fresh()
  local R = { P = P or {}, ev = {}, M = M }
  M.init(R.P, { event = function(who, kind, text) R.ev[#R.ev + 1] = { who, kind, text } end, name = function(id) return NAMES[id] or id end })
  return R
end
-- a time today at h:m on the router's clock (the module counts "today" from local midnight)
local DAY0 = (function() local d = os.date("*t"); return os.time({ year = d.year, month = d.month, day = d.day, hour = 0, min = 0, sec = 0, isdst = d.isdst }) end)()
local function at(h, m, s) return DAY0 + h * 3600 + (m or 0) * 60 + (s or 0) end

T.test("roaming: a move is kept with band and signal after and before; one device's moves stay in order", function()
  local R = rig()
  local M = R.M
  T.eq(R.P.roam, nil, "nothing kept, nothing in hist.json")
  M.move(PHONE, at(9), A, B, { band = "5", sig_to = -61, sig_from = -74 }, at(9, 0, 5))
  M.move(PHONE, at(8, 59), B, A, { band = "5" }, at(9, 0, 6))   -- (an earlier time than the last one: kept after it)
  T.same(M.moves(PHONE), { { at(9), A, B, "5", -61, -74 }, { at(9), B, A, "5" } })
  T.eq(R.P.roam.dev[PHONE].n, 2)
  M.move(PHONE, at(9, 1), A, A, {}, at(9, 1)); M.move(PHONE, at(9, 1), nil, A, {}, at(9, 1))
  T.eq(#M.moves(PHONE), 2, "no move to where it is, or from nowhere")
  M.move(TAB, at(9, 10), A, B, {}, at(9, 5))
  T.eq(M.moves(TAB)[1][1], at(9, 5), "never later than now")
  T.eq(M.moves("02:00:5e:00:00:79"), nil)
end)

T.test("roaming: at most 50 moves a device and 512 devices; moves older than 24 h go, and then the device", function()
  local R = rig()
  local M = R.M
  for i = 1, 60 do M.move(PHONE, at(1) + i, i % 2 == 1 and A or B, i % 2 == 1 and B or A, {}, at(1) + i) end
  T.eq(#M.moves(PHONE), M.MAX_MOVES); T.eq(M.moves(PHONE)[1][1], at(1) + 11, "the oldest go first")
  T.eq(R.P.roam.dev[PHONE].n, 60, "today's count is every move, not only the ones kept")
  for i = 1, M.MAX_DEVICES + 5 do M.move(string.format("02:00:5e:01:%02x:%02x", math.floor(i / 256), i % 256), at(2), A, B, {}, at(2)) end
  local n = 0
  for _ in pairs(R.P.roam.dev) do n = n + 1 end
  T.eq(n, M.MAX_DEVICES)
  M.tick(at(1) + 60 + M.KEEP_S + 1)
  T.eq(M.moves(PHONE), nil, "24 h later: gone")
  M.tick(at(2) + M.KEEP_S + 1)
  T.eq(R.P.roam, nil, "and with no device left, nothing in hist.json")
end)

T.test("roaming: one move is one line once it settles, with band and signal", function()
  local R = rig()
  local M = R.M
  M.move(PHONE, at(9), A, B, { band = "5", sig_to = -61 }, at(9))
  M.tick(at(9, 0, 30))
  T.same(R.ev, {}, "not before a minute without another move")
  M.tick(at(9, 1))
  T.same(R.ev, { { PHONE, "roam", "Moved from Den to Upstairs · 5 GHz, -61 dBm." } })
  M.move(TAB, at(9, 2), B, C, {}, at(9, 2)); M.tick(at(9, 4))
  T.eq(R.ev[2][3], "Moved from Upstairs to this router.", "no band or signal known: none said")
end)

T.test("roaming: a device that switches back and forth within a minute is one line (no ping-pong spam)", function()
  local R = rig()
  local M = R.M
  local t = at(10)
  for i = 0, 5 do M.move(PHONE, t + i * 20, i % 2 == 0 and A or B, i % 2 == 0 and B or A, { band = "5", sig_to = -66 }, t + i * 20 + 2); M.tick(t + i * 20 + 3) end
  T.same(R.ev, {})
  M.tick(t + 100 + 2 + 60)
  T.same(R.ev, { { PHONE, "roam", "Switched between Den and Upstairs 6 times in 2 min, then stayed on Den." } })
  T.eq(#M.moves(PHONE), 6, "every move is still kept")
  -- a run that ends somewhere else says where
  R.ev = {}
  t = at(11)
  M.move(PHONE, t, A, B, {}, t); M.move(PHONE, t + 30, B, C, { band = "2.4", sig_to = -58 }, t + 30); M.tick(t + 95)
  T.same(R.ev, { { PHONE, "roam", "Moved from Den to this router after switching 2 times in 30 s · 2.4 GHz, -58 dBm." } })
  -- three nodes, back where it began
  R.ev = {}
  t = at(12)
  M.move(PHONE, t, A, B, {}, t); M.move(PHONE, t + 10, B, C, {}, t + 10); M.move(PHONE, t + 20, C, A, {}, t + 20); M.tick(t + 90)
  T.same(R.ev, { { PHONE, "roam", "Switched between Den, Upstairs and this router 3 times in 20 s, then stayed on Den." } })
  -- one that never stops is logged at least every RUN_MAX_S
  R.ev = {}
  t = at(13)
  for i = 0, 40 do M.move(PHONE, t + i * 30, i % 2 == 0 and A or B, i % 2 == 0 and B or A, {}, t + i * 30); M.tick(t + i * 30) end
  T.ok(#R.ev >= 2, "a run is cut after RUN_MAX_S: " .. #R.ev)
end)

T.test("roaming: at most 6 lines a device an hour, then one closing line, then a count when the hour is over", function()
  local R = rig()
  local M = R.M
  local t = at(14)
  for i = 0, 11 do M.move(PHONE, t + i * 120, i % 2 == 0 and A or B, i % 2 == 0 and B or A, {}, t + i * 120); M.tick(t + i * 120 + 61) end
  T.eq(#R.ev, M.EVENTS_HOUR + 1)
  T.eq(R.ev[7][3], "Keeps moving between access points: its moves are not logged for the rest of this hour.")
  M.tick(t + 3600)
  T.eq(#R.ev, 7, "the hour runs from its first line")
  M.tick(t + 61 + 3600)
  T.eq(#R.ev, 8)
  T.eq(R.ev[8][3], "Moved 6 more times in the last hour; on Den now.", "the 7th to the 12th, and where it is")
  T.eq(#M.moves(PHONE), 12)
  -- another device has its own limit
  M.move(TAB, t + 3700, A, B, {}, t + 3700); M.tick(t + 3800)
  T.eq(R.ev[9][1], TAB)
end)

T.test("roaming: the signal on each node in 5-min buckets; buckets with no reading are 0, every node's list as long", function()
  local R = rig()
  local M = R.M
  local t = at(15)   -- (on a bucket's start)
  -- before any move: a short series, in memory only
  M.tick(t); M.sample(PHONE, A, -60, t + 10); M.sample(PHONE, A, -64, t + 200)
  M.sample(PHONE, A, 5, t + 201); M.sample(PHONE, A, "x", t + 202); M.sample(PHONE, nil, -50, t + 203)   -- (not readings)
  M.tick(t + 300)
  T.eq(M.series(PHONE), nil, "never moved: no series in the document")
  T.same(M.state.pre[PHONE], { t = t, len = 1, n = { [A] = { -62 } } }, "the bucket's average")
  -- it moves: the short series becomes its 24-h one, so where it came from shows
  M.sample(PHONE, A, -70, t + 310)
  M.move(PHONE, t + 320, A, B, { band = "5" }, t + 320)
  M.sample(PHONE, B, -55, t + 330)
  M.tick(t + 600)
  T.same(M.series(PHONE), { step = 300, t = t + 300, len = 2, nodes = { { id = A, v = { -62, -70 } }, { id = B, v = { 1, -55 } } } }, "run-length coded: 1 = one bucket with no reading")
  T.eq(M.state.pre[PHONE], nil)
  -- 20 min with no reading, then on B again: the gap is buckets with no reading; A stays while it has a reading
  M.sample(PHONE, B, -57, t + 1810); M.tick(t + 2100)
  T.same(M.series(PHONE).nodes[2].v, { 1, -55, 4, -57 })
  T.same(M.series(PHONE).nodes[1].v, { -62, -70, 5 })
  T.eq(M.series(PHONE).len, 7)
  T.eq(M.series(PHONE).t, t + 1800)
  -- this router first in the list
  M.move(PHONE, t + 2110, B, C, {}, t + 2110); M.sample(PHONE, C, -40, t + 2120); M.tick(t + 2400)
  T.eq(M.series(PHONE).nodes[1].id, "self")
end)

T.test("roaming: a series holds 24 h (2 h before a first move); a node with no reading left goes; at most 64 devices have one", function()
  local R = rig()
  local M = R.M
  local t = at(0)
  for i = 0, 40 do M.sample(TAB, A, -60, t + i * 300 + 1); M.tick(t + (i + 1) * 300) end
  T.eq(M.state.pre[TAB].len, M.PRE_N)
  M.move(PHONE, t, A, B, {}, t)
  for i = 0, 300 do
    if i == 150 then M.move(PHONE, t + i * 300, B, A, {}, t + i * 300); M.move(PHONE, t + i * 300, A, B, {}, t + i * 300) end   -- (still one that moves)
    M.sample(PHONE, i < 10 and A or B, -60, t + i * 300 + 1); M.tick(t + (i + 1) * 300)
  end
  local s = M.series(PHONE)
  T.eq(#s.nodes, 1, "A's readings are older than 24 h: its list goes"); T.eq(#s.nodes[1].v, M.SIG_N)
  -- 64 latest movers keep theirs
  for i = 1, M.SIG_DEVICES + 3 do
    local m = string.format("02:00:5e:02:00:%02x", i)
    M.move(m, t + 90000 + i, A, B, {}, t + 90000 + i); M.sample(m, B, -50, t + 90000 + i)
  end
  M.tick(t + 90600)
  local with = 0
  for _, d in pairs(R.P.roam.dev) do if d.s then with = with + 1 end end
  T.eq(with, M.SIG_DEVICES)
  T.eq(M.series(PHONE), nil, "the one whose last move is oldest gave its series up")
  T.ok(M.series(string.format("02:00:5e:02:00:%02x", M.SIG_DEVICES + 3)))
end)

T.test("roaming: today's counts per node and the devices that move most, with a similar-signal hint", function()
  local R = rig()
  local M = R.M
  for i = 1, 8 do M.move(PHONE, at(8, i), i % 2 == 1 and A or B, i % 2 == 1 and B or A, { sig_to = -66, sig_from = -63 }, at(8, i)) end
  for i = 1, 3 do M.move(TAB, at(9, i), i % 2 == 1 and A or C, i % 2 == 1 and C or A, { sig_to = -50, sig_from = -75 }, at(9, i)) end
  M.move("02:00:5e:00:00:79", at(9, 30), B, C, {}, at(9, 30))
  local s = M.summary(at(10), { self = true, [A] = true, [B] = true, ["0c0c0c0c"] = true })
  T.eq(s.since, DAY0); T.eq(s.moves, 12)
  T.same(s.nodes, { { id = "self", moves_in = 3, moves_out = 1 }, { id = A, moves_in = 5, moves_out = 6 }, { id = "0c0c0c0c", moves_in = 0, moves_out = 0 },
                    { id = B, moves_in = 4, moves_out = 5 } })
  T.same(s.top, { { mac = PHONE, moves = 8, between = { A, B }, similar = true }, { mac = TAB, moves = 3, between = { A, C } } },
         "3 moves or more; PHONE's signal was within 6 dB on both sides")
  -- the next day: counts start again, the moves stay for 24 h
  s = M.summary(at(24, 30), {})
  T.eq(s.moves, 0); T.same(s.top, {}); T.same(s.nodes, {})
  T.eq(#M.moves(PHONE), 8)
end)

T.test("roaming: kept in hist.json and read back after a restart; a damaged entry is dropped", function()
  local R = rig()
  local M = R.M
  local t = at(16)
  M.tick(t); M.sample(PHONE, A, -60, t + 1)
  M.move(PHONE, t + 10, A, B, { band = "5", sig_to = -58 }, t + 10)
  M.sample(PHONE, B, -58, t + 20); M.tick(t + 300); M.tick(t + 301)
  local text = json.stringify(R.P)
  local P2 = json.parse(text)
  P2.roam.dev["02:00:5e:00:00:99"] = { m = { { "x", 1 } } }
  P2.roam.dev["not a mac"] = { m = { { 1, A, B } } }
  P2.roam.dev[TAB] = { m = { { t, A, B, 5, "loud" }, "junk" }, n = "many", s = { t = t, len = 2, n = { [A] = { -60, "x" }, [B] = "y" } } }
  local R2 = rig(P2)
  local M2 = R2.M
  T.same(M2.moves(PHONE), { { t + 10, A, B, "5", -58 } })
  T.same(M2.series(PHONE), M.series(PHONE))
  T.same(M2.summary(t + 400, {}).moves, 1, "today's count too")
  T.eq(M2.moves("02:00:5e:00:00:99"), nil); T.eq(P2.roam.dev["not a mac"], nil)
  T.same(M2.moves(TAB), { { t, A, B } }, "fields of the wrong type are dropped"); T.same(M2.series(TAB).nodes, { { id = A, v = { -60, 1 } } })
  T.eq(P2.roam, R2.P.roam)
  -- the next move goes on from there
  M2.move(PHONE, t + 400, B, A, {}, t + 400)
  T.eq(#M2.moves(PHONE), 2)
end)

------------------------------------------------------------------ review round: the clock, the hour, hist.json
-- hist.json as the collector saves it: today's counts and a 24-h series for PHONE, at T (on the day of at())
local function saved(T0)
  local R = rig()
  local M = R.M
  for i = 1, 5 do M.move(PHONE, T0 - 3600 + i * 120, i % 2 == 1 and A or B, i % 2 == 1 and B or A, { sig_to = -60 }, T0 - 3600 + i * 120) end
  for i = 0, 11 do M.sample(PHONE, B, -60 - i, T0 - 3600 + i * 300 + 5); M.tick(T0 - 3600 + (i + 1) * 300) end
  M.tick(T0 + 120)
  return json.parse(json.stringify(R.P)), M.series(PHONE)
end

T.test("roaming: a reboot with no clock battery (an old time, then NTP jumps forward) keeps today's counts and the signal series", function()
  local T0 = at(12)
  local P, ser = saved(T0)
  T.eq(P.roam.dev[PHONE].n, 5)
  local R = rig(P)
  local M = R.M
  -- the collector starts on the build date, 40 days back; readings come in on that time
  local old = T0 - 40 * 86400
  M.tick(old); M.sample(PHONE, B, -50, old + 1); M.tick(old + 300); M.sample(PHONE, B, -51, old + 301)
  M.move(TAB, old + 302, A, B, {}, old + 302)
  T.eq(M.summary(old + 310, {}).moves, 5, "an earlier day is the clock being behind: today's counts stay")
  -- NTP: back on the right time
  M.tick(T0 + 600)
  local s = M.summary(T0 + 600, {})
  T.eq(s.moves, 5, "today's counts survive the jump"); T.eq(M.today(PHONE), 5)
  T.same(M.series(PHONE).nodes, ser.nodes, "the bucket stamped before the jump is dropped, the series kept")
  T.eq(M.series(PHONE).t, ser.t)
  T.eq(s.since, DAY0)
end)

T.test("roaming: the clock stepping back 3 s at a bucket's edge drops nothing kept", function()
  local R = rig()
  local M = R.M
  local t = at(13)
  M.move(PHONE, t, A, B, {}, t)
  for i = 0, 5 do M.sample(PHONE, B, -60, t + i * 300 + 10); M.tick(t + (i + 1) * 300) end
  local before = M.series(PHONE)
  T.eq(before.len, 6)
  -- at t+1800 the bucket t+1500 closed; the clock steps back to t+1797 and a reading comes in
  M.sample(PHONE, B, -61, t + 1797); M.tick(t + 1798)
  M.sample(PHONE, B, -62, t + 1810); M.tick(t + 2100)
  local s = M.series(PHONE)
  T.ok(s and s.len >= 6, "the series is still there")
  T.same(s.nodes[1].v, { -60, -60, -60, -60, -60, -60, -62 }, "the stepped-back reading is dropped, the next bucket goes on")
end)

T.test("roaming: today's moves of a device are the same number on the device and in the Wi-Fi page's counts, by the move's own time", function()
  local R = rig()
  local M = R.M
  -- a move at 23:59:50 seen at 00:00:05 is yesterday's; 60 more today (past the 50 kept)
  M.move(PHONE, at(23, 59, 50), A, B, {}, at(23, 59, 52))
  M.move(PHONE, at(23, 59, 55), B, A, {}, at(24, 0, 5))
  for i = 1, 60 do M.move(PHONE, at(24, 1) + i, i % 2 == 1 and A or B, i % 2 == 1 and B or A, {}, at(24, 1) + i) end
  T.eq(M.today(PHONE), 60)
  local s = M.summary(at(24, 5), {})
  T.eq(s.moves, 60); T.eq(s.top[1].moves, 60); T.eq(s.since, at(24))
  T.eq(M.today(TAB), nil)
end)

T.test("roaming: a run cut after RUN_MAX_S says the device is still switching", function()
  local R = rig()
  local M = R.M
  local t = at(13)
  for i = 0, 25 do M.move(PHONE, t + i * 30, i % 2 == 0 and A or B, i % 2 == 0 and B or A, {}, t + i * 30); M.tick(t + i * 30) end
  T.same(R.ev[1], { PHONE, "roam", "Switched between Den and Upstairs 20 times in 10 min and is still switching." })
  M.tick(t + 25 * 30 + 61)
  T.eq(R.ev[2][3], "Switched between Den and Upstairs 6 times in 3 min, then stayed on Den.", "the rest, once it settles")
end)

T.test("roaming: the hourly 'N more times' line is never lost (a run settling as the hour ends, a move first)", function()
  local R = rig()
  local M = R.M
  local t = at(14)
  for i = 0, 8 do M.move(PHONE, t + i * 120, i % 2 == 0 and A or B, i % 2 == 0 and B or A, {}, t + i * 120); M.tick(t + i * 120 + 61) end
  T.eq(#R.ev, M.EVENTS_HOUR + 1)
  -- a move pending as the hour ends: it settles in the same tick
  M.move(PHONE, t + 3600 + 30, B, A, {}, t + 3600 + 30)
  M.tick(t + 61 + 3600 + 30)
  T.eq(R.ev[8][3], "Moved 3 more times in the last hour; on Den now.", "the hour's count first (the 7th to the 9th)")
  T.eq(R.ev[9][3], "Moved from Upstairs to Den.", "then the run, under a new hour")
  -- a move (not a tick) that settles a run under an hour that is over
  local R2 = rig()
  local M2 = R2.M
  for i = 0, 7 do M2.move(TAB, t + i * 120, i % 2 == 0 and A or B, i % 2 == 0 and B or A, {}, t + i * 120); M2.tick(t + i * 120 + 61) end
  M2.move(TAB, t + 3500, A, B, {}, t + 3500)
  M2.move(TAB, t + 3700, B, A, {}, t + 3700)   -- (settles the 3500 one: no tick in between)
  T.eq(R2.ev[8][3], "Moved 2 more times in the last hour; on Den now.")
  T.eq(R2.ev[9][3], "Moved from Den to Upstairs.")
end)

T.test("roaming: hist.json read back sorted and checked: an unsorted or future time, a move to where it was, counts below 0, signals out of range", function()
  local t = at(15)
  local P = { roam = { v = 1, day = os.date("%Y-%m-%d", t), nodes = { [A] = { i = -3, o = 2 } }, dev = {
    [PHONE] = { n = -5, m = { { t - 100, A, B, "5", 12, -300 }, { t - 90000, B, A }, { t - 50, B, B }, { t + 400000, A, B }, { t - 80, B, A, "5", -70, -65 } } },
  } } }
  local R = rig(P)
  local M = R.M
  T.same(M.moves(PHONE), { { t - 90000, B, A }, { t - 100, A, B, "5" }, { t - 80, B, A, "5", -70, -65 }, { t + 400000, A, B } }, "in time order, the signals out of range and the move to itself gone")
  T.eq(R.P.roam.dev[PHONE].n, 0); T.same(R.P.roam.nodes[A], { i = 0, o = 2 })
  M.tick(t)
  T.same(M.moves(PHONE), { { t - 100, A, B, "5" }, { t - 80, B, A, "5", -70, -65 } }, "older than 24 h and later than now go")
  M.move(PHONE, t + 10, A, B, {}, t + 10)
  T.eq(M.moves(PHONE)[3][1], t + 10, "a new move goes after them")
end)

T.test("roaming: a removed access point's counts go; at most MAX_KEPT moves in all", function()
  local R = rig()
  local M = R.M
  M.move(PHONE, at(9), A, B, {}, at(9)); M.move(TAB, at(9, 1), B, C, {}, at(9, 1))
  M.keep_nodes({ self = true, [B] = true })
  T.same(M.summary(at(10), { self = true, [B] = true }).nodes, { { id = "self", moves_in = 1, moves_out = 0 }, { id = B, moves_in = 1, moves_out = 1 } })
  local R2 = rig()
  local M2 = R2.M
  for i = 1, M2.MAX_KEPT / M2.MAX_MOVES + 3 do
    local mac = string.format("02:00:5e:03:00:%02x", i)
    for k = 1, M2.MAX_MOVES do M2.move(mac, at(1) + i * 100 + k, k % 2 == 1 and A or B, k % 2 == 1 and B or A, {}, at(1) + i * 100 + k) end
  end
  local n = 0
  for _, d in pairs(R2.P.roam.dev) do n = n + #d.m end
  T.eq(n, M2.MAX_KEPT); T.eq(M2.moves("02:00:5e:03:00:01"), nil, "the oldest go first")
  T.eq(M2.moves("02:00:5e:03:00:02"), nil); T.eq(#M2.moves("02:00:5e:03:00:03"), M2.MAX_MOVES - 2)
  T.eq(M2.today("02:00:5e:03:00:03"), M2.MAX_MOVES, "today's count is not cut")
end)

T.test("roaming: the series is run-length coded, buckets no node has a reading in are not kept at its head, the first version's lists still read", function()
  local R = rig()
  local M = R.M
  local t = at(16)
  M.move(PHONE, t, A, B, {}, t)
  M.sample(PHONE, B, -60, t + 3000); M.tick(t + 3300)
  T.same(M.series(PHONE), { step = 300, t = t + 3000, len = 1, nodes = { { id = B, v = { -60 } } } }, "one bucket")
  M.sample(PHONE, A, -70, t + 4210); M.tick(t + 4500)
  T.same(M.series(PHONE).nodes, { { id = A, v = { 4, -70 } }, { id = B, v = { -60, 4 } } })
  -- the first version wrote 0 for no reading
  local P = { roam = { v = 1, day = os.date("%Y-%m-%d", t), dev = { [PHONE] = { n = 1, m = { { t, A, B } }, s = { t = t, len = 4, n = { [A] = { 0, 0, -61, 0 }, [B] = { -50, 3 } } } } } } }
  local M2 = rig(P).M
  T.same(M2.series(PHONE).nodes, { { id = A, v = { 2, -61, 1 } }, { id = B, v = { -50, 3 } } })
end)

T.test("roaming: kept across a restart through history.load and the collector's save", function()
  local H = require "lookout.analytics.history"
  local tmp = T.tmpdir()
  local P = H.load(tmp)
  local R = rig(P)
  local M = R.M
  local t = at(17)
  M.move(PHONE, t, A, B, { band = "5", sig_to = -58, sig_from = -71 }, t)
  for i = 0, 3 do M.sample(PHONE, B, -58 - i, t + i * 300 + 1); M.tick(t + (i + 1) * 300) end
  -- lookoutd: writef(DATA .. "/hist.json", json.stringify(P))
  T.writef(tmp .. "/hist.json", json.stringify(P))
  package.loaded["lookout.analytics.history"] = nil
  local P2 = require("lookout.analytics.history").load(tmp)
  local M2 = rig(P2).M
  T.same(M2.moves(PHONE), M.moves(PHONE)); T.same(M2.series(PHONE), M.series(PHONE)); T.eq(M2.today(PHONE), 1)
  T.ok(P2.h1 and P2.dev, "the rest of hist.json as before")
  os.execute("rm -rf " .. tmp)
end)

T.test("roaming: cost of one merge with 512 devices, and hist.json's bytes at the caps", function()
  local R = rig()
  local M = R.M
  local t = at(0)
  local macs = {}
  for i = 1, M.MAX_DEVICES do macs[i] = string.format("02:00:5e:04:%02x:%02x", math.floor(i / 256), i % 256) end
  -- worst case: every device moves 4 times (2048 moves in all), and a 24-h series on two nodes for the 64 with one
  for i, mac in ipairs(macs) do for k = 1, 4 do local ts = t + i % 250 + k * 10; M.move(mac, ts, k % 2 == 1 and A or B, k % 2 == 1 and B or A, { band = "2.4", sig_to = -61, sig_from = -74 }, ts) end end
  local c0 = os.clock()
  for b = 0, M.SIG_N - 1 do
    for i, mac in ipairs(macs) do M.sample(mac, (b + i) % 7 == 0 and A or B, -60 - (b % 20), t + b * 300 + 290) end
    M.tick(t + (b + 1) * 300)
  end
  local kept = 0
  for _, d in pairs(R.P.roam.dev) do kept = kept + #d.m end
  T.eq(kept, 2048); T.eq(M.series(macs[#macs]).len, M.SIG_N)
  local per = (os.clock() - c0) / M.SIG_N * 1000
  local bytes = #json.stringify(R.P.roam)
  io.write(string.format("  info  roaming: one merge with %d devices %.1f ms (CPU); P.roam %d bytes (%d moves, %d series)\n",
    M.MAX_DEVICES, per, bytes, 2048, M.SIG_DEVICES))
  T.ok(per < 50, "one merge under 50 ms: " .. per)
  T.ok(bytes < 400000, "hist.json's part under 400 KB: " .. bytes)
end)

T.test("roaming: the Logs lines, the same cases dev/mock.py is checked against (tests/fixtures/roam-lines.json)", function()
  local F = json.parse(T.readf(T.fixture("roam-lines.json")))
  local M = fresh()
  M.init({}, { event = function() end, name = function(id) return F.names[id] or id end })
  for i, c in ipairs(F.cases) do T.eq(M.text(c.p, c.cut), c.want, "case " .. i) end
end)
