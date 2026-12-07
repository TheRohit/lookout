-- sys.lua in replay mode (and replay.lua under it): fixture reads, own files, frozen clock,
-- frames, command mangling, kmsg, write accounting.
local T = ...
local sys = require "lookout.sys"
local replay = require "lookout.replay"

local function with(fn)
  local tmp = T.tmpdir()
  os.execute("mkdir -p " .. tmp .. "/base/data/days " .. tmp .. "/run")
  sys.setup({ replay = T.fixture("airtel"), own = { BASE = tmp .. "/base", RUN = tmp .. "/run" }, trace = tmp .. "/trace" })
  local ok, err = pcall(fn, tmp)
  sys.setup({})
  os.execute("rm -rf " .. tmp)
  if not ok then error(err, 0) end
end

T.test("mangle drops redirections and names own roots", function()
  with(function(tmp)
    T.eq(replay.mangle("iw dev wlan0 station dump 2>/dev/null"), "iw_dev_wlan0_station_dump")
    T.eq(replay.mangle("df -k " .. tmp .. "/base"), "df_-k_BASE")
    T.eq(replay.mangle("ccctest -f " .. tmp .. "/run/guard.ccc 2>&1"), "ccctest_-f_RUN_guard.ccc")
  end)
end)

T.test("system files and commands come from the fixture, own files are real", function()
  with(function(tmp)
    T.match(sys.readf("/proc/meminfo"), "MemTotal:")
    T.match(sys.sh("iw dev wlan0 info"), "Interface wlan0")
    T.eq(sys.sh("no such command"), "")
    T.eq(sys.readf("/etc/no-such-file"), nil)
    T.ok(sys.writef(tmp .. "/run/x.json", "{}")); T.eq(sys.readf(tmp .. "/run/x.json"), "{}")
    T.ok(not sys.writef("/etc/passwd", "x"), "writes outside own dirs are refused")
    T.match(T.readf(tmp .. "/trace"), "write%-refused /etc/passwd")
    T.eq(sys.exec("iptables -N X"), 0); T.match(T.readf(tmp .. "/trace"), "exec iptables %-N X")
  end)
end)

T.test("frozen clock, frames advance with sleep", function()
  with(function(tmp)
    local t0 = sys.time()
    T.eq(t0, 1796488850); T.eq(sys.now(), t0)
    T.eq(sys.date("!%Y-%m-%d %H:%M:%S"), "2026-12-05 16:40:50")
    local before = sys.readf("/proc/net/dev")
    sys.sleep(2)
    T.eq(sys.time(), t0 + 2)
    T.ok(sys.readf("/proc/net/dev") ~= before, "frame 2 has new counters")
    T.eq(sys.getpid(), 4242); T.eq(sys.kill(1, 0), false)
  end)
end)

T.test("ls, stat, age and dirkb on own dirs", function()
  with(function(tmp)
    T.writef(tmp .. "/run/b", "1"); T.writef(tmp .. "/run/a", "22"); T.writef(tmp .. "/run/.hidden", "")
    T.same(sys.ls(tmp .. "/run"), { "a", "b" })
    T.same(sys.ls(tmp .. "/run/missing"), {})
    T.eq(sys.age(tmp .. "/run/a"), 0, "own files look just written in replay")
    T.eq(sys.age(tmp .. "/run/missing"), nil)
    T.writef(tmp .. "/base/data/big", string.rep("x", 4096))
    T.eq(sys.dirkb(tmp .. "/base"), 4)
  end)
end)

T.test("kmsg delivers each frame's records once, skipping those present at open", function()
  with(function()
    local fd = sys.kmsg()
    T.eq(fd:read(4096), nil, "records present at open are skipped")
    sys.sleep(2); sys.sleep(2)   -- frame 3: a disconnect line
    local rec = fd:read(4096)
    T.ok(rec and rec:find("RTW", 1, true), "frame 3 record")
    local n = 1; while fd:read(4096) do n = n + 1 end
    T.ok(n >= 1)
  end)
end)

T.test("write accounting counts data-dir bytes per file class", function()
  with(function(tmp)
    sys.writef(tmp .. "/base/data/hist.json", "12345")
    sys.writef(tmp .. "/base/data/days/2026-12-05.json", "123")
    sys.writef(tmp .. "/run/state.json", "not counted")
    T.same(sys.writes["hist.json"], { n = 1, b = 5 })
    T.same(sys.writes["days/DAY.json"], { n = 1, b = 3 })
    T.eq(sys.written, 8)
  end)
end)
