#!/usr/bin/env python3
"""Generate tests/fixtures/generic/every-net-bridges/ and every-net-vlans/: a stock OpenWrt 25.12
router that is the gateway for several networks (lookout reads devices on every one of them).
ALL SYNTHETIC. Both start from what dev/fixtures/gen_generic.py writes (the generic-synthetic
router: two radios, br-lan, PPPoE) and change the networks:

  every-net-bridges  separate bridges: lan (br-lan, 192.168.1.1/24), guest (br-guest,
                     192.168.5.1/24), iot (br-iot, 192.168.20.1/24 + 2001:db8:aa:20::/64), a
                     WireGuard network (wg0, zone vpn: not a LAN) and a bridge with no address
                     (br-spare: nothing of it is read)
  every-net-vlans    DSA VLANs on one VLAN-aware bridge: lan (br-lan.1), iot (br-lan.20, with an
                     IPv6 prefix), guest (br-lan.30), cameras (br-lan.40); access points behind
                     an unmanaged switch on lan1 carry the VLANs, so their devices sit on lan1
  every-net-wanside  every-net-bridges plus interfaces that are no network of devices: the
                     modem's address on the WAN port (zone wan), an IPTV link (wan.3, its own
                     masquerading zone), Docker (docker0, zone docker, forwards nowhere), LXC
                     (lxcbr0, in no zone), and a lab bridge in a zone that forwards nowhere and
                     gets no DHCP; each with a neighbour that must not be listed. And a camera
                     zone (br-cams) that only lan reaches, static addresses: its camera is listed

Each has, besides the main LAN's Wi-Fi stations and NAS: devices on the other networks (ARP,
leases, connections, DNS lookups), one device with IPv6 addresses only, and entries that must be
left out: incomplete and failed neighbours, an address outside its network's subnet, the WAN side,
the VPN, the bridge with no address. Formats as in gen_generic.py (netifd dumps, /proc/net/arp,
`ip -6 neigh show`, nf_conntrack, the dnsmasq log); frames/2/append/dns.log adds a lookup made
over IPv6 (read once the neighbour table is known).

    python3 -I dev/fixtures/gen_every_network.py
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gen_generic as G   # noqa: E402

OUT = os.path.join(HERE, '..', '..', 'tests', 'fixtures', 'generic')

def iface(name, l3, ip=None, mask=24, proto='static', v6=None, device=None):
    return {'interface': name, 'up': True, 'pending': False, 'available': True, 'autostart': True, 'dynamic': False, 'uptime': 3600,
            'l3_device': l3, 'proto': proto, 'device': device or l3, 'metric': 0, 'dns_metric': 0, 'delegation': True,
            'ipv4-address': [{'address': ip, 'mask': mask}] if ip else [], 'ipv6-address': [], 'ipv6-prefix': [],
            'ipv6-prefix-assignment': [{'address': v6 + '::', 'mask': 64, 'local-address': {'address': v6 + '::1', 'mask': 64}}] if v6 else [],
            'route': [], 'dns-server': [], 'dns-search': [], 'neighbors': [], 'inactive': {}, 'data': {}}

def wan():
    return [{'interface': 'wan', 'up': True, 'pending': False, 'available': True, 'autostart': True, 'dynamic': False, 'uptime': 3500,
             'l3_device': 'pppoe-wan', 'proto': 'pppoe', 'device': 'wan', 'metric': 0, 'dns_metric': 0, 'delegation': True,
             'ipv4-address': [{'address': '100.64.0.77', 'mask': 32, 'ptpaddress': '198.51.100.1'}], 'ipv6-address': [], 'ipv6-prefix': [],
             'ipv6-prefix-assignment': [], 'route': [{'target': '0.0.0.0', 'mask': 0, 'nexthop': '198.51.100.1', 'source': '0.0.0.0/0'}],
             'dns-server': ['1.1.1.1'], 'dns-search': [], 'neighbors': [], 'inactive': {}, 'data': {}},
            {'interface': 'wan6', 'up': True, 'l3_device': 'pppoe-wan', 'proto': 'dhcpv6', 'device': '@wan',
             'ipv6-prefix': [{'address': '2001:db8:aa::', 'mask': 56, 'preferred': 3600, 'valid': 7200, 'class': 'wan6'}],
             'ipv6-address': [{'address': '2001:db8:ffff::77', 'mask': 64}], 'route': [{'target': '::', 'mask': 0, 'nexthop': 'fe80::1', 'source': '::/0'}]}]

def zones(*z, fwd=()):
    s = 'firewall.@defaults[0]=defaults\nfirewall.@defaults[0].input=\'REJECT\'\nfirewall.@defaults[0].forward=\'REJECT\'\n'
    for i, (name, nets, masq) in enumerate(z):
        s += "firewall.@zone[%d]=zone\nfirewall.@zone[%d].name='%s'\nfirewall.@zone[%d].network=%s\n" % (i, i, name, i, ' '.join("'%s'" % n for n in nets))
        if masq: s += "firewall.@zone[%d].masq='1'\n" % i
    for i, (src, dest) in enumerate(fwd):   # each network of devices reaches the internet
        s += "firewall.@forwarding[%d]=forwarding\nfirewall.@forwarding[%d].src='%s'\nfirewall.@forwarding[%d].dest='%s'\n" % (i, i, src, i, dest)
    return s

def arp(rows):
    return ('IP address       HW type     Flags       HW address            Mask     Device\n'
            + ''.join('%-16s 0x1         %s         %s     *        %s\n' % r for r in rows))

def ct4(src, dst, sp, dp, bo, bi):
    return ('ipv4     2 tcp      6 7440 ESTABLISHED src=%s dst=%s sport=%d dport=%d packets=%d bytes=%d src=%s dst=100.64.0.77 sport=%d dport=%d packets=%d bytes=%d [ASSURED] mark=0 zone=0 use=2\n'
            % (src, dst, sp, dp, bo // 600 + 1, bo, dst, dp, sp, bi // 1200 + 1, bi))

def ct6(src, dst, sp, dp, bo, bi):
    return ('ipv6     10 tcp      6 7418 ESTABLISHED src=%s dst=%s sport=%d dport=%d packets=%d bytes=%d src=%s dst=%s sport=%d dport=%d packets=%d bytes=%d [ASSURED] mark=0 zone=0 use=2\n'
            % (src, dst, sp, dp, bo // 600 + 1, bo, dst, src, dp, sp, bi // 1200 + 1, bi))

def mac(n): return '02:00:5e:20:%02x:%02x' % (n >> 8, n & 255)   # gen_generic's, for numbers past 255 too

V6ONLY = '02:00:5e:20:01:09'   # an IoT device with IPv6 addresses only (no ARP entry, no lease)

def build(name, main, nets, dev, fw, extra_arp, extra_v6, wired_port):
    """main: the main LAN's device; nets: [(id, l3, ip, v6 prefix or None)] other networks;
    dev: network.device status; fw: uci show firewall; extra_arp / extra_v6: entries to leave out."""
    G.ROOT = os.path.join(OUT, name)
    G.main()
    w = G.w
    sta = G.STA
    iot, guest = nets[0], nets[1]
    w('cmd/ubus_call_network.interface_dump', json.dumps({'interface': [iface('lan', main, '192.168.1.1', v6='2001:db8:aa:10')]
        + [iface(i, l3, ip, v6=v6) for i, l3, ip, v6 in nets] + extra_ifaces.get(name, []) + wan()}, indent='\t'))
    w('cmd/ubus_call_network.device_status', json.dumps(dev, indent='\t'))
    w('cmd/uci_-q_show_firewall', fw)
    w('fs/usr/bin/apk', '')   # (empty: only its presence matters, as in the other 25.12 fixtures)
    p = lambda net, n: net[2].rsplit('.', 1)[0] + '.' + str(n)
    devs = [(mac(0x101), p(iot, 31), 'Echo-31', iot), (mac(0x102), p(iot, 32), 'Vacuum-32', iot), (mac(0x201), p(guest, 101), 'Guest-Phone', guest)]
    if len(nets) > 2: devs.append((mac(0x301), p(nets[2], 10), 'NVR', nets[2]))
    # ARP: the main LAN as gen_generic has it (on `main`), then every other network
    rows = [('192.168.1.%d' % s[2], '0x2', mac(s[0]), main) for s in sta] + [('192.168.1.30', '0x2', mac(0x30), main)]
    rows += [(ip, '0x2', m, net[1]) for m, ip, _, net in devs]
    rows += [(p(iot, 99), '0x0', '00:00:00:00:00:00', iot[1]),      # incomplete: never answered
             (p(iot, 98), '0x0', mac(0x108), iot[1]),               # failed: the MAC is the old one
             ('169.254.10.10', '0x2', mac(0x107), iot[1])]          # outside the network's subnet
    rows += extra_arp
    w('fs/proc/net/arp', arp(rows))
    w('fs/tmp/dhcp.leases', ''.join('%d %s 192.168.1.%d %s 01:%s\n' % (G.CLOCK + 40000, mac(s[0]), s[2], s[3], mac(s[0])) for s in sta)
      + '%d %s 192.168.1.30 NAS-wired *\n' % (G.CLOCK + 40000, mac(0x30))
      + ''.join('%d %s %s %s 01:%s\n' % (G.CLOCK + 40000, m, ip, host, m) for m, ip, host, _ in devs))
    v6 = ''.join('2001:db8:aa:10::%x dev %s lladdr %s REACHABLE\n' % (s[0] + 0x100, main, mac(s[0])) for s in sta)
    v6 += '2001:db8:aa:20::31 dev %s lladdr %s REACHABLE\n' % (iot[1], mac(0x101))       # a dual-stack IoT device
    v6 += '2001:db8:aa:20::9 dev %s lladdr %s REACHABLE\n' % (iot[1], V6ONLY)             # IPv6 only
    v6 += 'fe80::5eff:fe20:109 dev %s lladdr %s STALE\n' % (iot[1], V6ONLY)
    v6 += '2001:db8:aa:20::77 dev %s FAILED\n2001:db8:aa:20::78 dev %s INCOMPLETE\n' % (iot[1], iot[1])
    v6 += '2001:db8:aa:20::76 dev %s lladdr %s FAILED\n' % (iot[1], mac(0x106))           # failed, the MAC still printed
    v6 += extra_v6
    w('cmd/ip_-6_neigh_show', v6)
    # connections: the main LAN's (gen_generic), an IoT and a guest device to the internet, the
    # IPv6-only device to the internet over IPv6, and traffic between two networks (not the internet)
    ctl = open(os.path.join(G.ROOT, 'fs/proc/net/nf_conntrack')).read()
    ctl += ct4(p(iot, 31), '203.0.113.40', 50010, 443, 4000, 120000) + ct4(p(guest, 101), '203.0.113.20', 50011, 443, 3000, 90000)
    ctl += ct4(p(iot, 32), '192.168.1.30', 50012, 445, 7000, 9000) + ct4(p(iot, 32), p(guest, 1), 50013, 53, 70, 90)
    ctl += ct6('2001:0db8:00aa:0020:0000:0000:0000:0009', '2001:0db8:0000:0000:0000:0000:0000:5000', 50014, 443, 5000, 200000)
    w('fs/proc/net/nf_conntrack', ctl)
    log = open(os.path.join(G.ROOT, 'run/dns.log')).read()
    log += ('Dec  7 10:00:04 dnsmasq[2201]: 4 %s/53003 query[A] www.youtube.com from %s\n'
            'Dec  7 10:00:04 dnsmasq[2201]: 4 %s/53003 cached www.youtube.com is 203.0.113.40\n'
            'Dec  7 10:00:05 dnsmasq[2201]: 5 %s/41001 query[A] www.netflix.com from %s\n'
            'Dec  7 10:00:05 dnsmasq[2201]: 5 %s/41001 cached www.netflix.com is 203.0.113.20\n'
            'Dec  7 10:00:06 dnsmasq[2201]: 6 2001:db8:aa:20::9/41002 query[AAAA] www.youtube.com from 2001:db8:aa:20::9\n'
            'Dec  7 10:00:06 dnsmasq[2201]: 6 2001:db8:aa:20::9/41002 cached www.youtube.com is 2001:db8::5000\n'
            % (p(iot, 31), p(iot, 31), p(iot, 31), p(guest, 101), p(guest, 101), p(guest, 101)))
    w('run/dns.log', log)
    # a lookup over IPv6 by the device with no IPv4 address, once lookoutd knows its neighbours
    w('append/dns.log', 'Dec  7 10:00:07 dnsmasq[2201]: 7 2001:db8:aa:20::9/41003 query[A] www.netflix.com from 2001:db8:aa:20::9\n'
      'Dec  7 10:00:07 dnsmasq[2201]: 7 2001:db8:aa:20::9/41003 cached www.netflix.com is 203.0.113.20\n', frame=2)
    # bridge tables (hosts_fdb): the access points' devices behind the switch port
    fdb = open(os.path.join(G.ROOT, 'cmd/bridge_fdb_show_br_br-lan')).read()
    return devs, fdb, wired_port

extra_ifaces = {
    'every-net-bridges': [iface('vpn', 'wg0', '10.9.0.1', proto='wireguard'), iface('spare', 'br-spare', proto='none')],
    'every-net-wanside': [iface('vpn', 'wg0', '10.9.0.1', proto='wireguard'), iface('spare', 'br-spare', proto='none'),
                          iface('modem', 'wan', '192.168.100.2'), iface('iptv', 'wan.3', '10.20.0.5', mask=16, proto='dhcp'),
                          iface('docker', 'docker0', '172.17.0.1', mask=16), iface('lxc', 'lxcbr0', '10.0.3.1'),
                          iface('lab', 'br-lab', '192.168.60.1'), iface('cams', 'br-cams', '192.168.45.1')],
}

def bridges(name='every-net-bridges'):
    nets = [('iot', 'br-iot', '192.168.20.1', '2001:db8:aa:20'), ('guest', 'br-guest', '192.168.5.1', None)]
    dev = json.loads(open(os.path.join(OUT, '..', '..', 'fixtures', 'generic-synthetic', 'cmd', 'ubus_call_network.device_status')).read())
    dev.update({'br-guest': {'external': False, 'present': True, 'type': 'bridge', 'devtype': 'bridge', 'up': True, 'carrier': True, 'bridge-members': ['lan3']},
                'br-iot': {'external': False, 'present': True, 'type': 'bridge', 'devtype': 'bridge', 'up': True, 'carrier': True, 'bridge-members': ['lan4']},
                'br-spare': {'external': False, 'present': True, 'type': 'bridge', 'devtype': 'bridge', 'up': True, 'carrier': False, 'bridge-members': []},
                'lan3': {'external': False, 'present': True, 'type': 'Network device', 'devtype': 'dsa', 'up': True, 'carrier': True},
                'lan4': {'external': False, 'present': True, 'type': 'Network device', 'devtype': 'dsa', 'up': True, 'carrier': True},
                'wg0': {'external': False, 'present': True, 'type': 'Network device', 'up': True, 'carrier': True}})
    side = name == 'every-net-wanside'
    fw = zones(('lan', ['lan'], False), ('guest', ['guest'], False), ('iot', ['iot'], False), ('wan', ['wan', 'wan6'] + (['modem'] if side else []), True), ('vpn', ['vpn'], False),
               *([('iptv', ['iptv'], True), ('docker', ['docker'], False), ('lab', ['lab'], False), ('cams', ['cams'], False)] if side else []),
               fwd=[('lan', 'wan'), ('guest', 'wan'), ('iot', 'wan'), ('vpn', 'lan')] + ([('lan', 'cams')] if side else []))
    extra_arp = [('192.168.100.1', '0x2', mac(0xf01), 'wan'),            # the modem, on the WAN side
                 ('192.168.77.5', '0x2', mac(0xf02), 'br-spare')]         # a bridge this router has no address on
    extra_v6 = ('fe80::2 dev wan lladdr %s router STALE\n' % mac(0xf01)
                + '2001:db8:aa:77::5 dev br-spare lladdr %s REACHABLE\n' % mac(0xf02))
    if side:
        dev.update({k: {'external': False, 'present': True, 'type': 'bridge', 'devtype': 'bridge', 'up': True, 'carrier': True, 'bridge-members': []} for k in ('docker0', 'lxcbr0', 'br-lab', 'br-cams')})
        dev['wan.3'] = {'external': False, 'present': True, 'type': 'VLAN', 'devtype': 'vlan', 'up': True, 'carrier': True, 'parent': 'wan', 'vid': 3}
        extra_arp += [('10.20.0.1', '0x2', mac(0xf03), 'wan.3'),         # the IPTV head end
                      ('172.17.0.2', '0x2', mac(0xf04), 'docker0'),      # a container
                      ('10.0.3.50', '0x2', mac(0xf05), 'lxcbr0'),        # an LXC guest
                      ('192.168.60.7', '0x2', mac(0xf06), 'br-lab'),     # a lab bridge that reaches nowhere
                      ('192.168.45.10', '0x2', mac(0x401), 'br-cams')]   # a camera on an isolated zone only lan reaches: listed
        extra_v6 += ('fd00:17::2 dev docker0 lladdr %s REACHABLE\n' % mac(0xf04)
                     + 'fe80::3 dev wan.3 lladdr %s router STALE\n' % mac(0xf03))
    devs, fdb, _ = build(name, 'br-lan', nets, dev, fw, extra_arp, extra_v6, None)
    G.w('cmd/bridge_fdb_show_br_br-iot', ''.join('%s dev lan4 master br-iot \n' % m for m, _, _, n in devs if n[0] == 'iot') + '%s dev lan4 master br-iot \n' % V6ONLY)
    G.w('cmd/bridge_fdb_show_br_br-guest', ''.join('%s dev lan3 master br-guest \n' % m for m, _, _, n in devs if n[0] == 'guest'))
    print('wrote', G.ROOT)

def vlans():
    nets = [('iot', 'br-lan.20', '192.168.20.1', '2001:db8:aa:20'), ('guest', 'br-lan.30', '192.168.30.1', None), ('cameras', 'br-lan.40', '192.168.40.1', None)]
    dev = json.loads(open(os.path.join(OUT, '..', '..', 'fixtures', 'generic-synthetic', 'cmd', 'ubus_call_network.device_status')).read())
    dev['br-lan']['bridge-members'] = ['lan1', 'lan2', 'lan3', 'phy0-ap0', 'phy1-ap0']
    dev['br-lan']['vlan_filtering'] = True
    for v in (1, 20, 30, 40):
        dev['br-lan.%d' % v] = {'external': False, 'present': True, 'type': 'VLAN', 'devtype': 'vlan', 'up': True, 'carrier': True, 'parent': 'br-lan', 'vid': v}
    dev['lan3'] = {'external': False, 'present': True, 'type': 'Network device', 'devtype': 'dsa', 'up': True, 'carrier': True}
    fw = zones(('lan', ['lan'], False), ('iot', ['iot'], False), ('guest', ['guest'], False), ('cameras', ['cameras'], False), ('wan', ['wan', 'wan6'], True),
               fwd=[('lan', 'wan'), ('iot', 'wan'), ('guest', 'wan'), ('cameras', 'lan')])
    extra_arp = [('192.168.100.1', '0x2', mac(0xf01), 'wan')]
    extra_v6 = 'fe80::2 dev wan lladdr %s router STALE\n' % mac(0xf01)
    devs, fdb, _ = build('every-net-vlans', 'br-lan.1', nets, dev, fw, extra_arp, extra_v6, 'lan1')
    # VLAN-aware bridge: the main LAN on VLAN 1, the others behind lan1 (the switch to the access points)
    fdb = fdb.replace(' master br-lan \n', ' vlan 1 master br-lan \n')
    fdb += ''.join('%s dev lan1 vlan %s master br-lan \n' % (m, n[1].rsplit('.', 1)[1]) for m, _, _, n in devs)
    fdb += '%s dev lan1 vlan 20 master br-lan \n' % V6ONLY
    G.w('cmd/bridge_fdb_show_br_br-lan', fdb)
    for f in ('ip_-4_addr_show_dev_br-lan', 'ip_-6_neigh_show_dev_br-lan'): os.remove(os.path.join(G.ROOT, 'cmd', f))
    G.w('cmd/ip_-4_addr_show_dev_br-lan.1', '7: br-lan.1@br-lan: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 qdisc noqueue state UP group default qlen 1000\n'
        '    inet 192.168.1.1/24 brd 192.168.1.255 scope global br-lan.1\n       valid_lft forever preferred_lft forever\n')
    G.w('cmd/ip_route_show_default', 'default via 198.51.100.1 dev pppoe-wan proto static\n')
    print('wrote', G.ROOT)

if __name__ == '__main__':
    bridges()
    vlans()
    bridges('every-net-wanside')
