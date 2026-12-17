-- Run the standalone script unchanged against two /proc snapshots in Lua 5.1.
local T = ...
local function capture(minutes, restart)
  local sample, output = 0, {}
  local function read(path)
    local second = sample == 1
    if path == "/usr/lib/lookout/VERSION" then return "1.0.6.601-r1\n" end
    if path == "/tmp/lookout/collector.pid" then return "12\n" end
    if path == "/proc/stat" then
      return second and "cpu 130 0 10 160 10 0 0 0 5 0\n" or "cpu 100 0 0 100 10 0 0 0 2 0\n"
    end
    if path == "/proc/vmstat" then return second and "pswpin 8\npswpout 4\n" or "pswpin 1\npswpout 2\n" end
    if path == "/proc/meminfo" then return "SwapTotal: 512 kB\nSwapFree: 0 kB\n" end
    if path == "/proc/loadavg" then return "1.43 0.1 0.1 2/90 777\n" end
    if path == "/proc/12/status" then return "VmRSS: 123 kB\nRssAnon: 100 kB\nVmSwap: 50 kB\n" end
    if path == "/proc/12/stat" then
      local start = second and restart and 93 or 91
      return "12 (lua) D 1 0 0 0 0 0 0 0 " .. (second and 9 or 6) .. " 0 " ..
             (second and 25 or 5) .. " 0 0 0 0 0 1 0 " .. start
    end
    if path == "/proc/13/stat" then
      return "13 (private (name)) S 1 0 0 0 0 0 0 0 0 0 0 0 " .. (second and 10 or 0) .. " 0 0 0 1 0 60"
    end
    if path == "/proc/13/status" or path == "/proc/14/stat" then return nil end -- process exited
    error("unexpected read " .. path)
  end
  local fs = {
    stat = function() return { mtime = 990 } end,
    dir = function()
      local ids = { "12", "13", "14", "15", "self" }
      return function() return table.remove(ids, 1) end
    end
  }
  local nixio = {
    getpid = function() return 15 end,
    nanosleep = function(sec) T.eq(sec, 60); sample = sample + 1 end
  }
  local env = setmetatable({
    arg = { minutes },
    require = function(m) return assert(({ nixio = nixio, ["nixio.fs"] = fs })[m]) end,
    os = { time = function() return 1000 + sample * 60 end, date = os.date, getenv = function() end },
    io = { flush = function() end, open = function(path, mode)
      T.eq(mode, "r")
      local value = read(path)
      if value then return { read = function() return value end, close = function() end } end
    end },
    print = function(...) output[#output+1] = table.concat({...}, " ") end
  }, { __index = _G })
  local script = assert(loadfile(T.ROOT .. "/dev/capture-load.lua"))
  setfenv(script, env)()
  return table.concat(output, "\n")
end

T.test("capture load: CPU and paging deltas, child work and privacy", function()
  local out = capture("1")
  T.match(out, "1%.0%.6%.601%-r1")
  T.match(out, "viewer 1 .*blocked 1")
  T.match(out, "viewer 0 load1 1%.43 busy%% 40%.0")
  T.match(out, "swap_total_KiB 512 swap_free_KiB 0 swap_in_pages 7 swap_out_pages 2")
  T.match(out, "collector 12 D 20%.0 0%.0 123 100 50 3")
  T.match(out, "other 13 S 0%.0 10%.0")
  T.ok(not out:find("private", 1, true))
end)

T.test("capture load: PID reuse resets the baseline", function()
  local _, count = capture("1", true):gsub("collector 12 D %- %- 123 100 50 %-", "")
  T.eq(count, 2)
end)

T.test("capture load: reject invalid durations", function()
  for _, v in ipairs({ "x", "0", "1.5", "721" }) do
    local ok, err = pcall(capture, v)
    T.ok(not ok); T.match(err, "duration must be")
  end
end)
