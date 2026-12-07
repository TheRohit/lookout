-- Airtel vendor module: the firmware's restart log. /tmp/app/rebootHistory has one line per
-- restart, "TYPE DETAIL 2026-12-05T15:00:00" with times in UTC; each becomes an event with
-- its real time and a reason in plain words (lookoutd.lua reboot_events()).
local sys = require "lookout.sys"
local M = { name = "reboot log", cap = "reboot_log" }
local PATH = "/tmp/app/rebootHistory"

M.REASONS = {
  EXCEP_REBOOT = { "crash", "Router crashed and restarted." },
  HACHI_ZYXEL_WATCH_DOG_REBOOT = { "crash", "Router restarted by its watchdog after a system service stopped responding." },
  POWER_REBOOT = { "reboot", "Router restarted after a power cut or a press of the power button." },
  TR369_EVENT_REBOOT = { "reboot", "Router restarted remotely by the internet provider." },
  GUI_UPLOAD_CONFIG_REBOOT = { "reboot", "Router restarted after a settings upload." },
}

function M.init(ctx) PATH = ctx.cfg.reboot_log or PATH end

-- every logged restart: { { ts, { kind, text } }, ... } in file order
function M.parse(text)
  local utcoff = sys.time() - os.time(sys.date("!*t"))
  local out = {}
  for line in (text or ""):gmatch("[^\n]+") do
    local a, b, y, mo, d, h, mi, sec = line:match("^(%S+)%s+(%S+)%s+(%d+)%-(%d+)%-(%d+)T(%d+):(%d+):(%d+)")
    if a then
      local ts = os.time({ year = tonumber(y), month = tonumber(mo), day = tonumber(d), hour = tonumber(h), min = tonumber(mi), sec = tonumber(sec) }) + utcoff
      out[#out + 1] = { ts, M.REASONS[b] or M.REASONS[a] or { "reboot", "Router restarted (" .. (b ~= "N/A" and b or a) .. ")." } }
    end
  end
  return out
end

function M.reboots() return M.parse(sys.readf(PATH)) end

return M
