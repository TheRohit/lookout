-- probes/net_proc: interface counters, the WAN address and peer, and ping.
-- Phase 2 shape; phase 3 turns it into net_p:counters() / net_p:topology() (plan section 4),
-- and phase 5 adds net_ubus next to it.
--   netdev()        -> { [ifname] = { rx, tx } }   bytes, from /proc/net/dev
--   peer(ifname)    -> point-to-point peer (PPP: the ISP's gateway), or nil
--   addr(ifname)    -> IPv4 address of the interface, or nil
--   ping(host)      -> round trip in ms, or nil
local sys = require "lookout.sys"
local readf, sh = sys.readf, sys.sh

local M = {}

function M.netdev()
  local t = {}
  for line in (readf("/proc/net/dev") or ""):gmatch("[^\n]+") do
    local ifn, rest = line:match("^%s*([%w%._%-]+):%s*(.*)$")
    if ifn then
      local f = {}; for n in rest:gmatch("%d+") do f[#f + 1] = tonumber(n) end
      t[ifn] = { rx = f[1] or 0, tx = f[9] or 0 }
    end
  end
  return t
end

function M.peer(ifname) return (sh("ifconfig " .. ifname)):match("P%-t%-P:(%S+)") end
function M.addr(ifname) return (sh("ifconfig " .. ifname)):match("inet addr:(%S+)") end

function M.ping(host)
  local o = sh("ping -c 1 -W 1 " .. host)
  return tonumber(o:match("time=([%d%.]+)"))
end

return M
