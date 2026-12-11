-- analytics/events: the event list (P.events, newest 400) that the Events page shows; every
-- event is also queued for the cloud sync.
-- Public: init(L); event(mac, kind, text)
local sys = require "lookout.sys"
local U = require "lookout.util"
local Q = require "lookout.sync.queue"
local ring, now = U.ring, sys.now

local M = {}
local P, privacy
function M.init(L) P, privacy = L.P, L.privacy end

local function event(mac, kind, text)
  if privacy and privacy[mac] then return end
  ring(P.events, { math.floor(now()), mac, kind, text }, 400)
  Q.uprow("events", math.floor(now()), mac, kind, text)
end
M.event = event

return M
