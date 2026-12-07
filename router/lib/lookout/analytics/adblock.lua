-- analytics/adblock: ad blocker status for state.adblock (adblock.sh writes <run>/adblock.status)
-- and the daily list refresh around 4 AM.
-- Public: init(L); tick(t); ab (the status table, replaced every tick)
local sys = require "lookout.sys"
local Days = require "lookout.analytics.days"
local readf = sys.readf

local M = { ab = { on = false } }
local L, P, BASE, RUN, DATA, ONESHOT, SCRIPTENV
function M.init(L_)
  L, P = L_, L_.P
  BASE, RUN, DATA, ONESHOT, SCRIPTENV = L.cfg.base, L.cfg.run_dir, L.cfg.data_dir, L.cfg.oneshot, L.SCRIPTENV
end

local ab_try = 0
local function adblock_tick(t)
  local s, allow = {}, {}
  for k, v in (readf(RUN .. "/adblock.status") or ""):gmatch("(%w+)=([^\n]*)") do s[k] = v end
  for x in (readf(DATA .. "/adblock.allow") or ""):gmatch("[^\n]+") do allow[#allow + 1] = x end
  local top = {}
  for d, n in pairs(Days.DAY.blk or {}) do top[#top + 1] = { d, n } end
  table.sort(top, function(a, b) return a[2] > b[2] end); while #top > 10 do table.remove(top) end
  local upd = tonumber(s.updated or "")
  M.ab = { on = readf(DATA .. "/adblock.on") ~= nil, count = tonumber(s.count or "") or 0, updated = upd, busy = s.busy == "1",
         msg = (s.msg and s.msg ~= "") and s.msg or nil, allow = allow, today = P.today.blocked or 0, top = top }
  if M.ab.on and not M.ab.busy and not ONESHOT and t - ab_try > 1800 and
     (not upd or t - upd > 172800 or (t - upd > 72000 and sys.date("%H") == "04")) then
    ab_try = t; sys.exec(SCRIPTENV .. BASE .. "/adblock.sh update </dev/null >/dev/null 2>&1 &")
  end
end
M.tick = adblock_tick

return M
