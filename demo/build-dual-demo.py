#!/usr/bin/env python3
"""Build dual-version interactive static demo into demo/public/ (v2.0.0 at root, v1.0.6 at v1.0.6/).

All data is 100% synthetic (no real device names, MACs, IPs, SSIDs, or VPN keys).
"""
import json, os, re, shutil, subprocess, sys, time

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PUB = os.path.join(REPO, "demo", "public")
V1_DIR = os.path.join(PUB, "v1.0.6")
WWW = os.path.join(REPO, "router", "www")

SYNTH_DEVS = [
    ("02:11:22:33:44:01", "Living Room TV",   "192.0.2.11", "tv",      "5",   -52, 866e6, 4800000, 320000),
    ("02:11:22:33:44:02", "Studio Laptop",    "192.0.2.12", "laptop",  "5",   -48, 1200e6, 9200000, 1450000),
    ("02:11:22:33:44:03", "Kitchen Tablet",   "192.0.2.13", "tablet",  "2.4", -61, 144e6, 1200000, 180000),
    ("02:11:22:33:44:04", "Home Office PC",   "192.0.2.14", "desktop", "wired", 0, 1000e6, 6500000, 2100000),
    ("02:11:22:33:44:05", "Alex's Phone",     "192.0.2.15", "phone",   "5",   -56, 780e6, 2300000, 410000),
    ("02:11:22:33:44:06", "Guest Phone",      "192.0.2.16", "phone",   "2.4", -67, 130e6, 640000,  110000),
    ("02:11:22:33:44:07", "Bedroom Speaker",  "192.0.2.17", "speaker", "2.4", -59, 72e6,  180000,  24000),
]

def run_git(*args):
    return subprocess.check_output(["git", "-C", REPO, *args])

def sanitize_and_enrich_data(raw_bytes):
    d = json.loads(raw_bytes)
    snap_ts = int(d.get("t", int(time.time() * 1000))) // 1000
    mac_map = {}

    for si, s in enumerate(d.get("s", [])):
        r = s.setdefault("router", {})
        r["model"] = "OpenWrt AX6000 (Demo)"
        r["hostname"] = "lookout-demo"
        r["firmware"] = "OpenWrt 24.10.5"
        r["lan_ip"] = "192.0.2.1"
        w = s.setdefault("wan", {})
        w["ip4"] = "198.51.100.42"
        w["home_cc"] = "IN"
        w["isp"] = "Example Fiber ISP"

        # Rewrite device identities cleanly to synthetic 02:xx / RFC 5737
        devs = s.get("devices") or []
        for idx, dev in enumerate(devs[:len(SYNTH_DEVS)]):
            new_mac, nm, ip, kind, band, sig, link_bps, dl_base, ul_base = SYNTH_DEVS[idx]
            old_mac = dev.get("mac", "")
            if old_mac:
                mac_map[old_mac.lower()] = new_mac
            dev["mac"] = new_mac
            dev["name"] = nm
            dev["host"] = nm.lower().replace(" ", "-").replace("'", "")
            dev["ip"] = ip
            dev["kind"] = kind
            jitter = 1.0 + ((si % 4) - 1.5) * 0.14
            dev["down_bps"] = int(dl_base * jitter)
            dev["up_bps"] = int(ul_base * jitter)
            if band == "wired":
                dev["link"] = "wired"
                dev["port"] = "lan2"
                dev["speed_mbps"] = 1000
            else:
                dev["link"] = "wifi"
                dev["band"] = band
                dev["sig"] = sig
                dev["tx_bps"] = int(link_bps)
                dev["channel"] = 36 if band == "5" else 6
                dev["ssid"] = "Lookout-Demo-5G" if band == "5" else "Lookout-Demo-2.4G"
            # Rich rolling 96 x 15-min Mbps ring buffer for Traffic History & 24h chart
            dev["act"] = [round(max(0.05, (dl_base / 1e6) * (0.25 + 0.75 * abs(((i + idx * 7) % 24) - 12) / 12.0)), 2) for i in range(96)]
            # Assign Studio Laptop to sample WireGuard tunnel VPN 1
            if idx == 1:
                dev["vpn"] = {"via": "c1", "state": "on", "down": "block", "dns": True}
            else:
                dev["vpn"] = None

        # Deduplicate synthetic names/hosts and strip stale VPN bindings from remaining devices
        seen_labels = {nm.lower() for _, nm, *_ in SYNTH_DEVS}
        seen_hosts = {nm.lower().replace(" ", "-").replace("'", "") for _, nm, *_ in SYNTH_DEVS}
        alt_names = [("Bedroom TV", "bedroom-tv"), ("Guest Room TV", "guest-room-tv"), ("Den Speaker", "den-speaker"), ("Hall Tablet", "hall-tablet"), ("Study Laptop", "study-laptop"), ("Media Player", "media-player")]
        alt_idx = 0
        for dev in devs[len(SYNTH_DEVS):]:
            dev["vpn"] = None
            h_raw = str(dev.get("host") or "").strip()
            h_norm = h_raw.lower().replace(" ", "-").replace("'", "")
            n_raw = str(dev.get("name") or "").strip()
            if h_norm == "living-room-tv" or h_norm in seen_hosts or (n_raw and n_raw.lower() in seen_labels):
                # Pick first unused readable fallback name (never collides with another device!)
                cand_nm, cand_host = None, None
                while alt_idx < len(alt_names):
                    cn, ch = alt_names[alt_idx]
                    alt_idx += 1
                    if cn.lower() not in seen_labels and ch not in seen_hosts:
                        cand_nm, cand_host = cn, ch
                        break
                if not cand_nm:
                    n = alt_idx + 1
                    cand_nm, cand_host = f"Extra Device {n}", f"extra-device-{n}"
                    alt_idx += 1
                dev["name"] = cand_nm
                dev["host"] = cand_host
                seen_labels.add(cand_nm.lower())
                seen_hosts.add(cand_host)
            else:
                if n_raw:
                    seen_labels.add(n_raw.lower())
                if h_norm:
                    seen_hosts.add(h_norm)

        # Populate rich sample WireGuard VPN connection (slot id must match /^c[1-4]$/)
        s["vpn"] = {
            "max": 4,
            "conns": [
                {
                    "id": "c1",
                    "name": "VPN 1",
                    "kind": "wireguard",
                    "owned": True,
                    "enabled": True,
                    "state": "up",
                    "dev": "lkvpn1",
                    "ip4": "10.8.0.2/32",
                    "endpoint": "vpn.example.net:51820",
                    "server": "vpn.example.net:51820",
                    "peer_key": "DEMO_PUBLIC_KEY_NOT_REAL_00000000000000000=",
                    "allowed_ips": ["0.0.0.0/0"],
                    "dns4": ["10.8.0.1"],
                    "dns": True,
                    "down": "block",
                    "mtu": 1420,
                    "keepalive": 25,
                    "handshake": snap_ts - 42,
                    "rx_bytes": 1842310400 + si * 240000,
                    "tx_bytes": 412891200 + si * 95000,
                    "down_bps": 4200000 + si * 350000,
                    "up_bps": 890000 + si * 120000,
                    "devices": 1,
                }
            ],
        }
        # Clean offline list
        if s.get("offline"):
            s["offline"] = s["offline"][:2]
            for oi, od in enumerate(s["offline"]):
                od["mac"] = f"02:11:22:33:44:f{oi + 1}"
                od["name"] = f"Spare Device {oi + 1}"
                od["ip"] = f"192.0.2.5{oi + 1}"
                od["vpn"] = None
        # Rewrite MAC references in events
        for ev in (s.get("events") or []):
            if isinstance(ev, list) and len(ev) > 1 and isinstance(ev[1], str):
                low = ev[1].lower()
                if low in mac_map:
                    ev[1] = mac_map[low]
            elif isinstance(ev, dict) and isinstance(ev.get("who"), str):
                low = ev["who"].lower()
                if low in mac_map:
                    ev["who"] = mac_map[low]
        # Clean SSIDs in radios
        for rad in (s.get("radios") or []):
            if isinstance(rad, dict):
                if rad.get("band") == "5":
                    rad["ssid"] = "Lookout-Demo-5G"
                elif rad.get("band") == "2.4":
                    rad["ssid"] = "Lookout-Demo-2.4G"
        # Add realistic diagnostics summary
        s.setdefault("diagnostics", {"events": [], "alerts": []})
        s.setdefault("caps", {})
        for k in ["wifi", "flows", "geo", "vpn", "dns", "block", "capture", "flow_bytes"]:
            s["caps"][k] = {"ok": True}

    return d

def write_v2_demo_js(snap_ms):
    return f"""/* Lookout-Mxv v2.0.0 Static Interactive Demo (100% synthetic data, zero server required). */
(() => {{
const SNAP = {snap_ms};
const RealDate = Date, realFetch = window.fetch.bind(window);
const off = SNAP - RealDate.now();
class DemoDate extends RealDate {{
  constructor(...a) {{ if (a.length) super(...a); else super(RealDate.now() + off); }}
  static now() {{ return RealDate.now() + off; }}
}}
window.Date = DemoDate;

const SCRIPT_URL = document.currentScript ? document.currentScript.src : location.href;
const DATA_URL = new URL('demo-data.json', SCRIPT_URL).href;
const PREFS_KEY = 'lk_v2_demo_prefs';

let data = null, n = 0;
let demoBlocks = {{
  global: {{}},
  devices: {{
    '02:11:22:33:44:01': {{
      'reddit.com': true, 'redd.it': true, 'i.redd.it': true, 'v.redd.it': true,
      'preview.redd.it': true, 'redditmedia.com': true, 'redditstatic.com': true,
      'gateway.reddit.com': true, 'gql-realtime.reddit.com': true, 'oauth.reddit.com': true
    }}
  }},
  strict_blocking: true,
  conf_dir: '/tmp/dnsmasq.demo.d',
  block_mode: 'nftset',
  offload_sw: true,
  offload_hw: false,
  global_count: 0,
  dev_dom_count: 10,
  nft_stats: {{ sets: {{ d4_1: 12, d6_1: 6 }}, drop_packets: 148, drop_bytes: 94210, app_drop_packets: 148, app_drop_bytes: 94210, strict_drop_packets: 24, strict_nat_packets: 51 }}
}};
let demoWifi = {{
  repeater_mode: 'nat',
  internet_paused: false,
  guest_timer: null,
  radios: [
    {{ id: 'radio0', band: '2.4G', channel: 6, live_channel: 6, disabled: false, htmode: 'HE20' }},
    {{ id: 'radio1', band: '5G',   channel: 36, live_channel: 36, disabled: false, htmode: 'HE80' }},
  ],
  uplink: null,
  ifaces: [
    {{ id: 'ap0', ssid: 'Lookout-Demo-5G',   band: '5G',   channel: 36, live_channel: 36, encryption: 'psk2', key: 'DemoWiFiPass123', disabled: false, clients: 3, is_guest: false }},
    {{ id: 'ap1', ssid: 'Lookout-Demo-2.4G', band: '2.4G', channel: 6,  live_channel: 6,  encryption: 'psk2', key: 'DemoWiFiPass123', disabled: false, clients: 3, is_guest: false }},
  ]
}};
const nowSec = () => Math.floor(Date.now() / 1000);
const load = () => data || (data = realFetch(DATA_URL, {{ credentials: 'same-origin' }}).then(r => r.json()));
const reply = (status, body) => new Response(JSON.stringify(body), {{ status, headers: {{ 'Content-Type': 'application/json' }} }});
const readPrefs = () => {{ try {{ return JSON.parse(sessionStorage.getItem(PREFS_KEY) || 'null'); }} catch (_) {{ return null; }} }};

function appDomains(app) {{
  const m = {{
    YouTube: ['youtube.com','googlevideo.com','ytimg.com','youtu.be','youtube-nocookie.com','ggpht.com','youtube.googleapis.com','youtubei.googleapis.com'],
    Reddit: ['reddit.com','redd.it','i.redd.it','v.redd.it','preview.redd.it','redditmedia.com','redditstatic.com','gateway.reddit.com','gql-realtime.reddit.com','oauth.reddit.com'],
    Instagram: ['instagram.com','cdninstagram.com'],
    TikTok: ['tiktok.com','tiktokcdn.com'],
    Facebook: ['facebook.com','fbcdn.net'],
    Netflix: ['netflix.com','nflxvideo.net'],
    Discord: ['discord.com','discordapp.com','discord.gg'],
    WhatsApp: ['whatsapp.com','whatsapp.net','wa.me'],
    Telegram: ['telegram.org','t.me'],
    X: ['x.com','twitter.com','twimg.com'],
    Spotify: ['spotify.com','scdn.co','spotifycdn.com'],
    Twitch: ['twitch.tv','ttvnw.net','jtvnw.net'],
  }};
  return m[app] || [String(app || 'example.com').toLowerCase().replace(/\\s+/g, '') + '.com'];
}}

function mockV2Get(op, u) {{
  if (op === 'device_blocks') return demoBlocks;
  if (op === 'ui_prefs') return readPrefs() || {{ version: 0 }};
  if (op === 'v2_metrics') return {{ cpu_pct: 14, mem_used_kb: 54200, mem_cached_kb: 24800, mem_total_kb: 119240, conns: 412, temp_c: 47, ts: nowSec(), storage: {{ used_kb: 531200, total_kb: 29045000 }} }};
  if (op === 'speedtest') return {{ down_mbps: 284.6, up_mbps: 192.3, ping_idle_ms: 8.4, ping_loaded_ms: 19.2, running: false, source: 'cloudflare-demo', ts: nowSec() - 940 }};
  if (op === 'v2_map_preview') return {{ countries: [{{ cc: 'IN', label: 'India', pct: 86 }}, {{ cc: 'US', label: 'United States', pct: 9 }}, {{ cc: 'SG', label: 'Singapore', pct: 5 }}] }};
  if (op === 'wifi_ifaces' || op === 'v2_wifi') return demoWifi;
  if (op === 'v2_wifi_scan') return {{
    errors: {{}}, radio_status: {{ radio0: '5 networks found', radio1: '4 networks found' }},
    networks: [
      {{ ssid: 'Neighbor-5G', band: '5G', radio: 'radio1', channel: 36, signal: -61, encryption: 'WPA2/CCMP', bssid: '02:aa:bb:cc:01:01' }},
      {{ ssid: 'Office-Mesh-5G', band: '5G', radio: 'radio1', channel: 44, signal: -68, encryption: 'WPA2/WPA3 CCMP', bssid: '02:aa:bb:cc:01:02' }},
      {{ ssid: 'HomeNet-24', band: '2.4G', radio: 'radio0', channel: 1, signal: -58, encryption: 'WPA2/CCMP', bssid: '02:aa:bb:cc:01:03' }},
      {{ ssid: 'Cafe-Guest', band: '2.4G', radio: 'radio0', channel: 6, signal: -74, encryption: 'Open', bssid: '02:aa:bb:cc:01:04' }},
      {{ ssid: 'Studio-AP', band: '2.4G', radio: 'radio0', channel: 11, signal: -65, encryption: 'WPA2/CCMP', bssid: '02:aa:bb:cc:01:05' }},
      {{ ssid: 'Loft-5G', band: '5G', radio: 'radio1', channel: 149, signal: -70, encryption: 'WPA2/CCMP', bssid: '02:aa:bb:cc:01:06' }},
    ]
  }};
  if (op === 'v2_interfaces' || op === 'v2_ifaces_roles') return {{
    interfaces: [
      {{ name: 'wan', dev: 'eth0.2', up: true, ip: '198.51.100.42', role: 'wan', label: 'Primary WAN' }},
      {{ name: 'lan', dev: 'br-lan', up: true, ip: '192.0.2.1', role: 'lan', label: 'Home LAN' }},
      {{ name: 'guest', dev: 'br-guest', up: false, ip: '', role: 'guest', label: 'Guest Wi-Fi' }},
    ]
  }};
  if (op === 'v2_lan') return {{
    interfaces: [
      {{ name: 'wan', up: true, ip: '198.51.100.42', ip6: '2001:db8::42', mac: '02:00:00:00:00:01', gateway: '198.51.100.1', mtu: 1500, rx_bytes: 18421000000, tx_bytes: 4920000000 }},
      {{ name: 'lan', up: true, ip: '192.0.2.1', ip6: 'fd00::1', mac: '02:00:00:00:00:02', gateway: '', mtu: 1500, rx_bytes: 4920000000, tx_bytes: 18421000000 }},
    ],
    dhcp: {{ start: 100, limit: 150, leasetime: '12h' }},
    dns: {{ servers: ['1.1.1.1', '9.9.9.9'], rebind_protection: true }},
    ipv6: {{ enabled: true, mode: 'slaac+dhcpv6' }},
    static_leases: [],
    active_leases: [
      {{ name: 'Living Room TV', ip: '192.0.2.11', mac: '02:11:22:33:44:01', expires: nowSec() + 28400 }},
      {{ name: 'Studio Laptop', ip: '192.0.2.12', mac: '02:11:22:33:44:02', expires: nowSec() + 31200 }},
    ]
  }};
  if (op === 'v2_firewall') return {{ flow_offloading: true, flow_offloading_hw: false, redirects: [], zones: [{{ name: 'lan', input: 'ACCEPT', output: 'ACCEPT', forward: 'ACCEPT', masq: false }}, {{ name: 'wan', input: 'REJECT', output: 'ACCEPT', forward: 'REJECT', masq: true }}] }};
  if (op === 'v2_routes') return {{ v4: 'default via 198.51.100.1 dev eth0.2 proto static\\n192.0.2.0/24 dev br-lan proto kernel scope link src 192.0.2.1\\n198.51.100.0/24 dev eth0.2 proto kernel scope link src 198.51.100.42\\n', v6: 'fd00::/64 dev br-lan proto kernel metric 256\\n' }};
  if (op === 'v2_storage' || op === 'storage_info') return {{
    swap_total_kb: 524288, swap_used_kb: 18432,
    partitions: {{
      overlay: {{ used_kb: 4120, avail_kb: 4180, total_kb: 8300 }},
      lookout: {{ used_kb: 531200, avail_kb: 28513800, total_kb: 29045000 }}
    }},
    mounts: []
  }};
  if (op === 'v2_procs') return {{ text: "Mem: 54200K used, 65040K free, 1400K shrd, 4200K buff, 20600K cached\\nLoad average: 0.42 0.38 0.35\\n  PID  PPID USER     STAT   VSZ %VSZ %CPU COMMAND\\n 1012     1 root     S    12400  10%   6% /usr/bin/lua /usr/lib/lookout/lookoutd.lua\\n 1140     1 dnsmasq  S     6800   6%   2% /usr/sbin/dnsmasq -C /var/etc/dnsmasq.conf\\n 1290     1 lookout  S     5200   4%   2% /usr/bin/lua /usr/lib/lookout/httpd.lua\\n  980     1 root     S     4100   3%   1% /usr/sbin/hostapd -g /var/run/hostapd/global\\n" }};
  if (op === 'v2_doctor') return {{ checks: [
    {{ id: 'pkg.dnsmasq-full', status: 'ok', label: 'dnsmasq-full (nftset)', detail: '2.93 installed' }},
    {{ id: 'pkg.ca-bundle', status: 'ok', label: 'ca-bundle', detail: 'installed' }},
    {{ id: 'pkg.conntrack', status: 'ok', label: 'conntrack', detail: 'installed' }},
    {{ id: 'pkg.curl', status: 'warn', label: 'curl (optional upload speedtest)', detail: 'missing', fix: 'apk add curl / opkg install curl' }},
    {{ id: 'dns.log', status: 'ok', label: 'DNS log stream', detail: '/tmp/lookout/dns.log writable' }},
  ] }};
  if (op === 'v2_diag_probe') return {{ model: 'OpenWrt AX6000 (Demo)', firmware: 'OpenWrt 24.10.5', kernel: '6.6.110', pkg_mgr: 'opkg', dnsmasq_nftset: true, offload_hw: false, offload_sw: true }};
  if (op === 'v2_syslog') return {{ lines: ['Mon Jan  1 12:00:01 2027 daemon.info lookoutd: heartbeat ok (7 devices)', 'Mon Jan  1 12:00:05 2027 daemon.notice hostapd: phy1-ap0: AP-STA-CONNECTED 02:11:22:33:44:02', 'Mon Jan  1 12:00:12 2027 daemon.info dnsmasq: started, version 2.93 cachesize 1000'] }};
  if (op === 'v2_services') return {{ services: [
    {{ name: 'lookout', enabled: true, running: true }},
    {{ name: 'lookout-prep', enabled: true, running: true }},
    {{ name: 'dnsmasq', enabled: true, running: true }},
    {{ name: 'dropbear', enabled: true, running: true }},
  ] }};
  if (op === 'v2_opkg') return {{ pkg_mgr: 'opkg', pkgs: [
    {{ name: 'dnsmasq-full', version: '2.93-r1', installed: true, locked: true }},
    {{ name: 'lookout', version: '2.0.0-r1', installed: true, locked: true }},
    {{ name: 'curl', version: '8.12.1', installed: false, locked: false }},
  ] }};
  if (op === 'v2_cron') return {{ text: '# Demo cron schedule\\n0 4 * * * /usr/lib/lookout/cli.lua adblock\\n', speedtest_hourly: false, adblock_daily: true }};
  if (op === 'v2_ssh') return {{ enabled: true, port: 22, password_auth: true }};
  if (op === 'v2_led') return {{ night_mode: false }};
  if (op === 'v2_sys_info') return {{ hostname: 'lookout-demo', model: 'OpenWrt AX6000 (Demo)', firmware: 'OpenWrt 24.10.5', kernel: '6.6.110', arch: 'ramips/mt7621', uptime_s: 8863, zonename: 'Asia/Kolkata', version: '2.0.0' }};
  if (op === 'dhcp_static') return {{}};
  if (op === 'vpn') return {{ check: {{ installed: true, adopt_ok: true }}, tunnels: [], ts: {{ nodes: [] }} }};
  if (op === 'update') return {{ current: '2.0.0', latest: '2.0.0', available: false, checked_at: nowSec() }};
  return null;
}}

window.fetch = async (input, init) => {{
  const u = new URL(typeof input === 'string' ? input : input.url, location.href);
  if (u.origin !== location.origin || !/(^|\\/)(api|lt)\\//.test(u.pathname)) return realFetch(input, init);
  const d = await load(), op = u.searchParams.get('op') || '';
  const method = (init && init.method || 'GET').toUpperCase();
  if (method === 'POST') {{
    let body = {{}};
    try {{ body = init && init.body ? JSON.parse(init.body) : {{}}; }} catch (_) {{}}
    if (op === 'v2_ui_prefs_save') {{
      try {{ sessionStorage.setItem(PREFS_KEY, JSON.stringify(body)); }} catch (_) {{}}
      return reply(200, {{ ok: true }});
    }}
    if (op === 'v2_app_block') {{
      const doms = body.domain ? [body.domain] : appDomains(body.app || body.category);
      const tgt = body.scope === 'global' ? demoBlocks.global : (demoBlocks.devices[String(body.mac || '').toLowerCase()] = demoBlocks.devices[String(body.mac || '').toLowerCase()] || {{}});
      doms.forEach(dm => {{ if (body.block) tgt[dm] = true; else delete tgt[dm]; }});
      demoBlocks.global_count = Object.keys(demoBlocks.global).length;
      demoBlocks.dev_dom_count = Object.values(demoBlocks.devices).reduce((s, o) => s + Object.keys(o || {{}}).length, 0);
      return reply(200, {{ ok: true, blocks: demoBlocks }});
    }}
    if (op === 'v2_strict_blocking') {{
      demoBlocks.strict_blocking = !!body.enabled;
      return reply(200, {{ ok: true, blocks: demoBlocks }});
    }}
    if (op === 'v2_quick') {{
      if (body.kind === 'pause_internet') demoWifi.internet_paused = !!body.on;
      if (body.kind === 'wifi_toggle') demoWifi.radios.forEach(r => r.disabled = !body.on);
      if (body.kind === 'guest_wifi') demoWifi.guest_timer = body.on ? {{ remaining_s: (body.minutes || 120) * 60 }} : null;
      return reply(200, {{ ok: true }});
    }}
    if (op === 'vpn_conn' || op === 'vpn_device') return reply(200, {{ ok: true, devices: {{}} }});
    return reply(200, {{ ok: true }});
  }}
  if (/(^|\\/)api\\/x$/.test(u.pathname) && (op === '' || op === 'state')) {{
    const base = d.s[n++ % d.s.length];
    return reply(200, base);
  }}
  const mv = mockV2Get(op, u);
  if (mv !== null) return reply(200, mv);
  // Match snapshot endpoints ignoring any subpath prefix
  const suffix = '/' + u.pathname.replace(/^.*?\\/(api|lt)\\//, '$1/') + u.search;
  const hit = d.a[suffix] || Object.entries(d.a).find(([k]) => {{
    const v = new URL(k, location.origin);
    return v.pathname === '/' + u.pathname.replace(/^.*?\\/(api|lt)\\//, '$1/') && v.searchParams.get('op') === op;
  }})?.[1];
  return hit ? reply(hit[0], hit[1]) : reply(200, {{ ok: true }});
}};

// Floating Version Switcher pill (non-intrusive, clear of dock & header icons)
addEventListener('DOMContentLoaded', () => {{
  const bar = document.querySelector('header .tright');
  if (bar) {{
    const st = document.createElement('style');
    st.textContent = `.ghbtn{{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 12px 0 10px;border-radius:999px;border:1px solid var(--line);color:var(--t1);text-decoration:none;font-size:12.5px;font-weight:500;flex:none;background:var(--v2-glass,var(--card))}}
    .ghbtn:hover{{background:var(--hover)}} .ghbtn svg{{width:15px;height:15px;fill:currentColor;flex:none}}
    @media (max-width:600px){{.ghbtn{{width:34px;height:34px;padding:0;justify-content:center}}.ghbtn span{{display:none}}}}`;
    document.head.appendChild(st);
    const a = document.createElement('a');
    a.className = 'ghbtn'; a.href = 'https://github.com/rvcool5/Lookout-Mxv'; a.target = '_blank'; a.rel = 'noopener';
    a.setAttribute('aria-label', 'Lookout-Mxv on GitHub');
    const p = window.LOOKOUT_APPS && window.LOOKOUT_APPS.GitHub && window.LOOKOUT_APPS.GitHub.p;
    a.innerHTML = (p ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${{p}}"/></svg>` : '') + '<span aria-hidden="true">GitHub</span>';
    bar.insertBefore(a, bar.firstChild);
  }}
  const vst = document.createElement('style');
  vst.textContent = `.lk-demo-ver{{position:fixed;right:12px;bottom:10px;z-index:55;display:inline-flex;align-items:center;gap:6px;padding:4px 6px 4px 9px;border-radius:999px;background:rgba(255,255,255,.88);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border:1px solid rgba(15,23,42,.11);box-shadow:0 4px 16px rgba(15,23,42,.11);font:600 11px/1 system-ui,-apple-system,sans-serif;color:#0f172a}}
  :root[data-theme="dark"] .lk-demo-ver{{background:rgba(20,26,38,.88);border-color:rgba(255,255,255,.14);color:#e2e8f0}}
  .lk-demo-ver a{{color:var(--v2-accent,#2563eb);text-decoration:none;padding:3px 7px;border-radius:999px;background:rgba(37,99,235,.1);white-space:nowrap}}
  .lk-demo-ver a:hover{{background:rgba(37,99,235,.18)}}
  @media (max-width:767px){{.lk-demo-ver{{right:8px;bottom:80px;font-size:10.5px;padding:3.5px 6px 3.5px 8px;gap:5px}}}}`;
  document.head.appendChild(vst);
  const pill = document.createElement('div');
  pill.className = 'lk-demo-ver';
  pill.setAttribute('aria-label', 'Demo version switcher');
  pill.innerHTML = '<span>Demo: v2.0.0</span><a href="./v1.0.6/">Switch to v1.0.6</a>';
  document.body.appendChild(pill);
}});
}})();
"""

def inject_demo_head(html_path):
    with open(html_path, "r", encoding="utf-8") as f:
        s = f.read()
    if 'src="demo.js"' not in s:
        s = s.replace("<head>", '<head>\n<script src="demo.js"></script>\n<link rel="preload" href="demo-data.json" as="fetch" crossorigin>', 1)
    s = s.replace('<meta name="lookout-version" content="">', '<meta name="lookout-version" content="2.0.0">')
    with open(html_path, "w", encoding="utf-8") as f:
        f.write(s)

def main():
    # Clean target directories cleanly
    if os.path.exists(PUB):
        shutil.rmtree(PUB)
    os.makedirs(V1_DIR, exist_ok=True)

    # 1. Extract real v1.0.6 demo from gh-pages (prefer gh-pages:v1.0.6/ if already dual-demo, else gh-pages root)
    has_v1_sub = False
    try:
        sub_check = run_git("ls-tree", "--name-only", "gh-pages:v1.0.6").decode().splitlines()
        if sub_check:
            has_v1_sub = True
    except subprocess.CalledProcessError:
        has_v1_sub = False
    v1_ref = "gh-pages:v1.0.6" if has_v1_sub else "gh-pages"
    v1_files = [f for f in run_git("ls-tree", "--name-only", v1_ref).decode().splitlines() if f != "v1.0.6"]
    for fn in v1_files:
        raw = run_git("show", f"{v1_ref}/{fn}" if has_v1_sub else f"gh-pages:{fn}")
        with open(os.path.join(V1_DIR, fn), "wb") as wf:
            wf.write(raw)

    # Sanitize/patch v1.0.6 demo.js for subpath hosting & add version switcher back to v2.0.0
    v1_demo_js_path = os.path.join(V1_DIR, "demo.js")
    v1_js = open(v1_demo_js_path, "r", encoding="utf-8").read()
    v1_js = v1_js.replace("/^\\/(api|lt)\\//", "/(^|\\/)((api|lt)\\/)/")
    if "lk-demo-ver" not in v1_js:
        switcher_snip = """
addEventListener('DOMContentLoaded', () => {
  const vst = document.createElement('style');
  vst.textContent = `.lk-demo-ver{position:fixed;right:12px;bottom:10px;z-index:55;display:inline-flex;align-items:center;gap:6px;padding:4px 6px 4px 9px;border-radius:999px;background:rgba(255,255,255,.88);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border:1px solid rgba(15,23,42,.11);box-shadow:0 4px 16px rgba(15,23,42,.11);font:600 11px/1 system-ui,-apple-system,sans-serif;color:#0f172a}
  :root[data-theme="dark"] .lk-demo-ver{background:rgba(20,26,38,.88);border-color:rgba(255,255,255,.14);color:#e2e8f0}
  .lk-demo-ver a{color:#2563eb;text-decoration:none;padding:3px 7px;border-radius:999px;background:rgba(37,99,235,.1);white-space:nowrap}
  @media (max-width:767px){.lk-demo-ver{right:8px;bottom:80px;font-size:10.5px;padding:3.5px 6px 3.5px 8px;gap:5px}}`;
  document.head.appendChild(vst);
  const pill = document.createElement('div');
  pill.className = 'lk-demo-ver';
  pill.innerHTML = '<span>Demo: v1.0.6</span><a href="../">Switch to v2.0.0</a>';
  document.body.appendChild(pill);
});
"""
        v1_js = v1_js + switcher_snip
    with open(v1_demo_js_path, "w", encoding="utf-8") as wf:
        wf.write(v1_js)

    # 2. Copy latest v2.0.0 web UI to demo/public/
    for fn in sorted(os.listdir(WWW)):
        if fn.endswith((".html", ".js", ".css", ".txt")):
            shutil.copyfile(os.path.join(WWW, fn), os.path.join(PUB, fn))
    inject_demo_head(os.path.join(PUB, "index.html"))
    if os.path.exists(os.path.join(PUB, "setup.html")):
        inject_demo_head(os.path.join(PUB, "setup.html"))

    # 3. Generate spotless synthetic demo-data.json for v2.0.0
    v1_data_raw = run_git("show", f"{v1_ref}/demo-data.json" if has_v1_sub else "gh-pages:demo-data.json")
    v2_data = sanitize_and_enrich_data(v1_data_raw)
    with open(os.path.join(PUB, "demo-data.json"), "w", encoding="utf-8") as wf:
        json.dump(v2_data, wf, separators=(",", ":"))

    # 4. Write v2.0.0 demo.js, .nojekyll, and SPA 404.html
    with open(os.path.join(PUB, "demo.js"), "w", encoding="utf-8") as wf:
        wf.write(write_v2_demo_js(int(v2_data.get("t", int(time.time() * 1000)))))
    open(os.path.join(PUB, ".nojekyll"), "w").close()
    shutil.copyfile(os.path.join(PUB, "index.html"), os.path.join(PUB, "404.html"))

    # Measure total footprint
    total = sum(os.path.getsize(os.path.join(c, f)) for c, _, fs in os.walk(PUB) for f in fs)
    print(f"Dual-version demo built cleanly at demo/public/ ({total / 1024 / 1024:.2f} MB total)")

if __name__ == "__main__":
    main()
