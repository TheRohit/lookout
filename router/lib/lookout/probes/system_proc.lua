-- probes/system_proc: CPU, memory, storage, uptime and load from /proc and df.
-- Phase 2 shape (plain functions, the values the v1 collector used). Phase 3 wraps this in the
-- probe interface of plan section 4 (detect/new, sys_p:sample(), sys_p:storage()).
--   cpu()          -> total jiffies, idle jiffies
--   meminfo()      -> MemTotal kB, MemAvailable kB
--   df(path)       -> { total, used, free } kB
--   rss(pid)       -> VmRSS kB of a process ("self" for us), 0 if unknown
--   uptime()       -> seconds since boot, or nil
--   loadavg()      -> 1-minute load as text, or nil
local sys = require "lookout.sys"
local readf, sh = sys.readf, sys.sh

local M = {}

function M.cpu()
  local l = (readf("/proc/stat") or ""):match("^cpu%s+([^\n]+)")
  local f = {}; for n in (l or ""):gmatch("%d+") do f[#f + 1] = tonumber(n) end
  local idle = (f[4] or 0) + (f[5] or 0); local tot = 0; for _, v in ipairs(f) do tot = tot + v end
  return tot, idle
end

function M.meminfo()
  local m = readf("/proc/meminfo") or ""
  return tonumber(m:match("MemTotal:%s*(%d+)")) or 0, tonumber(m:match("MemAvailable:%s*(%d+)")) or 0
end

function M.df(path)
  local o = sh("df -k " .. path)
  local tot, used, avail = o:match("\n%S+%s+(%d+)%s+(%d+)%s+(%d+)")
  return { total = tonumber(tot) or 0, used = tonumber(used) or 0, free = tonumber(avail) or 0 }
end

function M.rss(pid)
  local st = pid and readf("/proc/" .. pid .. "/status")
  return st and tonumber(st:match("VmRSS:%s*(%d+)")) or 0
end

function M.uptime() return tonumber((readf("/proc/uptime") or ""):match("^(%S+)")) end

function M.loadavg() return (readf("/proc/loadavg") or ""):match("^(%S+)") end

return M
