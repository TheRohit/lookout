#!/usr/bin/env python3
"""Generate tests/fixtures/airtel/ (everything except the two real files copied verbatim:
fs/sys/fs/pstore/dmesg-ramoops-0 and fs/tmp/app/rebootHistory).

The formats come from real output captured read-only on the Airtel AOT5222ZY on 2026-12-05
(iw station dump / info, /proc/net/dev, /proc/meminfo, /proc/loadavg, ifconfig ppp111,
ip -6 neigh, conntrack lines, dnsmasq log lines, df, ccctest replies). Every MAC, IP, SSID and
hostname is replaced: MACs are locally administered 02:00:5e:..., the LAN keeps the vendor's
default 192.168.1.0/24 (the Airtel profile depends on it), public addresses come from the
documentation ranges (198.51.100.0/24, 203.0.113.0/24, 2001:db8::/32). Counters and frames are
synthetic but consistent. See tests/fixtures/airtel/README.md for which file is which.

    python3 -I dev/fixtures/gen_airtel.py   # rewrites the fixture; then re-run the golden maker
"""
import json, os, shutil, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'tests', 'fixtures', 'airtel')
CLOCK = 1796488850            # 2026-12-05 16:40:50 UTC (22:10:50 IST)
UPTIME = 400.12               # booted 16:34:10 UTC, right after the 16:33:18 crash in rebootHistory
FRAMES = 9

def w(rel, data, frame=None):
    p = os.path.join(ROOT, 'frames', str(frame), rel) if frame else os.path.join(ROOT, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, 'w') as f:
        f.write(data)

def mac(n): return '02:00:5e:10:00:%02x' % n

# ---------------------------------------------------------------- devices
#        id  ip   radio    name        sig  txrate  rxrate  rxb0       txb0        txp0     txr0   inact  rate (down, up bytes/s)
DEV = [
    (1, 11, 'wlan0', 'Phone-A',   -51, '600.4 MBit/s 80MHz HE-MCS 11 HE-NSS 1 HE-GI 0 HE-DCM 0', '720.6 MBit/s 80MHz HE-MCS 7 HE-NSS 2 HE-GI 0 HE-DCM 0', 64696833, 507113079, 178999, 9895, 50, (14000000, 450000)),
    (2, 12, 'wlan0', 'Laptop-B',  -46, '433.3 MBit/s VHT-MCS 9 80MHz short GI VHT-NSS 1', '780.0 MBit/s VHT-MCS 9 80MHz VHT-NSS 2', 28737720, 486066266, 381101, 17463, 1120, (260000, 41000)),
    (3, 13, 'wlan0', 'TV-C',      -63, '1441.3 MBit/s 160MHz HE-MCS 7 HE-NSS 2 HE-GI 0 HE-DCM 0', '1361.2 MBit/s 160MHz HE-MCS 7 HE-NSS 2 HE-GI 1 HE-DCM 0', 930461753, 1769854323, 912345, 120034, 10, (1900000, 61000)),
    (4, 14, 'wlan0', None,        -78, '29.2 MBit/s VHT-MCS 1 VHT-NSS 1', '6.0 MBit/s', 2477187, 12797451, 40211, 9012, 23020, (300, 120)),
    (5, 15, 'wlan1', 'Plug-E',    -55, '65.0 MBit/s MCS 6 short GI', '14.4 MBit/s MCS 1 short GI', 694183, 786296, 12001, 33, 2010, (40, 30)),
    (6, 16, 'wlan1', 'Tablet-F',  -63, '206.5 MBit/s HE-MCS 8 HE-NSS 2 HE-GI 0 HE-DCM 0', '137.6 MBit/s HE-MCS 5 HE-NSS 2 HE-GI 0 HE-DCM 0', 4224707, 57063091, 66021, 2001, 340, (52000, 8000)),
    (7, 17, 'wlan0', 'Watch-G',   -61, '286.7 MBit/s HE-MCS 11 HE-NSS 1 HE-GI 0 HE-DCM 0', '243.7 MBit/s HE-MCS 10 HE-NSS 2 HE-GI 1 HE-DCM 0', 2094399, 8792953, 15012, 310, 400, (9000, 3000)),
]
OFFLINE = 8          # seen 2 h ago, blocked
LEAVES = (6, 3)      # Tablet-F gone from frame 3 on
JOINS = (7, 4)       # Watch-G present from frame 4 on

def present(d, f):
    if d[0] == LEAVES[0] and f >= LEAVES[1]: return False
    if d[0] == JOINS[0] and f < JOINS[1]: return False
    return True

def hostname(d): return d[3] or ('Unknown_' + mac(d[0]))

def v6(n, k=1): return '2001:db8:1c30:16fd:%x:5eff:fe10:%x' % (k, n)

# ---------------------------------------------------------------- per-frame system files
def station_dump(radio, f):
    out = []
    for d in DEV:
        if d[2] != radio or not present(d, f): continue
        n, ip, _, _, sig, txr, rxr, rxb, txb, txp, txre, inact, (down, up) = d
        k = f - 1
        sig_f = sig + (f % 3) - 1
        out.append('Station %s (on %s)\n' % (mac(n), radio)
                   + '\tinactive time:\t%d ms\n' % (inact + 10 * k)
                   + '\trx bytes:\t%d\n' % (rxb + up * 2 * k)
                   + '\trx packets:\t%d\n' % (rxb // 1400 + 3 * k)
                   + '\ttx bytes:\t%d\n' % (txb + down * 2 * k)
                   + '\ttx packets:\t%d\n' % (txp + (down * 2 * k) // 1400)
                   + '\ttx retries:\t%d\n' % (txre + (down * 2 * k) // 9000)
                   + '\ttx failed:\t%d\n' % (txre // 300)
                   + '\trx drop misc:\t146\n'
                   + '\tsignal:  \t%d dBm\n' % sig_f
                   + '\ttx bitrate:\t%s\n' % txr
                   + '\trx bitrate:\t%s\n' % rxr
                   + '\tcurrent time:\t%d ms\n' % ((CLOCK + 2 * k) * 1000 + 5))
    return ''.join(out)

def procnetdev(f, wan_up=True):
    k = f - 1
    rows = [('lo', 1834, 22, 1834, 22), ('eth0', 0, 0, 0, 0), ('nas0', 9821773310, 7100221, 5401998210, 4100112),
            ('nas0_660', 30145, 301, 40138, 402), ('nas0_100', 104410431, 98001, 41338709, 51001)]
    if wan_up:
        rows.append(('ppp111', 28210349199 + 16000000 * 2 * k, 21000101 + 11000 * k, 9902047558 + 560000 * 2 * k, 9100221 + 4000 * k))
    rows += [('br0', 151482556 + 9000 * k, 1200401, 226417870 + 12000 * k, 1500120),
             ('wlan0', 8407968621 + 400000 * k, 7012001, 20763509220 + 32000000 * k, 15003001),
             ('wlan1', 590348190 + 30000 * k, 801201, 1385560419 + 120000 * k, 1100021)]
    s = ('Inter-|   Receive                                                |  Transmit\n'
         ' face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed\n')
    for name, rb, rp, tb, tp in rows:
        s += '%6s: %d %7d    0    0    0     0          0         0 %d %7d    0    0    0     0       0          0\n' % (name, rb, rp, tb, tp)
    return s

def procstat(f):
    k = f - 1
    u, n_, s_, i, io, irq, si = 412233 + 41 * k, 0, 301122 + 30 * k, 2811201 + 129 * k, 1201, 0, 88123 + 8 * k
    lines = ['cpu  %d %d %d %d %d %d %d 0 0 0' % (u, n_, s_, i, io, irq, si)]
    for c in range(2):
        lines.append('cpu%d %d %d %d %d %d %d %d 0 0 0' % (c, u // 2, 0, s_ // 2, i // 2, io // 2, 0, si // 2))
    lines += ['intr 123456789 0 0', 'ctxt 987654321', 'btime %d' % int(CLOCK - UPTIME), 'processes 24225',
              'procs_running 2', 'procs_blocked 5', 'softirq 1234 0 1 2 3 4 5 6 7 8 9']
    return '\n'.join(lines) + '\n'

def arp(f):
    s = 'IP address       HW type     Flags       HW address            Mask     Device\n'
    for d in DEV:
        if present(d, f) or d[0] == LEAVES[0]:
            s += '%-16s 0x1         0x2         %s     *        br0\n' % ('192.168.1.%d' % d[1], mac(d[0]))
    s += '%-16s 0x1         0x2         %s     *        br0\n' % ('192.168.1.18', mac(OFFLINE))
    s += '%-16s 0x1         0x0         00:00:00:00:00:00     *        br0\n' % '192.168.1.40'
    s += '%-16s 0x1         0x2         02:00:5e:00:aa:01     *        nas0_100\n' % '10.185.128.1'
    return s

def hosts(f):
    s = '127.0.0.1 localhost\n::1 localhost ip6-localhost\n# generated by the vendor DHCP server\n'
    for d in DEV:
        if present(d, f) or d[0] == LEAVES[0]:
            s += '192.168.1.%d %s\n' % (d[1], hostname(d))
            s += '%s %s\n' % (v6(d[0]), hostname(d))
    s += '192.168.1.18 Speaker-H\n'
    return s

def neigh(f):
    s = ''
    for d in DEV:
        if present(d, f):
            s += '%s lladdr %s STALE\n' % (v6(d[0], 0x82cc), mac(d[0]))
            s += 'fe80::%x:5eff:fe10:%x lladdr %s STALE\n' % (0, d[0], mac(d[0]))
    s += '2001:db8:1c30:16fd::99 FAILED\n'
    return s

def full6(a):
    import ipaddress
    return ipaddress.IPv6Address(a).exploded

# ---------------------------------------------------------------- conntrack + DNS
SITES = [  # (dst ip, name the device looked up, cname target or None)
    ('203.0.113.10', 'www.youtube.com', 'youtube-ui.l.google.com'),
    ('203.0.113.11', 'rr3---sn-ci5gup-qxa6.googlevideo.com', None),
    ('203.0.113.12', 'i.ytimg.com', None),
    ('203.0.113.20', 'www.netflix.com', None),
    ('203.0.113.21', 'ipv4-c001-del001-ix.1.oca.nflxvideo.net', None),
    ('203.0.113.22', 'logs.netflix.com', None),
    ('203.0.113.30', 'web.whatsapp.com', None),
    ('203.0.113.31', 'api.github.com', None),
    ('203.0.113.32', 'claude.ai', None),
    ('203.0.113.33', 'gateway.icloud.com', None),
    ('203.0.113.34', 'www.example.org', None),
    ('203.0.113.35', 'cdn.steamcontent.com', None),
    ('203.0.113.36', 'mqtt.tuyain.com', None),
]
V6SITES = [('2001:db8:4860::200e', 'www.google.com')]

def ct_line(proto, src, dst, sport, dport, b_out, b_in, state='ESTABLISHED', v6=False):
    fam, num = ('ipv6', 10) if v6 else ('ipv4', 2)
    pn = 6 if proto == 'tcp' else 17
    wan = '2001:0db8:ffff:0000:0000:0000:0000:0077' if v6 else '100.64.0.77'
    st = (state + ' ') if proto == 'tcp' else ''
    return ('%s     %d %s      %d 7418 %ssrc=%s dst=%s sport=%d dport=%d packets=%d bytes=%d src=%s dst=%s sport=%d dport=%d packets=%d bytes=%d [ASSURED] mark=0 zone=0 use=2\n'
            % (fam, num, proto, pn, st, src, dst, sport, dport, max(1, b_out // 600), b_out, dst, wan, dport, sport, max(1, b_in // 1200), b_in))

def conntrack(f):
    late = f >= 6
    L = []
    lan = lambda n: '192.168.1.%d' % n
    # Phone-A: YouTube stream + WhatsApp + a DNS flow to the router (dport 53, ignored)
    L.append(ct_line('tcp', lan(11), '203.0.113.11', 51000, 443, 90210, 81200345))
    L.append(ct_line('udp', lan(11), '203.0.113.11', 51001, 443, 40210, 21200345))
    L.append(ct_line('tcp', lan(11), '203.0.113.10', 51002, 443, 21000, 191000))
    L.append(ct_line('tcp', lan(11), '203.0.113.30', 51003, 5222, 2100, 3900))
    L.append(ct_line('udp', lan(11), '192.168.1.1', 51004, 53, 744, 1008))
    # Laptop-B: GitHub + Claude + an unnamed address with many source ports (p2p check)
    L.append(ct_line('tcp', lan(12), '203.0.113.31', 52000, 443, 12000, 88000))
    L.append(ct_line('tcp', lan(12), '203.0.113.32', 52001, 443, 33000, 120000))
    for i in range(16):
        L.append(ct_line('udp', lan(12), '198.51.100.%d' % (100 + i), 6881, 6881, 1200 + i, 2400 + i))
    # TV-C: Netflix
    L.append(ct_line('tcp', lan(13), '203.0.113.21', 53000, 443, 400000, 912000000))
    L.append(ct_line('tcp', lan(13), '203.0.113.22', 53001, 443, 1200, 2400))
    L.append(ct_line('tcp', lan(13), '203.0.113.20', 53002, 443, 9000, 41000))
    # Unknown D: NTP only (dport 123, ignored for "using now")
    L.append(ct_line('udp', lan(14), '198.51.100.123', 123, 123, 76, 76))
    # Plug-E (blocked list doesn't include it): Tuya
    L.append(ct_line('tcp', lan(15), '203.0.113.36', 55000, 8883, 4400, 3300))
    # Tablet-F: iCloud + an unknown site
    if f < 3:
        L.append(ct_line('tcp', lan(16), '203.0.113.33', 56000, 443, 5600, 7700))
        L.append(ct_line('tcp', lan(16), '203.0.113.34', 56001, 443, 5100, 99000))
    # IPv6 from Phone-A's temporary address to Google
    L.append(ct_line('tcp', full6(v6(1, 0x82cc)), full6('2001:db8:4860::200e'), 51100, 443, 7000, 64000, v6=True))
    # LAN to LAN and multicast: never counted
    L.append(ct_line('udp', lan(13), '192.168.1.255', 6537, 6537, 1083500, 0))
    L.append(ct_line('udp', full6('fe80::5eff:fe10:3'), full6('ff02::fb'), 5353, 5353, 300, 0, v6=True))
    if late:   # new connections after the first scan go to the live feed
        L.append(ct_line('tcp', lan(12), '203.0.113.35', 52100, 443, 300000, 52000000))
        L.append(ct_line('tcp', lan(17), '203.0.113.33', 57000, 443, 2000, 9000))
        L.append(ct_line('tcp', lan(11), '203.0.113.12', 51200, 443, 4000, 120000))
    return ''.join(L)

def dnslog_initial():
    t = 'Dec  5 22:09:%02d dnsmasq[30928]: '
    L = []
    s = 0
    def add(x):
        nonlocal s
        L.append((t % (s % 60)) + x + '\n'); s += 1
    for ip, name, cn in SITES:
        client = {'youtube': 11, 'googlevideo': 11, 'ytimg': 11, 'netflix': 13, 'nflx': 13, 'whatsapp': 11, 'github': 12,
                  'claude': 12, 'icloud': 16, 'example': 16, 'steam': 12, 'tuya': 15}
        who = next((v for k, v in client.items() if k in name), 12)
        add('query[A] %s from 192.168.1.%d' % (name, who))
        add('forwarded %s to 1.1.1.1' % name)
        if cn:
            add('reply %s is <CNAME>' % name)
            add('reply %s is %s' % (cn, ip))
        else:
            add('reply %s is %s' % (name, ip))
    for ip, name in V6SITES:
        add('query[AAAA] %s from 192.168.1.11' % name)
        add('forwarded %s to 1.1.1.1' % name)
        add('reply %s is %s' % (name, ip))
    add('query[A] www.youtube.com from 192.168.1.11')
    add('cached www.youtube.com is <CNAME>')
    add('cached youtube-ui.l.google.com is 203.0.113.10')
    add('query[type=65] www.youtube.com from 192.168.1.11')
    add('query[A] ads.example.net from 192.168.1.11')
    add('/tmp/lookout/adblock.hosts ads.example.net is 0.0.0.0')
    add('query[A] broken.example.com from 192.168.1.12')
    add('forwarded broken.example.com to 1.1.1.1')
    add('reply broken.example.com is SERVFAIL')
    add('query[A] localhost from 192.168.1.12')
    add('query[A] nowhere.example from 192.168.1.12')
    add('reply nowhere.example is NXDOMAIN')
    return ''.join(L)

def dnslog_append(f):
    t = 'Dec  5 22:10:%02d dnsmasq[30928]: ' % (50 + 2 * (f - 1)) if f < 6 else 'Dec  5 22:11:%02d dnsmasq[30928]: ' % (2 * (f - 6))
    if f == 2:
        return ''.join(t + x + '\n' for x in [
            'query[A] logs.netflix.com from 192.168.1.13', 'cached logs.netflix.com is 203.0.113.22',
            'query[A] api.github.com from 192.168.1.12', 'cached api.github.com is 203.0.113.31'])
    if f == 4:
        return ''.join(t + x + '\n' for x in [
            'query[A] gateway.icloud.com from 192.168.1.17', 'forwarded gateway.icloud.com to 1.1.1.1',
            'reply gateway.icloud.com is 203.0.113.33', 'query[A] cdn.steamcontent.com from 192.168.1.12',
            'forwarded cdn.steamcontent.com to 1.1.1.1', 'reply cdn.steamcontent.com is 203.0.113.35',
            'query[A] tracker.example.net from 192.168.1.17', '/tmp/lookout/adblock.hosts tracker.example.net is 0.0.0.0'])
    if f == 6:
        return ''.join(t + x + '\n' for x in [
            'query[A] i.ytimg.com from 192.168.1.11', 'cached i.ytimg.com is 203.0.113.12',
            'query[A] music.youtube.com from 192.168.1.11', 'forwarded music.youtube.com to 1.1.1.1',
            'reply music.youtube.com is <CNAME>', 'reply youtube-ui.l.google.com is 203.0.113.10'])
    return None

# ---------------------------------------------------------------- write it all
def main():
    for sub in ('fs/proc', 'fs/etc', 'fs/dev', 'cmd', 'frames', 'data', 'run'):
        shutil.rmtree(os.path.join(ROOT, sub), ignore_errors=True)
    w('clock', '%d\n' % CLOCK)
    # static system files
    w('fs/proc/meminfo', 'MemTotal:         476624 kB\nMemFree:          188104 kB\nMemAvailable:     213904 kB\n'
      'Buffers:           10240 kB\nCached:            81256 kB\nSwapCached:            0 kB\nActive:           120344 kB\n')
    w('fs/proc/loadavg', '5.05 5.11 5.15 1/173 24225\n')
    w('fs/proc/uptime', '%.2f %.2f\n' % (UPTIME, UPTIME * 1.7))
    w('fs/proc/version', 'Linux version 5.10.138 (builder@buildhost) (aarch64-linux-gcc (GCC) 10.3.0, GNU ld (GNU Binutils) 2.37) #0 SMP PREEMPT Thu Aug 21 07:01:00 2025\n')
    w('fs/proc/self/status', 'Name:\tlua\nState:\tR (running)\nPid:\t4242\nVmPeak:\t    9120 kB\nVmSize:\t    9120 kB\nVmRSS:\t    6120 kB\nThreads:\t1\n')
    w('fs/proc/sys/net/netfilter/nf_conntrack_max', '30000\n')
    tcp_hdr = '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n'
    w('fs/proc/net/tcp', tcp_hdr
      + '   0: 00000000:0016 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 12345 1 0000000000000000 100 0 0 10 0\n'
      + '   1: 0101A8C0:1F90 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 22345 1 0000000000000000 100 0 0 10 0\n')
    w('fs/proc/net/tcp6', '  sl  local_address                         remote_address                        st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n')
    w('fs/tmp/app/ssh.rsa', ('FIXTURE-NOT-A-REAL-HOST-KEY ' * 6).strip() + '\n')
    # presence only: the doctor's fw.block and capture.tool checks look for the binaries (paths from
    # the real capture's `which` list, 2026-12-07: /usr/sbin/iptables, /usr/sbin/tcpdump)
    w('fs/usr/sbin/iptables', '')
    w('fs/usr/sbin/tcpdump', '')
    w('cmd/iw_dev_wlan0_info', 'Interface wlan0\n\tifindex 11\n\twdev 0x1\n\taddr 02:00:5e:00:00:f0\n\tssid ExampleNet-5G\n\ttype AP\n\twiphy 0\n'
      '\tchannel 36 (5180 MHz), width: 160 MHz, center1: 5250 MHz\n\ttxpower 12.00 dBm\n')
    w('cmd/iw_dev_wlan1_info', 'Interface wlan1\n\tifindex 12\n\twdev 0x100000001\n\taddr 02:00:5e:00:00:f1\n\tssid ExampleNet-2G\n\ttype AP\n\twiphy 1\n'
      '\tchannel 11 (2462 MHz), width: 20 MHz, center1: 2462 MHz\n\ttxpower 12.00 dBm\n')
    w('cmd/ifconfig_ppp111', 'ppp111    Link encap:Point-to-Point Protocol  \n          inet addr:100.64.0.77  P-t-P:198.51.100.1  Mask:255.255.255.255\n'
      '          inet6 addr: fe80::200:5eff:fe00:ff/10 Scope:Link\n          UP POINTOPOINT RUNNING NOARP MULTICAST  MTU:1492  Metric:1\n'
      '          RX packets:21000101 errors:0 dropped:0 overruns:0 frame:0\n          TX packets:9100221 errors:0 dropped:0 overruns:0 carrier:0\n'
      '          collisions:0 txqueuelen:3 \n          RX bytes:28210349199 (26.2 GiB)  TX bytes:9902047558 (9.2 GiB)\n\n')
    w('cmd/df_-k_BASE', 'Filesystem           1024-blocks    Used Available Use% Mounted on\nubi1:ubi_apps           169532     19400    145296  12% /tmp/app\n')
    w('cmd/df_-k_tmp', 'Filesystem           1024-blocks    Used Available Use% Mounted on\ntmpfs                   238312      9212    229100   4% /tmp\n')
    def ping(ip, ms):
        return ('PING %s (%s): 56 data bytes\n64 bytes from %s: seq=0 ttl=61 time=%s ms\n\n--- %s ping statistics ---\n'
                '1 packets transmitted, 1 packets received, 0%% packet loss\nround-trip min/avg/max = %s/%s/%s ms\n' % (ip, ip, ip, ms, ip, ms, ms, ms))
    w('cmd/ping_-c_1_-W_1_1.1.1.1', ping('1.1.1.1', '4.054'))
    w('cmd/ping_-c_1_-W_1_8.8.8.8', ping('8.8.8.8', '6.212'))
    w('cmd/ping_-c_1_-W_1_198.51.100.1', ping('198.51.100.1', '2.931'))
    w('cmd/ccctest_-f_RUN_guard.ccc',
      'transaction successful !!\n\nSEL InternetGatewayDevice.DeviceInfo: success\n\nGET SoftwareVersion: success\n'
      '         SizeOfValue=16\n         Value=AOT5222ZY_V1.0.9\n\nSEL InternetGatewayDevice.X_5067F0_RemoteMGMT.SSH: success\n\n'
      'GET Type: success\n         SizeOfValue=3\n         Value=all\n\nGET Interface: success\n         SizeOfValue=3\n         Value=LAN\n\n'
      'GET Port: success\n         SizeOfValue=2\n         Value=22\n\n')
    # per-frame files (frame 1 = base folder)
    for f in range(1, FRAMES + 1):
        fr = None if f == 1 else f
        w('fs/proc/net/dev', procnetdev(f, wan_up=(f != 7)), fr)
        w('fs/proc/stat', procstat(f), fr)
        w('cmd/iw_dev_wlan0_station_dump', station_dump('wlan0', f), fr)
        w('cmd/iw_dev_wlan1_station_dump', station_dump('wlan1', f), fr)
        if f in (1, JOINS[1]):
            w('fs/proc/net/arp', arp(f), fr); w('fs/etc/hosts', hosts(f), fr); w('cmd/ip_-6_neigh_show_dev_br0', neigh(f), fr)
        if f in (1, 6):
            w('fs/proc/net/nf_conntrack', conntrack(f), fr)
        a = dnslog_append(f) if f > 1 else None
        if a: w('append/dns.log', a, f)
    # kernel messages: Tablet-F's disconnect in frame 3, a filtered line and a keep-alive line in 5
    w('fs/dev/kmsg', '4,9001,%d,-;RTW: OM carried in Qos Null data\n' % 400000000
      + '4,9002,%d,-;RTW: OnDisassoc, ta=%s, reason=8\n' % (403900000, mac(6))
      + '4,9003,%d,-;RTW: [_rtw_sitesurvey_condition_check]Caller: rtw_opclass_trigger_site_survey on wlan1\n' % 403950000, 3)
    w('fs/dev/kmsg', '4,9010,%d,-;RTW: Keep alive MAC status: 0\n' % 408000000 + '6,9011,%d,-;br0: port 2(wlan1) entered forwarding state\n' % 408000001, 5)
    w('fs/dev/kmsg', '4,8999,%d,-;RTW: OnDeAuth, ta=%s, reason=3 (seen before lookout opened kmsg: skipped)\n' % (399000000, mac(5)), 1)

    # ------------------------------------------------ data dir (flash) seed
    today = '2026-12-05'
    def series(n, base, step):
        return [round(base + (i % 7) * step, 1) for i in range(n)]
    hist = {
        'h1': {'d': series(40, 12.0, 1.3), 'u': series(40, 0.8, 0.1), 'w': series(40, 30.1, 2.0), 'c': [900 + i for i in range(40)]},
        'd1': {'d': series(144, 9.0, 0.9), 'u': series(144, 0.6, 0.1), 'w': series(144, 22.0, 1.5), 'c': [850 + i % 30 for i in range(144)]},
        'w1': {'d': series(50, 6.0, 0.7), 'u': series(50, 0.4, 0.05), 'w': series(50, 15.0, 1.0), 'c': [700 + i % 40 for i in range(50)]},
        'hb': {'h1': {'r': [90000000 + i for i in range(20)], 't': [6000000 + i for i in range(20)], 'w': [220000000 + i for i in range(20)]}},
        'dev': {mac(1): {'act': [0.5, 1.2, 3.4, 0.0], 'sig': [-52, -51, -50, -53], 'first': CLOCK - 86000},
                mac(3): {'act': [12.0, 14.1], 'sig': [-63, -64], 'first': CLOCK - 40000},
                mac(OFFLINE): {'act': [0.1], 'sig': [-70], 'first': CLOCK - 90000}},
        'events': [[CLOCK - 3000, mac(1), 'join', 'Connected to ExampleNet-5G at -52 dBm on channel 36.'],
                   [CLOCK - 2500, mac(OFFLINE), 'leave', 'Disconnected from Wi-Fi.'],
                   [CLOCK - 2000, 'router', 'wan', 'Internet stopped answering for 3 min.']],
        'today': {'day': today, 'rx': 52000000000, 'tx': 3100000000, 'dns': 4100, 'cached': 1200, 'fwd': 2800, 'fail': 12, 'blocked': 77},
        'seen': {mac(1): CLOCK - 60, mac(3): CLOCK - 60, mac(OFFLINE): CLOCK - 7200, '02:00:5e:10:00:09': CLOCK - 90000},
        'boot': 1796484700, 'fw': 'AOT5222ZY_V1.0.8 / SMP PREEMPT Thu Aug 21 07:01:00 2025',
    }
    w('data/hist.json', json.dumps(hist))
    w('data/names.json', json.dumps({mac(3): 'Living room TV'}))
    w('data/blocked.json', json.dumps({mac(OFFLINE): True}))
    w('data/hb', '1796487600')
    day = {'day': today, 'dev': {mac(1): {'b': 9100000000, 'q': 812, 'dom': {'www.youtube.com': 40, 'i.ytimg.com': 31}, 'nd': 2, 'app': {'YouTube': 71}, 'blk': 3},
                                 mac(12 - 10): {'b': 410000000, 'q': 300, 'dom': {'api.github.com': 12}, 'nd': 1, 'app': {'GitHub': 12}}},
           'apps': {'YouTube': 71, 'GitHub': 12}, 'rx': 52000000000, 'tx': 3100000000, 'dns': 4100, 'blocked': 77,
           'blk': {'ads.example.net': 40, 'tracker.example.net': 37}, 'nblk': 2}
    w('data/days/%s.json' % today, json.dumps(day))
    w('data/days/2026-12-04.json', json.dumps({'day': '2026-12-04', 'dev': {}, 'apps': {'YouTube': 300}, 'rx': 81000000000, 'tx': 4000000000, 'dns': 9000, 'blocked': 400, 'blk': {}}))
    w('data/days/2026-11-20.json', json.dumps({'day': '2026-11-20', 'dev': {}, 'apps': {}, 'rx': 1, 'tx': 1, 'dns': 1, 'blocked': 0, 'blk': {}}))
    z = [0] * 24
    ins = {'v': 1, 'days': {'2026-12-04': {'p': [40.1] * 24, 'pn': [10] * 24, 'pl': z, 'i': [30.0] * 24, 'ia': [10] * 24, 'dev': {mac(1): {'h': [5] * 24, 's': {'YouTube': 3600}}}, 'rx': 81000000000, 'tx': 4000000000},
                            today: {'p': [41.0] * 22 + [0, 0], 'pn': [10] * 22 + [0, 0], 'pl': z, 'i': z, 'ia': z, 'dev': {}, 'rx': 0, 'tx': 0}},
           'out': [[1796400000, 1796400300, 'drop', 'noinet']], 'cs': '2026-12-03'}
    w('data/ins.json', json.dumps(ins))
    bb = {'saved': 1796488000,
          'snaps': [[1796487990, [[mac(1), 5, -52, 40, 900, 30], [mac(6), 2.4, -82, 4100, 0, 0], [mac(3), 5, -63, 10, 3000, 50]]],
                    [1796488000, [[mac(1), 5, -51, 60, 1200, 40], [mac(3), 5, -64, 20, 3100, 51]]]],
          'klog': [[1796487985, 'RTW: OnDisassoc, ta=%s, reason=8' % mac(6)], [1796488000, 'RTW: Keep alive MAC status: 0']]}
    w('data/blackbox.json', json.dumps(bb))
    w('data/adblock.on', '1\n')
    w('data/adblock.allow', 'allowed.example.com\n')
    w('data/turso.env', 'TURSO_URL=https://fixture.invalid\nTURSO_TOKEN=fixture-not-a-token\n')
    # ------------------------------------------------ run dir (RAM) seed
    w('run/dns.log', dnslog_initial())
    w('run/adblock.status', 'count=81234\nupdated=1796480000\nbusy=0\nmsg=\n')
    w('run/sent.ok', '1796485000\n')
    w('run/ipdom.json', json.dumps({'203.0.113.99': 'old.example.com'}))
    print('wrote', ROOT)

if __name__ == '__main__':
    main()
