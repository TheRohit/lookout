-- Read-only load capture for a running Lookout installation. From your computer:
--   ssh root@ROUTER 'lua - 180' < dev/capture-load.lua > load.txt
-- Keep this file standalone so the same probe works across installed versions.
local nixio, fs = require "nixio", require "nixio.fs"
local minutes = tonumber(arg[1] or "2")
assert(minutes and minutes >= 1 and minutes <= 720 and minutes == math.floor(minutes),
       "duration must be a whole number of minutes from 1 to 720")
local run = os.getenv("LOOKOUT_RUN") or "/tmp/lookout"
local self = tostring(nixio.getpid())

local function read(path)
  local f = io.open(path, "r")
  if not f then return "" end
  local s = f:read("*a")
  f:close()
  return s or ""
end

local function number(s, key)
  return tonumber(("\n" .. s):match("\n" .. key .. ":?%s+(%d+)") or "")
end

-- Only output known roles. Never print arbitrary process names or arguments.
local roles = { lua = true, swconfig = true, rpcd = true, ubusd = true, ubus = true,
                dnsmasq = true, uhttpd = true }
local function role(pid, collector, name)
  if pid == collector then return "collector" end
  if name:match("^kswapd%d+$") then return "kswapd" end
  if name:match("^kworker") then return "kworker" end
  return roles[name] and name or "other"
end

local function process(pid, collector)
  local base = "/proc/" .. pid .. "/"
  -- The name can contain spaces and closing parentheses. After it, field 3
  -- (state) is a[1]. Pair the PID with field 22 (start time) across scans.
  local name, rest = read(base .. "stat"):match("^%d+ %((.*)%) (.*)$")
  if not rest then return end
  local a = {}
  for token in rest:gmatch("%S+") do
    a[#a+1] = token
    if #a == 20 then break end
  end
  if #a < 20 then return end
  local status = read(base .. "status")
  return {
    id = pid, key = pid .. "/" .. a[20], kind = role(pid, collector, name), state = a[1],
    ticks = a[12] + a[13], child = a[14] + a[15], faults = tonumber(a[10]),
    rss = number(status, "VmRSS"), anon = number(status, "RssAnon"), swap = number(status, "VmSwap")
  }
end

local function snapshot()
  local pid = read(run .. "/collector.pid"):match("^%s*(%d+)%s*$")
  local viewer = fs.stat(run .. "/viewer")
  local mem, vm = read("/proc/meminfo"), read("/proc/vmstat")
  local cpu, total = {}, 0
  -- The first eight fields already include guest time.
  for d in (read("/proc/stat"):match("^cpu%s+([^\n]+)") or ""):gmatch("%d+") do
    cpu[#cpu+1] = tonumber(d)
    total = total + tonumber(d)
    if #cpu == 8 then break end
  end
  local s = {
    total = total, idle = cpu[4], wait = cpu[5], irq = cpu[7] and cpu[6] + cpu[7],
    avail = number(mem, "MemAvailable"), free = number(mem, "SwapFree"), swap = number(mem, "SwapTotal"),
    pin = number(vm, "pswpin"), pout = number(vm, "pswpout"),
    load = read("/proc/loadavg"):match("^[%d.]+"),
    viewer = viewer and os.time() - viewer.mtime < 30 and 1 or 0,
    procs = {}, blocked = 0
  }
  for id in fs.dir("/proc") do
    if id ~= self and id:match("^%d+$") then
      local p = process(id, pid)
      if p then
        if p.state == "D" then s.blocked = s.blocked + 1 end
        s.procs[p.key] = p
        if p.kind == "collector" then s.collector = p end
      end
    end
  end
  return s
end

local function delta(a, b)
  if a and b and a >= b then return a - b end
end

local function size(p) return (p.anon or p.rss or 0) + (p.swap or 0) end

local function show(s, prev)
  local function change(k) if prev then return delta(s[k], prev[k]) end end
  local elapsed = change("total")
  local function pct(n)
    if elapsed and elapsed > 0 and n then return string.format("%.1f", 100 * n / elapsed) end
    return "-"
  end
  local busy = elapsed and change("idle") and change("wait") and elapsed - change("idle") - change("wait")
  print(os.date("!%Y-%m-%dT%H:%M:%SZ"), "viewer", s.viewer, "load1", s.load or "-",
        "busy%", pct(busy), "io_wait%", pct(change("wait")), "irq%", pct(change("irq")), "blocked", s.blocked)
  print("available_KiB", s.avail or "-", "swap_total_KiB", s.swap or "-", "swap_free_KiB", s.free or "-",
        "swap_in_pages", change("pin") or "-", "swap_out_pages", change("pout") or "-")

  local hot, mem = {}, {}
  for key, p in pairs(s.procs) do
    local old = prev and prev.procs[key]
    if old then
      p.dt, p.dc = delta(p.ticks, old.ticks), delta(p.child, old.child)
      p.df = delta(p.faults, old.faults)
      -- A quiet parent can do most of its work in short-lived helpers.
      p.peak = math.max(p.dt or 0, p.dc or 0)
      if p.peak > 0 then hot[#hot+1] = p end
    end
    if size(p) > 0 then mem[#mem+1] = p end
  end
  table.sort(hot, function(a, b) return a.peak > b.peak end)
  table.sort(mem, function(a, b) return size(a) > size(b) end)
  local seen = {}
  local function row(p)
    if not p or seen[p.key] then return end
    seen[p.key] = true
    print(p.kind, p.id, p.state, pct(p.dt), pct(p.dc), p.rss or "-", p.anon or "-", p.swap or "-", p.df or "-")
  end
  print("role", "pid", "state", "cpu%", "reaped_child%", "rss_KiB", "anon_KiB", "swap_KiB", "major_faults")
  if not s.collector then print("collector PID unavailable") end
  row(s.collector)
  for i = 1, 4 do row(hot[i]); row(mem[i]) end
  print("")
  io.flush()
end

local version = read("/usr/lib/lookout/VERSION"):match("^[%d%.%-r]+")
print("Lookout", version or "-", "UTC. CPU and page counters are changes since the last sample. A dash means unavailable.")
local prev
for i = 0, minutes do
  if i > 0 then nixio.nanosleep(60, 0) end
  local cur = snapshot()
  show(cur, prev)
  prev = cur
end
