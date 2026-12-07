-- probes/hosts_neigh: who is on the LAN. /etc/hosts names, the ARP table, IPv6 neighbours.
-- Phase 2 shape; phase 3 maps it to hosts_p:neighbours() / hosts_p:leases() (plan section 4),
-- phase 5 adds DHCP leases and the bridge FDB.
--   hosts()                -> ip2name (IPv4 -> name), v6 (IPv6 -> name)
--   arp(dev, lan4)         -> mac2ip, ip2mac  (entries on `dev` whose IPv4 matches the Lua pattern lan4)
--   neigh6(dev)            -> { { addr, mac } }  in the order `ip -6 neigh` prints them
--   parse_hosts(text) parse_arp(text, dev, lan4) parse_neigh6(text)    the parsers alone (tests)
local sys = require "lookout.sys"
local readf, sh = sys.readf, sys.sh

local M = {}

function M.parse_hosts(text)
  local ip2name, v6 = {}, {}
  for line in text:gmatch("[^\n]+") do
    local ip, n = line:match("^(%S+)%s+(%S+)")
    if ip and n and not ip:match("^#") then
      if ip:find(":") then v6[ip] = n else ip2name[ip] = n end
    end
  end
  return ip2name, v6
end
function M.hosts() return M.parse_hosts(readf("/etc/hosts") or "") end

function M.parse_arp(text, lan, lan4)
  local mac2ip, ip2mac = {}, {}
  for line in text:gmatch("[^\n]+") do
    local ip, flags, mac, dev = line:match("^(%S+)%s+%S+%s+(%S+)%s+(%S+)%s+%S+%s+(%S+)")
    if ip and dev == lan and mac ~= "00:00:00:00:00:00" and ip:match(lan4) then
      mac2ip[mac] = ip; ip2mac[ip] = mac
    end
  end
  return mac2ip, ip2mac
end
function M.arp(lan, lan4) return M.parse_arp(readf("/proc/net/arp") or "", lan, lan4) end

function M.parse_neigh6(text)
  local l = {}
  for line in text:gmatch("[^\n]+") do
    local a, m = line:match("^(%S+) .-lladdr (%x%x:%x%x:%x%x:%x%x:%x%x:%x%x)")
    if a then l[#l + 1] = { a, m } end
  end
  return l
end
function M.neigh6(dev) return M.parse_neigh6(sh("ip -6 neigh show dev " .. dev)) end

return M
