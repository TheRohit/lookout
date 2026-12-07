-- probes/fw_iptables: device blocks as an iptables / ip6tables chain hooked into FORWARD.
-- Phase 3 turns it into fw_p:sync(macs) / block / unblock (plan section 4); phase 5 adds fw_nft.
-- api.lua still adds and removes single rules itself (same chain name, cfg.fw_chain).
--   sync(chain, blocked)   create the chain if needed, hook it first in FORWARD, and make its
--                          rules equal to `blocked` (mac -> true). Run once at startup.
local sys = require "lookout.sys"

local M = {}

local function ipt(args) sys.exec("iptables " .. args .. " 2>/dev/null; ip6tables " .. args .. " 2>/dev/null") end

function M.sync(CHAIN, blocked)
  ipt("-N " .. CHAIN)
  sys.exec("iptables -C FORWARD -j " .. CHAIN .. " 2>/dev/null || iptables -I FORWARD 1 -j " .. CHAIN)
  sys.exec("ip6tables -C FORWARD -j " .. CHAIN .. " 2>/dev/null || ip6tables -I FORWARD 1 -j " .. CHAIN)
  ipt("-F " .. CHAIN)
  for mac in pairs(blocked) do ipt("-A " .. CHAIN .. " -m mac --mac-source " .. mac .. " -j DROP") end
end

return M
