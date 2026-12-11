local mode = arg[1]
package.path = "router/lib/?.lua;" .. package.path

if mode == "replay" then
  package.path = "?.lua;tests/lib/?.lua;" .. package.path
  local G = require "tests.lib.golden"
  local r = G.run("native", "loop", "/src/tests/fixtures/" .. arg[2], {
    src = "/src/router/lookoutd.lua",
    env = { LOOKOUT_TICKS = arg[4], LOOKOUT_REPLAY_HITS = "1" },
    setup = function(_, run) if arg[3] == "idle" then assert(os.remove(run .. "/viewer")) end end,
  })
  assert(r.rc == 0 and r.stderr == "", r.stderr)
  if arg[3] == "active" then assert(io.open(r.run .. "/state.json", "r")):close() end
  io.write(r.trace)
  os.execute("rm -rf " .. r.tmp)
  return
end

if mode == "poll" then
  local sys = require "lookout.sys"
  local EDGE = require "lookout.edge"
  local dir = os.tmpname()
  assert(os.remove(dir))
  assert(os.execute("mkdir -p " .. dir .. "/data " .. dir .. "/run") == 0)
  local run = dir .. "/run"
  sys.writef(dir .. "/lookout.conf", "config lookout 'main'\n\toption profile 'airtel-aot5222zy'\n\toption run_dir '" .. run .. "'\n")
  sys.writef(dir .. "/data/key", "bench-key\n")
  local body = sys.readf("tests/golden/airtel-real/loop/run/state.json")
  sys.writef(run .. "/state.json", body)
  local clock, touches, touched = 0, 0, nil
  local stat, touch = sys.stat, sys.touch
  sys.time = function() return clock end
  sys.stat = function(p)
    if p == run .. "/viewer" then return touched and { mtime = touched } end
    if p == run .. "/state.json" then return { mtime = clock } end
    return stat(p)
  end
  sys.touch = function(p)
    if p ~= run .. "/viewer" then return touch(p) end
    touches, touched = touches + 1, clock
    return true
  end
  local serve = assert(loadfile("router/api.lua"))("module", { base = dir })
  local env = { QUERY_STRING = "op=state", HTTP_COOKIE = "lookout_key=bench-key", REMOTE_ADDR = "192.168.1.2" }
  local bytes = 0
  for t = 0, 58, 2 do
    clock = t
    local res = serve(EDGE.request(function(k) return env[k] end))
    assert(res.status == "200 OK", res.status)
    bytes = bytes + #res.json
  end
  print(string.format("%d bytes/poll, %d touches/minute", bytes / 30, touches))
  os.execute("rm -rf " .. dir)
  return
end

assert(mode == "cpu", "expected replay, poll or cpu")
local lines, tick = {}, 0
package.loaded["lookout.sys"] = {
  open = function()
    return { lines = function()
      local i = 0
      return function() i = i + 1; return lines[i] end
    end, close = function() end }
  end,
  readf = function() return "65536" end,
  now = function() return tick end,
}
package.loaded["lookout.sync.queue"] = { uprow = function() end }
package.loaded["lookout.analytics.apps"] = { appof = function() return "app" end }
package.loaded["lookout.analytics.dnsstate"] = { dns = { name = function() return "service.example" end } }
package.loaded["lookout.analytics.coverage"] = { flows = function() end }

local probe = require("lookout.probes.flows_procfs").new({ cfg = {} })
local using = require "lookout.analytics.using"
using.init({ cfg = {}, probes = { flows = probe } })
local function time(fn, batch)
  for _ = 1, batch do fn() end
  local times = {}
  for i = 1, 25 do
    local start = os.clock()
    for _ = 1, batch do fn() end
    times[i] = (os.clock() - start) * 1000 / batch
  end
  table.sort(times)
  return times[13], times[24]
end
for _, n in ipairs({ 1000, 5000, 20000 }) do
  lines = {}
  for i = 1, n do
    lines[i] = ("ipv4 2 tcp 6 431987 ESTABLISHED src=192.168.1.%d dst=203.0.113.10 sport=%d dport=443 packets=68 bytes=%d src=203.0.113.10 dst=198.51.100.3 sport=443 dport=%d packets=56 bytes=98765 [ASSURED] mark=0 use=1"):format(
      i % 50 + 2, i + 1024, i * 313 % 65537, i + 1024)
  end
  local median, p95 = time(function() tick = tick + 1; using.scan({}) end, 1)
  assert(using.ct.count == n)
  print(("%d flows: %.3f ms median, %.3f ms p95"):format(n, median, p95))
end

local LANS = require "lookout.lans"
local join = LANS.v6names
if not join then
  local f = assert(io.open("router/lookoutd.lua", "r"))
  local code = f:read("*a"):match("(local v6dev = {}.-)\n\n  local nd")
  f:close()
  assert(code, "baseline DHCP join not found")
  join = assert(loadstring("return function(L) local full6 = require('lookout.util').full6; " .. code .. "; return v6dev end"))()
end
local L = { ip2name = {}, v6map = {} }
for i = 1, 200 do
  L.ip2name["192.168.1." .. i] = "host" .. i
  L.v6map[string.format("2001:db8::%x", i)] = "host" .. i
end
local median, p95 = time(function() assert(join(L)["2001:0db8:0000:0000:0000:0000:0000:0001"] == "192.168.1.1") end, 40)
print(("200 IPv4 + 200 IPv6 names: %.3f ms median, %.3f ms p95"):format(median, p95))
