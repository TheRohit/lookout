-- probes/net_ubus: WAN(s), local segments and interface counters on stock OpenWrt, from netifd
-- (`ubus call network.interface dump`, `ubus call network.device status`), the firewall zones
-- and DHCP pools in UCI, and /proc/net/dev. Plan section 4 "network", 6.3, 16.4, 16.12.
--
--   detect(ctx) -> score, reason       80 when the interface dump answers, else 0
--   new(ctx) -> net_p
--     net_p:topology() -> {
--       mode = "router" | "ap",          ap: no WAN-zone uplink (access point, bridge, mesh node)
--       why = nil | "wan_down" | "via_lan" | "no_wan",
--       wan = <wan> | nil,               the primary WAN (a copy of wans[1]); nil in AP mode
--       wans = { <wan>, ... },           every WAN-role interface, ranked by route metric
--       uplink = <wan> | nil,            AP mode: the LAN interface holding the default route
--       segments = { <segment>, ... } }  local networks, main LAN first
--     <wan> = { id, ifname, l3_ifname, phys_ifname, proto, kind, vlan, up, since, ip4, mask4, ip6,
--               prefix6, gateway, gateway6, peer, dns = {}, metric, zone, id6, primary }
--       id = netifd name ("wan"), ifname = l3_ifname = device holding the address ("pppoe-wan"),
--       phys_ifname = lowest device below it ("wan" under PPPoE, "eth1" under "eth1.100"),
--       kind = "pppoe" | "dhcp" | "static" | "vlan" | "mobile" | "usb" | "wifi" | "tunnel" | "dhcpv6" | <proto>
--       vlan = VLAN id when the WAN rides on a tagged device, id6 = the merged IPv6 sibling ("wan6")
--     <segment> = { id, ifname, role, zone, up, ip4, mask4, cidr4, ip6, prefixes6 = {}, dhcp, bridge, members, not_lan }
--       role = "lan" | "guest" | "vpn" | <zone name>; dhcp = true/false when UCI says, nil when unknown
--       not_lan = true: no network of devices this router serves (lans.lua leaves it out): an
--       interface in a masquerading (WAN) zone that is not the chosen WAN and gets no DHCP from
--       this router (a modem's address, an IPTV link), a container bridge (docker0, LXC and
--       libvirt bridges, Docker's br-<id>), or, with firewall zones known, one in no zone or in a
--       zone other than lan that no forwarding connects (none leaves it, none from a LAN-side
--       zone leads to it) and that gets no DHCP from this router
--     net_p:counters() -> { [ifname] = { rx_bytes, tx_bytes, rx_packets, tx_packets } }   /proc/net/dev
--     net_p:hw_bytes(dev) -> { rx, tx } | nil   the switch port's own byte counters (ethtool -S),
--                       only while hardware flow offloading is on: offloaded traffic never reaches
--                       the kernel's counters (pppoe-wan saw 0 of a 250 MB download on an MT7986)
--     net_p:sw_bytes(wan, counters, want) -> { rx, tx, port = "switch0:1" } | nil, port   the byte
--                       counters of the built-in switch's internet port (`swconfig ... get mib`).
--                       want = cfg.wan_port: "switch0:1" or "1" names the port, "off" never reads
--                       one, nil finds it when the internet interface also carries the local
--                       network (shared_wan) and the switch settings name exactly one such port.
--                       nil, "switch0:1": that port gave no counters this time
--     net_p:sw_status(wan, counters, want) -> { shared, port, how = "config" | "auto", ok }   for the doctor
--     net_p:sw_info(wan, counters) -> { ports = { { id = "switch0:1", sw, n, vlan } }, auto, shared } | nil
--                       for the setup wizard's choice of where to count the internet: the switch's
--                       ports (CPU ports left out), the port found on its own (auto, nil when none)
--                       and whether the internet interface also carries the local network; nil
--                       on a router without switch settings
--     net_p:ping(host) -> ms | nil   (net_proc.ping)
--     topology() is cached for TTL seconds (lookoutd asks every cycle); read_topology() always reads
--   pure (tests): build(dump, devstatus, fw_secs, dhcp_secs, sta_ifnames, now, serving) -> topology
--     serving: optional function, false when no DHCP server runs (asked only when it decides)
--     classify(iface, byname, dev, sta) -> kind, vlan;  phys(iface, byname, dev) -> phys_ifname, vlan
--     shared_wan(wan, counters) -> bool;  switch_wan_port(network_secs) -> switch, port
--     parse_port(text) -> switch, port;  parse_swmib(text) -> { rx, tx } | nil
--     rank(ifaces) -> default-route holders, best first;  parse_netdev(text) -> counters
local sys = require "lookout.sys"
local U = require "lookout.probes.putil"

local M = { DOMAIN = "net", SRC = "ubus", TTL = 5 }

local MOBILE = { qmi = true, mbim = true, ncm = true, modemmanager = true, ["3g"] = true, wwan = true, directip = true, hnet = false }
local TUNNEL = { wireguard = true, dslite = true, ["6in4"] = true, ["6rd"] = true, ["6to4"] = true, map = true, gre = true,
                 gretap = true, grev6 = true, grev6tap = true, ipip = true, vti = true, vti6 = true, xfrm = true, openvpn = true,
                 l2tp = true, pptp = true, vxlan = true, vxlan6 = true, sstp = true, ["464xlat"] = true, relay = false }
local PPP = { pppoe = true, pppoa = true, ppp = true }

------------------------------------------------------------------ helpers
local function first_addr(l) return type(l) == "table" and type(l[1]) == "table" and l[1] or nil end

-- default routes of an interface: has4, has6, lowest metric (nil if none)
local function defaults(i)
  local has4, has6, metric = false, false, nil
  for _, r in ipairs(type(i.route) == "table" and i.route or {}) do
    if tonumber(r.mask) == 0 and (r.target == "0.0.0.0" or r.target == "::") then
      if r.target == "::" then has6 = true else has4 = true end
      local m = tonumber(r.metric) or tonumber(i.metric) or 0
      if not metric or m < metric then metric = m end
    end
  end
  return has4, has6, metric
end
M.defaults = defaults

-- the parent of a dynamic child interface (qmi/mbim/ncm create "wwan_4" / "wwan_6")
local function parent_of(i, byname)
  if not i.dynamic then return nil end
  local base = (i.interface or ""):match("^(.+)_[46]$")
  return base and byname[base] or nil
end

-- device below an interface: resolves "@alias", VLAN devices and qmi's "/dev/cdc-wdm0"
function M.phys(i, byname, dev)
  dev = dev or {}
  local d = i.device
  if type(d) == "string" and d:sub(1, 1) == "@" then
    local a = byname[d:sub(2)]
    d = a and (a.device or a.l3_device) or nil
    if type(d) == "string" and d:sub(1, 1) == "@" then d = nil end
  end
  if type(d) ~= "string" or d:sub(1, 1) == "/" or d == "" then d = i.l3_device end
  if type(d) ~= "string" then return nil, nil end
  local vlan
  for _ = 1, 3 do
    local st = dev[d] or {}
    local t = tostring(st.type or "")
    local parent, vid = d:match("^(.+)%.(%d+)$")
    if t == "8021q" or t == "8021ad" or t == "VLAN" or st.devtype == "vlan" or parent then
      vlan = vlan or tonumber(st.vid) or tonumber(vid)
      d = st.parent or parent or d
      if not (st.parent or parent) then break end
    else break end
  end
  return d, vlan
end

function M.classify(i, byname, dev, sta)
  dev = dev or {}
  local p = parent_of(i, byname or {})
  local proto = tostring((p and p.proto) or i.proto or "")
  local l3 = tostring(i.l3_device or i.device or "")
  local phys, vlan = M.phys(i, byname or {}, dev)
  local devtype = (dev[l3] or {}).devtype
  if PPP[proto] then return "pppoe", vlan end
  if MOBILE[proto] then return "mobile", vlan end
  if TUNNEL[proto] then return "tunnel", vlan end
  if l3:match("^wwan%d") or devtype == "wwan" then return "mobile", vlan end
  if l3:match("^usb%d") or l3:match("^rndis%d") then return "usb", vlan end
  if devtype == "wlan" or l3:match("^phy%d+%-sta%d+$") or (sta and sta[l3]) then return "wifi", vlan end
  if vlan and (proto == "dhcp" or proto == "static") then return "vlan", vlan end
  if proto == "dhcp" or proto == "static" or proto == "dhcpv6" then return proto, vlan end
  return proto ~= "" and proto or "unknown", vlan
end

-- interfaces holding a default route, best first (metric, then IPv4 before IPv6-only, then name)
function M.rank(ifs)
  local c = {}
  for _, i in ipairs(ifs or {}) do
    if i.up and i.l3_device ~= "lo" then
      local h4, h6, m = defaults(i)
      if h4 or h6 then c[#c + 1] = { i = i, h4 = h4, h6 = h6, m = m } end
    end
  end
  table.sort(c, function(a, b)
    if a.m ~= b.m then return a.m < b.m end
    if a.h4 ~= b.h4 then return a.h4 end
    return tostring(a.i.interface) < tostring(b.i.interface)
  end)
  return c
end

-- firewall: network name -> zone name; set of zones that masquerade (WAN-like); and the zones
-- that forwarding connects: one a forwarding leaves from (its devices reach somewhere), or one a
-- forwarding from a LAN-side zone leads to (an isolated camera zone that only lan reaches)
local function zones(fw)
  local of, wanz, fwd = {}, {}, {}
  for _, z in ipairs(U.all(fw, "zone")) do
    local name = z.o.name
    if name then
      for _, n in ipairs(U.list(z.o.network)) do of[n] = name end
      if z.o.masq == "1" or name == "wan" then wanz[name] = true end
    end
  end
  for _, f in ipairs(U.all(fw, "forwarding")) do
    local src, dest = f.o.src, f.o.dest
    if src then fwd[src] = true end
    if src and dest and not wanz[src] and not wanz[dest] then fwd[dest] = true end
  end
  return of, wanz, fwd
end

-- DHCP pool per logical interface: true (serving), false (ignore / disabled), absent = unknown
local function pools(dhcp)
  local p = {}
  for _, s in ipairs(U.all(dhcp, "dhcp")) do
    local ifn = s.o.interface or s.name
    if ifn then p[ifn] = not (s.o.ignore == "1" or s.o.dhcpv4 == "disabled") end
  end
  return p
end

local function v6info(i)
  local a = first_addr(i["ipv6-address"])
  local pf = first_addr(i["ipv6-prefix"])
  local gw6
  for _, r in ipairs(type(i.route) == "table" and i.route or {}) do
    if r.target == "::" and tonumber(r.mask) == 0 then gw6 = r.nexthop end
  end
  return a and a.address, pf and pf.address and (pf.address .. "/" .. tostring(pf.mask)) or nil, gw6
end

local function wan_entry(i, byname, dev, sta, zone_of, now)
  local a = first_addr(i["ipv4-address"])
  local gw
  for _, r in ipairs(type(i.route) == "table" and i.route or {}) do
    if r.target == "0.0.0.0" and tonumber(r.mask) == 0 then gw = r.nexthop; break end
  end
  local kind, vlan = M.classify(i, byname, dev, sta)
  local phys = M.phys(i, byname, dev)
  local ip6, prefix6, gw6 = v6info(i)
  local p = parent_of(i, byname)
  local dns = {}
  for _, d in ipairs(type(i["dns-server"]) == "table" and i["dns-server"] or {}) do dns[#dns + 1] = d end
  local _, _, metric = defaults(i)
  return {
    id = i.interface, ifname = i.l3_device or i.device, l3_ifname = i.l3_device, phys_ifname = phys,
    proto = (p and p.proto) or i.proto, kind = kind, vlan = vlan, up = i.up == true,
    since = (i.up and tonumber(i.uptime)) and (now - tonumber(i.uptime)) or nil,
    ip4 = a and a.address, mask4 = a and tonumber(a.mask), ip6 = ip6, prefix6 = prefix6,
    gateway = gw, gateway6 = gw6, peer = a and a.ptpaddress or nil, dns = dns, metric = metric,
    zone = zone_of[i.interface] or (p and zone_of[p.interface]) or nil,
  }
end

-- fold an IPv6 sibling ("wan6", same l3 device or "@wan") into a WAN entry
local function merge6(w, i)
  local ip6, prefix6, gw6 = v6info(i)
  w.ip6 = w.ip6 or ip6; w.prefix6 = w.prefix6 or prefix6; w.gateway6 = w.gateway6 or gw6
  w.id6 = w.id6 or i.interface
  for _, d in ipairs(type(i["dns-server"]) == "table" and i["dns-server"] or {}) do
    local seen = false
    for _, x in ipairs(w.dns) do if x == d then seen = true end end
    if not seen then w.dns[#w.dns + 1] = d end
  end
end

-- the bridge an L3 device sits on: itself, or the parent of a VLAN device on a VLAN-aware bridge
-- ("br-lan.99", the management address of an access point that carries several VLANs). Second
-- result: that VLAN id. nil when the device is not on a bridge (a routed port, a tunnel).
local function bridge_of(l3, dev)
  if type(l3) ~= "string" then return nil end
  local function is_br(n) return (dev[n] or {}).type == "bridge" or n:match("^br%-[^.]*$") ~= nil end
  if is_br(l3) then return l3 end
  local base, vid = l3:match("^(.+)%.(%d+)$")
  if base and is_br(base) then return base, tonumber(vid) end
  return nil
end
M.bridge_of = bridge_of

-- container bridges: Docker's docker0 and br-<12 hex>, LXC's lxcbr*, libvirt's virbr*, veth pairs
local function container(l3)
  return l3:match("^docker") or l3:match("^lxcbr") or l3:match("^virbr") or l3:match("^veth") or l3:match("^br%-%x%x%x%x%x%x%x%x%x%x%x%x$")
end

local function segment(i, zone_of, pool, dev, wanz, fwd, have_fw)
  local a = first_addr(i["ipv4-address"])
  local pf6 = {}
  for _, p in ipairs(type(i["ipv6-prefix-assignment"]) == "table" and i["ipv6-prefix-assignment"] or {}) do
    if p.address then pf6[#pf6 + 1] = p.address .. "/" .. tostring(p.mask) end
  end
  local la
  local pa = first_addr(i["ipv6-prefix-assignment"])
  if pa and type(pa["local-address"]) == "table" then la = pa["local-address"].address end
  local zone = zone_of[i.interface]
  local id = i.interface
  local role
  if TUNNEL[i.proto or ""] then role = "vpn"
  elseif zone == "lan" or (not zone and id == "lan") then role = "lan"
  elseif (zone or id):lower():find("guest", 1, true) then role = "guest"
  else role = zone or id end
  local l3 = i.l3_device or i.device
  -- bridge: this device is the bridge; bridge_dev + vlan: it is a VLAN on that bridge (the
  -- forwarding table and the member ports belong to the bridge either way: hosts_fdb)
  local br, vid = bridge_of(l3, dev)
  local st = dev[br or l3] or {}
  local members
  if type(st["bridge-members"]) == "table" then members = {}; for _, m in ipairs(st["bridge-members"]) do members[#members + 1] = m end end
  return {
    id = id, ifname = l3, role = role, zone = zone, up = i.up == true,
    ip4 = a and a.address, mask4 = a and tonumber(a.mask), cidr4 = a and U.cidr4(a.address, a.mask) or nil,
    ip6 = la, prefixes6 = pf6, dhcp = pool[id],
    bridge = (br ~= nil and br == l3) or nil, bridge_dev = br ~= l3 and br or nil, vlan = vid, members = members,
    -- (a masquerading zone this router hands out addresses on is a network of devices: some
    -- guides set masq on a kids' or guest zone)
    not_lan = ((zone and wanz and wanz[zone] and pool[id] ~= true) or container(tostring(l3 or "")) ~= nil
               or (have_fw and role ~= "vpn" and zone ~= "lan" and not (zone and fwd and fwd[zone]) and pool[id] ~= true)) or nil,
  }
end

------------------------------------------------------------------ the topology
-- dump: `network.interface dump` (table with .interface); dev: `network.device status`;
-- fw, dhcp: parsed `uci show firewall/dhcp`; sta: set of Wi-Fi client ifnames; now: Unix time
function M.build(dump, dev, fw, dhcp, sta, now, serving)
  local ifs = type(dump) == "table" and (dump.interface or dump) or {}
  dev = type(dev) == "table" and dev or {}
  now = now or 0
  local byname = {}
  for _, i in ipairs(ifs) do if i.interface then byname[i.interface] = i end end
  local zone_of, wanz, fwd = zones(fw)
  local pool = pools(dhcp)
  local have_fw = next(zone_of) ~= nil

  -- is this default-route holder really a WAN, or the LAN bridge of an access point?
  local function lan_side(i)
    local p = parent_of(i, byname)
    local z = zone_of[i.interface] or (p and zone_of[p.interface])
    if have_fw and z then return not wanz[z] end
    local l3 = i.l3_device or ""
    local bridge = (dev[l3] or {}).type == "bridge" or l3:match("^br%-") ~= nil
    return bridge and pool[i.interface] ~= true
  end

  local t = { mode = "router", wans = {}, segments = {} }
  local used = {}       -- interface name -> true once it belongs to a WAN
  local byl3 = {}       -- l3 device -> WAN entry (to merge IPv6 siblings)
  local uplink
  for _, c in ipairs(M.rank(ifs)) do
    local i = c.i
    if lan_side(i) then
      uplink = uplink or i
    else
      local l3 = i.l3_device or i.device
      local w = byl3[l3]
      if w then merge6(w, i)
      else
        w = wan_entry(i, byname, dev, sta, zone_of, now)
        t.wans[#t.wans + 1] = w; byl3[l3] = w
      end
      used[i.interface] = true
    end
  end
  if #t.wans == 0 then
    -- a WAN-zone (or "wan"-named) interface that is down: a router whose uplink is down
    local down
    for _, i in ipairs(ifs) do
      local z = zone_of[i.interface]
      if not down and i.interface ~= "loopback" and i.proto ~= "dhcpv6" and type(i.device) == "string" and i.device:sub(1, 1) ~= "@"
         and ((z and wanz[z]) or (not have_fw and i.interface == "wan")) then down = i end
    end
    -- An access point's way out is its LAN bridge (or a VLAN on it): never a tunnel or a routed
    -- port. With an unused internet port still configured (the usual way to turn a router into
    -- one) that still holds, as long as this box hands out no addresses there: a router whose
    -- line is down and whose LAN has a spare route out keeps serving DHCP, and stays a router.
    local bridged = uplink and not TUNNEL[uplink.proto or ""] and bridge_of(uplink.l3_device or uplink.device, dev) ~= nil
    -- The settings say this box hands out addresses there: only true while a DHCP server runs
    -- (the other usual way to make an access point is to switch the service off and leave the
    -- settings alone). Asked only here, where it decides.
    local served = bridged and down and pool[uplink.interface] == true
    if served and serving and serving() == false then served = false end
    if bridged and not served then
      t.mode, t.why = "ap", "via_lan"
      t.uplink = wan_entry(uplink, byname, dev, sta, zone_of, now); used[uplink.interface] = false
    elseif down then
      local w = wan_entry(down, byname, dev, sta, zone_of, now)
      w.up = false; w.since = nil
      t.wans[1] = w; used[down.interface] = true; byl3[down.l3_device or down.device or ""] = w
      t.why = "wan_down"
    elseif uplink then
      -- a routed way out that is in no WAN zone (an inner router without NAT, a relay over
      -- Wi-Fi, a tunnel as the default route): this box still routes, and that is its WAN
      local w = wan_entry(uplink, byname, dev, sta, zone_of, now)
      t.wans[1] = w; used[uplink.interface] = true; byl3[uplink.l3_device or uplink.device or ""] = w
    else
      t.mode, t.why = "ap", "no_wan"
    end
  end
  -- IPv6 siblings without a default route of their own, and aliases ("@wan")
  for _, i in ipairs(ifs) do
    if not used[i.interface] and i.up then
      local l3 = i.l3_device or i.device
      local alias = type(i.device) == "string" and i.device:sub(1, 1) == "@" and byname[i.device:sub(2)]
      local w = byl3[l3] or (alias and byl3[alias.l3_device or ""])
      if w and (i.proto == "dhcpv6" or alias or (zone_of[i.interface] and wanz[zone_of[i.interface]])) then
        merge6(w, i); used[i.interface] = true
      end
    end
  end

  for n, w in ipairs(t.wans) do w.primary = n == 1 end
  -- a copy, not the same table: luci.jsonc writes a table met twice as null
  if t.wans[1] then
    local w = U.copy(t.wans[1]); w.dns = U.copy(w.dns); t.wan = w
  end

  for _, i in ipairs(ifs) do
    if not used[i.interface] and i.interface ~= "loopback" and i.l3_device ~= "lo" and not parent_of(i, byname) then
      local s = segment(i, zone_of, pool, dev, wanz, fwd, have_fw)
      -- An access point bridges networks it has no address on (one per VLAN, each with its own
      -- Wi-Fi name; its only address is on the management one): they are its networks too.
      -- (not an alias of another interface: "lan6" on "@lan" is the same network as "lan")
      local alias = type(i.device) == "string" and i.device:sub(1, 1) == "@"
      local bridged = t.mode == "ap" and (s.bridge or s.bridge_dev) and not TUNNEL[i.proto or ""] and not alias
      s.bare = not (s.ip4 or #s.prefixes6 > 0) or nil
      if not s.bare or bridged then t.segments[#t.segments + 1] = s end
    end
  end
  -- ... and not a second name for a device that is already listed
  do
    local named, keep = {}, {}
    for _, s in ipairs(t.segments) do if not s.bare and s.ifname then named[s.ifname] = true end end
    for _, s in ipairs(t.segments) do
      if not (s.bare and s.ifname and named[s.ifname]) then keep[#keep + 1] = s; if s.ifname then named[s.ifname] = true end end
      s.bare = nil
    end
    t.segments = keep
  end
  local rank = { lan = 1, guest = 2, vpn = 4 }
  -- access point: the network that leads to the main router first (the settings take the first
  -- one as "the LAN"), then the others it has an address on, then the ones it only bridges
  local ap = t.mode == "ap"
  local first = ap and t.uplink and t.uplink.id or nil
  -- (when the way out is an IPv6 sibling, "lan6", the network is the one with the IPv4 address
  -- on the same device)
  if first then
    local hit
    for _, s in ipairs(t.segments) do if s.id == first and s.ip4 then hit = s.id end end
    if not hit then for _, s in ipairs(t.segments) do if not hit and s.ip4 and s.ifname == t.uplink.ifname then hit = s.id end end end
    first = hit or first
  end
  table.sort(t.segments, function(a, b)
    if first and (a.id == first) ~= (b.id == first) then return a.id == first end
    if ap and (a.ip4 ~= nil) ~= (b.ip4 ~= nil) then return a.ip4 ~= nil end
    if (a.id == "lan") ~= (b.id == "lan") then return a.id == "lan" end
    local ra, rb = rank[a.role] or 3, rank[b.role] or 3
    if ra ~= rb then return ra < rb end
    return tostring(a.id) < tostring(b.id)
  end)
  return t
end

------------------------------------------------------------------ counters
function M.parse_netdev(text)
  local t = {}
  for line in (text or ""):gmatch("[^\n]+") do
    local ifn, rest = line:match("^%s*([%w%._%-@]+):%s*(.*)$")
    if ifn then
      local f = {}
      for n in rest:gmatch("%d+") do f[#f + 1] = tonumber(n) end
      if #f >= 10 then t[ifn] = { rx_bytes = f[1], rx_packets = f[2], tx_bytes = f[9], tx_packets = f[10] } end
    end
  end
  return t
end

-- `ethtool -S` of a switch port: its hardware MIB byte counters (mt7530/mt7531: RxBytes TxBytes;
-- qca8k: RxGoodByte TxByte; b53: RxOctets TxOctets). Names other drivers use for software counts
-- (rx_bytes) are not read. nil when the port has none of them.
M.HW_NAMES = { { "RxBytes", "TxBytes" }, { "RxGoodByte", "TxByte" }, { "RxOctets", "TxOctets" } }
-- drivers whose rx_bytes/tx_bytes in `ethtool -S` are the MAC's own counters (a WAN straight on a
-- MediaTek GMAC, e.g. eth1 on MT7981/MT7986 boards); elsewhere those names are the netdev's
M.HW_DRIVERS = { mtk_soc_eth = { "rx_bytes", "tx_bytes" } }
function M.parse_ethtool(text, driver)
  local v = {}
  for k, n in (text or ""):gmatch("\n%s*([%w_]+):%s*(%d+)") do v[k] = tonumber(n) end
  local names = M.HW_NAMES
  if driver and M.HW_DRIVERS[driver] then names = { M.HW_DRIVERS[driver] } end
  for _, p in ipairs(names) do
    if v[p[1]] and v[p[2]] then return { rx = v[p[1]], tx = v[p[2]] } end
  end
  return nil
end

------------------------------------------------------------------ the internet port of a built-in switch
-- A box whose switch hangs off one Ethernet device (swconfig: eth0, with eth0.1 for the local
-- network and eth0.2 for the internet) can carry the internet untagged on that device itself
-- (WAN = eth0, LAN = eth0.1). eth0's own counters then hold both sides: every byte that comes
-- in from the internet leaves again toward the local network through the same device, so
-- received and sent are the same figure. The switch still counts each port.

-- does the internet interface carry VLAN devices of its own (eth0 with eth0.1 next to it)?
function M.shared_wan(wan, nd)
  if type(wan) ~= "string" or wan == "" or type(nd) ~= "table" then return false end
  for k in pairs(nd) do
    if type(k) == "string" and #k > #wan + 1 and k:sub(1, #wan + 1) == wan .. "." and k:sub(#wan + 2):match("^%d+$") then return true end
  end
  return false
end

-- "switch0:1" -> "switch0", 1;  "1" -> "switch0", 1;  anything else -> nil
function M.parse_port(v)
  if type(v) ~= "string" then return nil end
  local sw, n = v:match("^([%w_%-]+):(%d+)$")
  if not sw then sw, n = "switch0", v:match("^(%d+)$") end
  n = tonumber(n)
  if not n or n > 99 then return nil end
  return sw, n
end

-- The internet port from the switch settings (`uci show network`, switch_vlan sections): the
-- VLAN that reaches the CPU untagged while another VLAN of the same switch reaches it tagged,
-- when that VLAN has exactly one other port. More than one such VLAN, or more ports in it
-- (an IPTV box bridged in): nil, the owner names the port (wan_port).
function M.switch_wan_port(secs)
  local vlans, tagged = {}, {}
  for _, s in ipairs(U.all(secs, "switch_vlan")) do
    local sw = s.o.device
    if type(sw) == "string" and sw:match("^[%w_%-]+$") then
      local v = { sw = sw, ports = {} }
      for _, p in ipairs(U.list(s.o.ports)) do
        local n, flag = tostring(p):match("^(%d+)([tu%*]*)$")
        if n then
          local t = flag:find("t", 1, true) ~= nil
          v.ports[#v.ports + 1] = { n = tonumber(n), tagged = t }
          if t then tagged[sw .. ":" .. n] = true end
        end
      end
      vlans[#vlans + 1] = v
    end
  end
  local sw, port, n = nil, nil, 0
  for _, v in ipairs(vlans) do
    local cpu, others, other = 0, 0, nil
    for _, p in ipairs(v.ports) do
      if not p.tagged and tagged[v.sw .. ":" .. p.n] then cpu = cpu + 1 else others = others + 1; other = p.n end
    end
    if cpu == 1 and others == 1 then sw, port, n = v.sw, other, n + 1 end
  end
  if n ~= 1 then return nil end
  return sw, port
end

-- `swconfig dev <switch> port <n> get mib`: "RxGoodByte  : 1234 (1.2 KiB)" / "TxByte      : 99"
-- (ar8xxx), TxBytes/RxBytes (mt7530), RxOctets/TxOctets (b53): the names of HW_NAMES. ar8xxx
-- prints "No MIB data" for a port that has counted nothing yet (no cable since start): 0 and 0.
-- every port of the built-in switches the settings name, in port order: { id, sw, n, vlan }. The
-- CPU's ports are left out: a port tagged in any VLAN, or one that is in every VLAN of its switch
-- (when it has two or more). A trunk port tagged toward another box is left out too.
function M.switch_ports(secs)
  local tagged, seen, out, nv, inv = {}, {}, {}, {}, {}
  local vl = U.all(secs, "switch_vlan")
  for _, s in ipairs(vl) do
    local sw = type(s.o.device) == "string" and s.o.device or nil
    if sw then nv[sw] = (nv[sw] or 0) + 1 end
    local here = {}
    for _, p in ipairs(U.list(s.o.ports)) do
      local n, flag = tostring(p):match("^(%d+)([tu%*]*)$")
      if n and sw then
        local id = sw .. ":" .. tonumber(n)
        if flag:find("t", 1, true) then tagged[id] = true end
        if not here[id] then here[id] = true; inv[id] = (inv[id] or 0) + 1 end
      end
    end
  end
  for id, c in pairs(inv) do local sw = id:match("^(.*):"); if nv[sw] >= 2 and c == nv[sw] then tagged[id] = true end end
  for _, s in ipairs(vl) do
    local sw = s.o.device
    if type(sw) == "string" and sw:match("^[%w_%-]+$") and #sw <= 24 then
      for _, p in ipairs(U.list(s.o.ports)) do
        local n = tonumber(tostring(p):match("^(%d+)[tu%*]*$"))
        local id = n and n <= 99 and (sw .. ":" .. n)
        if id and not tagged[id] and not seen[id] then
          seen[id] = true
          out[#out + 1] = { id = id, sw = sw, n = n, vlan = tonumber(s.o.vlan) }
        end
      end
    end
  end
  table.sort(out, function(a, b) if a.sw ~= b.sw then return a.sw < b.sw end; return a.n < b.n end)
  return out
end

function M.parse_swmib(text)
  if (text or ""):find("No MIB data", 1, true) then return { rx = 0, tx = 0 } end
  local v = {}
  for k, n in ("\n" .. (text or "")):gmatch("\n%s*([%w_]+)%s*:%s*(%d+)") do v[k] = tonumber(n) end
  for _, p in ipairs(M.HW_NAMES) do
    if v[p[1]] and v[p[2]] then return { rx = v[p[1]], tx = v[p[2]] } end
  end
  return nil
end

------------------------------------------------------------------ probe
function M.detect()
  local d = sys.ubus("network.interface", "dump")
  if type(d) == "table" and type(d.interface) == "table" then return 80, "netifd interface dump" end
  return 0, "no netifd on ubus"
end

-- Wi-Fi client (sta) interfaces from `network.wireless status`, as a set
function M.sta_ifnames(w)
  local s = {}
  for _, r in pairs(type(w) == "table" and w or {}) do
    for _, i in ipairs(type(r) == "table" and type(r.interfaces) == "table" and r.interfaces or {}) do
      local c = type(i.config) == "table" and i.config or {}
      if i.ifname and c.mode == "sta" then s[i.ifname] = true end
    end
  end
  return s
end

function M.new()
  local o = {}
  -- lookoutd asks every cycle; netifd state is re-read at most every TTL seconds
  local cache, at
  function o:topology()
    local now = sys.time()
    if cache and at and now - at >= 0 and now - at < M.TTL then return cache end
    local t, err = self:read_topology()
    if t then cache, at = t, now end
    return t, err
  end
  function o:read_topology()
    local dump = sys.ubus("network.interface", "dump")
    if type(dump) ~= "table" then return nil, "network.interface dump failed" end
    local dev = sys.ubus("network.device", "status")
    local fw = U.uci(sys.uci_show("firewall"))
    local dhcp = U.uci(sys.uci_show("dhcp"))
    -- the wireless status is only needed to recognise a Wi-Fi client uplink
    local sta
    for _, c in ipairs(M.rank(dump.interface)) do
      local l3 = c.i.l3_device or ""
      local dt = type(dev) == "table" and dev[l3] and dev[l3].devtype
      if (c.i.proto == "dhcp" or c.i.proto == "static") and dt ~= "ethernet" and dt ~= "dsa" and dt ~= "vlan" and dt ~= "bridge" then
        sta = M.sta_ifnames(sys.ubus("network.wireless", "status")); break
      end
    end
    -- is anything handing out IPv4 addresses: dnsmasq, or odhcpd when it is the main DHCP server
    local function serving()
      if sys.sh("pidof dnsmasq"):match("%d") then return true end
      local od = (U.all(dhcp, "odhcpd")[1] or {}).o or {}
      return od.maindhcp == "1" and sys.sh("pidof odhcpd"):match("%d") ~= nil
    end
    return M.build(dump, dev, fw, dhcp, sta, sys.time(), serving)
  end
  function o:counters()
    local d = sys.readf("/proc/net/dev")
    if not d then return nil, "no /proc/net/dev" end
    return M.parse_netdev(d)
  end
  -- hardware flow offloading sends traffic past the netdev counters; the port's own counters
  -- (ethtool -S) still see it. Settings re-read every 60 s; a port without readable counters is
  -- not asked again for 10 minutes.
  local hw = { on = false, at = -1e9, tool = false, bad = {}, driver = {} }
  local function hw_settings(now)
    if now - hw.at <= 60 then return end
    hw.at = now
    hw.on = sys.sh("uci -q get firewall.@defaults[0].flow_offloading_hw"):match("^%s*1") ~= nil
    hw.tool = hw.on and (sys.exists("/usr/sbin/ethtool") or sys.exists("/sbin/ethtool")) or false
  end
  -- { offload = bool, ethtool = bool } for the doctor
  function o:hw_status() hw_settings(sys.time()); return { offload = hw.on, ethtool = hw.tool } end
  function o:hw_bytes(dev)
    if type(dev) ~= "string" or not dev:match("^[%w%._%-]+$") then return nil end
    local now = sys.time()
    hw_settings(now)
    if not (hw.on and hw.tool) or (hw.bad[dev] and now - hw.bad[dev] < 600) then return nil end
    if hw.driver[dev] == nil then hw.driver[dev] = sys.sh("ethtool -i " .. dev .. " 2>/dev/null"):match("driver:%s*(%S+)") or false end
    local r = M.parse_ethtool("\n" .. sys.sh("ethtool -S " .. dev .. " 2>/dev/null"), hw.driver[dev] or nil)
    if not r then hw.bad[dev] = now; hw.driver[dev] = nil end
    return r
  end
  -- The internet port of a built-in switch (see shared_wan above). The port is looked for at
  -- most once a minute; one that gives no counters is not asked again for 10 s.
  local swp = { at = -1e9, bad = {} }
  local function sw_port(wan, nd, want, now)
    if want == "off" then return nil end
    local sw, port = M.parse_port(want)
    if sw then return sw, port, "config" end
    if not M.shared_wan(wan, nd) then return nil end
    if swp.wan ~= wan or now - swp.at > 60 or now < swp.at then
      swp.wan, swp.at = wan, now
      local secs = U.uci(sys.uci_show("network"))
      -- (no switch settings at all: a VLAN on a DSA port or a plain Ethernet device, which is
      -- no shared switch)
      swp.has = #U.all(secs, "switch_vlan") > 0
      swp.sw, swp.port = M.switch_wan_port(secs)
    end
    return swp.sw, swp.port, "auto", swp.has
  end
  function o:sw_bytes(wan, nd, want)
    local now = sys.time()
    local sw, port = sw_port(wan, nd, want, now)
    if not sw then return nil end
    local id = sw .. ":" .. port
    if swp.bad[id] and now - swp.bad[id] >= 0 and now - swp.bad[id] < 10 then return nil, id end
    local r = M.parse_swmib(sys.sh("swconfig dev " .. sw .. " port " .. port .. " get mib"))
    if not r then swp.bad[id] = now; return nil, id end
    swp.bad[id] = nil
    r.port = id
    return r
  end
  -- for the doctor: is the internet interface shared, which port was found or named, does it count
  function o:sw_status(wan, nd, want)
    local sw, port, how, has = sw_port(wan, nd, want, sys.time())
    -- shared: only said of a box with switch settings, and not to an owner who chose 'off'
    local st = { shared = has == true and M.shared_wan(wan, nd), port = sw and (sw .. ":" .. port) or nil, how = how, ok = false }
    if sw then st.ok = M.parse_swmib(sys.sh("swconfig dev " .. sw .. " port " .. port .. " get mib")) ~= nil end
    return st
  end
  -- for the setup wizard: the switch's ports, the one found on its own, and whether it is needed
  function o:sw_info(wan, nd)
    local secs = U.uci(sys.uci_show("network"))
    local ports = M.switch_ports(secs)
    if #ports == 0 then return nil end
    local sw, port = M.switch_wan_port(secs)
    return { ports = ports, auto = sw and (sw .. ":" .. port) or nil, shared = M.shared_wan(wan, nd) }
  end
  -- round-trip time in ms (same as net_proc: busybox ping)
  function o:ping(host) return require("lookout.probes.net_proc").ping(host) end
  return o
end

return M
