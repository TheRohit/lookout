-- analytics/reboots: router restarts, checked once at startup. A vendor reboot log (profile
-- module hook `reboots()`: every restart with its time and reason) becomes events with their
-- real time (crash_p:reboots()); on firmware without one, a fresh boot we haven't seen still gets an event. The
-- kernel keeps the last crash in pstore (probes/crash_pstore.lua).
-- Public: init(L); check() (at startup, in a pcall); crashinfo() -> " Kernel crash in ..." or nil
local sys = require "lookout.sys"
local Q = require "lookout.sync.queue"
local BX = require "lookout.analytics.blackbox"
local CP = require "lookout.probes.crash_pstore"
local SP = require "lookout.probes.system_proc"
local json = sys.json
local writef = sys.writef

local M = {}
local L, P, DATA
function M.init(L_) L, P = L_, L_.P; DATA = L.cfg.data_dir end

local function crashinfo()
  local c = CP.last_crash(CP.dump())
  if not c then return nil end
  local fn, mod = c.fn, c.module
  local where = mod and L.vcall("crash_where", mod) or mod and ("the " .. mod .. " module") or "the kernel"
  return string.format(" Kernel crash in %s%s.", where, fn and (", function " .. fn) or "")
end
local function reboot_events()
  local up = SP.uptime() or 1e9
  local boot = math.floor(sys.time() - up)
  local since, new, newest = P.reboot_ts or (sys.time() - 7 * 86400), {}, P.reboot_ts or 0
  for _, r in ipairs(L.probes.crash:reboots() or {}) do   -- { ts, kind, text }
    local e = { r.ts, { r.kind, r.text } }
    if e[1] > since then new[#new + 1] = e end
    if e[1] > newest then newest = e[1] end
  end
  -- firmware without that log: a fresh boot we haven't seen still gets an event
  if up < 900 and P.boot and math.abs(P.boot - boot) > 120 then
    local logged = false
    for _, e in ipairs(new) do if math.abs(e[1] - boot) < 1800 then logged = true end end
    if not logged then new[#new + 1] = { boot, { "reboot", "Router restarted." } } end
  end
  P.boot, P.reboot_ts = boot, newest
  table.sort(new, function(x, y2) return x[1] < y2[1] end)
  local last = new[#new]
  local latest_crash
  for _, e in ipairs(new) do if e[2][1] == "crash" then latest_crash = e[1] end end
  local summary = BX.archive(latest_crash, boot)
  if #new == 0 then if summary then writef(DATA .. "/hist.json", json.stringify(P)) end; return end
  for _, e in ipairs(new) do
    local text = e[2][2]
    -- pstore only holds the latest crash, so its details go on the latest crash entry
    if e == last and e[2][1] == "crash" and up < 3600 then text = text .. (crashinfo() or "") .. (summary or "") end
    P.events[#P.events + 1] = { e[1], "router", e[2][1], text }
    Q.uprow("events", e[1], "router", e[2][1], text)
  end
  table.sort(P.events, function(x, y2) return x[1] < y2[1] end)
  while #P.events > 400 do table.remove(P.events, 1) end
  writef(DATA .. "/hist.json", json.stringify(P))
end
M.crashinfo, M.check = crashinfo, reboot_events

return M
