-- Access-point mode: a box whose default route leaves through its LAN side (another router has
-- the internet link). How it is recognised on stock OpenWrt (net_ubus) and on vendor firmware
-- that names its interfaces in a profile (the kernel's route table), what the collector counts
-- there, and what the doctor says about the features only the main router can provide.
local T = ...
local sys = require "lookout.sys"
local config = require "lookout.config"
local NU = require "lookout.probes.net_ubus"
local PU = require "lookout.probes.putil"
local G = require "golden"
local json = require "luci.jsonc"

local HDR = "Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT\n"
local VIA_LAN = HDR .. "br0\t00000000\t0101A8C0\t0003\t0\t0\t0\t00000000\t0\t0\t0\n" ..
                       "br0\t0001A8C0\t00000000\t0001\t0\t0\t0\t00FFFFFF\t0\t0\t0\n"
local VIA_PPP = HDR .. "ppp111\t00000000\t00000000\t0001\t0\t0\t0\t00000000\t0\t0\t0\n" ..
                       "br0\t0001A8C0\t00000000\t0001\t0\t0\t0\t00FFFFFF\t0\t0\t0\n"

T.test("parse_proc_route: the IPv4 default route, its gateway, the lowest metric", function()
  T.same(config.parse_proc_route(VIA_LAN), { ifname = "br0", gateway = "192.168.1.1", metric = 0 })
  T.same(config.parse_proc_route(VIA_PPP), { ifname = "ppp111", metric = 0 }, "point-to-point: no gateway")
  T.eq(config.parse_proc_route(HDR .. "br0\t0001A8C0\t00000000\t0001\t0\t0\t0\t00FFFFFF\t0\t0\t0\n"), nil, "no default route")
  T.eq(config.parse_proc_route(""), nil); T.eq(config.parse_proc_route(nil), nil); T.eq(config.parse_proc_route("not a table\n"), nil)
  local two = HDR .. "eth1\t00000000\t010A000A\t0003\t0\t0\t20\t00000000\t0\t0\t0\n" .. "eth0\t00000000\t0100000A\t0003\t0\t0\t10\t00000000\t0\t0\t0\n"
  T.eq(config.parse_proc_route(two).ifname, "eth0"); T.eq(config.parse_proc_route(two).gateway, "10.0.0.1")
  -- a route that is down (flags without U) is not a route
  T.eq(config.parse_proc_route(HDR .. "br0\t00000000\t0101A8C0\t0002\t0\t0\t0\t00000000\t0\t0\t0\n"), nil)
end)

T.test("topology_evidence on stock OpenWrt: only what is seen counts", function()
  T.same({ config.topology_evidence({}, { mode = "ap", why = "via_lan", uplink = { gateway = "192.168.1.1" } }) }, { "ap", "192.168.1.1" })
  T.eq(config.topology_evidence({}, { mode = "ap", why = "no_wan" }), nil, "no default route: nothing seen")
  T.eq(config.topology_evidence({}, { mode = "router", wan = { up = true } }), "router")
  T.eq(config.topology_evidence({}, { mode = "router", why = "wan_down", wan = { up = false } }), nil, "line down: nothing seen")
end)

-- a dumb access point as people usually make one: the stock config with DHCP off on lan, a
-- gateway on lan, the cable in a LAN port and the internet port left configured but empty
T.test("net_ubus: an access point whose unused internet port is still configured", function()
  local fw = PU.uci("firewall.@zone[0]=zone\nfirewall.@zone[0].name='lan'\nfirewall.@zone[0].network='lan'\n" ..
                    "firewall.@zone[1]=zone\nfirewall.@zone[1].name='wan'\nfirewall.@zone[1].network='wan' 'wan6'\nfirewall.@zone[1].masq='1'\n")
  local dhcp = PU.uci("dhcp.lan=dhcp\ndhcp.lan.interface='lan'\ndhcp.lan.ignore='1'\n")
  local ifs = {
    { interface = "loopback", up = true, proto = "static", device = "lo", l3_device = "lo" },
    { interface = "lan", up = true, proto = "static", device = "br-lan", l3_device = "br-lan", uptime = 100,
      ["ipv4-address"] = { { address = "192.168.1.2", mask = 24 } }, route = { { target = "0.0.0.0", mask = 0, nexthop = "192.168.1.1" } } },
    { interface = "wan", up = false, proto = "dhcp", device = "wan" },
    { interface = "wan6", up = false, proto = "dhcpv6", device = "wan" },
  }
  local t = NU.build({ interface = ifs }, { ["br-lan"] = { type = "bridge", ["bridge-members"] = { "lan1", "lan2", "phy0-ap0" } } }, fw, dhcp, nil, 1000)
  T.eq(t.mode, "ap"); T.eq(t.why, "via_lan"); T.eq(t.wan, nil); T.eq(#t.wans, 0)
  T.eq(t.uplink.ifname, "br-lan"); T.eq(t.uplink.gateway, "192.168.1.1")
  T.eq(t.segments[1].id, "lan"); T.eq(t.segments[1].ip4, "192.168.1.2")
  -- the other usual way to make one: the DHCP service switched off, its settings left alone
  local on = PU.uci("dhcp.lan=dhcp\ndhcp.lan.interface='lan'\n")
  local dv = { ["br-lan"] = { type = "bridge", ["bridge-members"] = { "lan1", "lan2", "phy0-ap0" } } }
  t = NU.build({ interface = ifs }, dv, fw, on, nil, 1000)
  T.eq(t.mode, "router", "nobody to ask: the settings are believed"); T.eq(t.why, "wan_down")
  t = NU.build({ interface = ifs }, dv, fw, on, nil, 1000, function() return true end)
  T.eq(t.mode, "router", "a DHCP server runs: a router whose line is down")
  local asked = 0
  t = NU.build({ interface = ifs }, dv, fw, on, nil, 1000, function() asked = asked + 1; return false end)
  T.eq(t.mode, "ap"); T.eq(t.why, "via_lan"); T.eq(t.uplink.gateway, "192.168.1.1"); T.eq(asked, 1)
  asked = 0
  NU.build({ interface = ifs }, dv, fw, dhcp, nil, 1000, function() asked = asked + 1; return false end)
  T.eq(asked, 0, "not asked where the settings already say it")
  -- the same box with no route through lan is a router whose line is down, as before
  ifs[2].route = nil
  t = NU.build({ interface = ifs }, {}, fw, dhcp, nil, 1000)
  T.eq(t.mode, "router"); T.eq(t.why, "wan_down"); T.eq(t.wan.up, false)
end)

-- The same interfaces must not turn a real router into an access point: what tells them apart
-- is whether this box hands out addresses, and whether the way out is a bridge at all.
T.test("net_ubus: a router is not read as an access point", function()
  local fw = PU.uci("firewall.@zone[0]=zone\nfirewall.@zone[0].name='lan'\nfirewall.@zone[0].network='lan' 'inner' 'vpn'\n" ..
                    "firewall.@zone[1]=zone\nfirewall.@zone[1].name='wan'\nfirewall.@zone[1].network='wan' 'wan6'\nfirewall.@zone[1].masq='1'\n")
  local serving = PU.uci("dhcp.lan=dhcp\ndhcp.lan.interface='lan'\ndhcp.lan.start='100'\n")
  local dev = { ["br-lan"] = { type = "bridge", ["bridge-members"] = { "lan1", "lan2" } } }
  local lan = { interface = "lan", up = true, proto = "static", device = "br-lan", l3_device = "br-lan", uptime = 100,
                ["ipv4-address"] = { { address = "192.168.1.1", mask = 24 } }, route = { { target = "0.0.0.0", mask = 0, nexthop = "192.168.1.254" } } }
  local wan = { interface = "wan", up = false, proto = "pppoe", device = "wan" }
  -- the line is down and the LAN has a spare way out (a backup router, or a stray `option gateway`):
  -- it still serves DHCP, so it is a router whose line is down
  local t = NU.build({ interface = { lan, wan } }, dev, fw, serving, nil, 1000)
  T.eq(t.mode, "router"); T.eq(t.why, "wan_down"); T.eq(t.wan.ifname, "wan"); T.eq(t.uplink, nil)
  -- with DHCP off on lan the same picture is an access point (the test above)
  t = NU.build({ interface = { lan, wan } }, dev, fw, PU.uci("dhcp.lan=dhcp\ndhcp.lan.interface='lan'\ndhcp.lan.ignore='1'\n"), nil, 1000)
  T.eq(t.mode, "ap"); T.eq(t.why, "via_lan")
  -- the default route through a tunnel in the lan zone while the WAN is configured: never an access point
  local vpn = { interface = "vpn", up = true, proto = "wireguard", device = "wg0", l3_device = "wg0", uptime = 50,
                ["ipv4-address"] = { { address = "10.9.0.2", mask = 24 } }, route = { { target = "0.0.0.0", mask = 0 } } }
  lan.route = nil
  t = NU.build({ interface = { lan, wan, vpn } }, dev, fw, PU.uci("dhcp.lan=dhcp\ndhcp.lan.interface='lan'\ndhcp.lan.ignore='1'\n"), nil, 1000)
  T.eq(t.mode, "router"); T.eq(t.why, "wan_down")
  -- an inner router with no NAT and no "wan" zone: its routed port is its WAN, and it stays a router
  local inner = { interface = "inner", up = true, proto = "static", device = "eth1", l3_device = "eth1", uptime = 70,
                  ["ipv4-address"] = { { address = "10.0.0.2", mask = 24 } }, route = { { target = "0.0.0.0", mask = 0, nexthop = "10.0.0.1" } } }
  t = NU.build({ interface = { lan, inner } }, dev, fw, serving, nil, 1000)
  T.eq(t.mode, "router"); T.eq(t.why, nil); T.eq(t.wan.ifname, "eth1"); T.eq(t.wan.up, true)
  T.eq(config.topology_evidence({}, t), "router")
  -- a box with nothing but its bridge and no way out is still called an access point with no WAN
  t = NU.build({ interface = { lan } }, dev, fw, serving, nil, 1000)
  T.eq(t.mode, "ap"); T.eq(t.why, "no_wan"); T.eq(config.topology_evidence({}, t), nil)
end)

-- An access point that carries several VLANs: a VLAN-aware bridge, its one address on a
-- management VLAN ("br-lan.99"). The way out is still the bridge, and the forwarding table that
-- knows where the main router sits is the bridge's, not the VLAN device's.
T.test("net_ubus: the management address on a VLAN of the bridge is still an access point", function()
  local FDB = require "lookout.probes.hosts_fdb"
  local fw = PU.uci("firewall.@zone[0]=zone\nfirewall.@zone[0].name='lan'\nfirewall.@zone[0].network='mgmt'\n")
  local dhcp = PU.uci("dhcp.mgmt=dhcp\ndhcp.mgmt.interface='mgmt'\ndhcp.mgmt.ignore='1'\n")
  local ifs = {
    { interface = "mgmt", up = true, proto = "static", device = "br-lan.99", l3_device = "br-lan.99", uptime = 100,
      ["ipv4-address"] = { { address = "10.0.99.12", mask = 24 } }, route = { { target = "0.0.0.0", mask = 0, nexthop = "10.0.99.1" } } },
    { interface = "iot", up = true, proto = "none", device = "br-lan.30", l3_device = "br-lan.30" },
  }
  for _, dev in ipairs({ { ["br-lan"] = { type = "bridge", ["bridge-members"] = { "lan1", "lan2", "phy0-ap0", "phy0-ap1" } }, ["br-lan.99"] = { type = "8021q" }, ["br-lan.30"] = { type = "8021q" } }, {} }) do
    local t = NU.build({ interface = ifs }, dev, fw, dhcp, nil, 1000)
    T.eq(t.mode, "ap"); T.eq(t.why, "via_lan"); T.eq(t.uplink.gateway, "10.0.99.1")
    local seg
    for _, s in ipairs(t.segments) do if s.id == "mgmt" then seg = s end end
    T.eq(seg.ifname, "br-lan.99"); T.eq(seg.bridge, nil, "a VLAN device is not the bridge"); T.eq(seg.bridge_dev, "br-lan"); T.eq(seg.vlan, 99)
    T.same((FDB.bridges(dev, t.segments)), { "br-lan" }, "its hosts are looked up in the bridge's table, once")
  end
  T.same({ NU.bridge_of("br-lan", {}) }, { "br-lan" }); T.same({ NU.bridge_of("br-lan.99", {}) }, { "br-lan", 99 })
  T.eq(NU.bridge_of("eth0.99", {}), nil); T.eq(NU.bridge_of("wg0", {}), nil)
  T.same({ NU.bridge_of("switch.7", { switch = { type = "bridge" } }) }, { "switch", 7 }, "a bridge by any name, when netifd says so")
end)

------------------------------------------------------------------ fixtures made for one test
-- The Airtel fixture as that router looks once another router has the internet link: no PPP
-- interface, the default route through br0 to 192.168.1.1, its own address moved to .2.
local function q(s) return "'" .. tostring(s):gsub("'", "'\\''") .. "'" end
local function airtel_as_ap(o)
  o = o or {}
  local tmp = T.tmpdir()
  os.execute("cp -R " .. q(T.fixture("airtel")) .. "/. " .. q(tmp) .. "/")
  -- no PPP interface any more
  for f in T.sh("find " .. q(tmp) .. " -path '*proc/net/dev'"):gmatch("[^\n]+") do
    local out = {}
    for line in (T.readf(f) or ""):gmatch("[^\n]*\n?") do if not line:match("^%s*ppp111:") then out[#out + 1] = line end end
    T.writef(f, table.concat(out))
  end
  os.execute("rm -f " .. q(tmp) .. "/cmd/ifconfig_ppp111 " .. q(tmp) .. "/frames/*/cmd/ifconfig_ppp111")
  if o.route ~= false then
    os.execute("mkdir -p " .. q(tmp .. "/fs/proc/net"))
    T.writef(tmp .. "/fs/proc/net/route", o.route or VIA_LAN)
  end
  T.writef(tmp .. "/cmd/ifconfig_br0", "br0       Link encap:Ethernet  HWaddr 02:00:5E:10:FE:01  \n" ..
           "          inet addr:192.168.1.2  Bcast:192.168.1.255  Mask:255.255.255.0\n          UP BROADCAST RUNNING MULTICAST  MTU:1500  Metric:1\n")
  -- the main router is in the neighbour table (this box pings it), and it answers
  T.writef(tmp .. "/fs/proc/net/arp", (T.readf(tmp .. "/fs/proc/net/arp") or "") ..
           "192.168.1.1      0x1         0x2         02:00:5e:10:00:fe     *        br0\n")
  T.writef(tmp .. "/cmd/ping_-c_1_-W_1_192.168.1.1", "PING 192.168.1.1 (192.168.1.1): 56 data bytes\n64 bytes from 192.168.1.1: seq=0 ttl=64 time=0.612 ms\n")
  return tmp
end

local function load_on(fixture, conf, seed)
  local tmp = T.tmpdir()
  if conf then T.writef(tmp .. "/lookout.conf", conf) end
  if seed then os.execute("mkdir -p " .. tmp .. "/data"); for k, v in pairs(seed) do T.writef(tmp .. "/data/" .. k, v) end end
  local getenv = sys.getenv
  sys.getenv = function(k) if k:match("^LOOKOUT_") then return nil end; return getenv(k) end
  sys.setup({ replay = fixture, own = { BASE = tmp } })
  local ok, cfg = pcall(config.load, { base = tmp })
  sys.getenv = getenv
  sys.setup({})
  os.execute("rm -rf " .. tmp)
  if not ok then error(cfg, 0) end
  return cfg
end

T.test("vendor profile: the default route through the LAN bridge makes it an access point", function()
  local fx = airtel_as_ap()
  local c = load_on(fx)
  T.eq(c.profile, "airtel-aot5222zy")
  T.eq(c.topology, "ap"); T.eq(c.src.topology, "auto"); T.eq(c.topology_seen, "ap")
  T.eq(c.wan, nil, "the profile's PPP interface is not a WAN here"); T.eq(c.src.wan, nil)
  T.eq(c.uplink, "br0"); T.eq(c.gateway, "192.168.1.1")
  T.eq(c.lan, "br0"); T.eq(c.lan_ip, "192.168.1.2", "its own address, not the profile's router address"); T.eq(c.lan_mask, 24)
  T.eq(c.lan4, "^192%.168%.1%.")
  os.execute("rm -rf " .. fx)
end)

T.test("vendor profile: router while the default route is its own, or when there is none", function()
  local c = load_on(T.fixture("airtel"))
  T.eq(c.topology, nil, "no route table in the fixture: nothing seen, nothing remembered"); T.eq(c.wan, "ppp111"); T.eq(c.lan_ip, "192.168.1.1")
  local fx = airtel_as_ap({ route = VIA_PPP })
  c = load_on(fx)
  T.eq(c.topology, "router"); T.eq(c.topology_seen, "router"); T.eq(c.wan, "ppp111"); T.eq(c.gateway, nil)
  os.execute("rm -rf " .. fx)
end)

T.test("nothing to see: the mode seen last time is kept; what is seen now wins over it", function()
  -- an access point that starts before its main router (no lease yet, so no default route)
  local fx = airtel_as_ap({ route = false })
  local c = load_on(fx, nil, { topology = "ap\n" })
  T.eq(c.topology, "ap"); T.eq(c.topology_seen, nil); T.eq(c.wan, nil); T.eq(c.gateway, nil)
  c = load_on(fx, nil, nil)
  T.eq(c.topology, nil, "never seen as an access point: still a router (its line is down)"); T.eq(c.wan, "ppp111")
  os.execute("rm -rf " .. fx)
  -- moved back: its own internet link is up again
  fx = airtel_as_ap({ route = VIA_PPP })
  c = load_on(fx, nil, { topology = "ap\n" })
  T.eq(c.topology, "router"); T.eq(c.wan, "ppp111")
  os.execute("rm -rf " .. fx)
end)

T.test("option topology overrides the detection, both ways", function()
  local fx = airtel_as_ap()
  local c = load_on(fx, "config lookout 'main'\n\toption topology 'router'\n")
  T.eq(c.topology, "router"); T.eq(c.src.topology, "file"); T.eq(c.wan, "ppp111")
  os.execute("rm -rf " .. fx)
  c = load_on(T.fixture("generic/jio-pppoe"), "config lookout 'main'\n\toption topology 'ap'\n")
  T.eq(c.topology, "ap"); T.eq(c.wan, nil); T.eq(c.uplink, "br-lan")
  T.eq(c.gateway, nil, "its default route is its own line: no main router to name")
  -- told to be an access point where the probe reads a router: the route through the LAN names the main router
  fx = T.tmpdir()
  os.execute("cp -R " .. q(T.fixture("generic/jio-pppoe")) .. "/. " .. q(fx) .. "/ && mkdir -p " .. q(fx .. "/fs/proc/net"))
  T.writef(fx .. "/fs/proc/net/route", (VIA_LAN:gsub("br0", "br-lan")))
  c = load_on(fx, "config lookout 'main'\n\toption topology 'ap'\n")
  T.eq(c.topology, "ap"); T.eq(c.gateway, "192.168.1.1")
  os.execute("rm -rf " .. fx)
  c = load_on(T.fixture("generic/jio-pppoe"), "config lookout 'main'\n\toption topology 'mesh'\n")
  T.eq(c.topology, "router", "an unknown value is ignored"); T.eq(c.src.topology, "auto")
end)

T.test("the uplink port can be named: config interface, role uplink", function()
  local c = load_on(T.fixture("generic/jio-ap"), "config interface\n\toption name 'lan3'\n\toption kind 'device'\n\toption role 'uplink'\n")
  T.eq(c.topology, "ap"); T.eq(c.uplink_port, "lan3")
end)

T.test("told to be a router or an access point: the settings follow through", function()
  -- a router by order, on a box whose way out is its LAN bridge: that way out is its WAN
  local c = load_on(T.fixture("generic/jio-ap"), "config lookout 'main'\n\toption topology 'router'\n")
  T.eq(c.topology, "router"); T.eq(c.wan, "br-lan"); T.eq(c.uplink_port, nil)
  -- an access point by order with no default route to read: the main router can be given
  c = load_on(T.fixture("generic/jio-pppoe"), "config lookout 'main'\n\toption topology 'ap'\n\toption gateway '192.168.1.1'\n")
  T.eq(c.topology, "ap"); T.eq(c.gateway, "192.168.1.1")
  c = load_on(T.fixture("generic/jio-pppoe"), "config lookout 'main'\n\toption topology 'ap'\n\toption gateway 'router.lan'\n")
  T.ok(c.gateway ~= "router.lan", "only an address is taken")
  -- an interface name is not a port: "lan" is the bridge, which carries everything
  c = load_on(T.fixture("generic/jio-ap"), "config interface\n\toption name 'lan'\n\toption role 'uplink'\n")
  T.eq(c.topology, "ap"); T.eq(c.uplink_port, nil, "the port is then found from the main router's MAC")
end)

-- Outages on an access point: its main router answering is not "the internet works", and an
-- access point that has never reached the internet has no internet outage to time.
T.test("access point outages: no internet outage before the internet was ever reached", function()
  local tmp = T.tmpdir()
  sys.setup({})
  local ok, err = pcall(function()
    local L = { cfg = { run_dir = tmp, data_dir = tmp, base = tmp, oneshot = true, topology = "ap" } }
    require("lookout.sync.queue").init(L)
    L.P = require("lookout.analytics.history").load(tmp)
    require("lookout.analytics.events").init(L)
    local I = require "lookout.analytics.insights"
    I.init(L)
    local t = 1800000000
    -- a management network with no way out: only the main router answers, for as long as it runs
    for n = 0, 5 do I.ping(t + n * 120, nil, nil, 0.6) end
    T.eq(I.INS.down, nil, "nothing is down"); T.eq(#I.INS.out, 0); T.eq(I.q.fails, 0, "and the pings keep their slow pace")
    T.eq(I.pingevery(false), 120)
    -- the main router goes quiet: that is an outage, and it is the uplink
    I.ping(t + 800, nil, nil, nil); I.ping(t + 815, nil, nil, nil)
    T.eq(I.INS.down and I.INS.down[3], "uplink")
    I.ping(t + 900, nil, nil, 0.7)
    T.eq(I.INS.down, nil, "closed when the main router answers again"); T.eq(I.INS.out[1][4], "uplink")
    -- once the internet has answered, losing it with the main router still there is "noinet"
    I.ping(t + 1000, 9, 11, 0.6)
    I.ping(t + 1100, nil, nil, 0.6); I.ping(t + 1115, nil, nil, 0.6)
    T.eq(I.INS.down and I.INS.down[3], "noinet")
    I.ping(t + 1300, 9, nil, 0.6)
    T.eq(I.INS.down, nil); T.eq(#I.INS.out, 2)
  end)
  os.execute("rm -rf " .. tmp)
  if not ok then error(err, 0) end
end)

------------------------------------------------------------------ the collector
local function oneshot(fixture, mode)
  local r = G.run("native", mode or "oneshot", fixture)
  local out = (mode == "loop") and (T.readf(r.run .. "/state.json") or "") or (T.readf(r.tmp .. "/stdout") or "")
  local ins = T.readf(r.run .. "/ins.json")
  G.cleanup(r)
  T.eq(r.stderr, "", "stderr")
  local s = json.parse(out)
  T.ok(type(s) == "table", "state document is JSON: " .. out:sub(1, 200))
  return s, ins and json.parse(ins) or nil
end
local AP_OFF = { "flows", "flow_bytes", "dns", "dns_blocked", "adblock", "block", "geo" }

T.test("stock OpenWrt access point: counts the uplink port, knows the main router", function()
  local s = oneshot(T.fixture("generic/jio-ap"))
  T.eq(s.setup.topology, "ap")
  -- the main router's MAC sits behind the bridge port "wan": that port is the uplink
  T.same(s.uplink, { ifname = "wan", counted = "port", bridge = "br-lan", ip4 = "192.168.1.2", gateway_ip4 = "192.168.1.1", gateway_mac = "02:00:5e:20:00:fe" })
  -- 2.5 MB came down that port and 250 kB went up in the 2 s between the samples
  T.eq(s.wan.down_bps, 10000000); T.eq(s.wan.up_bps, 1000000)
  T.eq(s.wan.today_rx_bytes, 2500000); T.eq(s.wan.today_tx_bytes, 250000)
  T.eq(s.wan.ifname, nil); T.eq(s.wan.ip4, nil); T.eq(s.wan.up, nil)
  for _, k in ipairs(AP_OFF) do T.same(s.caps[k], { ok = false, why = "ap_mode" }, "caps." .. k) end
  T.eq(s.caps.wifi.ok, true); T.eq(s.caps.wired_hosts.ok, true); T.eq(s.caps.mdns.ok, true)
  local by = {}
  for _, d in ipairs(s.devices) do by[d.mac] = d end
  T.eq(by["02:00:5e:20:00:fe"], nil, "the main router is not one of this box's devices")
  T.eq(by["02:00:5e:20:00:01"].link.type, "wifi"); T.eq(by["02:00:5e:20:00:01"].ip4, "192.168.1.21"); T.eq(by["02:00:5e:20:00:01"].link.via, nil)
  -- a PC plugged into the main router: behind the uplink port, so not connected here
  T.same(by["02:00:5e:20:00:40"].link, { type = "wired", port = "wan", via = "uplink" })
  T.eq(by["02:00:5e:20:00:40"].down_bps, nil, "no rate for what is not connected here")
  -- cabled to this box, never spoke to it: in the bridge's table, so listed before its address is known
  -- (its row in the neighbour table is a failed one, flags 0x0: an address it no longer answers on)
  T.same(by["02:00:5e:20:00:30"].link, { type = "wired", port = "lan1" }); T.eq(by["02:00:5e:20:00:30"].ip4, nil)
  T.eq(by["02:00:5e:20:00:30"].segment, "lan")
  T.eq(by["02:00:5e:20:00:03"].link.type, "wifi", "an entry behind a Wi-Fi port is that Wi-Fi device, not a cabled one")
end)

T.test("a returning radio does not add its lifetime counters to AP traffic", function()
  local fx = airtel_as_ap()
  local path = fx .. "/fs/proc/net/dev"
  T.writef(path, (T.readf(path):gsub("wlan0:[^\n]+", "")))
  local w = oneshot(fx).wan
  os.execute("rm -rf " .. fx)
  T.eq(w.today_rx_bytes, 52000000000)
  T.eq(w.today_tx_bytes, 3100000000)
  T.eq(w.down_bps, nil)
end)

T.test("a missing WAN counter is not a zero baseline", function()
  local fx = T.tmpdir()
  os.execute("cp -R " .. q(T.fixture("generic/jio-pppoe")) .. "/. " .. q(fx) .. "/ && mkdir -p " .. q(fx .. "/frames/2/fs/proc/net"))
  local path = fx .. "/fs/proc/net/dev"
  local counters = T.readf(path)
  T.writef(fx .. "/frames/2/fs/proc/net/dev", counters)
  T.writef(path, (counters:gsub("pppoe%-wan:[^\n]+", "")))
  local w = oneshot(fx).wan
  os.execute("rm -rf " .. q(fx))
  T.eq(w.today_rx_bytes, 0, "old bytes are not today's download")
  T.eq(w.today_tx_bytes, 0)
  T.eq(w.down_bps, nil, "need two readings")
  T.eq(w.up_bps, nil)
end)

T.test("stock OpenWrt router: no uplink, nothing says ap_mode", function()
  local s = oneshot(T.fixture("generic/jio-pppoe"))
  T.eq(s.setup.topology, "router"); T.eq(s.uplink, nil); T.eq(s.wan.ifname, "pppoe-wan")
  for k, v in pairs(s.caps) do if type(v) == "table" then T.ok(v.why ~= "ap_mode", "caps." .. k) end end
  for _, d in ipairs(s.devices) do T.eq(d.link.via, nil) end
end)

T.test("vendor firmware access point: Wi-Fi traffic counted, no line-drop outage, the doctor says why", function()
  local fx = airtel_as_ap()
  local s, ins = oneshot(fx, "loop")
  T.eq(s.setup.topology, "ap")
  T.eq(s.uplink.gateway_ip4, "192.168.1.1"); T.eq(s.uplink.gateway_mac, "02:00:5e:10:00:fe"); T.eq(s.uplink.ip4, "192.168.1.2")
  T.eq(s.uplink.counted, "wifi", "no bridge table to find the uplink port in: the Wi-Fi interfaces"); T.eq(s.uplink.ifname, nil)
  T.eq(s.uplink.latency_ms, 0.612); T.eq(s.wan.latency_ms.isp, 0.612)
  T.eq(s.wan.ifname, nil); T.eq(s.wan.peer, nil)
  T.ok(s.wan.today_rx_bytes > 0, "traffic through the access point is counted")
  T.eq(s.lan.segments[1].ip4, "192.168.1.2"); T.eq(s.lan.segments[1].cidr4, "192.168.1.0/24")
  for _, k in ipairs(AP_OFF) do T.same(s.caps[k], { ok = false, why = "ap_mode" }, "caps." .. k) end
  T.eq(s.caps.wifi.ok, true)
  for _, d in ipairs(s.devices) do T.ok(d.mac ~= "02:00:5e:10:00:fe", "the main router is not a device") end
  T.ok(#s.devices >= 5, "its Wi-Fi devices are still listed")
  T.eq(ins and ins.down, nil, "a missing PPP interface is not an outage here")
  for _, e in ipairs(s.events or {}) do T.ok(not tostring(e[4]):find("line dropped", 1, true), "no 'Internet line dropped' event") end
  os.execute("rm -rf " .. fx)
end)

T.test("doctor in access-point mode: every check an access point cannot pass says ap_mode", function()
  local DOC = require "lookout.doctor"
  local tmp = T.tmpdir()
  sys.setup({ replay = T.fixture("generic/jio-ap"), own = { BASE = tmp } })
  local getenv = sys.getenv
  sys.getenv = function(k) if k:match("^LOOKOUT_") then return nil end; return getenv(k) end
  local ok, rep = pcall(function()
    local cfg = config.load({ base = tmp })
    return (DOC.run({ cfg = cfg, sys = sys, vendor = {}, base = tmp, scriptenv = "", probes = {} }))
  end)
  sys.getenv = getenv
  sys.setup({})
  os.execute("rm -rf " .. tmp)
  if not ok then error(rep, 0) end
  T.eq(rep.topology, "ap")
  local by = {}
  for _, c in ipairs(rep.checks) do by[c.id] = c end
  for id in pairs(DOC.AP_OFF) do
    T.eq(by[id].status, "unavailable", id); T.eq(by[id].why, "ap_mode", id)
    T.ok(type(by[id].summary) == "string" and #by[id].summary > 20, id .. " has its own sentence")
  end
  T.match(by["wan.detect"].summary, "the router at 192%.168%.1%.1 connects to the internet")
  T.eq(by["wifi.stations"].status, "ok"); T.eq(by["hosts.ports"].status, "ok")
end)

------------------------------------------------------------------ bridge mode
-- The Airtel modem in bridge mode, as it is in the field: no PPP interface and no default route
-- at all (another router dials the line), the fibre VLAN nas0_100 a port of br0 next to the LAN
-- ports, the VoIP VLAN (nas0_660) still routed and not in the bridge. Its own address stays .1.
local function airtel_as_bridge(ports)
  local fx = airtel_as_ap({ route = false })
  T.writef(fx .. "/cmd/ifconfig_br0", "br0       Link encap:Ethernet  HWaddr 02:00:5E:10:FE:01  \n" ..
           "          inet addr:192.168.1.1  Bcast:192.168.1.255  Mask:255.255.255.0\n          UP BROADCAST RUNNING MULTICAST  MTU:1500  Metric:1\n")
  os.execute("mkdir -p " .. q(fx .. "/fs/sys/class/net/br0/brif"))
  for _, p in ipairs(ports or { "eth0", "eth1", "nas0_100", "wlan0", "wlan1" }) do
    os.execute("mkdir -p " .. q(fx .. "/fs/sys/class/net/br0/brif/" .. p))
  end
  return fx
end

T.test("bridged_wan: the first bridge port the profile names as the internet side", function()
  local fx = airtel_as_bridge()
  sys.setup({ replay = fx })
  local ok, err = pcall(function()
    T.eq(config.bridged_wan({ lan = "br0", wan_bridge = { "^nas0_%d+$" } }), "nas0_100")
    T.eq(config.bridged_wan({ lan = "br0", wan_bridge = { "^ptm0" } }), nil, "no port matches")
    T.eq(config.bridged_wan({ lan = "br0" }), nil, "a profile that names nothing: never a bridge")
    T.eq(config.bridged_wan({ lan = "br0/../x", wan_bridge = { "." } }), nil, "not a device name")
    T.eq(config.bridged_wan({ lan = "br9", wan_bridge = { "." } }), nil, "no such bridge")
    -- with no default route, a bridged internet side is an access point; the third value names the port
    T.same({ config.topology_evidence({ lan = "br0", wan_bridge = { "^nas0_%d+$" } }) }, { "ap", nil, "nas0_100" })
    -- a default route through the bridge (the owner gave it a gateway): still a bridge, the same
    -- answer load and the runtime check both act on
    T.writef(fx .. "/fs/proc/net/route", VIA_LAN)
    T.same({ config.topology_evidence({ lan = "br0", wan_bridge = { "^nas0_%d+$" } }) }, { "ap", "192.168.1.1", "nas0_100" })
    T.same({ config.topology_evidence({ lan = "br0" }) }, { "ap", "192.168.1.1" }, "no profile pattern: a plain access point")
  end)
  sys.setup({})
  os.execute("rm -rf " .. fx)
  if not ok then error(err, 0) end
end)

T.test("vendor profile in bridge mode: an access point counted where the line enters", function()
  local fx = airtel_as_bridge()
  local c = load_on(fx)
  T.eq(c.topology, "ap"); T.eq(c.src.topology, "auto"); T.eq(c.topology_seen, "ap")
  T.eq(c.bridge, "nas0_100"); T.eq(c.src.bridge, "auto")
  T.eq(c.uplink_port, "nas0_100"); T.eq(c.uplink_kind, "device")
  T.eq(c.wan, nil, "the profile's PPP interface is not a WAN here"); T.eq(c.gateway, nil, "the main router is not known")
  T.eq(c.lan_ip, "192.168.1.1")
  os.execute("rm -rf " .. fx)
  -- the internet side not in the bridge and no route: nothing seen, as before (a router whose line is down)
  fx = airtel_as_bridge({ "eth0", "wlan0" })
  c = load_on(fx)
  T.eq(c.topology, nil); T.eq(c.bridge, nil); T.eq(c.wan, "ppp111")
  os.execute("rm -rf " .. fx)
  -- a default route of its own wins over the bridge port (a router, its VLAN bridged for another reason)
  fx = airtel_as_bridge()
  T.writef(fx .. "/fs/proc/net/route", VIA_PPP)
  c = load_on(fx)
  T.eq(c.topology, "router"); T.eq(c.bridge, nil)
  os.execute("rm -rf " .. fx)
  -- told to be a router: no bridge counting
  fx = airtel_as_bridge()
  c = load_on(fx, "config lookout 'main'\n\toption topology 'router'\n")
  T.eq(c.topology, "router"); T.eq(c.uplink_port, nil)
  os.execute("rm -rf " .. fx)
end)

T.test("bridge mode: the whole home's traffic counted on the fibre port, nothing pinged beyond the LAN", function()
  local fx = airtel_as_bridge()
  local r = G.run("native", "loop", fx)
  local s = json.parse(T.readf(r.run .. "/state.json") or "")
  local ins = T.readf(r.run .. "/ins.json")
  G.cleanup(r)
  os.execute("rm -rf " .. fx)
  T.eq(r.stderr, "", "stderr")
  T.ok(type(s) == "table", "state document")
  T.eq(s.setup.topology, "ap")
  T.eq(s.uplink.kind, "bridge"); T.eq(s.uplink.ifname, "nas0_100"); T.eq(s.uplink.counted, "port")
  T.eq(s.uplink.gateway_ip4, nil); T.eq(s.uplink.latency_ms, nil)
  T.eq(s.uplink.shared, nil, "the fibre port is not where this box's own cabled devices are")
  T.ok(s.wan.today_rx_bytes > 0, "the fibre port's traffic is the home's internet traffic")
  -- the fixture answers pings to 1.1.1.1 and 8.8.8.8: no reading means none was sent
  T.eq(s.wan.latency_ms.cloudflare, nil, "no internet pings: no route out"); T.eq(s.wan.latency_ms.google, nil)
  for _, k in ipairs(AP_OFF) do T.same(s.caps[k], { ok = false, why = "ap_mode" }, "caps." .. k) end
  ins = ins and json.parse(ins) or nil
  T.eq(ins and ins.down, nil, "no route out is not an outage here")
  for _, e in ipairs(s.events or {}) do T.ok(not tostring(e[4]):find("line dropped", 1, true), "no 'Internet line dropped' event") end
end)

T.test("bridge mode with a way out (a default route through the bridge): the internet is pinged", function()
  local fx = airtel_as_bridge()
  T.writef(fx .. "/fs/proc/net/route", VIA_LAN)
  local c = load_on(fx)
  T.eq(c.topology, "ap"); T.eq(c.bridge, "nas0_100"); T.eq(c.gateway, "192.168.1.1")
  local r = G.run("native", "loop", fx)
  local s = json.parse(T.readf(r.run .. "/state.json") or "")
  G.cleanup(r)
  os.execute("rm -rf " .. fx)
  T.eq(r.stderr, "", "stderr")
  T.eq(s.uplink.kind, "bridge"); T.eq(s.uplink.ifname, "nas0_100")
  T.ok(type(s.wan.latency_ms.cloudflare) == "number", "pinged: it has a route out")
end)

T.test("doctor in bridge mode: the line passes through, counted at its port", function()
  local DOC = require "lookout.doctor"
  local fx = airtel_as_bridge()
  local tmp = T.tmpdir()
  sys.setup({ replay = fx, own = { BASE = tmp } })
  local getenv = sys.getenv
  sys.getenv = function(k) if k:match("^LOOKOUT_") then return nil end; return getenv(k) end
  local ok, rep = pcall(function()
    local cfg = config.load({ base = tmp })
    return (DOC.run({ cfg = cfg, sys = sys, vendor = {}, base = tmp, scriptenv = "", probes = {} }))
  end)
  sys.getenv = getenv
  sys.setup({})
  os.execute("rm -rf " .. tmp .. " " .. fx)
  if not ok then error(rep, 0) end
  T.eq(rep.topology, "ap")
  local by = {}
  for _, c in ipairs(rep.checks) do by[c.id] = c end
  T.eq(by["wan.detect"].status, "unavailable"); T.eq(by["wan.detect"].why, "bridge_mode")
  T.match(by["wan.detect"].summary, "Bridge mode")
  T.match(by["wan.detect"].summary, "another router")
  T.eq(by["wan.counters"].status, "ok"); T.eq(by["wan.counters"].why, "bridge_mode")
  T.match(by["wan.counters"].summary, "nas0_100")
  for id in pairs(DOC.AP_OFF) do
    if id ~= "wan.detect" and id ~= "wan.counters" then T.eq(by[id].why, "ap_mode", id) end
  end
end)

------------------------------------------------------------------ what an access point finds out itself
local SW = require "lookout.analytics.sweep"

T.test("sweep: which addresses are asked", function()
  local l = SW.targets("192.168.1.2", 24, "192.168.1.1")
  -- every address, the known ones too: a sweep that skipped them made the kernel drop them
  T.eq(#l, 253, "254 hosts, less this box"); T.eq(l[1], "192.168.1.1"); T.eq(l[#l], "192.168.1.254")
  for _, ip in ipairs(l) do T.ok(ip ~= "192.168.1.2" and ip ~= "192.168.1.255" and ip ~= "192.168.1.0", ip) end
  T.eq(#SW.targets("192.168.1.2", "255.255.255.0"), 253, "a dotted mask"); T.eq(#SW.targets("192.168.1.2", nil), 253, "no mask: /24")
  T.eq(#SW.targets("10.0.4.9", 22), 1021, "a /22 is swept whole")
  -- a bigger LAN: the 254 around this box and the 254 around the main router, not 65 thousand
  l = SW.targets("10.0.7.20", 16, "10.0.0.1")
  T.eq(#l, 253 + 254); T.eq(l[1], "10.0.7.1"); T.eq(l[254], "10.0.0.1")
  T.eq(#SW.targets("10.0.7.20", 16, "10.0.7.1"), 253, "main router in the same 254: once")
  T.eq(#SW.targets("10.0.7.20", 16, "172.16.0.1"), 253, "a main router outside the LAN is not swept around")
  T.eq(#SW.targets("192.168.1.2", 30), 1); T.same(SW.targets("192.168.1.2", 31), {}); T.same(SW.targets("192.168.1.2", 32), {})
  T.same(SW.targets(nil, 24), {}); T.same(SW.targets("fe80::1", 24), {}); T.same(SW.targets("300.1.1.1", 24), {})
end)

T.test("sweep: the commands take addresses only, and run in the background", function()
  local c = SW.ping_cmd({ "192.168.1.3", "192.168.1.4" })
  T.match(c, "for i in 192%.168%.1%.3 192%.168%.1%.4; do ping %-c 1 %-W 1 %$i"); T.match(c, "</dev/null >/dev/null 2>&1 &$")
  T.eq(SW.ping_cmd({}), nil); T.eq(SW.ping_cmd({ "192.168.1.3", "1.1.1.1; reboot" }), nil); T.eq(SW.ping_cmd({ "$(reboot)" }), nil)
  c = SW.names_cmd({ "192.168.1.21" }, { "192.168.1.1", "192.168.1.53" }, "/tmp/lookout/sweep.names.1")
  T.match(c, "for s in 192%.168%.1%.1 192%.168%.1%.53; do nslookup %$i %$s 2>/dev/null && break; done", "each server in turn, until one knows the name")
  T.match(c, "> /tmp/lookout/sweep%.names%.1%.tmp; mv /tmp/lookout/sweep%.names%.1%.tmp /tmp/lookout/sweep%.names%.1%)"); T.match(c, "&$")
  T.match(SW.names_cmd({ "192.168.1.21" }, "192.168.1.1", "/tmp/x"), "for s in 192%.168%.1%.1; do", "one server as a string")
  T.eq(SW.names_cmd({ "192.168.1.21" }, "192.168.1.1; reboot", "/tmp/x"), nil); T.eq(SW.names_cmd({ "192.168.1.21" }, nil, "/tmp/x"), nil)
  T.eq(SW.names_cmd({ "192.168.1.21" }, { "192.168.1.1", "$(reboot)" }, "/tmp/x"), nil); T.eq(SW.names_cmd({ "192.168.1.21" }, {}, "/tmp/x"), nil)
  T.eq(SW.names_cmd({ "192.168.1.21" }, "192.168.1.1", "/tmp/x y"), nil); T.eq(SW.names_cmd({ "a" }, "192.168.1.1", "/tmp/x"), nil)
end)

T.test("sweep: names from both nslookup formats; what is not a name is dropped", function()
  local got = SW.parse_names(
    "## 192.168.1.21\nServer:\t\t192.168.1.1\nAddress:\t192.168.1.1:53\n\n21.1.168.192.in-addr.arpa\tname = Pixel-7.lan\n\n" ..
    "## 192.168.1.22\nServer:    192.168.1.1\nAddress 1: 192.168.1.1 router.lan\n\nName:      192.168.1.22\nAddress 1: 192.168.1.22 living-room-tv.home.\n" ..
    "## 192.168.1.23\nServer:\t\t192.168.1.1\nAddress:\t192.168.1.1:53\n\n** server can't find 23.1.168.192.in-addr.arpa: NXDOMAIN\n" ..
    "## 192.168.1.24\n24.1.168.192.in-addr.arpa\tname = 192-168-1-24.isp.example.\n" ..
    "## 192.168.1.25\n25.1.168.192.in-addr.arpa\tname = bad;name.lan\n" ..
    "## 192.168.1.26\n26.1.168.192.in-addr.arpa\tname = nas\n26.1.168.192.in-addr.arpa\tname = second.lan\n" ..
    -- a provider's made-up names are the address spelled out, not a device's name
    "## 192.168.1.27\n27.1.168.192.in-addr.arpa\tname = ip-192-168-1-27.isp.example.\n" ..
    "## 192.168.1.28\n28.1.168.192.in-addr.arpa\tname = host_28_1_168_192.isp.example.\n" ..
    -- the first server knows nothing, the second does
    "## 192.168.1.29\n** server can't find 29.1.168.192.in-addr.arpa: NXDOMAIN\n29.1.168.192.in-addr.arpa\tname = printer.home.arpa\n")
  T.same(got, { ["192.168.1.21"] = "Pixel-7", ["192.168.1.22"] = "living-room-tv", ["192.168.1.26"] = "nas", ["192.168.1.29"] = "printer" })
  T.same(SW.parse_names(""), {}); T.same(SW.parse_names(nil), {}); T.same(SW.parse_names("name = orphan.lan\n"), {}, "no address it belongs to")
end)

-- the collector's side, with the shell and the files stubbed
local function with_sweep(fn)
  local tmp = T.tmpdir()
  local exec, stat, readf, remove, replay = sys.exec, sys.stat, sys.readf, sys.remove, sys.replay
  local ran, files = {}, {}
  sys.exec = function(c) ran[#ran + 1] = c end
  sys.stat = function(p) return files[p] and { mtime = 0 } or nil end
  sys.readf = function(p) return files[p] end
  sys.remove = function(p) files[p] = nil end
  sys.replay = nil
  local st = SW.state
  local function reset(cfg)
    st.start, st.last, st.miss, st.ipof, st.names, st.asked, st.pending, st.round = nil, -1e9, {}, {}, {}, {}, nil, 0
    st.conf, st.conf_due = nil, nil
    for k in pairs(ran) do ran[k] = nil end
    SW.init({ cfg = cfg or { topology = "ap", run_dir = tmp, lan_ip = "192.168.1.2", lan_mask = 24 } })
  end
  local ok, err = pcall(fn, { tmp = tmp, ran = ran, files = files, st = st, reset = reset })
  sys.exec, sys.stat, sys.readf, sys.remove, sys.replay = exec, stat, readf, remove, replay
  reset({ topology = "router", run_dir = tmp })
  os.execute("rm -rf " .. tmp)
  if not ok then error(err, 0) end
end

T.test("sweep: each device has its own schedule; off where it has no business", function()
  with_sweep(function(e)
    local ran, st, GW = e.ran, e.st, "192.168.1.1"
    local K = { [GW] = "named already" }   -- so only the pings are counted here
    local arp = { [GW] = "gw" }
    -- off: a router, the switch in the settings, one-shot mode, no address of its own
    for _, c in ipairs({ { topology = "router" }, { topology = "ap", find_addresses = "0" }, { topology = "ap", oneshot = true }, { topology = "ap", lan_ip = false } }) do
      e.reset({ topology = c.topology, run_dir = e.tmp, lan_ip = c.lan_ip ~= false and "192.168.1.2" or nil, find_addresses = c.find_addresses, oneshot = c.oneshot })
      for _, t in ipairs({ 0, 100, 200 }) do SW.tick(t, { a = true }, arp, GW, K) end
      T.eq(#ran, 0, "off")
    end
    e.reset(); st.conf_due = 1e12   -- the half-hourly ping of the known addresses has its own test
    SW.tick(1000, { a = true }, arp, GW, K); T.eq(#ran, 0, "the first seconds: what is already known is read first")
    SW.tick(1016, {}, arp, GW, K); T.eq(#ran, 0, "every device has an address: nothing is asked")
    SW.tick(1020, { a = true }, arp, GW, K); T.eq(#ran, 0, "just showed up: still getting its address")
    SW.tick(1031, { a = true }, arp, GW, K)
    T.eq(#ran, 1, "asked about 10 s later"); T.match(ran[1], "ping %-c 1")
    T.ok(ran[1]:find(" 192.168.1.1 ", 1, true) ~= nil, "the known address is asked too"); T.ok(not ran[1]:find(" 192.168.1.2 ", 1, true), "not itself")
    SW.tick(1060, { a = true }, arp, GW, K); T.eq(#ran, 1)
    SW.tick(1092, { a = true }, arp, GW, K); T.eq(#ran, 2, "missed (asleep, mid-DHCP): once more a minute later")
    SW.tick(1092 + 599, { a = true }, arp, GW, K); T.eq(#ran, 2)
    SW.tick(1092 + 601, { a = true }, arp, GW, K); T.eq(#ran, 3, "then after 10 minutes")
    SW.tick(1693 + 3599, { a = true }, arp, GW, K); T.eq(#ran, 3)
    SW.tick(1693 + 3601, { a = true }, arp, GW, K); T.eq(#ran, 4, "an hour")
    SW.tick(5294 + 21599, { a = true }, arp, GW, K); T.eq(#ran, 4)
    SW.tick(5294 + 21601, { a = true }, arp, GW, K); T.eq(#ran, 5, "and every 6 hours from then on: what a device that is never found costs")
    -- a new device is not held back by the old one's schedule, but two sweeps keep a minute apart
    local t0 = 26895
    SW.tick(t0 + 10, { a = true, b = true }, arp, GW, K); T.eq(#ran, 5)
    SW.tick(t0 + 21, { a = true, b = true }, arp, GW, K); T.eq(#ran, 5, "due, but the last sweep was seconds ago")
    SW.tick(t0 + 61, { a = true, b = true }, arp, GW, K); T.eq(#ran, 6)
    T.eq(st.miss.b.n, 1); T.eq(st.miss.a.n, 6, "one sweep is for all of them")
    -- found (it has an address now): its schedule is gone, and starts over should it lose the address
    SW.tick(t0 + 70, { a = true }, { [GW] = "gw", ["192.168.1.9"] = "b" }, GW, K); T.eq(st.miss.b, nil)
    -- not found and no longer seen: the schedule is kept for a day, so its next visit does not start over
    SW.tick(t0 + 80, {}, arp, GW, K); T.eq(st.miss.a.n, 6)
    SW.tick(t0 + 80 + 86399, {}, arp, GW, K); T.ok(st.miss.a)
    SW.tick(t0 + 80 + 86401, {}, arp, GW, K); T.eq(st.miss.a, nil)
    -- this box's own address changed: the LAN it knows is the old one, nothing is asked
    e.reset(); st.start = 0
    SW.tick(100, { a = true }, arp, GW, K, "192.168.50.7"); SW.tick(200, { a = true }, arp, GW, K, "192.168.50.7"); T.eq(#ran, 0)
    SW.tick(300, { a = true }, arp, GW, K, "192.168.1.2"); SW.tick(311, { a = true }, arp, GW, K, "192.168.1.2"); T.eq(#ran, 1)
  end)
end)

T.test("sweep: an address found is remembered while the device is still seen", function()
  with_sweep(function(e)
    local st = e.st
    e.reset()
    local m2i, i2m = { m21 = "192.168.1.21", m22 = "192.168.1.22" }, { ["192.168.1.21"] = "m21", ["192.168.1.22"] = "m22" }
    SW.fill(100, m2i, i2m, { m21 = true, m22 = true })
    -- the kernel dropped both entries; m21 is still on Wi-Fi, m22 left
    m2i, i2m = {}, {}
    SW.fill(200, m2i, i2m, { m21 = true })
    T.same(m2i, { m21 = "192.168.1.21" }); T.same(i2m, { ["192.168.1.21"] = "m21" })
    -- m22 comes back within the day: it has its address again without a sweep
    m2i, i2m = {}, {}
    SW.fill(5000, m2i, i2m, { m21 = true, m22 = true }); T.eq(m2i.m22, "192.168.1.22")
    -- another device holds the address now: the old owner has none
    m2i, i2m = { m30 = "192.168.1.21" }, { ["192.168.1.21"] = "m30" }
    SW.fill(5100, m2i, i2m, { m21 = true, m30 = true })
    T.eq(m2i.m21, nil); T.eq(i2m["192.168.1.21"], "m30"); T.eq(st.ipof.m21, nil)
    -- gone for more than a day: forgotten
    m2i, i2m = {}, {}
    SW.fill(5200, m2i, i2m, {}); SW.fill(5200 + 86401, m2i, i2m, {}); T.eq(st.ipof.m22, nil)
    -- which devices are asked about: no address, or one only remembered for an hour
    e.reset()
    SW.fill(100, { m21 = "192.168.1.21" }, { ["192.168.1.21"] = "m21" }, { m21 = true })
    local o = { t = 200, stations = { m21 = { ifname = "phy0-ap0" }, m40 = { ifname = "phy0-ap0" } }, ports = { m50 = "lan1" }, mac2ip = {} }
    T.same(SW.missing(o), { m40 = true, m50 = true }, "m21 is remembered")
    o.t = 100 + 3600; T.same(SW.missing(o), { m21 = true, m40 = true, m50 = true }, "not confirmed for an hour: looked for again")
    o.mac2ip = { m21 = "192.168.1.21", m40 = "192.168.1.40" }; T.same(SW.missing(o), { m50 = true })
    -- two sweeps did not find it where it was remembered: it has another address now
    SW.fill(100, { m21 = "192.168.1.21" }, { ["192.168.1.21"] = "m21" }, { m21 = true })
    st.start = 0
    for _, t in ipairs({ 4000, 4011, 4072, 4073 }) do SW.tick(t, { m21 = true }, {}, "192.168.1.1") end
    T.eq(#e.ran, 2); T.ok(st.ipof.m21, "the second sweep's answers are still on their way")
    SW.tick(4093, { m21 = true }, {}, "192.168.1.1"); T.eq(st.ipof.m21, nil)
  end)
end)

-- Several Wi-Fi names on several VLANs, this box's one address on the management VLAN: a device
-- on another VLAN cannot be found from here, and must not set off a sweep each time it joins.
T.test("sweep: only devices on this box's own network are asked about", function()
  with_sweep(function(e)
    e.reset()
    local segs = { { id = "mgmt", ifname = "br-lan.99", bridge_dev = "br-lan", vlan = 99, ip4 = "10.0.99.12" }, { id = "lan", ifname = "br-lan.10", bridge_dev = "br-lan", vlan = 10 },
                   { id = "guest", ifname = "br-guest", bridge = true } }
    local rad = { { bss = { { ifname = "phy0-ap0", segment = "lan" }, { ifname = "phy0-ap1", segment = "mgmt" }, { ifname = "phy0-ap2", segment = "guest" }, { ifname = "phy0-ap3" } } } }
    local o = { t = 100, lan = "br-lan.99", segments = segs, rad = rad, mac2ip = {},
      stations = { s_lan = { ifname = "phy0-ap0" }, s_mgmt = { ifname = "phy0-ap1" }, s_guest = { ifname = "phy0-ap2" }, s_unknown = { ifname = "phy0-ap3" } },
      -- a Wi-Fi station is in the bridge's table as well
      ports = { p99 = "lan1", p10 = "lan2", pguest = "lan1.20", pplain = "lan3", s_lan = "phy0-ap0", s_guest = "phy0-ap2", s_mgmt = "phy0-ap1" },
      meta = { vlan = { p99 = 99, p10 = 10 }, bridge = { p99 = "br-lan", p10 = "br-lan", pguest = "br-guest", pplain = "br-lan", s_lan = "br-lan", s_guest = "br-guest", s_mgmt = "br-lan" } } }
    -- pplain: two networks share the bridge and its entry names no VLAN, so it may be on either
    T.same(SW.missing(o), { s_mgmt = true, s_unknown = true, p99 = true, pplain = "maybe" })
    -- a table that gives no VLAN at all (no `bridge` tool): a station on another network is still not asked about
    o.meta.vlan = nil
    T.same(SW.missing(o), { s_mgmt = true, s_unknown = true, p99 = "maybe", p10 = "maybe", pplain = "maybe" })
    o.meta.vlan = { p99 = 99, p10 = 10 }
    -- a plain access point (one network, or a probe that tells nothing): everything seen counts
    o.segments = { { id = "lan", ifname = "br-lan", bridge = true, ip4 = "192.168.1.2" } }; o.lan = "br-lan"; o.meta = { bridge = { p99 = "br-lan", p10 = "br-lan", pguest = "br-lan", pplain = "br-lan" } }
    local n = 0; for _, how in pairs(SW.missing(o)) do n = n + 1; T.eq(how, true) end
    T.eq(n, 8)
    o.segments, o.meta, o.rad = nil, nil, nil
    n = 0; for _, how in pairs(SW.missing(o)) do n = n + 1; T.eq(how, true) end
    T.eq(n, 8)
  end)
end)

-- What a day costs. Before, a device's schedule was forgotten the moment it was not seen, so
-- every visit of one that is never found started with two sweeps again.
T.test("sweep: a device that comes and goes does not start over; one that may be out of reach is asked twice", function()
  with_sweep(function(e)
    local ran, st, GW = e.ran, e.st, "192.168.1.1"
    local K, arp = { [GW] = "named already" }, { [GW] = "gw" }
    -- a sensor awake for 5 seconds every 10 minutes, asleep before a sweep can reach it
    e.reset(); st.start = 0; st.conf_due = 1e12
    for wake = 1000, 1000 + 86400, 600 do
      for t = wake, wake + 4, 2 do SW.tick(t, { sensor = true }, arp, GW, K) end
      SW.tick(wake + 6, {}, arp, GW, K); SW.tick(wake + 300, {}, arp, GW, K)
    end
    T.ok(#ran >= 4 and #ran <= 8, "sweeps in a day: " .. #ran)
    -- a phone on Wi-Fi that reconnects every 3 minutes and is never found
    e.reset(); st.start = 0; st.conf_due = 1e12
    for on = 1000, 1000 + 86400, 180 do
      for t = on, on + 120, 10 do SW.tick(t, { phone = true }, arp, GW, K) end
      SW.tick(on + 130, {}, arp, GW, K)
    end
    T.ok(#ran <= 8, "sweeps in a day: " .. #ran)
    -- a cabled device that may be on another VLAN: asked about twice, then once a day
    e.reset(); st.start = 0; st.conf_due = 1e12
    local miss = { cabled = "maybe" }
    for _, t in ipairs({ 1000, 1011, 1072 }) do SW.tick(t, miss, arp, GW, K) end
    T.eq(#ran, 2)
    for _, t in ipairs({ 1072 + 601, 1072 + 3601, 1072 + 21601, 1072 + 86399 }) do SW.tick(t, miss, arp, GW, K) end
    T.eq(#ran, 2, "not on this network, most likely: no third sweep the same day")
    SW.tick(1072 + 86401, miss, arp, GW, K); T.eq(#ran, 3)
  end)
end)

-- The kernel keeps an entry it does not use while its table is small, so a device that changed
-- its address showed the old one for good.
T.test("sweep: the known addresses are pinged every half hour; one that no longer answers there is looked for", function()
  with_sweep(function(e)
    local ran, st, GW = e.ran, e.st, "192.168.1.1"
    e.reset(); st.start = 0
    local K = { [GW] = "x", ["192.168.1.21"] = "x", ["192.168.1.22"] = "x", ["192.168.1.60"] = "x" }   -- named already: only pings are counted
    local present = { m21 = true, m22 = true }
    local function table_of(l) local m2i, i2m = {}, { ["192.168.1.2"] = "self", [GW] = "gw" }; for mac, ip in pairs(l) do m2i[mac] = ip; i2m[ip] = mac end; return m2i, i2m end
    local m2i, i2m = table_of({ m21 = "192.168.1.21", m22 = "192.168.1.22" })
    SW.fill(100, m2i, i2m, present); SW.tick(100, {}, i2m, GW, K)
    SW.fill(1898, m2i, i2m, present); SW.tick(1898, {}, i2m, GW, K); T.eq(#ran, 0)
    SW.tick(1900, {}, i2m, GW, K)
    T.eq(#ran, 1); T.match(ran[1], "for i in 192%.168%.1%.1 192%.168%.1%.21 192%.168%.1%.22; do ping", "those only, not itself")
    -- m21 answered; m22's entry failed (lookoutd does not take a failed entry for an address)
    m2i, i2m = table_of({ m21 = "192.168.1.21" })
    local o = { stations = { m21 = {}, m22 = {} }, mac2ip = m2i }
    o.t = 1920; T.same(SW.missing(o), {}, "the answers are still on their way")
    SW.fill(1920, m2i, i2m, present); T.eq(m2i.m22, "192.168.1.22", "still shown where it was, for now")
    m2i, i2m = table_of({ m21 = "192.168.1.21" }); o.mac2ip = m2i
    o.t = 1931; T.same(SW.missing(o), { m22 = true })
    -- the sweep finds it at its new address
    m2i, i2m = table_of({ m21 = "192.168.1.21", m22 = "192.168.1.60" })
    SW.fill(2000, m2i, i2m, present); T.eq(st.ipof.m22.ip, "192.168.1.60")
    o.mac2ip = m2i; o.t = 2001; T.same(SW.missing(o), {})
    SW.tick(3699, {}, i2m, GW, K); T.eq(#ran, 1); SW.tick(3700, {}, i2m, GW, K); T.eq(#ran, 2, "half an hour later, again")
  end)
end)

T.test("sweep: names are asked from the main router and kept with their device", function()
  with_sweep(function(e)
    local ran, st, files, GW = e.ran, e.st, e.files, "192.168.1.1"
    e.reset(); st.start = 0
    local arp = { [GW] = "gw", ["192.168.1.21"] = "m21", ["192.168.1.22"] = "m22", ["192.168.1.2"] = "self" }
    T.eq(SW.tick(100, {}, arp, { GW, "192.168.1.53" }, { ["192.168.1.22"] = "leased-name" }), false)
    T.eq(#ran, 1); T.match(ran[1], "for i in 192%.168%.1%.1 192%.168%.1%.21; do", "not itself, not one with a lease name")
    T.match(ran[1], "for s in 192%.168%.1%.1 192%.168%.1%.53; do"); T.match(ran[1], "sweep%.names%.1%.tmp")
    SW.tick(130, {}, arp, GW); T.eq(#ran, 1, "one round at a time")
    files[e.tmp .. "/sweep.names.1"] = "## 192.168.1.21\n21.1.168.192.in-addr.arpa\tname = Pixel-7.lan\n## 192.168.1.1\n1.1.168.192.in-addr.arpa\tname = jiofiber.local.html\n"
    T.eq(SW.tick(140, {}, arp, GW, { ["192.168.1.22"] = "leased-name" }), true, "new names: the caller shows them now")
    T.eq(files[e.tmp .. "/sweep.names.1"], nil, "read and removed")
    T.same(SW.names(arp), { ["192.168.1.21"] = "Pixel-7", ["192.168.1.1"] = "jiofiber" })
    T.eq(#ran, 1, "answered or not, an address is not asked again for hours")
    T.same(SW.names({ ["192.168.1.21"] = "other" }), {}, "the address moved to another device: its old name is not shown")
    SW.tick(200, {}, { ["192.168.1.21"] = "other" }, GW)
    T.eq(#ran, 2, "and it is asked again"); T.match(ran[2], "for i in 192%.168%.1%.21; do"); T.match(ran[2], "sweep%.names%.2%.tmp", "each round its own file")
    -- a lookup that never comes back is given up; its late answer is not taken for the next round's
    SW.tick(200 + 301, {}, { ["192.168.1.21"] = "other" }, GW); T.eq(st.pending, nil)
    files[e.tmp .. "/sweep.names.2"] = "## 192.168.1.21\n21.1.168.192.in-addr.arpa\tname = late.lan\n"
    SW.tick(600, {}, { ["192.168.1.21"] = "other" }, GW); T.same(SW.names(), { ["192.168.1.1"] = "jiofiber" }, "the late answer is not taken")
    -- no main router known: nothing to ask
    e.reset(); st.start = 0
    SW.tick(100, {}, arp, nil); SW.tick(100, {}, arp, {}); T.eq(#ran, 0)
  end)
end)

T.test("bridge table: the kernel's own copy when there is no tool; the VLAN an entry was learned in", function()
  local FDB = require "lookout.probes.hosts_fdb"
  local function e(mac, port, loc) return mac .. string.char(port, loc) .. "\0\0\0\0" .. "\0\0\0\0" end
  local bin = e("\2\0\94\16\0\254", 1, 0) .. e("\2\0\94\16\254\1", 1, 1) .. e("\2\0\94\16\0\1", 2, 0) .. e("\1\0\94\0\0\251", 1, 0)
  T.same(FDB.parse_brforward(bin), { ["02:00:5e:10:00:fe"] = 1, ["02:00:5e:10:00:01"] = 2 }, "not its own addresses, not multicast")
  T.same(FDB.parse_brforward(bin .. "\2\0\94"), { ["02:00:5e:10:00:fe"] = 1, ["02:00:5e:10:00:01"] = 2 }, "a cut-off entry is ignored")
  T.same(FDB.parse_brforward(""), {}); T.same(FDB.parse_brforward(nil), {})
  local ports, vlans = FDB.parse_bridge_fdb(
    "02:00:5e:20:00:30 dev lan1 vlan 30 master br-lan \n02:00:5e:20:00:31 dev lan2 master br-lan \n" ..
    "02:00:5e:20:fe:01 dev lan1 vlan 1 master br-lan permanent\n33:33:00:00:00:01 dev lan1 self permanent\n", "br-lan")
  T.same(ports, { ["02:00:5e:20:00:30"] = "lan1", ["02:00:5e:20:00:31"] = "lan2" }); T.same(vlans, { ["02:00:5e:20:00:30"] = 30 })
end)

-- The main router's MAC is in every bridge's table. Whichever bridge was read last used to win,
-- so the uplink port could come out as the guest bridge's.
T.test("bridge table: a MAC on several bridges keeps the port of the first", function()
  local FDB = require "lookout.probes.hosts_fdb"
  local ubus, sh = sys.ubus, sys.sh
  sys.ubus = function() return { lan1 = {}, ["lan1.20"] = {}, ["phy0-ap0"] = { devtype = "wlan" }, ["phy0-ap2"] = { devtype = "wlan" } } end
  sys.sh = function(c)
    if c == "bridge fdb show br br-lan" then return "02:00:5e:20:00:fe dev lan1 vlan 99 master br-lan \n02:00:5e:20:00:30 dev lan1 vlan 10 master br-lan \n" end
    if c == "bridge fdb show br br-guest" then return "02:00:5e:20:00:fe dev lan1.20 master br-guest \n02:00:5e:20:00:50 dev phy0-ap2 master br-guest \n" end
    return ""
  end
  local segs = { { id = "mgmt", ifname = "br-lan.99", bridge_dev = "br-lan", vlan = 99, members = { "lan1", "phy0-ap0" } }, { id = "lan", ifname = "br-lan.10", bridge_dev = "br-lan", vlan = 10 },
                 { id = "guest", ifname = "br-guest", bridge = true, members = { "lan1.20", "phy0-ap2" } } }
  local ok, ports, meta = pcall(function() return FDB.new({ probes = { net = { topology = function() return { segments = segs } end } } }):ports() end)
  sys.ubus, sys.sh = ubus, sh
  T.ok(ok, tostring(ports))
  T.same(ports, { ["02:00:5e:20:00:fe"] = "lan1", ["02:00:5e:20:00:30"] = "lan1", ["02:00:5e:20:00:50"] = "phy0-ap2" })
  T.same(meta.bridges, { "br-lan", "br-guest" }, "a bridge two networks share is read once")
  T.same(meta.bridge, { ["02:00:5e:20:00:fe"] = "br-lan", ["02:00:5e:20:00:30"] = "br-lan", ["02:00:5e:20:00:50"] = "br-guest" })
  T.same(meta.vlan, { ["02:00:5e:20:00:fe"] = 99, ["02:00:5e:20:00:30"] = 10 }); T.eq(meta.src, "bridge")
end)

-- Which devices an access point lists besides its Wi-Fi stations, and on which network.
T.test("access point devices: listed while the bridge sees them; the network only when it can be told", function()
  local N = require "lookout.normalize"
  local MD = { info = function() return nil end }
  local segs = { { id = "mgmt", ifname = "br-lan.99", bridge_dev = "br-lan", vlan = 99, ip4 = "10.0.99.12" }, { id = "lan", ifname = "br-lan.10", bridge_dev = "br-lan", vlan = 10 },
                 { id = "iot", ifname = "br-lan.30", bridge_dev = "br-lan", vlan = 30 }, { id = "guest", ifname = "br-guest", bridge = true } }
  local function L(topology)
    return { cfg = { topology = topology or "ap", lan = "br-lan.99", quirks = {}, wifi = {} }, P = { seen = {} }, names = {}, ip2name = {}, rad = {},
             mac2ip = { gw = "10.0.99.1", here = "10.0.99.20", left = "10.0.99.21", lately = "10.0.99.22", far = "10.0.99.23" },
             blocked = { here = true } }
  end
  local function x()
    return { t = 10000, stations = {}, topo = { segments = segs }, uplink = { mac = "gw", port = "lan1" },
             ports = { gw = "lan1", here = "lan2", far = "lan1.20", p10 = "lan2", p30 = "lan3", pguest = "lan4", pnov = "lan3", pup = "lan1.30", pwifi = "phy0-ap0" },
             portseen = { lately = 10000 - 899, left = 10000 - 901 },
             portmeta = { wifi = { ["phy0-ap0"] = true }, vlan = { p10 = 10, p30 = 30, pup = 30 }, bridge = { here = "br-lan", p10 = "br-lan", p30 = "br-lan", pnov = "br-lan", pguest = "br-guest", pup = "br-lan" } } }
  end
  local function by(l) local o = {}; for _, d in ipairs(l) do o[d.mac] = d end; return o end
  local Days = require "lookout.analytics.days"
  local day = Days.DAY
  Days.DAY = day or {}
  local ok, err = pcall(function()
  local d = by(N.other_devices(L(), x(), false, MD))
  T.eq(d.gw, nil, "the main router is not a device of this box")
  T.eq(d.left, nil, "gone from the bridge's table 15 minutes ago: its neighbour entry does not keep it listed")
  T.ok(d.lately, "seen by the bridge a moment ago")
  T.same(d.here.link, { type = "wired", port = "lan2" }); T.eq(d.here.segment, "mgmt", "it answered on this box's own network")
  T.eq(d.here.blocked, false, "an access point blocks nothing: a block from its time as a router is not shown")
  T.eq(d.far.link.via, "uplink", "a VLAN of the uplink port is the same cable")
  -- no address: the network is the VLAN its entry was learned in
  T.eq(d.p10.segment, "lan"); T.eq(d.p10.ip4, nil); T.eq(d.p30.segment, "iot")
  T.eq(d.pguest.segment, "guest", "the only network on its bridge")
  T.eq(d.pnov.segment, nil, "three networks share the bridge and the table gave no VLAN: not guessed")
  T.ok(d.pnov, "but it is listed")
  T.eq(d.pup, nil, "behind the uplink cable with no address: the main router's side, not listed")
  T.eq(d.pwifi, nil, "behind a Wi-Fi port: a station, not a cabled device")
  -- a table that tells nothing about bridges (vendor firmware): the one LAN
  local xx = x(); xx.topo = { segments = { { id = "lan", ifname = "br-lan.99", ip4 = "10.0.99.12" } } }; xx.portmeta = {}
  T.eq(by(N.other_devices(L(), xx, false, MD)).pnov.segment, "lan")
  -- a router: the neighbour table as before, blocks shown, nothing from the bridge alone
  xx = x(); xx.uplink = nil
  d = by(N.other_devices(L("router"), xx, false, MD))
  T.ok(d.left and d.gw); T.eq(d.here.blocked, true); T.eq(d.p10, nil); T.eq(d.far.link.via, nil)
  end)
  Days.DAY = day
  if not ok then error(err, 0) end
end)

-- Vendor firmware has no netifd to list the bridge's ports, so on an access point the kernel is
-- asked; a router's reading does not change (its golden files pin the commands it runs).
T.test("vendor firmware access point: the uplink port from the bridge's table, with brctl or without", function()
  for _, how in ipairs({ "brctl", "sysfs" }) do
    local fx = airtel_as_ap()
    T.writef(fx .. "/cmd/ls_sys_class_net_br0_brif", "eth0\nwlan0\nwlan1\n")
    for i, m in ipairs({ "eth0", "wlan0", "wlan1" }) do
      os.execute("mkdir -p " .. q(fx .. "/fs/sys/class/net/" .. m .. "/brport")); T.writef(fx .. "/fs/sys/class/net/" .. m .. "/brport/port_no", "0x" .. i .. "\n")
    end
    if how == "brctl" then
      T.writef(fx .. "/cmd/brctl_showmacs_br0", "port no\tmac addr\t\tis local?\tageing timer\n  1\t02:00:5e:10:00:fe\tno\t\t   0.20\n  1\t02:00:5e:10:fe:01\tyes\t\t   0.00\n  2\t02:00:5e:10:00:01\tno\t\t   0.10\n")
    else
      os.execute("mkdir -p " .. q(fx .. "/fs/sys/class/net/br0"))
      T.writef(fx .. "/fs/sys/class/net/br0/brforward", "\2\0\94\16\0\254\1\0" .. ("\0"):rep(8) .. "\2\0\94\16\254\1\1\1" .. ("\0"):rep(8) .. "\2\0\94\16\0\1\2\0" .. ("\0"):rep(8))
    end
    local s = oneshot(fx, "loop")
    T.eq(s.setup.topology, "ap", how)
    T.eq(s.uplink.ifname, "eth0", how .. ": the port the main router's MAC is behind"); T.eq(s.uplink.counted, "port", how)
    T.eq(s.uplink.shared, true, how .. ": its one wired interface, so its own cabled devices are behind it too")
    T.eq(s.caps.wired_hosts.ok, true, how)
    os.execute("rm -rf " .. fx)
  end
  -- its own address as it is now, not the one the settings loaded with (lookoutd starts over when they differ)
  local fx = airtel_as_ap()
  local ca = load_on(fx)
  T.eq(ca.lan_ip, "192.168.1.2")
  T.writef(fx .. "/cmd/ifconfig_br0", "br0       Link encap:Ethernet  HWaddr 02:00:5E:10:FE:01  \n          inet addr:192.168.50.7  Bcast:192.168.50.255  Mask:255.255.255.0\n")
  local pa = require("lookout.probes.net_proc").new({ cfg = ca })
  sys.setup({ replay = fx })
  local oka, ta = pcall(pa.topology, pa)
  sys.setup({})
  os.execute("rm -rf " .. fx)
  T.ok(oka, tostring(ta)); T.eq(ta.uplink.ip4, "192.168.50.7")
  -- as a router nothing new is run
  local c = load_on(T.fixture("airtel"))
  local t = require("lookout.probes.net_proc").new({ cfg = c })
  sys.setup({ replay = T.fixture("airtel") })
  local ok, topo = pcall(t.topology, t)
  sys.setup({})
  T.ok(ok, tostring(topo)); T.eq(topo.segments[1].bridge, nil); T.eq(topo.segments[1].members, nil)
end)

-- Several Wi-Fi names on different VLANs, one management address: the networks this box only
-- bridges are its networks too, and the management one is still "the LAN" the settings pick.
T.test("net_ubus: an access point lists the networks it bridges without an address", function()
  local dhcp = PU.uci("")
  local ifs = {
    { interface = "lan", up = true, proto = "none", device = "br-lan.10", l3_device = "br-lan.10" },
    { interface = "iot", up = true, proto = "none", device = "br-lan.30", l3_device = "br-lan.30" },
    { interface = "guest", up = true, proto = "none", device = "br-guest", l3_device = "br-guest" },
    { interface = "mgmt", up = true, proto = "static", device = "br-lan.99", l3_device = "br-lan.99", uptime = 100,
      ["ipv4-address"] = { { address = "10.0.99.12", mask = 24 } }, route = { { target = "0.0.0.0", mask = 0, nexthop = "10.0.99.1" } } },
    { interface = "wg", up = true, proto = "wireguard", device = "wg0", l3_device = "wg0" },
    { interface = "spare", up = false, proto = "none", device = "eth1", l3_device = "eth1" },
  }
  local dev = { ["br-lan"] = { type = "bridge", ["bridge-members"] = { "lan1", "phy0-ap0", "phy0-ap1" } }, ["br-guest"] = { type = "bridge", ["bridge-members"] = { "phy0-ap2" } } }
  local t = NU.build({ interface = ifs }, dev, PU.uci(""), dhcp, nil, 1000)
  T.eq(t.mode, "ap")
  local ids = {}
  for _, s in ipairs(t.segments) do ids[#ids + 1] = s.id end
  T.same(ids, { "mgmt", "lan", "guest", "iot" }, "the one that leads to the main router first; no tunnel, no unbridged port")
  T.eq(t.segments[1].ip4, "10.0.99.12"); T.eq(t.segments[2].ip4, nil); T.eq(t.segments[2].vlan, 10); T.eq(t.segments[4].vlan, 30)
  T.eq(t.segments[3].bridge, true); T.eq(t.segments[3].role, "guest"); T.eq(t.segments[4].role, "iot")
  -- "lan6" on "@lan" is the same network as "lan", not a second one; with the default route
  -- on it, "lan" (the one with the address) is still the first
  local flat = {
    { interface = "lan6", up = true, proto = "dhcpv6", device = "@lan", l3_device = "br-lan", route = { { target = "::", mask = 0, nexthop = "fe80::1" } } },
    { interface = "guest", up = true, proto = "none", device = "br-guest", l3_device = "br-guest" },
    { interface = "lan", up = true, proto = "static", device = "br-lan", l3_device = "br-lan", uptime = 100,
      ["ipv4-address"] = { { address = "192.168.1.2", mask = 24 } }, route = { { target = "0.0.0.0", mask = 0, nexthop = "192.168.1.1" } } },
    { interface = "also", up = true, proto = "none", device = "br-lan", l3_device = "br-lan" },
  }
  t = NU.build({ interface = flat }, dev, PU.uci(""), dhcp, nil, 1000)
  T.eq(t.mode, "ap"); ids = {}
  for _, s in ipairs(t.segments) do ids[#ids + 1] = s.id end
  T.same(ids, { "lan", "guest" }, "no alias, no second name for a device already listed")
  flat[3].route = nil
  t = NU.build({ interface = flat }, dev, PU.uci(""), dhcp, nil, 1000)
  T.eq(t.mode, "ap"); T.eq(t.uplink.id, "lan6"); T.eq(#t.segments, 2)
  T.eq(t.segments[1].id, "lan", "the way out is IPv6 only: the network with the address is still first")
  -- a router lists what it always did: only networks it has an address on
  ifs[4].route = nil
  ifs[#ifs + 1] = { interface = "wan", up = true, proto = "dhcp", device = "eth0", l3_device = "eth0", ["ipv4-address"] = { { address = "100.64.0.2", mask = 24 } }, route = { { target = "0.0.0.0", mask = 0, nexthop = "100.64.0.1" } } }
  t = NU.build({ interface = ifs }, dev, PU.uci(""), dhcp, nil, 1000)
  T.eq(t.mode, "router"); ids = {}
  for _, s in ipairs(t.segments) do ids[#ids + 1] = s.id end
  T.same(ids, { "mgmt" })
end)

T.test("an access point refuses to block or to switch an ad blocker: nothing it could do", function()
  local A = require "lookout.actions"
  local tmp = T.tmpdir()
  local called = {}
  local fw = { block = function() called[#called + 1] = "block" end, unblock = function() called[#called + 1] = "unblock" end }
  local ab = { set = function() called[#called + 1] = "set" end, update = function() called[#called + 1] = "update" end, allow = function() called[#called + 1] = "allow"; return true end }
  local wifi = { kick = function() called[#called + 1] = "kick" end }
  sys.setup({ own = { BASE = tmp } })
  local ok, err = pcall(function()
    local H = A.new({ cfg = { topology = "ap" }, base = tmp, data = tmp, run = tmp, fw = fw, adblock = ab, wifi = wifi })
    for _, c in ipairs({ { "block", { mac = "02:00:5e:20:00:01" } }, { "adblock", { on = true } }, { "adblock_update", {} }, { "adblock_allow", { domain = "example.com" } } }) do
      local r, why = H[c[1]](c[2])
      T.eq(r, nil, c[1]); T.match(why, "access point", c[1])
    end
    T.same(called, {}, "nothing was touched")
    T.eq(T.readf(tmp .. "/blocked.json"), nil)
    T.same(H.unblock({ mac = "02:00:5e:20:00:01" }), { ok = true, blocked = false }, "a block from its time as a router can still be cleared")
    T.same(H.kick({ mac = "02:00:5e:20:00:01" }), { ok = true, kicked = true }, "its own Wi-Fi is still its own")
    -- a router is unchanged
    called = {}
    H = A.new({ cfg = { topology = "router" }, base = tmp, data = tmp, run = tmp, fw = fw, adblock = ab, wifi = wifi })
    T.same(H.block({ mac = "02:00:5e:20:00:01" }), { ok = true, blocked = true }); T.same(called, { "block", "kick" })
  end)
  sys.setup({})
  os.execute("rm -rf " .. tmp)
  if not ok then error(err, 0) end
end)
