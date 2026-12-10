-- lans: every network on the LAN side of a router ("every network", round A of several access
-- points). A stock OpenWrt router is often the gateway for more than its main LAN: a guest bridge
-- (br-guest), VLANs on the LAN bridge (br-lan.20, br-lan.30), each with its own Wi-Fi names on
-- access points behind a switch. lookoutd reads neighbours on all of them; this module says which
-- networks those are and which one an address belongs to. Pure: the networks come from the net
-- probe's topology (net_ubus), nothing here reads the system. The vendor path (net_proc: one LAN)
-- and an access point never use it: lookoutd reads only cfg.lan there, as before.
--
--   MAX_NETS   networks followed (the main LAN and 15 others)
--   PER_NET    IPv4 neighbours kept per network other than the main one
--   V6ONLY     devices kept that have IPv6 addresses only (keyed by MAC), all networks together
--   list(segments, lan) -> nets | nil
--       segments: net_p:topology().segments; lan: cfg.lan (the main LAN's device).
--       nets = { { id, ifname, ip4, mask4, main }, ..., byif = { [ifname] = net } }, the main LAN
--       first. A segment counts when it is on the LAN side (role not vpn or uplink, and not
--       marked not_lan by net_ubus: a WAN-zone interface that is not the chosen WAN, a container
--       bridge, a zone that forwards nowhere and gets no DHCP), this box has an address on it
--       (IPv4, or an IPv6 prefix: a segment without one is only bridged here) and its device name
--       is one a command line may carry. The main LAN is in the list even when the topology does
--       not name it (id "lan"); nil without a main LAN.
--   inside(net, ip) -> bool     ip (dotted IPv4) is inside the network's IPv4 subnet
--   find(nets, ip) -> net|nil   the network whose IPv4 subnet holds ip (the longest prefix when
--                               subnets overlap: 10.5.0.0/24 inside the main LAN's 10.0.0.0/8)
--   wifi_segment(L, ifname, mac) -> id   the network of a Wi-Fi interface (the wifi probe's bss
--                               segment), else the one the device was read on, else "lan"
--   key(L, mac) -> key | nil    what the per-device tables (connections, lookups, rates) are keyed
--                               by: the IPv4 address, else the MAC of a device seen only over IPv6
--   mac(L, key) -> mac | nil    the other way round
--   unrelay(neigh, lease4, relays?) -> neigh   the devices behind a repeater that relays (relayd, OpenWrt's
--                               "relay bridge"): it answers ARP for every device behind it with
--                               its own MAC, so the neighbour table holds that one MAC for several
--                               IPv4 addresses, and they would read as one device (and, when the
--                               repeater is a named access point, vanish with it). DHCP passes
--                               through it untouched, so this router's own lease for such an
--                               address names the device's real MAC. An entry is given that MAC
--                               when its MAC holds two or more addresses on its interface, the
--                               lease for its address names another MAC, and that MAC has no
--                               neighbour entry of its own (a device met directly is never
--                               renamed by a lease). The entry is a copy with relay = the MAC it
--                               was read with. neigh: hosts probe neighbours (ip, mac, ifname,
--                               state); lease4: mac -> IPv4 address (lookoutd's L.lease4). relays
--                               (lookoutd's L.relays, filled in here): the MACs found relaying
--                               once, which count as relays from then on (one device left behind
--                               a repeater whose own entry has gone is still renamed). "Its own
--                               entry" is one at an address no lease gives to another MAC. The
--                               list itself comes back when nothing is relayed.
local M = { MAX_NETS = 16, PER_NET = 512, V6ONLY = 256 }

local function n4(ip)
  if type(ip) ~= "string" then return nil end
  local a, b, c, d = ip:match("^(%d+)%.(%d+)%.(%d+)%.(%d+)$")
  if not d then return nil end
  a, b, c, d = tonumber(a), tonumber(b), tonumber(c), tonumber(d)
  if a > 255 or b > 255 or c > 255 or d > 255 then return nil end
  return ((a * 256 + b) * 256 + c) * 256 + d
end

local SKIP = { vpn = true, uplink = true }
local SAFE = "^[%w][%w%._%-]*$"

function M.list(segments, lan)
  if type(lan) ~= "string" then return nil end
  if type(segments) ~= "table" then segments = {} end
  local nets, byif = {}, {}
  local function add(g, main)
    local ip, len = g.ip4, tonumber(g.mask4)
    if not len and type(g.cidr4) == "string" then len = tonumber(g.cidr4:match("/(%d+)$")) end
    local base = n4(ip)
    local net = { id = g.id, ifname = g.ifname, ip4 = ip, mask4 = len, main = main or nil }
    if base and len and len >= 8 and len <= 32 then
      local size = 2 ^ (32 - len)
      net.lo = math.floor(base / size) * size; net.hi = net.lo + size - 1
    end
    nets[#nets + 1] = net; byif[g.ifname] = net
  end
  -- the main LAN first, whatever order the probe gave
  for _, g in ipairs(segments) do
    if type(g) == "table" and g.ifname == lan and type(g.id) == "string" then add(g, true); break end
  end
  if not nets[1] then add({ id = "lan", ifname = lan }, true) end
  for _, g in ipairs(segments) do
    if type(g) == "table" and type(g.id) == "string" and type(g.ifname) == "string" and g.ifname ~= lan and not byif[g.ifname]
       and g.ifname:match(SAFE) and #g.ifname <= 32 and not SKIP[g.role] and not g.not_lan
       and (n4(g.ip4) or (type(g.prefixes6) == "table" and #g.prefixes6 > 0)) and #nets < M.MAX_NETS then
      add(g, false)
    end
  end
  nets.byif = byif
  return nets
end

function M.inside(net, ip)
  local a = net and net.lo and n4(ip)
  return a ~= nil and a >= net.lo and a <= net.hi
end

function M.find(nets, ip)
  if not nets or type(ip) ~= "string" or not ip:find(".", 1, true) then return nil end
  local a = n4(ip)
  if not a then return nil end
  local best
  for _, g in ipairs(nets) do
    if g.lo and a >= g.lo and a <= g.hi and (not best or g.hi - g.lo < best.hi - best.lo) then best = g end
  end
  return best
end

function M.wifi_segment(L, ifname, mac)
  -- (ifname nil: a station of another access point, whose interfaces are not this router's)
  for _, r in ipairs(ifname and L.rad or {}) do
    for _, b in ipairs(r.bss or {}) do if b.ifname == ifname and b.segment then return b.segment end end
  end
  return (L.netof and L.netof[mac]) or "lan"
end

function M.key(L, mac)
  local ip = L.mac2ip and L.mac2ip[mac]
  if ip then return ip end
  if L.v6only and L.v6only[mac] then return mac end
  return nil
end

local function counted(n)
  return type(n) == "table" and type(n.mac) == "string" and type(n.ip) == "string" and n.state ~= "incomplete" and n.state ~= "failed"
end
function M.unrelay(neigh, lease4, relays)
  if type(neigh) ~= "table" or type(lease4) ~= "table" then return neigh end
  local per, many = {}, false
  for _, n in ipairs(neigh) do
    if counted(n) then
      local k = tostring(n.ifname) .. " " .. n.mac
      per[k] = (per[k] or 0) + 1
      if per[k] > 1 or (relays and relays[n.mac]) then many = true end
    end
  end
  if not many then return neigh end
  local owner = {}
  for mac, ip in pairs(lease4) do if type(mac) == "string" and type(ip) == "string" then owner[ip] = mac:lower() end end
  -- met directly: an entry of its own that no lease contradicts (a stale one at an address
  -- leased to another device since does not count)
  local direct = {}
  for _, n in ipairs(neigh) do
    if counted(n) and (owner[n.ip] == nil or owner[n.ip] == n.mac) then direct[n.mac] = true end
  end
  local out = {}
  for i, n in ipairs(neigh) do
    local relay = counted(n) and (per[tostring(n.ifname) .. " " .. n.mac] > 1 or (relays and relays[n.mac]))
    local real = relay and owner[n.ip] or nil
    if real and real ~= n.mac and not direct[real] then
      out[i] = { ip = n.ip, mac = real, ifname = n.ifname, state = n.state, relay = n.mac }
      if relays then relays[n.mac] = true end
    else
      out[i] = n
    end
  end
  return out
end

function M.mac(L, key)
  if key == nil then return nil end
  local m = L.ip2mac and L.ip2mac[key]
  if m then return m end
  if L.v6only and L.v6only[key] then return key end
  return nil
end

return M
