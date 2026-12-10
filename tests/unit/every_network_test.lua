-- every network (round A): a stock OpenWrt router that serves more than its main LAN (a guest
-- bridge, an IoT bridge, VLANs on the LAN bridge) lists the devices on all of them, each with its
-- network. lans.lua says which networks those are; lookoutd reads neighbours on each; the
-- analytics key a device with IPv6 addresses only by its MAC. Fixtures: generic/every-net-bridges
-- and generic/every-net-vlans (dev/fixtures/gen_every_network.py).
local T = ...
local sys = require "lookout.sys"
local LANS = require "lookout.lans"
local G = require "golden"
local json = require "luci.jsonc"

local function q(s) return "'" .. tostring(s):gsub("'", "'\\''") .. "'" end

------------------------------------------------------------------ lans.lua
local SEGS = {
  { id = "guest", ifname = "br-guest", role = "guest", ip4 = "192.168.5.1", mask4 = 24 },
  { id = "lan", ifname = "br-lan", role = "lan", ip4 = "192.168.1.1", mask4 = 24 },
  { id = "iot", ifname = "br-lan.20", role = "iot", cidr4 = "192.168.20.0/22", ip4 = "192.168.20.1", prefixes6 = { "2001:db8:aa:20::/64" } },
  { id = "v6", ifname = "br-v6", role = "lan", prefixes6 = { "2001:db8:aa:30::/64" } },
  { id = "vpn", ifname = "wg0", role = "vpn", ip4 = "10.9.0.1", mask4 = 24 },
  { id = "wan", ifname = "wan", role = "uplink", ip4 = "100.64.0.2", mask4 = 24 },
  { id = "spare", ifname = "br-spare", role = "lan" },                                  -- no address here: only bridged
  { id = "odd", ifname = "br-x;reboot", role = "lan", ip4 = "192.168.9.1", mask4 = 24 }, -- not a name a command may carry
  { id = "modem", ifname = "eth0.2", role = "wan", ip4 = "192.168.100.2", mask4 = 24, not_lan = true },   -- WAN side (net_ubus)
  { id = "docker", ifname = "docker0", role = "docker", ip4 = "172.17.0.1", mask4 = 16, not_lan = true },
}

T.test("lans.list: the main LAN first, then each LAN-side network this router has an address on", function()
  local n = LANS.list(SEGS, "br-lan")
  local ids = {}
  for _, g in ipairs(n) do ids[#ids + 1] = g.id end
  T.same(ids, { "lan", "guest", "iot", "v6" })
  T.eq(n[1].main, true); T.eq(n[2].main, nil)
  T.eq(n.byif["br-lan.20"].id, "iot"); T.eq(n.byif["wg0"], nil); T.eq(n.byif["br-spare"], nil); T.eq(n.byif["wan"], nil)
  T.eq(n.byif["br-lan.20"].mask4, 22, "prefix length from cidr4")
  -- the main LAN even when the topology does not name it; nothing without a main LAN
  local m = LANS.list({ SEGS[1] }, "br-lan.1")
  T.eq(m[1].id, "lan"); T.eq(m[1].ifname, "br-lan.1"); T.eq(m[1].main, true); T.eq(m[2].id, "guest")
  T.eq(LANS.list(SEGS, nil), nil); T.eq(#LANS.list(nil, "br-lan"), 1)
  -- at most MAX_NETS
  local many = { { id = "lan", ifname = "br-lan", ip4 = "192.168.1.1", mask4 = 24 } }
  for i = 1, 40 do many[#many + 1] = { id = "v" .. i, ifname = "br-lan." .. i, ip4 = "10.0." .. i .. ".1", mask4 = 24 } end
  T.eq(#LANS.list(many, "br-lan"), LANS.MAX_NETS)
end)

T.test("lans.inside / find / key / mac", function()
  local n = LANS.list(SEGS, "br-lan")
  T.ok(LANS.inside(n.byif["br-lan.20"], "192.168.23.254"), "inside a /22")
  T.ok(not LANS.inside(n.byif["br-lan.20"], "192.168.24.1"))
  T.ok(not LANS.inside(n.byif["br-v6"], "192.168.1.5"), "an IPv6-only network holds no IPv4 address")
  T.eq(LANS.find(n, "192.168.5.77").id, "guest"); T.eq(LANS.find(n, "192.168.1.9").id, "lan")
  T.eq(LANS.find(n, "10.9.0.5"), nil, "the VPN is not a LAN-side network"); T.eq(LANS.find(n, "2001:db8::1"), nil)
  T.eq(LANS.find(nil, "192.168.1.9"), nil); T.eq(LANS.find(n, "192.168.1.300"), nil)
  local L = { mac2ip = { ["02:00:5e:00:00:01"] = "192.168.1.20" }, ip2mac = { ["192.168.1.20"] = "02:00:5e:00:00:01" },
              v6only = { ["02:00:5e:00:00:09"] = "iot" } }
  T.eq(LANS.key(L, "02:00:5e:00:00:01"), "192.168.1.20"); T.eq(LANS.key(L, "02:00:5e:00:00:09"), "02:00:5e:00:00:09")
  T.eq(LANS.key(L, "02:00:5e:00:00:07"), nil)
  T.eq(LANS.mac(L, "192.168.1.20"), "02:00:5e:00:00:01"); T.eq(LANS.mac(L, "02:00:5e:00:00:09"), "02:00:5e:00:00:09")
  T.eq(LANS.mac(L, "192.168.1.99"), nil); T.eq(LANS.mac(L, nil), nil); T.eq(LANS.mac({}, "x"), nil)
end)

------------------------------------------------------------------ the collector
local function oneshot(fixture)
  local r = G.run("native", "oneshot", fixture)
  local out = T.readf(r.tmp .. "/stdout") or ""
  G.cleanup(r)
  T.eq(r.stderr, "", "stderr")
  local s = json.parse(out)
  T.ok(type(s) == "table", "state document is JSON: " .. out:sub(1, 200))
  local by = {}
  for _, d in ipairs(s.devices or {}) do by[d.mac] = d end
  return s, by
end
local function hosts(d) local h = {}; for _, f in ipairs(d.flows or {}) do h[#h + 1] = f[1] end; return h end
local function apps(t) local a = {}; for _, x in ipairs(t or {}) do a[#a + 1] = x[1] end; return a end

-- what both fixtures share: the IoT network holds Echo-31 (dual stack), Vacuum-32 (talks only to
-- a device on the main LAN and to the router) and a device seen over IPv6 only; the guest network
-- one phone. Neighbour entries that are not devices stay out.
local function common(s, by, port)
  local e = by["02:00:5e:20:01:01"]
  T.ok(e, "Echo-31 listed")
  T.eq(e.ip4, "192.168.20.31"); T.eq(e.host, "Echo-31"); T.eq(e.segment, "iot")
  T.same(e.ip6, { "2001:db8:aa:20::31" }); T.same(e.link, { port = port, type = "wired" })
  T.same(hosts(e), { "www.youtube.com" }, "its traffic to the internet"); T.same(apps(e.dns.apps), { "YouTube" })
  local v = by["02:00:5e:20:01:02"]
  T.eq(v.segment, "iot"); T.eq(v.ip4, "192.168.20.32")
  T.same(v.flows, {}, "traffic to another network the router serves, or to the router, is not the internet")
  local o = by["02:00:5e:20:01:09"]
  T.ok(o, "the IPv6-only device is listed by its MAC")
  T.eq(o.ip4, nil); T.eq(o.segment, "iot"); T.same(o.ip6, { "2001:db8:aa:20::9", "fe80::5eff:fe20:109" })
  T.same(hosts(o), { "www.youtube.com" }, "its IPv6 connections are its own")
  T.same(apps(o.dns.apps), { "Netflix" }, "its lookups over IPv6 are its own")
  T.same(apps(o.using.apps), { "YouTube" })
  T.eq(by["02:00:5e:20:02:01"].segment, "guest")
  for _, m in ipairs({ "00:00:00:00:00:00", "02:00:5e:20:01:08", "02:00:5e:20:01:07", "02:00:5e:20:01:06", "02:00:5e:20:0f:01", "02:00:5e:20:0f:02" }) do
    T.eq(by[m], nil, "not a device: " .. m)
  end
  for _, d in pairs(by) do
    if d.mac:match("^02:00:5e:20:00:") then T.eq(d.segment, "lan", "main LAN " .. d.mac) end
  end
  T.same(s.offline, {})
end

T.test("separate bridges: devices on the guest and IoT bridges, with their networks and ports", function()
  local s, by = oneshot(T.fixture("generic/every-net-bridges"))
  common(s, by, "lan4")
  T.eq(by["02:00:5e:20:02:01"].ip4, "192.168.5.101"); T.same(by["02:00:5e:20:02:01"].link, { port = "lan3", type = "wired" })
  -- the VPN is not a LAN; a bridge with no address here adds nothing
  for _, d in pairs(by) do T.ok(d.segment ~= "vpn" and d.segment ~= "spare", "segment " .. tostring(d.segment)) end
end)

T.test("VLANs on the LAN bridge: the main LAN on br-lan.1, every VLAN's devices", function()
  local s, by = oneshot(T.fixture("generic/every-net-vlans"))
  common(s, by, "lan1")
  T.eq(by["02:00:5e:20:00:01"].ip4, "192.168.1.21")
  T.eq(by["02:00:5e:20:02:01"].ip4, "192.168.30.101")
  T.eq(by["02:00:5e:20:03:01"].segment, "cameras")
  local ids = {}
  for _, g in ipairs(s.lan.segments) do ids[g.id] = g.ifname end
  T.eq(ids.lan, "br-lan.1"); T.eq(ids.iot, "br-lan.20")
end)

-- a copy of a fixture to change for one test
local function copy(name)
  local fx = T.tmpdir()
  os.execute("cp -R " .. q(T.fixture(name)) .. "/. " .. q(fx) .. "/")
  return fx
end
local function lines(s) local t = {}; for l in s:gmatch("[^\n]*\n") do t[#t + 1] = l end; return t end
local function reversed(t) local r = {}; for i = #t, 1, -1 do r[#r + 1] = t[i] end; return r end

-- the IoT VLAN as a /21 (2046 addresses), 700 neighbours on it and 300 seen over IPv6 only;
-- frame 3, when given, lists the same neighbours in the opposite order
local function flood(fx, turn)
  local dump = fx .. "/cmd/ubus_call_network.interface_dump"
  local d = T.readf(dump):gsub('("address": "192%.168%.20%.1",%s*"mask": )24', "%121")
  T.writef(dump, d)
  local arp, v6 = lines(T.readf(fx .. "/fs/proc/net/arp")), lines(T.readf(fx .. "/cmd/ip_-6_neigh_show"))
  for i = 1, 700 do
    arp[#arp + 1] = string.format("192.168.%d.%d    0x1         0x2         02:00:5e:21:%02x:%02x     *        br-lan.20\n",
                                  20 + math.floor((i + 100) / 256), (i + 100) % 256, math.floor(i / 256), i % 256)
  end
  for i = 1, 300 do
    v6[#v6 + 1] = string.format("2001:db8:aa:20::%x dev br-lan.20 lladdr 02:00:5e:22:%02x:%02x REACHABLE\n", 0x1000 + i, math.floor(i / 256), i % 256)
  end
  T.writef(fx .. "/fs/proc/net/arp", table.concat(arp)); T.writef(fx .. "/cmd/ip_-6_neigh_show", table.concat(v6))
  if turn then
    os.execute("mkdir -p " .. q(fx .. "/frames/3/fs/proc/net") .. " " .. q(fx .. "/frames/3/cmd"))
    T.writef(fx .. "/frames/3/fs/proc/net/arp", arp[1] .. table.concat(reversed({ unpack(arp, 2) })))
    T.writef(fx .. "/frames/3/cmd/ip_-6_neigh_show", table.concat(reversed(v6)))
  end
end

local function loop(fixture, env)
  local r = G.run("native", "loop", fixture, { env = env })
  local out = T.readf(r.run .. "/state.json") or ""
  local hist = T.readf(r.base .. "/data/hist.json")
  G.cleanup(r)
  T.eq(r.stderr, "", "stderr")
  local s = json.parse(out)
  T.ok(type(s) == "table", "state document is JSON: " .. out:sub(1, 200))
  local by = {}
  for _, d in ipairs(s.devices or {}) do by[d.mac] = d end
  return s, by, hist and json.parse(hist)
end

T.test("per-network caps: a flooded network cannot grow the device list without end", function()
  local fx = copy("generic/every-net-vlans")
  flood(fx)
  local ok, err = pcall(function()
    local _, by = oneshot(fx)
    local iot4, only6 = 0, 0
    for m, x in pairs(by) do
      if x.segment == "iot" and x.ip4 then iot4 = iot4 + 1 end
      if not x.ip4 and m:match("^02:00:5e:2[02]:") and x.segment == "iot" then only6 = only6 + 1 end
    end
    T.eq(iot4, LANS.PER_NET, "IPv4 neighbours kept on one network")
    T.eq(only6, LANS.V6ONLY, "devices kept that have IPv6 addresses only")
    T.ok(by["02:00:5e:20:00:01"], "the main LAN is not capped by another network's flood")
  end)
  os.execute("rm -rf " .. q(fx))
  if not ok then error(err, 0) end
end)

------------------------------------------------------------------ capture on another network
T.test("capture: on the network the device is on; by MAC for an IPv6-only device; refused elsewhere", function()
  local A = require "lookout.actions"
  local tmp = T.tmpdir()
  local exec = sys.exec
  local ran = {}
  sys.exec = function(c) ran[#ran + 1] = c end
  local net = { read_topology = true, topology = function() return { segments = SEGS } end }
  local hp = { neighbours = function() return {
    { ip = "2001:db8:aa:20::9", mac = "02:00:5e:20:01:09", ifname = "br-lan.20" },
    { ip = "2001:db8:aa:99::9", mac = "02:00:5e:20:0f:09", ifname = "wan" },
  } end }
  local ok, err = pcall(function()
    local cfg = { topology = "router", lan = "br-lan", lan_ip = "192.168.1.1", lan_mask = 24 }
    local H = A.new({ cfg = cfg, run = tmp, data = tmp, base = tmp, net = net, hosts = hp })
    local function last() return ran[#ran] end
    T.eq(H.capture({ mac = "02:00:5e:20:00:01", ip = "192.168.1.20" }).ok, true)
    T.match(last(), "tcpdump %-i br%-lan %-s 256 .- host 192%.168%.1%.20 ")
    T.eq(H.capture({ mac = "02:00:5e:20:01:01", ip = "192.168.21.31" }).ok, true)
    T.match(last(), "tcpdump %-i br%-lan%.20 .- host 192%.168%.21%.31 ", "the IoT VLAN's device")
    T.eq(H.capture({ mac = "02:00:5e:20:01:09" }).file, "cap-02005e200109.pcap")
    T.match(last(), "tcpdump %-i br%-lan%.20 .- ether host 02:00:5e:20:01:09 ", "IPv6 only: by its MAC")
    local n = #ran
    for _, a in ipairs({ { mac = "02:00:5e:20:0f:09" }, { mac = "02:00:5e:20:00:77" }, { mac = "x", ip = "10.9.0.5" }, { mac = "x", ip = "8.8.8.8" },
                        { mac = "x", ip = "192.168.100.7" }, { mac = "x", ip = "172.17.0.2" } }) do   -- (the modem, a container: not networks of devices)
      local r, why = H.capture(a)
      T.eq(r, nil, a.mac .. " " .. tostring(a.ip)); T.eq(why, "ip")
    end
    T.eq(#ran, n, "nothing ran")
    -- an access point: its own LAN only, as before
    H = A.new({ cfg = { topology = "ap", lan = "br-lan", lan_ip = "192.168.1.2", lan_mask = 24 }, run = tmp, data = tmp, base = tmp, net = net, hosts = hp })
    T.eq(H.capture({ mac = "02:00:5e:20:00:01", ip = "192.168.1.20" }).ok, true); T.match(last(), "tcpdump %-i br%-lan ")
    T.eq(H.capture({ mac = "x", ip = "192.168.21.31" }), nil); T.eq(H.capture({ mac = "02:00:5e:20:01:09" }), nil)
    -- the vendor path (no topology reader): its one LAN only
    H = A.new({ cfg = cfg, run = tmp, data = tmp, base = tmp, net = { topology = net.topology }, hosts = hp })
    T.eq(H.capture({ mac = "x", ip = "192.168.21.31" }), nil); T.eq(H.capture({ mac = "02:00:5e:20:01:09" }), nil)
  end)
  sys.exec = exec
  os.execute("rm -rf " .. q(tmp))
  if not ok then error(err, 0) end
end)

T.test("capture and lans.find: overlapping subnets go to the closest one", function()
  local segs = { { id = "lan", ifname = "br-lan", role = "lan", ip4 = "10.0.0.1", mask4 = 8 },
                 { id = "guest", ifname = "br-guest", role = "guest", ip4 = "10.5.0.1", mask4 = 24 } }
  local n = LANS.list(segs, "br-lan")
  T.eq(LANS.find(n, "10.5.0.7").id, "guest"); T.eq(LANS.find(n, "10.6.0.7").id, "lan")
  local A = require "lookout.actions"
  local tmp, exec, ran = T.tmpdir(), sys.exec, {}
  sys.exec = function(c) ran[#ran + 1] = c end
  local ok, err = pcall(function()
    local H = A.new({ cfg = { topology = "router", lan = "br-lan", lan_ip = "10.0.0.1", lan_mask = 8 }, run = tmp, data = tmp, base = tmp,
                      net = { read_topology = true, topology = function() return { segments = segs } end }, hosts = { neighbours = function() return {} end } })
    T.eq(H.capture({ mac = "02:00:5e:20:02:07", ip = "10.5.0.7" }).ok, true)
    T.match(ran[#ran], "tcpdump %-i br%-guest .- host 10%.5%.0%.7 ", "the guest network, not the main LAN around it")
    T.eq(H.capture({ mac = "02:00:5e:20:00:07", ip = "10.6.0.7" }).ok, true); T.match(ran[#ran], "tcpdump %-i br%-lan ")
  end)
  sys.exec = exec
  os.execute("rm -rf " .. q(tmp))
  if not ok then error(err, 0) end
end)

------------------------------------------------------------------ what is not a network of devices
T.test("net_ubus marks the WAN side and containers not_lan; none of their neighbours is listed", function()
  local NU = require "lookout.probes.net_ubus"
  local fx = T.fixture("generic/every-net-wanside")
  sys.setup({ replay = fx })
  local ok, err = pcall(function()
    local t = NU.new({}):topology()
    local flag = {}
    for _, g in ipairs(t.segments) do flag[g.id] = g.not_lan or false end
    T.same(flag, { lan = false, guest = false, iot = false, vpn = false, modem = true, iptv = true, docker = true, lxc = true, lab = true, cams = false })
    local n = LANS.list(t.segments, "br-lan")
    local ids = {}
    for _, g in ipairs(n) do ids[#ids + 1] = g.id end
    T.same(ids, { "lan", "guest", "cams", "iot" })
  end)
  sys.setup({})
  if not ok then error(err, 0) end
  local s, by = oneshot(fx)
  common(s, by, "lan4")
  for _, m in ipairs({ "02:00:5e:20:0f:01", "02:00:5e:20:0f:03", "02:00:5e:20:0f:04", "02:00:5e:20:0f:05", "02:00:5e:20:0f:06" }) do
    T.eq(by[m], nil, "not a device here: " .. m)
  end
  local listed = {}
  for _, g in ipairs(s.lan.segments) do if g.listed then listed[#listed + 1] = g.id end end
  table.sort(listed)
  T.same(listed, { "cams", "guest", "iot", "lan" }, "lan.segments[].listed")
  local cam = by["02:00:5e:20:04:01"]
  T.ok(cam, "the camera on the zone only lan reaches is listed"); T.eq(cam.segment, "cams"); T.eq(cam.ip4, "192.168.45.10")
end)

T.test("net_ubus: which firewall zones are networks of devices", function()
  local NU, PU = require "lookout.probes.net_ubus", require "lookout.probes.putil"
  local function z(n, name, nets, masq)
    return ("firewall.@zone[%d]=zone\nfirewall.@zone[%d].name='%s'\nfirewall.@zone[%d].network=%s\n%s"):format(n, n, name, n, nets, masq and ("firewall.@zone[" .. n .. "].masq='1'\n") or "")
  end
  local function f(n, src, dest)
    return ("firewall.@forwarding[%d]=forwarding\nfirewall.@forwarding[%d].src='%s'\nfirewall.@forwarding[%d].dest='%s'\n"):format(n, n, src, n, dest)
  end
  local fw = PU.uci(z(0, "lan", "'lan' 'lan2'") .. z(1, "wan", "'wan' 'modem'", true) .. z(2, "iot", "'iot'") .. z(3, "cams", "'cams'") .. z(4, "dmz", "'dmz'")
    .. z(5, "kids", "'kids'", true) .. z(6, "iptv", "'iptv'", true) .. z(7, "out", "'out'")
    .. f(0, "lan", "wan") .. f(1, "iot", "wan") .. f(2, "lan", "cams") .. f(3, "kids", "wan") .. f(4, "iptv", "out"))
  local dhcp = PU.uci("dhcp.lan=dhcp\ndhcp.lan.interface='lan'\ndhcp.kids=dhcp\ndhcp.kids.interface='kids'\ndhcp.iot=dhcp\ndhcp.iot.interface='iot'\ndhcp.iot.ignore='1'\n")
  local function st(id, dev, ip) return { interface = id, up = true, proto = "static", device = dev, l3_device = dev, ["ipv4-address"] = { { address = ip, mask = 24 } } } end
  local t = NU.build({ interface = {
    st("lan", "br-lan", "192.168.1.1"),
    { interface = "wan", up = true, proto = "dhcp", device = "wan", l3_device = "wan", uptime = 5, ["ipv4-address"] = { { address = "100.64.3.9", mask = 24 } },
      route = { { target = "0.0.0.0", mask = 0, nexthop = "100.64.3.1" } } },
    st("modem", "eth0.2", "192.168.100.2"),   -- WAN zone, no DHCP: the modem's side
    st("iot", "br-lan.20", "192.168.20.1"),   -- forwards to wan; DHCP from another server
    st("cams", "br-lan.40", "192.168.40.1"),  -- isolated: only lan -> cams, static addresses
    st("dmz", "eth2", "192.168.50.1"),        -- a zone no forwarding connects, no DHCP
    st("kids", "br-kids", "192.168.60.1"),    -- masq=1 (some guides do), DHCP here, forwards to wan
    st("iptv", "wan.3", "10.20.0.5"),         -- a masquerading zone that forwards to another zone: still the WAN side
    st("lan2", "br-lan2", "192.168.70.1"),    -- a second network in the lan zone
    st("nozone", "eth3", "192.168.80.1"),     -- in no zone
  } }, { ["br-lan"] = { type = "bridge" } }, fw, dhcp, nil, 1000)
  local flag = {}
  for _, g in ipairs(t.segments) do flag[g.id] = g.not_lan or false end
  T.same(flag, { lan = false, modem = true, iot = false, cams = false, dmz = true, kids = false, iptv = true, lan2 = false, nozone = true })
end)

------------------------------------------------------------------ over time (loop runs)
T.test("caps: the devices kept stay kept when the kernel lists them in another order", function()
  local fx = copy("generic/every-net-vlans")
  flood(fx, true)
  local ok, err = pcall(function()
    local _, by = loop(fx)
    T.ok(by["02:00:5e:21:00:01"], "an early IPv4 neighbour stays listed after the table turned round")
    T.eq(by["02:00:5e:21:02:bc"], nil, "the last one (700) is still over the cap")
    T.ok(by["02:00:5e:22:00:01"], "an early IPv6-only device stays listed")
    T.eq(by["02:00:5e:22:01:2c"], nil, "the last IPv6-only one (300) is still over the cap")
    local iot4 = 0
    for _, x in pairs(by) do if x.segment == "iot" and x.ip4 then iot4 = iot4 + 1 end end
    T.eq(iot4, LANS.PER_NET)
  end)
  os.execute("rm -rf " .. q(fx))
  if not ok then error(err, 0) end
end)

T.test("a device whose IPv4 entry goes while its IPv6 neighbour stays keeps its IPv4 key for 10 minutes", function()
  local fx = copy("generic/every-net-vlans")
  -- from frame 3 the dual-stack Echo-31 has no IPv4 neighbour entry any more
  local arp = T.readf(fx .. "/fs/proc/net/arp"):gsub("[^\n]*02:00:5e:20:01:01[^\n]*\n", "")
  os.execute("mkdir -p " .. q(fx .. "/frames/3/fs/proc/net"))
  T.writef(fx .. "/frames/3/fs/proc/net/arp", arp)
  local ok, err = pcall(function()
    local _, by = loop(fx)
    local e = by["02:00:5e:20:01:01"]
    T.ok(e, "still listed")
    T.eq(e.ip4, "192.168.20.31", "held"); T.eq(e.segment, "iot")
    T.same(apps(e.using.apps), { "YouTube" }, "its connections stay under one key"); T.same(hosts(e), { "www.youtube.com" })
    -- 11 minutes later (2 s ticks): keyed by its MAC, as a device seen over IPv6 only
    _, by = loop(fx, { LOOKOUT_TICKS = 340 })
    e = by["02:00:5e:20:01:01"]
    T.ok(e, "still listed, by MAC"); T.eq(e.ip4, nil); T.eq(e.segment, "iot")
  end)
  os.execute("rm -rf " .. q(fx))
  if not ok then error(err, 0) end
end)

T.test("the network a Wi-Fi device was on is kept with its history, and the offline list says it", function()
  local fx = copy("generic/every-net-bridges")
  -- from frame 3 the first 5 GHz station has left
  local gone = "02:00:5e:20:00:01"
  local c = json.parse(T.readf(fx .. "/cmd/ubus_call_hostapd.phy1-ap0_get_clients"))
  T.ok(c.clients[gone], "the fixture has the station")
  c.clients[gone] = nil
  os.execute("mkdir -p " .. q(fx .. "/frames/3/cmd"))
  T.writef(fx .. "/frames/3/cmd/ubus_call_hostapd.phy1-ap0_get_clients", json.stringify(c))
  local iw = T.readf(fx .. "/cmd/iw_dev_phy1-ap0_station_dump")
  T.writef(fx .. "/frames/3/cmd/iw_dev_phy1-ap0_station_dump", (iw:gsub("Station " .. gone:gsub("%p", "%%%0") .. ".-\n(Station )", "%1")))
  local ok, err = pcall(function()
    local s, by, hist = loop(fx)
    T.ok(not (by[gone] and by[gone].link and by[gone].link.type == "wifi"), "no longer on the Wi-Fi")
    local o
    for _, x in ipairs(s.offline) do if x.mac == gone then o = x end end
    if not by[gone] then T.ok(o, "listed offline"); T.eq(o.segment, "lan") end
    T.eq(hist.dev[gone].seg, "lan", "kept in hist.json")
  end)
  os.execute("rm -rf " .. q(fx))
  if not ok then error(err, 0) end
end)

T.test("the vendor firmware: no network marked listed, no segment on offline devices", function()
  local r = G.run("native", "oneshot", T.fixture("airtel"))
  local s = json.parse(T.readf(r.tmp .. "/stdout") or "")
  G.cleanup(r)
  for _, g in ipairs(s.lan.segments) do T.eq(g.listed, nil, g.id) end
  for _, o in ipairs(s.offline) do T.eq(o.segment, nil, o.mac) end
end)

------------------------------------------------------------------ a repeater that relays (lans.unrelay)
-- Seen on the bench Archer (relayd, 2026-12-11): the router's neighbour table held the repeater's
-- client MAC for the repeater, a laptop and a phone behind it; the router's leases held theirs.
local RPT, LAPTOP, PHONE, TV = "62:32:b1:70:93:88", "ea:9b:2f:51:92:15", "6a:60:a2:18:e0:1d", "38:9b:73:a8:47:7d"
local function nb(ip, mac, state, ifname) return { ip = ip, mac = mac, family = 4, ifname = ifname or "br-lan", state = state or "reachable" } end

T.test("lans.unrelay: each device behind a relaying repeater gets its own MAC back from this router's lease", function()
  local neigh = { nb("192.168.10.250", RPT, "stale"), nb("192.168.10.149", RPT), nb("192.168.10.212", RPT), nb("192.168.10.228", TV),
                  nb("192.168.10.226", RPT, "stale") }
  local lease4 = { [PHONE] = "192.168.10.149", [LAPTOP:upper()] = "192.168.10.212", [TV] = "192.168.10.228", [RPT] = "192.168.10.226" }
  local out = LANS.unrelay(neigh, lease4)
  T.eq(#out, 5)
  T.eq(out[1], neigh[1], "the repeater's own static address: no lease, kept")
  T.same(out[2], { ip = "192.168.10.149", mac = PHONE, ifname = "br-lan", state = "reachable", relay = RPT })
  T.eq(out[3].mac, LAPTOP, "the lease's MAC, lower case"); T.eq(out[3].relay, RPT)
  T.eq(out[4], neigh[4], "a device met directly is untouched")
  T.eq(out[5], neigh[5], "the repeater's own lease: its own MAC")
  T.eq(neigh[2].mac, RPT, "the probe's entries are not changed in place")
end)

T.test("lans.unrelay: nothing changes without a MAC that holds several addresses, or without a lease that says otherwise", function()
  local plain = { nb("10.0.0.2", "02:00:00:00:00:02"), nb("10.0.0.3", "02:00:00:00:00:03") }
  T.eq(LANS.unrelay(plain, { ["02:00:00:00:00:09"] = "10.0.0.2" }), plain, "one address a MAC: the same list back")
  T.eq(LANS.unrelay(plain, nil), plain, "no leases (an access point)")
  T.eq(LANS.unrelay(nil, {}), nil)
  -- a lease that names a device this router meets directly (it moved): never renamed by the lease
  local moved = { nb("10.0.0.5", RPT), nb("10.0.0.6", RPT), nb("10.0.0.7", PHONE) }
  local out = LANS.unrelay(moved, { [PHONE] = "10.0.0.5" })
  T.eq(out[1].mac, RPT); T.eq(out[1].relay, nil)
  -- incomplete and failed entries count for nothing
  local gone = { nb("10.0.0.5", RPT), nb("10.0.0.6", RPT, "failed"), nb("10.0.0.8", RPT, "incomplete") }
  T.eq(LANS.unrelay(gone, { [PHONE] = "10.0.0.5" }), gone, "one confirmed address: not a relay")
  -- the same MAC on two networks is two interfaces, not a relay
  local two = { nb("10.0.0.5", RPT), nb("10.0.5.5", RPT, nil, "br-guest") }
  T.eq(LANS.unrelay(two, { [PHONE] = "10.0.0.5" }), two)
end)

T.test("lans.unrelay: a MAC found relaying once still renames its one device left (relays), and a stale entry is not 'its own'", function()
  local relays = {}
  local lease4 = { [PHONE] = "192.168.10.149", [LAPTOP] = "192.168.10.212" }
  LANS.unrelay({ nb("192.168.10.250", RPT), nb("192.168.10.149", RPT) }, lease4, relays)
  T.same(relays, { [RPT] = true }, "remembered")
  -- after a reboot of the router only the laptop's entry is left under the repeater's MAC
  local out = LANS.unrelay({ nb("192.168.10.212", RPT), nb("192.168.10.228", TV) }, lease4, relays)
  T.eq(out[1].mac, LAPTOP); T.eq(out[1].relay, RPT); T.eq(out[2].mac, TV)
  T.eq(LANS.unrelay({ nb("192.168.10.212", RPT) }, lease4, {})[1].mac, RPT, "never seen relaying: one address is one device")
  -- the phone's old entry at an address leased to someone else since does not make it "met directly"
  out = LANS.unrelay({ nb("192.168.10.250", RPT), nb("192.168.10.149", RPT), nb("192.168.10.60", PHONE, "stale") },
                     { [PHONE] = "192.168.10.149", [TV] = "192.168.10.60" })
  T.eq(out[2].mac, PHONE, "renamed")
end)
