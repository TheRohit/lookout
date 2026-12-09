-- The live join/leave feed on the collector's side (lib/lookout/aplive.lua) through apfeed.lua's
-- hook points: the listener started, watched and stopped; nodes[].live; joins listed at once with
-- the exact association time; moves timed by it and not counted twice when the polls confirm them;
-- a leave held for DROP_S, then gone even while the last poll still lists it; a drop-out logged once
-- (capped like roaming); inactive-deauth dated to when the device was last heard; and no replay of
-- old events after a restart of the collector or of the listener.
local T = ...
local sys = require "lookout.sys"
local EV = require "lookout.apevents"
local json = sys.json

local function fresh(name) package.loaded[name] = nil; return require(name) end
local ID, APMAC = "0a0b0c0d", "02:00:5e:00:00:0a"
local PHONE, TAB = "02:00:5e:40:00:11", "02:00:5e:40:00:12"
local W0 = 1796480000   -- the wall clock at uptime 0 in these tests

local function rig(o)
  o = o or {}
  fresh("lookout.aplive")
  local F = fresh("lookout.apfeed")
  local tmp = T.tmpdir()
  local R = { tmp = tmp, cmds = {}, lcmds = {}, events = {}, clock = 0, F = F, LV = require("lookout.aplive") }
  F.init({ cfg = { run_dir = tmp, base = tmp } }, { on = true, run = tmp, base = tmp, pass_dir = tmp .. "/pass", idle = o.idle ~= false, pid = 1,
    mono = function() return R.clock end,
    exec = function(cmd) R.cmds[#R.cmds + 1] = cmd end,
    live_exec = function(cmd) R.lcmds[#R.lcmds + 1] = cmd end,
    event = function(who, kind, text) R.events[#R.events + 1] = { who, kind, text } end })
  -- nobody looking; each access point's next poll far away (have()): only a Check or the live feed
  -- asks (no round in the way)
  R.tick = function(m, live) R.clock = m; F.tick(W0 + math.floor(m), live == true, R.list) end
  R.merge = function(m, st, ip) R.clock = m; return F.merge(m, st or {}, { mac2ip = ip or { [PHONE] = "10.0.0.77", [TAB] = "10.0.0.78" }, now = W0 + math.floor(m) }) end
  R.list = { { id = ID, name = "Upstairs", mac = APMAC, addr = "10.0.0.2", how = "neigh", user = "lookout", port = 80 } }
  R.spool = function(o)
    T.writef(tmp .. "/ap/" .. ID .. ".live", EV.encode({ v = 1, id = ID, boot = o.boot or 1, pid = 7, up = o.up or R.clock, t = W0, state = o.state or "on",
      ifaces = { ["phy1-ap0"] = "on" }, seq = #(o.events or {}), dropped = 0, events = o.events or {} }))
  end
  os.execute("mkdir -p " .. tmp .. "/ap")
  return R
end
local function doc(o)
  local up = o.up or 0
  return { v = 1, id = ID, t = W0 + up, up = up, state = o.state or "ok", last_ok = up,
           node = { uptime_s = 7200, model = "Example AP" },
           radios = o.radios or { { id = "phy0", phy = "phy0", band = "2.4", channel = 6, bss = { { ifname = "phy0-ap0", ssid = "Home", bssid = "02:00:5e:00:10:00" } } },
                      { id = "phy1", phy = "phy1", band = "5", channel = 44, bss = { { ifname = "phy1-ap0", ssid = "Home", bssid = "02:00:5e:00:10:01" } } } },
           stations = o.stations or {} }
end
local function sta(o)
  local s = { ifname = "phy1-ap0", radio = "phy1", ssid = "Home", band = "5", channel = 44, signal = -58, connected_s = 100, inactive_ms = 200, assoc_id = 7000 }
  for k, v in pairs(o or {}) do s[k] = v end
  return s
end
local function have(R, d) R.F.state.aps[ID] = { name = "Upstairs", fails = 0, doc = d, polled = W0, ever = true, next = 1e9, ok_m = d.up } end
-- the Archer C6 v2's interfaces (the hardware the fixtures were recorded on): phy0-ap0 5 GHz, phy1-ap0 2.4 GHz
local ARCHER = { { id = "radio0", phy = "phy0", band = "5", channel = 149, bss = { { ifname = "phy0-ap0", ssid = "Home", bssid = "02:00:5e:00:10:00" } } },
                 { id = "radio1", phy = "phy1", band = "2.4", channel = 1, bss = { { ifname = "phy1-ap0", ssid = "Home", bssid = "02:00:5e:00:10:01" } } } }
local function ev(s, u, k, m, o) local e = { s = s, u = u, t = W0 + math.floor(u), k = k, m = m, i = "phy1-ap0", e = k == "join" and "sta-authorized" or "disassoc" }; for x, v in pairs(o or {}) do e[x] = v end; return e end
local function texts(R, kind) local l = {}; for _, e in ipairs(R.events) do if not kind or e[2] == kind then l[#l + 1] = e[3] end end; return l end

T.test("aplive: the listener is started for access points whose interfaces a poll found, watched, and stopped with the last one", function()
  local R = rig()
  R.F.state.aps[ID] = { fails = 0, next = 1e9 }
  R.tick(10)
  T.eq(#R.lcmds, 0, "no answer yet: no interfaces to follow, no listener")
  have(R, doc({ up = 20 }))
  R.tick(21)
  local job = json.parse(T.readf(R.tmp .. "/ap/listen.json"))
  T.same(job.aps[1].ifaces, { "phy0-ap0", "phy1-ap0" }); T.eq(job.aps[1].mac, APMAC); T.eq(job.neigh["10.0.0.2"], APMAC); T.eq(job.parent, 1)
  T.eq(#R.lcmds, 1); T.match(R.lcmds[1], "^%(lua " .. R.tmp:gsub("%p", "%%%0") .. "/ap%-listen%.lua " .. R.tmp:gsub("%p", "%%%0") .. "/ap/listen%.json%) </dev/null >/dev/null 2>&1 &$")
  R.tick(25); T.eq(#R.lcmds, 1, "not again at once (its heartbeat may come)")
  R.tick(32); T.eq(#R.lcmds, 2, "no heartbeat: started again after 10 s")
  R.tick(50); T.eq(#R.lcmds, 2, "then after 30 s")
  -- a heartbeat from a live process: left alone
  T.writef(R.tmp .. "/ap/listen.pid", json.stringify({ pid = sys.getpid(), boot = 1, up = 70 }))
  R.tick(75); T.eq(#R.lcmds, 2)
  -- the job is rewritten only when it changes (a Check, another address, other interfaces)
  local m1 = sys.stat(R.tmp .. "/ap/listen.json").mtime
  R.F.state.aps[ID].checked = W0 + 70
  R.tick(76); T.eq(json.parse(T.readf(R.tmp .. "/ap/listen.json")).aps[1].chk, W0 + 70)
  -- no access point left: the job goes (the listener stops by itself), and so does the spool
  R.spool({})
  R.list = {}
  R.tick(77)
  T.eq(sys.stat(R.tmp .. "/ap/listen.json"), nil); T.eq(sys.stat(R.tmp .. "/ap/" .. ID .. ".live"), nil)
  T.ok(m1)
  os.execute("rm -rf " .. R.tmp)
end)

T.test("aplive: nodes[].live from the spool: on, needs_permission, off when it is old or missing", function()
  local R = rig()
  have(R, doc({ up = 100 }))
  R.tick(100); T.eq(R.F.node(ID, W0 + 100).live, "off", "no spool yet")
  R.spool({ up = 100 }); R.tick(101)
  T.eq(R.F.node(ID, W0 + 101).live, "on")
  R.spool({ up = 102, state = "needs_permission" }); R.tick(103)
  T.eq(R.F.node(ID, W0 + 103).live, "needs_permission")
  R.spool({ up = 104, state = "connecting" }); R.tick(105)
  T.eq(R.F.node(ID, W0 + 105).live, "off")
  R.spool({ up = 106 }); R.tick(107); R.clock = 140
  T.eq(R.F.node(ID, W0 + 140).live, "off", "its heartbeat stopped")
  os.execute("rm -rf " .. R.tmp)
end)

T.test("aplive: a join is listed at once with its exact time; its access point is asked soon; the move is timed by it and counted once", function()
  local R = rig()
  have(R, doc({ up = 1000 }))
  R.tick(1000)
  -- the phone is on this router's own Wi-Fi, then joins the access point at 1003.4
  local out = R.merge(1001, { [PHONE] = { ifname = "wlan0", signal = -70, connected_s = 500, inactive_ms = 100, band = "5" } })
  T.eq(out[PHONE].node, nil, "on this router")
  R.spool({ events = { ev(1, 1003.4, "join", PHONE) } })
  R.tick(1004)
  out = R.merge(1004.5, {})
  local s = out[PHONE]
  T.eq(s.node, ID); T.eq(s.ssid, "Home"); T.eq(s.band, "5"); T.eq(s.channel, 44); T.eq(s.signal, nil, "no signal until its next answer")
  local mv = R.F.roams(PHONE)
  T.eq(#mv, 1); T.eq(mv[1][2], "self"); T.eq(mv[1][3], ID)
  T.eq(mv[1][1], W0 + 1004 - 1, "timed by the join (to the second), not by the merge")
  -- asked soon: a poll for it within seconds (nobody looking, idle polling off: only because of the join)
  T.eq(#R.cmds, 0)
  R.tick(1006)
  T.eq(#R.cmds, 1, "its access point asked now"); T.match(R.cmds[1], "ap%-poll%.lua")
  -- the poll confirms it (its own association time, a second off): the same owner, no second move
  R.F.state.round = nil
  have(R, doc({ up = 1007, stations = { [PHONE] = sta({ connected_s = 3, inactive_ms = 50, assoc_at = 1004, seen_at = 1006.95 }) } }))
  out = R.merge(1008, {})
  T.eq(out[PHONE].node, ID); T.eq(out[PHONE].signal, -58)
  T.eq(#R.F.roams(PHONE), 1, "one move")
  -- the device page's association time is the exact one
  T.eq(R.LV.doc(ID, R.F.state.aps[ID].doc, 1008).stations[PHONE].assoc_at, 1003.4)
  os.execute("rm -rf " .. R.tmp)
end)

T.test("aplive: a leave keeps the device listed for DROP_S, then it goes though the last poll still lists it", function()
  local R = rig()
  have(R, doc({ up = 1000, stations = { [PHONE] = sta() } }))
  R.tick(1000)
  T.ok(R.merge(1001)[PHONE])
  R.spool({ events = { ev(1, 1005, "leave", PHONE, { e = "deauth", r = "left" }), ev(2, 1005.2, "leave", PHONE) } })
  R.tick(1006)
  T.ok(R.merge(1010)[PHONE], "still listed (a drop-out would not be a leave and a join)")
  T.eq(R.merge(1026)[PHONE], nil, "gone after DROP_S")
  T.eq(R.LV.leave_text(PHONE), "Disconnected from Wi-Fi. The device ended the connection.")
  T.same({ R.LV.left(PHONE, W0 + 1024) }, { W0 + 1005, "left" }, "when and why, for the offline list")
  T.eq(R.LV.left(PHONE, W0 + 5000), nil, "not for a later visit")
  -- a poll answered after the leave that lists it again: it came back
  have(R, doc({ up = 1030, stations = { [PHONE] = sta({ connected_s = 2 }) } }))
  R.tick(1031)
  T.ok(R.merge(1031)[PHONE], "back"); T.eq(R.LV.left(PHONE), nil)
  os.execute("rm -rf " .. R.tmp)
end)

T.test("aplive: a short drop-out is one line, not a leave and a join; at most roaming's limit a device an hour", function()
  local R = rig()
  have(R, doc({ up = 1000, stations = { [PHONE] = sta() } }))
  R.tick(1000); R.merge(1000)
  local evs, s = {}, 0
  for i = 0, 7 do
    s = s + 1; evs[#evs + 1] = ev(s, 1001 + i * 30, "leave", PHONE)
    s = s + 1; evs[#evs + 1] = ev(s, 1010 + i * 30, "join", PHONE)
  end
  local unpack_ = table.unpack or unpack
  for i = 0, 7 do
    R.spool({ events = { unpack_(evs, 1, 2 * i + 1) } })
    R.tick(1002 + i * 30); T.ok(R.merge(1002 + i * 30)[PHONE], "listed through the drop-out " .. i)
    R.spool({ events = { unpack_(evs, 1, 2 * i + 2) } })
    R.tick(1011 + i * 30); T.ok(R.merge(1011 + i * 30)[PHONE], "and after it " .. i)
  end
  local l = texts(R, "leave")
  T.eq(#l, 7, "six lines and one that says the rest are not logged")
  T.eq(l[1], "Dropped off Wi-Fi on Upstairs for 9 s, then came back.")
  T.eq(l[7], "Keeps dropping off Wi-Fi: not logged for the rest of this hour.")
  T.eq(#texts(R, "join"), 0)
  -- a device with no address on this router: no line
  local R2 = rig()
  have(R2, doc({ up = 1000, stations = { ["02:00:5e:40:00:99"] = sta() } }))
  R2.tick(1000); R2.merge(1000)
  R2.spool({ events = { ev(1, 1001, "leave", "02:00:5e:40:00:99"), ev(2, 1004, "join", "02:00:5e:40:00:99") } })
  R2.tick(1005); R2.merge(1005)
  T.eq(#R2.events, 0)
  os.execute("rm -rf " .. R.tmp .. " " .. R2.tmp)
end)

-- a sequence of tests/fixtures/aps/live-band-change.txt as the listener spools it: each interface's
-- lines through its own stream parser, the kept events numbered in time order, at base + their time
local function recorded(name, base)
  local out, ps, on = {}, {}, false
  for l in T.readf(T.fixture("aps/live-band-change.txt")):gmatch("([^\n]*)\n") do
    local nm = l:match("^@ (%S+)")
    if nm then on = nm == name
    elseif on and not l:match("^#") then
      local t, ifn, rest = l:match("^(%S+) (%S+) ?(.*)$")
      local p = ps[ifn]
      if not p then p = EV.parser(); p:feed("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n\r\n"); ps[ifn] = p end
      for _, x in ipairs(p:feed(rest .. "\n")) do
        local m = EV.map(x.type, x.data, ifn)
        if m then out[#out + 1] = { s = #out + 1, u = base + tonumber(t), t = W0 + math.floor(base + tonumber(t)), k = m.k, m = m.m, i = ifn, r = m.r, e = m.e } end
      end
    end
  end
  return out
end
-- the events one at a time, as they come: spooled, read and merged after each
local function play(R, evs, check)
  for i, e in ipairs(evs) do
    R.spool({ events = { (table.unpack or unpack)(evs, 1, i) } })
    R.tick(e.u + 0.05)
    check(R.merge(e.u + 0.05), e)
  end
end

T.test("aplive: a band change on one access point (leave first): no drop-out, no leave, listed on the new band", function()
  local R = rig()
  have(R, doc({ up = 1000, radios = ARCHER, stations = { [PHONE] = sta({ ifname = "phy0-ap0", radio = "phy0", band = "5", channel = 149 }) } }))
  R.tick(1000); R.merge(1000)
  local evs = recorded("band-leave-first", 1001)
  local k = {}; for _, e in ipairs(evs) do k[#k + 1] = e.k .. ":" .. e.i .. (e.r and (":" .. e.r) or "") end
  T.same(k, { "leave:phy0-ap0", "leave:phy0-ap0", "try:phy1-ap0", "try:phy1-ap0", "join:phy1-ap0", "leave:phy0-ap0:out_of_range" }, "the recorded shapes")
  play(R, evs, function(out, e) T.ok(out[PHONE], "listed after " .. e.e .. " on " .. e.i) end)
  local out = R.merge(1031)
  T.ok(out[PHONE], "still listed when DROP_S has long passed (its last poll is from before)")
  T.eq(out[PHONE].band, "2.4"); T.eq(out[PHONE].node, ID)
  T.eq(#texts(R, "leave"), 0, "no drop-out line"); T.eq(R.LV.left(PHONE), nil); T.eq(R.LV.leave_text(PHONE), nil)
  T.eq(R.LV.doc(ID, R.F.state.aps[ID].doc, 1031).stations[PHONE].ifname, "phy1-ap0")
  os.execute("rm -rf " .. R.tmp)
end)

T.test("aplive: a band change on one access point (join first, the old interface's leave seconds later): ignored", function()
  local R = rig()
  have(R, doc({ up = 1000, radios = ARCHER, stations = { [PHONE] = sta({ ifname = "phy1-ap0", radio = "phy1", band = "2.4", channel = 1 }) } }))
  R.tick(1000); R.merge(1000)
  local evs = recorded("band-join-first", 1001)
  T.eq(evs[#evs].e, "inactive-deauth"); T.eq(evs[#evs].i, "phy1-ap0")
  play(R, evs, function(out, e) T.ok(out[PHONE], "listed after " .. e.e .. " on " .. e.i) end)
  local out = R.merge(1031)
  T.ok(out[PHONE], "not taken off by the old interface's leave"); T.eq(out[PHONE].band, "5")
  T.eq(#texts(R, "leave"), 0); T.eq(R.LV.left(PHONE), nil); T.eq(R.LV.leave_text(PHONE), nil)
  os.execute("rm -rf " .. R.tmp)
end)

T.test("aplive: a drop-out on one interface as recorded (disassoc twice, inactive-deauth, join 3 s later): one line", function()
  local R = rig()
  have(R, doc({ up = 1000, radios = ARCHER, stations = { [PHONE] = sta({ ifname = "phy0-ap0", radio = "phy0", band = "5", channel = 149 }) } }))
  R.tick(1000); R.merge(1000)
  local evs = recorded("drop-out", 1001)
  T.eq(#evs, 6, "the probe is not kept")
  play(R, evs, function(out, e) T.ok(out[PHONE], "listed through the drop-out, after " .. e.e) end)
  T.same(texts(R, "leave"), { "Dropped off Wi-Fi on Upstairs for 3 s, then came back." })
  T.eq(#texts(R, "join"), 0); T.eq(R.LV.left(PHONE), nil)
  T.ok(R.merge(1031)[PHONE])
  os.execute("rm -rf " .. R.tmp)
end)

T.test("aplive: leaves only for devices the access point listed or that joined it", function()
  local R = rig()
  have(R, doc({ up = 1000, stations = { [PHONE] = sta() } }))
  R.tick(1000)
  local evs = { ev(1, 1001, "leave", PHONE) }
  for i = 1, 600 do evs[#evs + 1] = ev(i + 1, 1001, "leave", string.format("02:00:5e:41:%02x:%02x", math.floor(i / 256), i % 256)) end
  -- (the spool keeps the last 128; the real one first, then the invented ones in later reads)
  R.spool({ events = { evs[1] } }); R.tick(1002)
  for j = 0, 4 do R.spool({ events = { (table.unpack or unpack)(evs, 2 + j * 120, 121 + j * 120) } }); R.tick(1002) end
  local n = 0; for _ in pairs(R.LV.state.left) do n = n + 1 end
  T.eq(n, 1, "only the device it listed"); T.ok(R.LV.left(PHONE, W0 + 1001))
  local m = 0; for _ in pairs(R.LV.state.nodes[ID].ev) do m = m + 1 end
  T.eq(m, 1, "nothing followed for the others")
  os.execute("rm -rf " .. R.tmp)
end)

T.test("aplive: idle polling off and nobody looking: no listener and no early poll; someone looks: the listener starts", function()
  local R = rig({ idle = false })
  have(R, doc({ up = 1000 }))
  R.tick(1000)
  T.eq(#R.lcmds, 0, "no listener"); T.eq(sys.stat(R.tmp .. "/ap/listen.json"), nil)
  T.eq(R.F.node(ID, W0 + 1000).live, "off")
  -- a spool left by a listener that ran while someone looked is still read
  R.spool({ events = { ev(1, 1001, "join", PHONE) } })
  R.tick(1002)
  R.tick(1010)
  T.eq(#R.cmds, 0, "no early poll for the join")
  R.tick(1011, true)
  T.eq(#R.lcmds, 1, "listener started"); T.ok(sys.stat(R.tmp .. "/ap/listen.json"))
  os.execute("rm -rf " .. R.tmp)
end)

T.test("aplive: a spool that did not change since the last read is not read again", function()
  local R = rig()
  have(R, doc({ up = 1000, stations = { [PHONE] = sta() } }))
  R.spool({ up = 1000, events = { ev(1, 1000.5, "join", PHONE) } })
  local p = R.tmp .. "/ap/" .. ID .. ".live"
  local t = os.time() - 30
  require("nixio.fs").utimes(p, t, t)   -- (written a while ago)
  local readf, reads = sys.readf, 0
  sys.readf = function(f, ...) if f == p then reads = reads + 1 end; return readf(f, ...) end
  local ok, err = pcall(function()
    R.tick(1001); R.tick(1003); R.tick(1005)
    T.eq(reads, 1, "read once")
    T.ok(R.merge(1005)[PHONE])
    R.spool({ up = 1006, events = { ev(1, 1000.5, "join", PHONE), ev(2, 1006, "leave", PHONE, { e = "deauth", r = "left" }) } })
    R.tick(1007)
    T.eq(reads, 2, "read again once it changed"); T.ok(R.LV.left(PHONE))
  end)
  sys.readf = readf
  os.execute("rm -rf " .. R.tmp)
  if not ok then error(err, 0) end
end)

T.test("aplive: inactive-deauth: gone at once, and it left when it was last heard", function()
  local R = rig()
  have(R, doc({ up = 1000, stations = { [TAB] = sta({ inactive_ms = 290000, seen_at = 710 }) } }))
  R.tick(1000); T.ok(R.merge(1000)[TAB])
  R.spool({ events = { ev(1, 1004, "leave", TAB, { e = "inactive-deauth", r = "out_of_range" }), ev(2, 1004.1, "leave", TAB) } })
  R.tick(1005)
  T.eq(R.merge(1005)[TAB], nil, "no hold: it has been gone for minutes")
  T.same({ R.LV.left(TAB, W0 + 1005) }, { W0 + 1004 - 294, "out_of_range" })
  T.eq(R.LV.leave_text(TAB), "Disconnected from Wi-Fi. It went out of range.")
  os.execute("rm -rf " .. R.tmp)
end)

T.test("aplive: no replay: a restarted collector or listener never takes old events as news", function()
  local R = rig()
  have(R, doc({ up = 1000 }))
  -- the spool a collector that stopped left behind (the listener ran on)
  R.clock = 1000
  R.spool({ boot = 5, events = { ev(1, 990, "join", PHONE) } })
  R.LV.init({ run = R.tmp, base = R.tmp, mono = function() return R.clock end, name = function() return "Upstairs" end, event = function() end })
  R.tick(1001)
  T.eq(R.merge(1001)[PHONE], nil, "an event from before this collector started is not a join")
  -- the listener started again: its sequence starts again; only what happened after the last one taken
  R.spool({ boot = 5, events = { ev(1, 990, "join", PHONE), ev(2, 1002, "join", TAB) } })
  R.tick(1003); T.ok(R.merge(1003)[TAB], "a new one is")
  R.spool({ boot = 6, events = { ev(1, 1001, "join", PHONE) } })
  R.tick(1004); T.eq(R.merge(1004)[PHONE], nil, "a new listener's event older than the last taken")
  R.spool({ boot = 6, events = { ev(1, 1001, "join", PHONE), ev(2, 1005, "join", PHONE) } })
  R.tick(1006); T.ok(R.merge(1006)[PHONE])
  -- an event that sat in the spool past MAX_AGE (a stalled stream that caught up) is not news either
  R.spool({ boot = 6, events = { ev(3, 1006, "leave", TAB) } })
  R.tick(1006 + 121); T.eq(R.LV.left(TAB), nil)
  os.execute("rm -rf " .. R.tmp)
end)

T.test("aplive: the document passes through untouched with no live events; a spool for another id is not read", function()
  local R = rig()
  local d = doc({ up = 1000, stations = { [PHONE] = sta() } })
  T.eq(R.LV.doc(ID, d, 1000), d, "the same table: no copy while nothing changed")
  T.writef(R.tmp .. "/ap/" .. ID .. ".live", EV.encode({ v = 1, id = "ffffffff", boot = 1, up = 1, state = "on", seq = 1,
    events = { { s = 1, u = 1, k = "join", m = PHONE, i = "phy1-ap0" } } }))
  have(R, d); R.tick(1000)
  T.eq(R.F.node(ID, W0).live, "off")
  os.execute("rm -rf " .. R.tmp)
end)
