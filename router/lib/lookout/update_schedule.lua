-- Only the clock and version checks run in the collector every minute.
-- The release parser and installer stay in the CLI and API.
local M = {}
M.FIRST_MIN, M.FIRST_MAX = 600, 1200   -- 10 to 20 minutes after the collector starts
M.EVERY, M.RETRY = 21600, 3600          -- then every 6 hours; an hour after a failure
M.SANE = 1700000000                     -- a clock before this (no NTP yet) never checks

function M.ver(s)
  local a, b, c, d, pre = tostring(s or ""):match("^%s*v?(%d+)%.(%d+)%.(%d+)%.?(%d*)%-?([%w%.%-]*)%s*$")
  if not a then return nil end
  local t = { tonumber(a), tonumber(b), tonumber(c), tonumber(d) or 0 }
  if pre and pre ~= "" and not pre:match("^r%d+$") then t.pre = pre end
  return t
end

-- n: anything that differs between routers (the clock plus the process id); not math.random,
-- whose sequence is the collector's
function M.first_delay(n) return M.FIRST_MIN + math.floor(tonumber(n) or 0) % (M.FIRST_MAX - M.FIRST_MIN + 1) end

function M.due(doc, now, first)
  if not now or now < M.SANE then return false end
  local tried = type(doc) == "table" and tonumber(doc.tried) or nil
  if not tried then return now >= (first or now) end
  if tried > now + 300 then return true end   -- the clock stepped back (NTP after a reboot)
  return now - tried >= (doc.status == "error" and M.RETRY or M.EVERY)
end

return M
