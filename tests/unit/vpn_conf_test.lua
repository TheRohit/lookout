-- lib/lookout/vpn/conf.lua: a WireGuard connection's fields as the page sends them (parsed from the
-- provider's file), checked strictly, and the uci commands that make the connection and its
-- firewall zone. Keys below are made-up test values, not credentials.
local T = ...
local CF = require "lookout.vpn.conf"

local PRIV = "yAnz5TF+lXXJte14tji3zlMNq+hd2rYUIgJBgB3fBmk="
local PUB = "xTIBA5rboUvnH4htodjb6e697QjLERt1NAB4mZqp8Dg="
local PSK = "FpCyhws9cxwWoV4xELtfJvjJN+zQVRPISllRWgeopVE="

-- the shapes real provider files give, as the page's parser turns them into fields
local function base(o)
  local f = { private_key = PRIV, addresses = { "10.2.0.2/32" }, dns4 = { "10.2.0.1" }, public_key = PUB,
              endpoint_host = "nl-ams-wg-001.example.net", endpoint_port = 51820, allowed_all = true }
  for k, v in pairs(o or {}) do if v == "nil" then f[k] = nil else f[k] = v end end
  return f
end

T.test("vpn conf: accepts real provider shapes and drops what it doesn't know", function()
  local c = assert(CF.check(base({ PostUp = "iptables -A FORWARD", Table = "off", SaveConfig = true, Name = "x" })))
  T.same(c, { private_key = PRIV, addresses = { "10.2.0.2/32" }, dns4 = { "10.2.0.1" }, public_key = PUB,
              endpoint_host = "nl-ams-wg-001.example.net", endpoint_port = 51820, allowed_all = true })
  -- IPv4 and IPv6 addresses, two DNS servers, an MTU, a preshared key, keepalive, a port as text
  c = assert(CF.check(base({ addresses = { "10.64.12.7/32", "fc00:bbbb:bbbb:bb01::1:c06/128" }, dns4 = { "10.64.0.1", "1.1.1.1" },
                             mtu = 1420, preshared_key = PSK, keepalive = 25, endpoint_port = "51820" })))
  T.same(c.addresses, { "10.64.12.7/32", "fc00:bbbb:bbbb:bb01::1:c06/128" })
  T.eq(c.mtu, 1420); T.eq(c.preshared_key, PSK); T.eq(c.keepalive, 25); T.eq(c.endpoint_port, 51820)
  -- an endpoint as an address, IPv6 in brackets as files write it, a one-address string
  T.eq(CF.check(base({ endpoint_host = "185.65.135.1" })).endpoint_host, "185.65.135.1")
  T.eq(CF.check(base({ endpoint_host = "[2a03:1b20:1:f011::a01f]" })).endpoint_host, "2a03:1b20:1:f011::a01f")
  T.eq(CF.check(base({ endpoint_host = "VPN.Example.NET" })).endpoint_host, "vpn.example.net")
  T.same(CF.check(base({ addresses = "10.0.0.2/24" })).addresses, { "10.0.0.2/24" })
  -- an edit without a key (the stored one stays), no DNS line
  c = assert(CF.check(base({ private_key = "nil", dns4 = "nil" })))
  T.eq(c.private_key, nil); T.same(c.dns4, {})
end)

T.test("vpn conf: refuses each bad field, quotes, $(), back-ticks, line breaks and oversize values", function()
  local function bad(field, v)
    local c, why, f = CF.check(base({ [field] = v }))
    T.eq(c, nil, field .. "=" .. tostring(v)); T.eq(why, "conf"); T.eq(f, field)
  end
  for _, k in ipairs({ PRIV:sub(1, 43), PRIV .. "=", PRIV:sub(1, 42) .. "'=", PRIV:sub(1, 40) .. "$(x)", PRIV:sub(1, 42) .. "`=",
                       PRIV:sub(1, 42) .. "\n=", "", 5, { PRIV } }) do bad("private_key", k) end
  bad("public_key", "nil"); bad("public_key", PUB:sub(1, 43) .. " "); bad("preshared_key", "short=")
  for _, a in ipairs({ "nil", {}, { "10.2.0.2" }, { "10.2.0.2/33" }, { "10.2.0.256/32" }, { "1.2.3.4/32", "5.6.7.8/32", "9.9.9.9/32" },
                       { "10.2.0.2/32'; reboot" }, { "fc00::1/129" }, { "fc00:::1/64" }, { "12345::1/64" }, { x = "1.2.3.4/32" },
                       -- IPv6 that isn't an address: too few groups without "::", two "::", too many groups
                       { "10.2.0.2/32", "1:2/64" }, { "10.2.0.2/32", "1:2:3:4:5:6:7/64" }, { "10.2.0.2/32", "1::2::3/64" },
                       { "10.2.0.2/32", "1:2:3:4:5:6:7:8:9/64" }, { "10.2.0.2/32", "1:2:3:4::5:6:7:8/64" }, { "10.2.0.2/32", ":1:2:3:4:5:6:7/64" },
                       -- IPv6 only: devices go through it over IPv4
                       { "fc00::2/128" }, { "fc00::2/128", "fd00::3/64" } }) do bad("addresses", a) end
  -- the forms that are addresses
  for _, a in ipairs({ "1:2:3:4:5:6:7:8", "::1", "fc00::", "::", "1::8", "1:2:3:4:5:6::8", "FC00:BBBB::1" }) do
    T.ok(CF.check(base({ addresses = { "10.2.0.2/32", a .. "/64" } })), a)
  end
  for _, d in ipairs({ { "10.2.0.1", "10.2.0.2", "10.2.0.3" }, { "fc00::1" }, { "dns.example" }, { "10.2.0.1;id" }, 7 }) do bad("dns4", d) end
  for _, m in ipairs({ 1279, 1501, 1420.5, "1420'", "x" }) do bad("mtu", m) end
  for _, h in ipairs({ "nil", "", "-x.example", "a b.example", "host$(reboot)", "h`id`", "h'x", "h\nx", "a..b", string.rep("a", 254), 5 }) do bad("endpoint_host", h) end
  for _, p in ipairs({ "nil", 0, 65536, "51820; reboot", 1.5, "" }) do bad("endpoint_port", p) end
  for _, a in ipairs({ "nil", false, "true", 1 }) do bad("allowed_all", a) end
  for _, k in ipairs({ -1, 601, "25s" }) do bad("keepalive", k) end
  T.eq(select(2, CF.check("text")), "conf")
end)

T.test("vpn conf: the network interface and its peer, every value single-quoted, no DNS option", function()
  local c = assert(CF.check(base({ addresses = { "10.2.0.2/32", "fc00::2/128" }, mtu = 1420, preshared_key = PSK })))
  local cmds = CF.uci(2, c)
  T.same(cmds, {
    "uci -q delete network.lkvpn2_peer",
    "uci set network.lkvpn2=interface",
    "uci set network.lkvpn2.proto='wireguard'",
    "uci -q delete network.lkvpn2.disabled",
    "uci set network.lkvpn2.private_key='" .. PRIV .. "'",
    "uci -q delete network.lkvpn2.addresses",
    "uci add_list network.lkvpn2.addresses='10.2.0.2/32'",
    "uci add_list network.lkvpn2.addresses='fc00::2/128'",
    "uci -q delete network.lkvpn2.mtu",
    "uci set network.lkvpn2.mtu='1420'",
    "uci -q delete network.lkvpn2.dns",
    "uci set network.lkvpn2.delegate='0'",
    "uci set network.lkvpn2_peer=wireguard_lkvpn2",
    "uci set network.lkvpn2_peer.description='lookout'",
    "uci set network.lkvpn2_peer.public_key='" .. PUB .. "'",
    "uci set network.lkvpn2_peer.preshared_key='" .. PSK .. "'",
    "uci set network.lkvpn2_peer.endpoint_host='nl-ams-wg-001.example.net'",
    "uci set network.lkvpn2_peer.endpoint_port='51820'",
    "uci add_list network.lkvpn2_peer.allowed_ips='0.0.0.0/0'",
    "uci set network.lkvpn2_peer.route_allowed_ips='0'",
    "uci set network.lkvpn2_peer.persistent_keepalive='25'",
  })
  for _, l in ipairs(cmds) do T.ok(not l:find("%.dns='"), "no dns option: " .. l) end
  -- an edit without a key keeps the stored one (no private_key line); a shorter keepalive is kept
  local e = CF.uci(1, assert(CF.check(base({ private_key = "nil", keepalive = 15 }))))
  for _, l in ipairs(e) do T.ok(not l:find("private_key", 1, true), l) end
  T.eq(e[#e], "uci set network.lkvpn1_peer.persistent_keepalive='15'")
  T.eq(CF.uci(1, assert(CF.check(base({ keepalive = 0 }))))[18], "uci set network.lkvpn1_peer.persistent_keepalive='25'")
  T.eq(CF.uci(1, assert(CF.check(base({ keepalive = 120 }))))[18], "uci set network.lkvpn1_peer.persistent_keepalive='25'")
  T.same(CF.remove_cmds(3), { "uci -q delete network.lkvpn3_peer", "uci -q delete network.lkvpn3" })
  T.ok(not pcall(CF.uci, 5, c), "slots 1-4 only"); T.ok(not pcall(CF.remove_cmds, "1; reboot"))
  -- a value that did not pass check never reaches the command list
  T.ok(not pcall(CF.uci, 1, { private_key = "a'b", addresses = {}, public_key = PUB, endpoint_host = "h", endpoint_port = 1 }))
  -- as `uci batch` input
  T.eq(CF.batch({ "uci -q delete network.x", "uci set network.x=interface" }), "delete network.x\nset network.x=interface\n")
end)

T.test("vpn conf: the firewall zone, its forwardings from the home zones, removal, conflicts", function()
  local U = require "lookout.probes.putil"
  local fw = U.uci(table.concat({
    "firewall.lan=zone", "firewall.lan.name='lan'", "firewall.lan.network='lan'",
    "firewall.wan=zone", "firewall.wan.name='wan'", "firewall.wan.network='wan' 'wan6'",
    "firewall.guest=zone", "firewall.guest.name='guest'", "firewall.guest.network='guest'",
    "firewall.iot=zone", "firewall.iot.name='iot'",
    "firewall.lookout_ts=zone", "firewall.lookout_ts.name='lookout_ts'",
    "firewall.@forwarding[0]=forwarding", "firewall.@forwarding[0].src='lan'", "firewall.@forwarding[0].dest='wan'",
    "firewall.@forwarding[1]=forwarding", "firewall.@forwarding[1].src='guest'", "firewall.@forwarding[1].dest='wan'",
    "firewall.@forwarding[2]=forwarding", "firewall.@forwarding[2].src='iot'", "firewall.@forwarding[2].dest='wan'", "firewall.@forwarding[2].enabled='0'",
    "firewall.@forwarding[3]=forwarding", "firewall.@forwarding[3].src='lookout_ts'", "firewall.@forwarding[3].dest='wan'",
  }, "\n"))
  T.same(CF.home_zones(fw), { "lan", "guest" }, "lan first, then zones allowed out (not disabled ones, not lookout's own)")
  local c = CF.zone_cmds({ 2, 1 }, { "lan", "guest" })
  local want = CF.zone_remove_cmds()
  for _, x in ipairs({ "uci set firewall.lookout_vpn=zone", "uci set firewall.lookout_vpn.name='lookout_vpn'", "uci set firewall.lookout_vpn.input='REJECT'",
    "uci set firewall.lookout_vpn.output='ACCEPT'", "uci set firewall.lookout_vpn.forward='REJECT'", "uci set firewall.lookout_vpn.masq='1'",
    "uci set firewall.lookout_vpn.mtu_fix='1'", "uci add_list firewall.lookout_vpn.network='lkvpn1'", "uci add_list firewall.lookout_vpn.network='lkvpn2'",
    "uci set firewall.lookout_vpn_lan=forwarding", "uci set firewall.lookout_vpn_lan.src='lan'", "uci set firewall.lookout_vpn_lan.dest='lookout_vpn'",
    "uci set firewall.lookout_vpn_f2=forwarding", "uci set firewall.lookout_vpn_f2.src='guest'", "uci set firewall.lookout_vpn_f2.dest='lookout_vpn'" }) do want[#want + 1] = x end
  T.same(c, want)
  for _, l in ipairs(c) do T.ok(l:match("^uci %-?q? ?[%w_]+ firewall%.lookout_vpn"), "only lookout_vpn* sections: " .. l) end
  T.eq(CF.zone_remove_cmds()[1], "uci -q delete firewall.lookout_vpn")
  T.eq(#CF.zone_remove_cmds(), 2 + CF.MAX_ZONES)
  T.ok(not pcall(CF.zone_cmds, { 1 }, { "lan'; reboot" }), "zone names are checked")
  -- another zone already holds the interface: lookout leaves it alone
  T.eq(CF.zone_conflict(fw, 1), nil)
  local fw2 = U.uci("firewall.vpn=zone\nfirewall.vpn.name='vpn'\nfirewall.vpn.network='lkvpn1'\n")
  T.eq(CF.zone_conflict(fw2, 1), "vpn"); T.eq(CF.zone_conflict(fw2, 2), nil)
  T.eq(CF.zone_conflict(U.uci("firewall.lookout_vpn=zone\nfirewall.lookout_vpn.name='lookout_vpn'\nfirewall.lookout_vpn.network='lkvpn1'\n"), 1), nil, "our own zone")
  T.eq(CF.zone_conflict(U.uci("firewall.@zone[3]=zone\nfirewall.@zone[3].name='lookout_vpn'\n"), 1), "lookout_vpn", "a zone of that name lookout did not make")
end)

local function has(l, x) for _, v in ipairs(l) do if v == x then return true end end; return false end

T.test("vpn conf: a tunnel set up outside lookout: its device in lookout's zone, or forwardings into its own", function()
  -- in no zone: its device joins lookout_vpn (no network of lookout's needed)
  local c = CF.zone_cmds({}, { "lan" }, { devices = { "tun0" } })
  T.ok(has(c, "uci add_list firewall.lookout_vpn.device='tun0'"))
  T.ok(has(c, "uci set firewall.lookout_vpn_lan.src='lan'"), "the home zones forward into it")
  for _, l in ipairs(c) do T.ok(not l:find("network=", 1, true), "no lkvpnN network: " .. l) end
  T.same(CF.zone_cmds({}, { "lan" }), CF.zone_remove_cmds(), "nothing left in it: the zone goes")
  T.ok(not pcall(CF.zone_cmds, {}, { "lan" }, { devices = { "tun0'; reboot" } }), "device names are checked")
  -- in a zone of its own: lookout's forwardings from the home zones into it, named for the slot
  T.eq(CF.fwd_name(3, 2), "lookout_vpn_c3_2")
  local f = CF.zone_cmds({}, { "lan" }, { forwards = { { slot = 3, zone = "vpnzone", from = { "lan", "guest" } } } })
  T.ok(has(f, "uci set firewall.lookout_vpn_c3_1=forwarding")); T.ok(has(f, "uci set firewall.lookout_vpn_c3_1.src='lan'"))
  T.ok(has(f, "uci set firewall.lookout_vpn_c3_1.dest='vpnzone'")); T.ok(has(f, "uci set firewall.lookout_vpn_c3_2.src='guest'"))
  T.ok(not has(f, "uci set firewall.lookout_vpn=zone"), "lookout's zone not made for it")
  for _, l in ipairs(f) do T.ok(l:match("^uci %-?q? ?[%w_]+ firewall%.lookout_vpn"), "only lookout_vpn* sections: " .. l) end
  T.ok(not pcall(CF.zone_cmds, {}, {}, { forwards = { { slot = 1, zone = "lookout_vpn", from = { "lan" } } } }), "never into lookout's own zone this way")
  T.ok(not pcall(CF.zone_cmds, {}, {}, { forwards = { { slot = 1, zone = "x'y", from = { "lan" } } } }))
  -- removal: the named forwardings too, and only lookout's
  local r = CF.zone_remove_cmds({ "lookout_vpn_c3_1", "lookout_vpn_c3_2" })
  T.eq(r[#r], "uci -q delete firewall.lookout_vpn_c3_2")
  T.ok(not pcall(CF.zone_remove_cmds, { "wan" }), "never a section lookout did not make")
  T.ok(not pcall(CF.zone_remove_cmds, { "lookout_vpn_c1'; reboot" }))
end)

T.test("vpn conf: the exit node's rules as netifd sections (lookout_vpn_exit*), and their removal", function()
  local on, off = CF.exit_rule_cmds(true), CF.exit_rule_cmds(false)
  T.ok(has(on, "uci set network.lookout_vpn_exit4_5262=rule")); T.ok(has(on, "uci set network.lookout_vpn_exit4_5262.priority='5262'"))
  T.ok(has(on, "uci set network.lookout_vpn_exit4_5262.mark='0x0/0x0f000000'")); T.ok(has(on, "uci set network.lookout_vpn_exit4_5262.lookup='main'"))
  T.ok(has(on, "uci set network.lookout_vpn_exit4_5264.action='unreachable'"))
  T.ok(has(on, "uci set network.lookout_vpn_exit4_5263.suppress_prefixlength='1'"))
  T.ok(has(on, "uci set network.lookout_vpn_exit4_5268.lookup='784'")); T.ok(has(on, "uci set network.lookout_vpn_exit4_5268.mark='0x04000000/0x0f000000'"))
  T.ok(has(on, "uci set network.lookout_vpn_exit6_5262=rule6")); T.ok(has(on, "uci set network.lookout_vpn_exit6_5263.action='unreachable'"))
  for _, l in ipairs(on) do T.ok(l:match("^uci %-?q? ?[%w_]+ network%.lookout_vpn_exit[46]_526%d"), "only lookout_vpn_exit* sections: " .. l) end
  T.eq(#off, 11); for _, l in ipairs(off) do T.match(l, "^uci %-q delete network%.lookout_vpn_exit[46]_526%d$") end
end)

T.test("vpn tunnels: what is already on the router (WireGuard, tun, tap, OpenVPN) and what is left out", function()
  local TU = require "lookout.vpn.tunnels"
  T.eq(TU.p2p("0x1091"), true); T.eq(TU.p2p("0x1003"), false); T.eq(TU.p2p(nil), false)
  T.eq(TU.up("0x1091", "unknown\n"), true); T.eq(TU.up("0x1091", "down"), false); T.eq(TU.up("0x1090", "up"), false)
  local files = {
    ["/sys/class/net/wg0/flags"] = "0x91\n", ["/sys/class/net/wg0/operstate"] = "unknown\n", ["/sys/class/net/wg0/ifindex"] = "8\n",
    ["/sys/class/net/wg0/uevent"] = "DEVTYPE=wireguard\nINTERFACE=wg0\n",
    ["/sys/class/net/tun0/flags"] = "0x1091\n", ["/sys/class/net/tun0/operstate"] = "unknown\n", ["/sys/class/net/tun0/ifindex"] = "9\n",
    ["/sys/class/net/tun0/tun_flags"] = "0x1001\n", ["/sys/class/net/tun0/uevent"] = "INTERFACE=tun0\n",
    ["/sys/class/net/tap0/flags"] = "0x1003\n", ["/sys/class/net/tap0/ifindex"] = "10\n", ["/sys/class/net/tap0/tun_flags"] = "0x1002\n",
    ["/sys/class/net/tun1/flags"] = "0x1091\n", ["/sys/class/net/tun1/ifindex"] = "11\n", ["/sys/class/net/tun1/tun_flags"] = "0x1001\n",
    ["/sys/class/net/lkvpn1/flags"] = "0x91\n", ["/sys/class/net/lkvpn1/ifindex"] = "12\n", ["/sys/class/net/lkvpn1/uevent"] = "DEVTYPE=wireguard\n",
    ["/sys/class/net/tailscale0/flags"] = "0x1091\n", ["/sys/class/net/tailscale0/ifindex"] = "13\n", ["/sys/class/net/tailscale0/tun_flags"] = "0x1001\n",
    ["/sys/class/net/eth0/flags"] = "0x1003\n", ["/sys/class/net/eth0/ifindex"] = "2\n",
    ["/sys/class/net/wgs/flags"] = "0x91\n", ["/sys/class/net/wgs/ifindex"] = "14\n", ["/sys/class/net/wgs/uevent"] = "DEVTYPE=wireguard\n",
    -- the IP-in-IP device (whenever its module is loaded): a "tun" name, not a tunnel out
    ["/sys/class/net/tunl0/flags"] = "0x80\n", ["/sys/class/net/tunl0/ifindex"] = "15\n",
    -- an OpenVPN server configured by a file of its own (no server option in the settings)
    ["/sys/class/net/tun2/flags"] = "0x1091\n", ["/sys/class/net/tun2/ifindex"] = "16\n", ["/sys/class/net/tun2/tun_flags"] = "0x1001\n",
    ["/etc/openvpn/home.conf"] = "# home\nport 1194\n  dev tun2\nmode server\ntls-server\n",
    ["/etc/openvpn/work.ovpn"] = "client\ndev tun3\nremote vpn.example.net 1194\n",
  }
  local uci = {
    network = "network.wg0=interface\nnetwork.wg0.proto='wireguard'\n"
      .. "network.wgs=interface\nnetwork.wgs.proto='wireguard'\nnetwork.wgs.listen_port='51820'\n"
      .. "network.vpn=interface\nnetwork.vpn.proto='none'\nnetwork.vpn.device='tun0'\n",
    firewall = "firewall.v=zone\nfirewall.v.name='vpn'\nfirewall.v.network='vpn'\n"
      .. "firewall.w=zone\nfirewall.w.name='wan'\nfirewall.w.network='wan' 'wg0'\n",
    openvpn = "openvpn.office=openvpn\nopenvpn.office.enabled='1'\nopenvpn.office.dev='tun0'\nopenvpn.office.client='1'\n"
      .. "openvpn.srv=openvpn\nopenvpn.srv.enabled='1'\nopenvpn.srv.dev='tun1'\nopenvpn.srv.server='10.8.0.0 255.255.255.0'\n"
      .. "openvpn.later=openvpn\nopenvpn.later.enabled='1'\nopenvpn.later.dev='tun5'\n"
      .. "openvpn.off=openvpn\nopenvpn.off.enabled='0'\nopenvpn.off.dev='tun6'\n"
      .. "openvpn.bad=openvpn\nopenvpn.bad.enabled='1'\nopenvpn.bad.dev='tun7; reboot'\n"
      .. "openvpn.home=openvpn\nopenvpn.home.enabled='1'\nopenvpn.home.config='/etc/openvpn/home.conf'\n"
      .. "openvpn.work=openvpn\nopenvpn.work.enabled='1'\nopenvpn.work.config='/etc/openvpn/work.ovpn'\n"
      .. "openvpn.odd=openvpn\nopenvpn.odd.enabled='1'\nopenvpn.odd.config='/etc/../etc/shadow'\n",
  }
  local sys = { uci_show = function(c) return uci[c] or "" end, readf = function(p) return files[p] end,
                exists = function(p) return files[p] ~= nil end,
                ls = function() return { "lo", "eth0", "wg0", "wgs", "tun0", "tap0", "tun1", "lkvpn1", "tailscale0", "tunl0", "tun2" } end }
  local l = TU.find(sys, {})
  local by = {}
  for _, t in ipairs(l) do by[t.dev] = t end
  T.same(by.wg0, { dev = "wg0", iface = "wg0", kind = "wireguard", zone = "wan", up = true, ok = true }, "a WireGuard client, in the wan zone")
  T.same(by.tun0, { dev = "tun0", iface = "vpn", kind = "tunnel", zone = "vpn", up = true, ok = true }, "an OpenVPN client's device, its zone by network")
  T.same(by.tun5, { dev = "tun5", kind = "tunnel", up = false, ok = true }, "an OpenVPN client not running now: by name")
  T.same(by.tap0, { dev = "tap0", kind = "tunnel", up = true, ok = false, why = "not_p2p" }, "no gateway is guessed")
  T.same(by.tun1, { dev = "tun1", kind = "tunnel", up = true, ok = false, why = "server" })
  T.same(by.tun2, { dev = "tun2", kind = "tunnel", up = true, ok = false, why = "server" }, "a server by its configuration file")
  T.same(by.tun3, { dev = "tun3", kind = "tunnel", up = false, ok = true }, "a client's device named in its file")
  for _, n in ipairs({ "wgs", "lkvpn1", "tailscale0", "eth0", "lo", "tun6", "tun7; reboot", "tunl0" }) do T.eq(by[n], nil, n .. " left out") end
  T.eq(l[#l].ok, false, "the usable ones first")
  T.eq(#TU.find(sys, { tun0 = true, wg0 = true }), #l - 2, "a device a connection already uses is left out")
  -- live: up read again
  files["/sys/class/net/tun0/operstate"] = "down\n"
  T.eq(TU.live(sys, { by.tun0 })[1].up, false)
  T.same(TU.live(sys, { { dev = "x; y" } }), {})
end)
