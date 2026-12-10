-- The internet on the switch's own Ethernet device (swconfig boxes: WAN = eth0, LAN = eth0.1).
-- eth0 then counts both sides, so download and upload come out as the same figure; the switch
-- port the internet cable is in counts only the internet. How the port is found (the switch
-- settings) or named (wan_port), how its counters are read, what the collector then reports and
-- what the doctor says.
--
-- Synthetic: no such router was at hand. The `swconfig ... get mib` text follows the ar8xxx
-- driver's source (a "MIB counters" line, then one "Name : value" line per counter, the byte
-- counters with a size in brackets; the default set is the two byte counters); the switch
-- settings are the stock ones of a one-CPU-port ath79 board with the internet VLAN's CPU port
-- made untagged.
local T = ...
local sys = require "lookout.sys"
local config = require "lookout.config"
local NU = require "lookout.probes.net_ubus"
local PU = require "lookout.probes.putil"
local G = require "golden"
local G2 = require "golden2"
local json = require "luci.jsonc"

local function q(s) return "'" .. tostring(s):gsub("'", "'\\''") .. "'" end

local function mib(rx, tx)
  return string.format("MIB counters\nRxGoodByte  : %.0f (8.4 GiB)\nTxByte      : %.0f (782.0 MiB)\n", rx, tx)
end

-- stock: the LAN ports and the internet port each in a VLAN, both tagged toward the CPU
local STOCK = "network.@switch[0]=switch\nnetwork.@switch[0].name='switch0'\nnetwork.@switch[0].reset='1'\nnetwork.@switch[0].enable_vlan='1'\n" ..
              "network.@switch_vlan[0]=switch_vlan\nnetwork.@switch_vlan[0].device='switch0'\nnetwork.@switch_vlan[0].vlan='1'\nnetwork.@switch_vlan[0].ports='2 3 4 5 0t'\n" ..
              "network.@switch_vlan[1]=switch_vlan\nnetwork.@switch_vlan[1].device='switch0'\nnetwork.@switch_vlan[1].vlan='2'\nnetwork.@switch_vlan[1].ports='1 0t'\n"
-- the internet VLAN untagged toward the CPU: WAN = eth0, LAN = eth0.1
local UNTAGGED = STOCK:gsub("ports='1 0t'", "ports='1 0'")

T.test("shared_wan: the internet interface has VLAN devices of its own", function()
  local nd = { eth0 = {}, ["eth0.1"] = {}, ["br-lan"] = {}, ["pppoe-wan"] = {} }
  T.eq(NU.shared_wan("eth0", nd), true)
  T.eq(NU.shared_wan("pppoe-wan", nd), false, "PPPoE has its own interface: only the internet passes it")
  T.eq(NU.shared_wan("eth0.2", { eth0 = {}, ["eth0.1"] = {}, ["eth0.2"] = {} }), false, "a VLAN device counts only its VLAN")
  T.eq(NU.shared_wan("eth", { ["eth0.1"] = {} }), false); T.eq(NU.shared_wan("eth0", { ["eth0.x"] = {}, ["eth0."] = {}, eth01 = {} }), false)
  T.eq(NU.shared_wan("wan", { wan = {}, lan1 = {} }), false, "a DSA port")
  T.eq(NU.shared_wan(nil, nd), false); T.eq(NU.shared_wan("eth0", nil), false); T.eq(NU.shared_wan("", nd), false)
end)

T.test("switch_wan_port: the one port in the VLAN that reaches the CPU untagged", function()
  T.same({ NU.switch_wan_port(PU.uci(UNTAGGED)) }, { "switch0", 1 })
  T.same({ NU.switch_wan_port(PU.uci(STOCK)) }, {}, "both VLANs tagged: nothing to find")
  T.same({ NU.switch_wan_port(PU.uci("")) }, {}); T.same({ NU.switch_wan_port(nil) }, {})
  -- a second port in the internet VLAN (a TV box bridged to the line): not guessed
  T.same({ NU.switch_wan_port(PU.uci((STOCK:gsub("ports='1 0t'", "ports='1 5 0'")))) }, {})
  -- the local network untagged instead, the internet tagged (LAN = eth0, WAN = eth0.2): the
  -- untagged VLAN has four ports, so no port is named
  T.same({ NU.switch_wan_port(PU.uci((STOCK:gsub("ports='2 3 4 5 0t'", "ports='2 3 4 5 0'")))) }, {})
  -- no VLAN is tagged anywhere (a switch with VLANs off, or one flat VLAN): the CPU port is not known
  T.same({ NU.switch_wan_port(PU.uci("network.@switch_vlan[0]=switch_vlan\nnetwork.@switch_vlan[0].device='switch0'\nnetwork.@switch_vlan[0].vlan='1'\nnetwork.@switch_vlan[0].ports='0 1'\n")) }, {})
  -- two switches: tagging on one says nothing about the other
  local two = STOCK .. "network.@switch_vlan[2]=switch_vlan\nnetwork.@switch_vlan[2].device='switch1'\nnetwork.@switch_vlan[2].vlan='1'\nnetwork.@switch_vlan[2].ports='0 4'\n"
  T.same({ NU.switch_wan_port(PU.uci(two)) }, {})
  -- a third VLAN, tagged at the CPU and at a trunk port
  local three = UNTAGGED .. "network.@switch_vlan[2]=switch_vlan\nnetwork.@switch_vlan[2].device='switch0'\nnetwork.@switch_vlan[2].vlan='30'\nnetwork.@switch_vlan[2].ports='5t 0t'\n"
  T.same({ NU.switch_wan_port(PU.uci(three)) }, { "switch0", 1 })
  -- a switch name that is no name is never put in a command
  T.same({ NU.switch_wan_port(PU.uci((UNTAGGED:gsub("device='switch0'", "device='sw;reboot'")))) }, {})
end)

T.test("switch_ports: every port the switch settings name, the CPU's left out", function()
  T.same(NU.switch_ports(PU.uci(UNTAGGED)), {
    { id = "switch0:1", sw = "switch0", n = 1, vlan = 2 }, { id = "switch0:2", sw = "switch0", n = 2, vlan = 1 },
    { id = "switch0:3", sw = "switch0", n = 3, vlan = 1 }, { id = "switch0:4", sw = "switch0", n = 4, vlan = 1 },
    { id = "switch0:5", sw = "switch0", n = 5, vlan = 1 } })
  T.eq(#NU.switch_ports(PU.uci(STOCK)), 5, "both VLANs tagged at the CPU: the same five")
  T.same(NU.switch_ports(PU.uci("")), {}); T.same(NU.switch_ports(nil), {})
  -- the CPU port untagged everywhere (no tagging at all): the port in every VLAN is the CPU's
  local flat = "network.@switch_vlan[0]=switch_vlan\nnetwork.@switch_vlan[0].device='switch0'\nnetwork.@switch_vlan[0].vlan='1'\nnetwork.@switch_vlan[0].ports='0 2 3'\n" ..
               "network.@switch_vlan[1]=switch_vlan\nnetwork.@switch_vlan[1].device='switch0'\nnetwork.@switch_vlan[1].vlan='2'\nnetwork.@switch_vlan[1].ports='0 1'\n"
  local ids = {}; for _, p in ipairs(NU.switch_ports(PU.uci(flat))) do ids[#ids + 1] = p.id end
  T.same(ids, { "switch0:1", "switch0:2", "switch0:3" })
  T.same(NU.switch_ports(PU.uci((UNTAGGED:gsub("device='switch0'", "device='sw;reboot'")))), {}, "a switch name that is no name")
end)

T.test("parse_port: 'switch0:1', a bare number, nothing else", function()
  T.same({ NU.parse_port("switch0:1") }, { "switch0", 1 }); T.same({ NU.parse_port("1") }, { "switch0", 1 })
  T.same({ NU.parse_port("switch1:5") }, { "switch1", 5 }); T.same({ NU.parse_port("0") }, { "switch0", 0 })
  T.same({ NU.parse_port("switch0:99") }, { "switch0", 99 })
  for _, v in ipairs({ "", "off", "auto", "switch0", "switch0:", ":1", "1;reboot", "switch0:1 x", "sw 0:1", "$(id):1", "switch0:999", "-1" }) do
    T.eq(NU.parse_port(v), nil, v)
  end
  T.eq(NU.parse_port(nil), nil); T.eq(NU.parse_port(1), nil)
end)

T.test("parse_swmib: a switch port's byte counters", function()
  T.same(NU.parse_swmib(mib(9000000000, 820000000)), { rx = 9000000000, tx = 820000000 }, "received at the port and sent from it")
  T.same(NU.parse_swmib("Port 1 MIB counters\nRxBroad     : 1532\nRxGoodByte  : 10\nRxBadByte   : 0\nTxBroad     : 7\nTxByte      : 20\nTxCollision : 0\n"),
         { rx = 10, tx = 20 }, "the long list, no size in brackets")
  T.same(NU.parse_swmib("MIB counters\nNo MIB data"), { rx = 0, tx = 0 }, "a port that has counted nothing yet")
  T.same(NU.parse_swmib("Port 0 MIB counters\nTxDrop    : 0\nTxBytes   : 7\nRxDrop    : 0\nRxBytes   : 9\n"), { rx = 9, tx = 7 }, "another driver's names")
  T.eq(NU.parse_swmib("Port 1 MIB counters\nRxGoodByte  : 10\n"), nil, "one side only")
  T.eq(NU.parse_swmib("Failed to find switch0\n"), nil); T.eq(NU.parse_swmib(""), nil); T.eq(NU.parse_swmib(nil), nil)
end)

------------------------------------------------------------------ the fixture
-- The Jio-shaped router fixture turned into a one-CPU-port swconfig box: the internet by DHCP on
-- eth0, the local network on eth0.1 in br-lan. Between the two samples 2.5 MB come down and
-- 250 kB go up, all of it for a cabled device: eth0 receives both the download (from the
-- internet) and the upload (from the device) and sends both on again.
local function swbox(network)
  local fx = T.tmpdir()
  os.execute("cp -R " .. q(T.fixture("generic/jio-pppoe")) .. "/. " .. q(fx) .. "/ && mkdir -p " .. q(fx .. "/frames/2/fs/proc/net") .. " " .. q(fx .. "/frames/2/cmd"))
  local dump = json.parse(T.readf(fx .. "/cmd/ubus_call_network.interface_dump"))
  local keep = {}
  for _, i in ipairs(dump.interface) do
    if i.interface == "wan" then
      i.proto, i.device, i.l3_device = "dhcp", "eth0", "eth0"
      i["ipv4-address"] = { { address = "100.64.0.77", mask = 24 } }
      i.route = { { target = "0.0.0.0", mask = 0, nexthop = "100.64.0.1", source = "0.0.0.0/0" } }
    end
    if i.interface ~= "wan6" and i.interface ~= "wan_6" then keep[#keep + 1] = i end
  end
  dump.interface = keep
  T.writef(fx .. "/cmd/ubus_call_network.interface_dump", json.stringify(dump))
  local dev = json.parse(T.readf(fx .. "/cmd/ubus_call_network.device_status"))
  for _, k in ipairs({ "lan1", "lan2", "lan3", "wan" }) do dev[k] = nil end
  dev.eth0 = { type = "Network device", devtype = "ethernet", up = true }
  dev["eth0.1"] = { type = "VLAN", devtype = "vlan", parent = "eth0", vid = 1, up = true }
  dev["br-lan"]["bridge-members"] = { "eth0.1", "phy0-ap0", "phy1-ap0" }
  T.writef(fx .. "/cmd/ubus_call_network.device_status", json.stringify(dev))
  -- (hardware offloading off: this is about the switch port, not the offload counters)
  T.writef(fx .. "/cmd/uci_-q_show_firewall", (T.readf(fx .. "/cmd/uci_-q_show_firewall"):gsub("[^\n]*flow_offloading[^\n]*\n", "")))
  if network then T.writef(fx .. "/cmd/uci_-q_show_network", network) end
  local function netdev(eth_rx, eth_tx, lan_rx, lan_tx)
    local function row(n, rx, tx) return string.format("%9s: %.0f 1000 0 0 0 0 0 0 %.0f 1000 0 0 0 0 0 0\n", n, rx, tx) end
    return "Inter-|   Receive                                                |  Transmit\n" ..
           " face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed\n" ..
           row("lo", 1000, 1000) .. row("eth0", eth_rx, eth_tx) .. row("eth0.1", lan_rx, lan_tx) .. row("br-lan", lan_rx, lan_tx) ..
           row("phy0-ap0", 23002, 12001) .. row("phy1-ap0", 8970269, 100648403)
  end
  T.writef(fx .. "/fs/proc/net/dev", netdev(9700000000, 9600000000, 700000000, 8800000000))
  T.writef(fx .. "/frames/2/fs/proc/net/dev", netdev(9700000000 + 2750000, 9600000000 + 2750000, 700000000 + 250000, 8800000000 + 2500000))
  T.writef(fx .. "/cmd/swconfig_dev_switch0_port_1_get_mib", mib(9000000000, 820000000))
  T.writef(fx .. "/frames/2/cmd/swconfig_dev_switch0_port_1_get_mib", mib(9000000000 + 2500000, 820000000 + 250000))
  return fx
end

local function oneshot(fx, conf)
  local r = G.run("native", "oneshot", fx, { setup = conf and function(base) T.writef(base .. "/lookout.conf", conf) end or nil })
  local out = T.readf(r.tmp .. "/stdout") or ""
  G.cleanup(r)
  T.eq(r.stderr, "", "stderr")
  local s = json.parse(out)
  T.ok(type(s) == "table", "state document is JSON: " .. out:sub(1, 200))
  return s, r.trace
end

local function load_on(fixture, conf)
  local tmp = T.tmpdir()
  if conf then T.writef(tmp .. "/lookout.conf", conf) end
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

local function doctor(fx, conf)
  local out, err = G2.doctor(fx, nil, conf)
  T.eq(err, "", "stderr")
  local r = json.parse(out)
  T.ok(type(r) == "table", "doctor prints JSON: " .. out:sub(1, 200))
  for _, c in ipairs(r.checks) do if c.id == "wan.counters" then return c end end
end

------------------------------------------------------------------ the collector
T.test("the internet on eth0 next to eth0.1: download and upload from the switch port, found from the switch settings", function()
  local fx = swbox(UNTAGGED)
  local s = oneshot(fx)
  os.execute("rm -rf " .. fx)
  T.eq(s.setup.topology, "router"); T.eq(s.wan.ifname, "eth0")
  -- received at the port = from the modem = down
  T.eq(s.wan.down_bps, 10000000); T.eq(s.wan.up_bps, 1000000)
  T.eq(s.wan.today_rx_bytes, 2500000); T.eq(s.wan.today_tx_bytes, 250000)
end)

T.test("the same box with nothing to find the port from: the interface's counters, the same both ways", function()
  local fx = swbox(STOCK)
  local s = oneshot(fx)
  T.eq(s.wan.down_bps, 11000000, "what eth0 counts: both sides"); T.eq(s.wan.up_bps, 11000000)
  -- ... until the owner names the port
  s = oneshot(fx, "config network 'network'\n\toption wan_port 'switch0:1'\n")
  T.eq(s.wan.down_bps, 10000000); T.eq(s.wan.up_bps, 1000000)
  T.eq(s.wan.today_rx_bytes, 2500000); T.eq(s.wan.today_tx_bytes, 250000)
  s = oneshot(fx, "config network 'network'\n\toption wan_port '1'\n")
  T.eq(s.wan.down_bps, 10000000, "a bare number is a port of switch0"); T.eq(s.wan.up_bps, 1000000)
  -- a port that gives no counters: the interface's counters stay
  s = oneshot(fx, "config network 'network'\n\toption wan_port 'switch0:3'\n")
  T.eq(s.wan.down_bps, 11000000); T.eq(s.wan.up_bps, 11000000)
  os.execute("rm -rf " .. fx)
end)

T.test("wan_port 'off': the switch is never asked", function()
  local fx = swbox(UNTAGGED)
  local s, trace = oneshot(fx, "config network 'network'\n\toption wan_port 'off'\n")
  os.execute("rm -rf " .. fx)
  T.eq(s.wan.down_bps, 11000000); T.eq(s.wan.up_bps, 11000000)
  T.ok(not trace:find("swconfig_dev_switch0_port", 1, true), "no swconfig call")
end)

T.test("a router whose internet interface carries nothing else asks no switch", function()
  local r = G.run("native", "oneshot", T.fixture("generic/jio-pppoe"))
  G.cleanup(r)
  T.eq(r.stderr, "", "stderr")
  T.ok(not r.trace:find("swconfig", 1, true), "no swconfig call"); T.ok(not r.trace:find("show_network", 1, true), "the switch settings are not read")
end)

T.test("a counter that starts over (the switch was reset) gives one empty sample, never a negative one", function()
  local fx = swbox(UNTAGGED)
  T.writef(fx .. "/frames/2/cmd/swconfig_dev_switch0_port_1_get_mib", mib(1200, 800))
  local s = oneshot(fx)
  os.execute("rm -rf " .. fx)
  T.eq(s.wan.down_bps, 0); T.eq(s.wan.up_bps, 0); T.eq(s.wan.today_rx_bytes, 0); T.eq(s.wan.today_tx_bytes, 0)
end)

T.test("a port that stops answering: nothing is counted meanwhile, never the shared interface's figures", function()
  local fx = swbox(UNTAGGED)
  -- from the third sample on the switch gives no counters while eth0 goes on counting both sides
  os.execute("mkdir -p " .. q(fx .. "/frames/3/cmd") .. " " .. q(fx .. "/frames/3/fs/proc/net") .. " " .. q(fx .. "/frames/7/cmd"))
  T.writef(fx .. "/frames/3/cmd/swconfig_dev_switch0_port_1_get_mib", "Failed to connect to the switch\n")
  for n = 3, 6 do
    os.execute("mkdir -p " .. q(fx .. "/frames/" .. n .. "/fs/proc/net"))
    T.writef(fx .. "/frames/" .. n .. "/fs/proc/net/dev", (T.readf(fx .. "/frames/2/fs/proc/net/dev"):gsub("eth0: %d+ 1000 0 0 0 0 0 0 %d+",
             string.format("eth0: %.0f 1000 0 0 0 0 0 0 %.0f", 9700000000 + n * 50000000, 9600000000 + n * 50000000))))
  end
  local function loop()
    local r = G.run("native", "loop", fx)
    local s = json.parse(T.readf(r.run .. "/state.json") or "")
    G.cleanup(r)
    T.eq(r.stderr, "", "stderr"); T.ok(type(s) == "table", "state document")
    return s
  end
  local s = loop()
  T.eq(s.wan.today_rx_bytes, 2500000, "what the port counted before it went quiet"); T.eq(s.wan.today_tx_bytes, 250000)
  T.eq(s.wan.down_bps, 0); T.eq(s.wan.up_bps, 0)
  -- it answers again: what passed meanwhile is counted then
  T.writef(fx .. "/frames/7/cmd/swconfig_dev_switch0_port_1_get_mib", mib(9000000000 + 7500000, 820000000 + 750000))
  s = loop()
  os.execute("rm -rf " .. fx)
  T.eq(s.wan.today_rx_bytes, 7500000); T.eq(s.wan.today_tx_bytes, 750000)
end)

------------------------------------------------------------------ settings
T.test("config: wan_port in the network section", function()
  local fx = T.fixture("generic/jio-pppoe")
  local function port(v) return load_on(fx, "config network 'network'\n\toption wan_port '" .. v .. "'\n").wan_port end
  T.eq(port("switch0:1"), "switch0:1"); T.eq(port("1"), "1"); T.eq(port("switch1:12"), "switch1:12")
  T.eq(port("off"), "off"); T.eq(port("OFF"), "off"); T.eq(port("none"), "off")
  T.eq(port("auto"), nil, "auto is what not setting it means"); T.eq(port(""), nil)
  T.eq(port("eth0"), nil, "an interface name is not a switch port"); T.eq(port("switch0:1; reboot"), nil); T.eq(port("switch0:123"), nil)
  T.eq(load_on(fx).wan_port, nil); T.eq(load_on(fx).wan_port_bad, nil)
  -- what names no port is kept apart, for the doctor to say so
  local bad = load_on(fx, "config network 'network'\n\toption wan_port 'eth0'\n")
  T.eq(bad.wan_port, nil); T.eq(bad.wan_port_bad, "eth0")
  T.eq(load_on(fx, "config network 'network'\n\toption wan_port 'auto'\n").wan_port_bad, nil)
  local c = load_on(fx, "config network 'network'\n\toption wan_port 'switch0:1'\n")
  T.eq(c.src.wan_port, "file", "lookout config says where it came from")
  T.eq(config.public(c).wan_port, "switch0:1")
end)

------------------------------------------------------------------ the doctor
T.test("doctor: says which switch port is counted, or that the interface is shared", function()
  local fx = swbox(UNTAGGED)
  local c = doctor(fx)
  T.eq(c.status, "ok"); T.eq(c.why, "switch_port"); T.eq(c.src, "swconfig")
  T.eq(c.summary, "Counting internet traffic at the switch port the internet cable is in (switch0:1).")
  -- the port is known but the switch gives no counters for it
  os.execute("rm -f " .. q(fx .. "/cmd/swconfig_dev_switch0_port_1_get_mib"))
  c = doctor(fx)
  T.eq(c.status, "degraded"); T.eq(c.why, "shared_device")
  os.execute("rm -rf " .. fx)
  fx = swbox(STOCK)
  c = doctor(fx)
  T.eq(c.status, "degraded"); T.eq(c.why, "shared_device")
  T.eq(c.summary, "The internet interface eth0 also carries the local network, so download and upload show the same figures.")
  T.match(c.fix.text, "wan_port"); T.eq(c.fix.cmd, nil)
  os.execute("rm -rf " .. fx)
  -- a VLAN device next to the internet interface on a box with no switch settings (a TV VLAN on
  -- a plain Ethernet port): no shared switch, nothing to name
  fx = swbox(nil)
  c = doctor(fx)
  T.eq(c.status, "ok"); T.eq(c.why, nil); T.eq(c.summary, "Counting internet traffic on eth0.")
  os.execute("rm -rf " .. fx)
  -- a router whose internet interface carries nothing else: as before
  local out = G2.doctor(T.fixture("generic/jio-pppoe"))
  for _, x in ipairs(json.parse(out).checks) do if x.id == "wan.counters" then T.ok(x.why ~= "shared_device" and x.why ~= "switch_port", "why " .. tostring(x.why)) end end
end)

T.test("doctor: a wan_port that names no port, or a port with no counters", function()
  local fx = swbox(UNTAGGED)
  local c = doctor(fx, "config network 'network'\n\toption wan_port 'eth0'\n")
  T.eq(c.status, "degraded"); T.eq(c.why, "port_invalid")
  T.eq(c.summary, "wan_port is set to 'eth0', which names no switch port, so it is ignored.")
  T.match(c.fix.text, "switch0:1")
  -- named in the settings, but the switch answers nothing for that port
  c = doctor(fx, "config network 'network'\n\toption wan_port 'switch0:3'\n")
  T.eq(c.status, "degraded"); T.eq(c.why, "port_unreadable")
  T.eq(c.summary, "The switch port switch0:3 set as wan_port gives no byte counters, so internet traffic is counted on the interface instead.")
  -- the same port named by hand as found on its own: counted
  c = doctor(fx, "config network 'network'\n\toption wan_port '1'\n")
  T.eq(c.status, "ok"); T.eq(c.why, "switch_port")
  os.execute("rm -rf " .. fx)
end)

------------------------------------------------------------------ the setup wizard
T.test("setup inventory: the switch's ports and the port found, for the Interfaces step", function()
  local SETUP = require "lookout.setup"
  local function inv(network, cfg)
    local fx = swbox(network)
    local tmp = T.tmpdir()
    sys.setup({ replay = fx, own = { BASE = tmp, RUN = tmp } })
    local ok, r = pcall(SETUP.inventory, { cfg = cfg, probes = { net = NU.new({}) }, report = {}, base = tmp })
    sys.setup({})
    os.execute("rm -rf " .. q(fx) .. " " .. q(tmp))
    if not ok then error(r, 0) end
    return r
  end
  local r = inv(UNTAGGED, { wan = "eth0" })
  local sw = r.interfaces.switch
  T.ok(sw, "a switch"); T.eq(sw.device, "eth0"); T.eq(sw.shared, true); T.eq(sw.auto, "switch0:1"); T.eq(#sw.ports, 5)
  T.eq(r.wan_port, "auto")
  r = inv(STOCK, { wan = "eth0", wan_port = "switch0:2" })
  T.eq(r.interfaces.switch.auto, nil, "nothing found on its own"); T.eq(r.wan_port, "switch0:2", "the current setting, for the proposal")
  T.eq(inv(STOCK, { wan = "eth0", wan_port = "3" }).wan_port, "switch0:3", "a bare number reads as switch0")
  T.eq(inv(STOCK, { wan = "eth0", wan_port = "off" }).wan_port, "off")
  r = inv(STOCK, { wan = "eth0", wan_port_bad = "port1" })
  T.eq(r.wan_port, nil, "a value that names no port: the wizard leaves it alone"); T.eq(r.interfaces.switch.bad, "port1")
  r = inv(nil, { wan = "eth0" })
  T.eq(r.interfaces.switch, nil, "no switch settings: nothing to choose")
end)
