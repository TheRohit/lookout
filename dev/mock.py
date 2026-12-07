"""Local stand-in for the router API so the UI can be tested on the Mac.
Serves ../router/www and answers /api/x like api.lua, using a real snapshot
(fixture.json) plus synthetic history, DNS stats, events and flows."""
import json, random, time, math, os, sys
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlparse, parse_qs
HERE = os.path.dirname(os.path.abspath(__file__))
WWW = os.path.join(HERE, '..', 'router', 'www')
KEY = 'devkey'
FX = json.load(open(os.path.join(HERE, 'fixture.json')))
rnd = random.Random(7)
T0 = time.time()
names, blocked, caps = {}, {}, {}
DOMS = {
 '192.168.1.11': [('cache8-del1.steamcontent.com', 420), ('api.steampowered.com', 80), ('gateway.discord.gg', 40), ('www.msftconnecttest.com', 6)],
 '192.168.1.5': [('api.anthropic.com', 210), ('github.com', 90), ('www.google.com', 60), ('gateway.icloud.com', 33)],
 '192.168.1.8': [('www.youtube.com', 140), ('rr4---sn-ci5gup.googlevideo.com', 120), ('www.netflix.com', 30)],
 '192.168.1.12': [('accounts.google.com', 40), ('signaler-pa.clients6.google.com', 30), ('config.extension.grammarly.com', 12)],
 '192.168.1.15': [('ssl.gstatic.com', 30), ('api-pm.stayfreeapps.com', 14), ('i.instagram.com', 60), ('mmg.whatsapp.net', 22)],
 '192.168.1.13': [('i.instagram.com', 120), ('graph.whatsapp.net', 44), ('gateway.icloud.com', 20)],
 '192.168.1.14': [('www.youtube.com', 40), ('connectivitycheck.gstatic.com', 10)],
 '192.168.1.6': [('gateway.icloud.com', 20), ('open.spotify.com', 18)],
 '192.168.1.2': [('a1.tuyain.com', 6)],
}
APP = {'steam':'Steam','discord':'Discord','msftconnecttest':'Microsoft','anthropic':'Claude','github':'GitHub','google':'Google','gstatic':'Google','icloud':'iCloud',
       'youtube':'YouTube','googlevideo':'YouTube','netflix':'Netflix','grammarly':'Grammarly','instagram':'Instagram','whatsapp':'WhatsApp','spotify':'Spotify','tuya':'Tuya'}
def appof(d):
    for k, v in APP.items():
        if k in d: return v
def series(n, step, peak):
    out = {'d': [], 'u': [], 'w': [], 'c': []}
    for i in range(n):
        h = ((time.time() - (n - i) * step) / 3600 + 5.5) % 24
        b = 1.5 + rnd.random() * 3
        if (19 <= h < 23.5 or 6 <= h < 10): b += (20 + rnd.random() * peak) if rnd.random() < .35 else 5 + rnd.random() * 25
        out['d'].append(round(b, 1)); out['u'].append(round(b * .08 + rnd.random() * 3, 1)); out['w'].append(round(b * 1.1, 1)); out['c'].append(int(700 + b * 4 + rnd.random() * 200))
    return out
HIST = {'h1': series(60, 60, 170), 'd1': series(144, 600, 170), 'w1': series(168, 3600, 120), 'm1': series(120, 21600, 90)}
SEC = {'h1': 60, 'd1': 600, 'w1': 3600, 'm1': 21600}
HIST['tot'] = {k: {'rx': int(sum(h['d']) * 1e6 / 8 * SEC[k]), 'tx': int(sum(h['u']) * 1e6 / 8 * SEC[k]), 'w': int(sum(h['w']) * 1e6 / 8 * SEC[k]),
                   'span': len(h['d']) * SEC[k] if k != 'm1' else 11 * 86400} for k, h in list(HIST.items())}
# what devices announce over mDNS (see mdns_parse in collector.lua)
MDNS = {'192.168.1.8': {'n': 'Living room TV', 'm': '55C6K', 'mf': 'TCL', 's': ['airplay']},
        '192.168.1.5': {'n': 'Studio MacBook Air', 'm': 'Mac16,12', 's': ['airplay', 'companion', 'raop']},
        '192.168.1.12': {'n': 'Bedroom speaker', 'm': 'Google Nest Mini', 's': ['cast']},
        '192.168.1.10': {'n': 'Kitchen iPad', 'm': 'iPad13,18', 's': ['companion']}}
EVENTS = []
for d in FX['devices']:
    EVENTS.append([int(T0 - rnd.randint(600, 8000)), d['mac'], 'join', f"Connected to {d['ssid']} at {d['sig']} dBm on channel {d['channel']}."])
EVENTS.append([int(T0 - 1500), 'f8:ab:05:93:25:3c', 'warn', 'Heavy download: 196 Mbps.'])
EVENTS.append([int(T0 - 900), '3e:72:1f:cb:19:71', 'warn', 'Weak signal: -76 dBm. Link rate 144 Mbps.'])
EVENTS.append([int(T0 - 5400), 'router', 'crash', 'Router crashed and restarted. Kernel crash in the Wi-Fi driver (rtk_wifi6), function rtw_core_upd_txreq_ts.'])
EVENTS.append([int(T0 - 86400 * 3), 'router', 'ssh', 'SSH was switched off (setting was "Disable"). lookout switched it back on for the LAN.'])
EVENTS.append([int(T0 - 86400 * 2), 'router', 'reboot', 'Router restarted after a power cut or a press of the power button.'])
EVENTS.sort()
FEED = []

# insights rollups (see "insights" in collector.lua). MOCK_INS=fresh pretends lookout was
# installed two hours ago; MOCK_INS=none answers 404 like a brand-new install.
def ins(nd=None, skip=0):
    mode = os.environ.get('MOCK_INS', '')
    r = random.Random(11 + skip); now = time.time(); lt = time.localtime(now)
    nd = nd or (1 if mode == 'fresh' else 33)
    PROF = {'f8:ab:05:93:25:3c': (lambda w, h: (h >= 14 or h <= 2) and r.random() > .2, {'Steam': 4, 'Riot Games': 3, 'YouTube': 1.5, 'Discord': 1, '~bulk': 2}),
            '62:be:31:20:1e:69': (lambda w, h: w < 5 and 10 <= h <= 19 and r.random() > .15 or 21 <= h <= 23 and r.random() > .6, {'GitHub': 3, 'Claude': 3, 'T3 Code': 2, 'Spotify': 1.5, 'Slack': 1.2, 'YouTube': 1}),
            '38:9b:73:a5:4d:ca': (lambda w, h: 19 <= h <= 23 and r.random() > .25 or w >= 5 and 9 <= h <= 12 and r.random() > .5, {'YouTube': 3, 'Netflix': 1.2, 'JioHotstar': 1}),
            '7e:29:99:fd:af:e5': (lambda w, h: (h >= 8 or h <= 1) and r.random() > .45, {'Instagram': 2, 'YouTube': 1, 'WhatsApp': 1, 'Spotify': .8, 'X': .5, '~other': 1}),
            'd6:49:3c:9d:5c:34': (lambda w, h: 21 <= h <= 23 and r.random() > .5, {'YouTube': 1, 'Netflix': .4}),
            'd8:d6:68:99:7f:5c': (lambda w, h: r.random() > .97, {})}
    days, out = {}, []
    for j in range(nd - 1, skip - 1, -1):
        t0 = time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday - j, 0, 0, 0, 0, 0, -1)); dl = time.localtime(t0); w = (dl.tm_wday)
        last = lt.tm_hour if j == 0 else 23
        firsth = max(0, lt.tm_hour - 2) if mode == 'fresh' else 0
        p, pn, pl, ii, ia = [0] * 24, [0] * 24, [0] * 24, [0] * 24, [0] * 24
        dev = {}
        for h in range(firsth, last + 1):
            ev = 20 <= h <= 22
            n = 120 if h < last or j else max(1, int(lt.tm_min * 2))
            base = 8 + r.random() * 2 + (4 + r.random() * 6 + (14 if j % 5 == 1 else 0) if ev else (3 if h in (19, 23) else 0))
            p[h] = round(base * n, 1); pn[h] = n; pl[h] = int(n * (.006 if ev else 0) * r.random() * 2)
            ii[h] = round((2 + r.random()) * n, 1); ia[h] = n
            for mac, (f, apps) in PROF.items():
                if f(w, h):
                    v = dev.setdefault(mac, {'h': [0] * 24, 's': {}}); v['h'][h] = r.randint(15, 60)
                    for a, wt in apps.items():
                        if r.random() < .5: v['s'][a] = v['s'].get(a, 0) + int(wt * r.randint(200, 900))
        frac = (last + 1) / 24
        geo = geomock(r, dev)
        days[time.strftime('%Y-%m-%d', dl)] = {'p': p, 'pn': pn, 'pl': pl, 'i': ii, 'ia': ia, 'dev': dev, 'geo': geo,
                                              'rx': int((25e9 + r.random() * 30e9) * frac), 'tx': int((2e9 + r.random() * 3e9) * frac)}
    if mode != 'fresh' and not skip:
        for ago, h, m, mins, kind, how in [(25, 8, 25, 31, 'power', 'boot'), (16, 21, 12, 6, 'drop', 'line'), (11, 3, 12, 2, 'restart', 'boot'), (6, 23, 47, 3, 'drop', 'noinet'), (3, 10, 33, 41, 'power', 'boot')]:
            s0 = time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday - ago, h, m, 0, 0, 0, -1)); out.append([int(s0), int(s0 + mins * 60), kind, how])
    if skip: return {'days': days, 'out': out}
    nowdev = {m: {'s': {a: v // 40 for a, v in x['s'].items()}} for m, x in list(days[time.strftime('%Y-%m-%d', lt)]['dev'].items())[:4]}
    now_ = geomock(r, nowdev); now_['t'] = int(now)
    now_['top'] = [{'d': 'rr4---sn-ci5gup-qxas.googlevideo.com', 'a': 'YouTube', 's': 900, 'cc': 'IN', 'h': 'rdns', 'ms': 5, 'k': 'DEL', 'o': 'Google'},
                   {'d': 'valve904.steamcontent.com', 'a': 'Steam', 's': 700, 'cc': 'SG', 'h': 'regl', 'ms': 62, 'o': 'Valve'},
                   {'d': 'x.com', 'a': 'X', 's': 300, 'cc': 'IN', 'h': 'hdr', 'ms': 3.8, 'k': 'DEL', 'o': 'Cloudflare'},
                   {'d': 'chatgpt.com', 'a': 'ChatGPT', 's': 250, 'cc': 'IN', 'h': 'hdr', 'ms': 52, 'k': 'HYD', 'o': 'Cloudflare'},
                   {'d': 'api.anthropic.com', 'a': 'Claude', 's': 200, 'cc': 'IN', 'h': 'lat', 'ms': 2.4},
                   {'d': 'auth.grammarly.com', 'a': 'Grammarly', 's': 120, 'cc': 'US', 'h': 'rdns', 'ms': 270, 'k': 'us-east-1', 'o': 'Amazon'},
                   {'d': 'gateway.icloud.com', 'a': 'iCloud', 's': 90, 'cc': '?N', 'h': 'lat', 'ms': 48, 'o': 'Apple'},
                   {'d': 'api.github.com', 'a': 'GitHub', 's': 60, 'cc': 'IN', 'h': 'regl', 'ms': 36, 'o': 'Microsoft'}]
    return {'v': 1, 'days': days, 'out': out, 'now': now_}
# where each app's data goes in the mock: [(country, owner, share)]; '~' = owner not in the curated list
GEOAPP = {'YouTube': [('IN', 'Airtel', .55), ('IN', 'Google', .4), ('SG', 'Google', .05)], 'Netflix': [('IN', 'Airtel', .8), ('IN', 'Netflix', .2)],
          'JioHotstar': [('IN', 'Akamai', .7), ('IN', 'Airtel', .3)], 'Steam': [('IN', 'Valve', .3), ('SG', 'Valve', .5), ('US', 'Akamai', .2)],
          'Riot Games': [('SG', 'Riot Games', .7), ('IN', 'Amazon', .3)], 'Discord': [('IN', 'Cloudflare', .5), ('US', 'Google', .5)],
          'GitHub': [('US', 'GitHub', .4), ('US', 'Fastly', .3), ('US', 'Cloudflare', .3)], 'Claude': [('US', 'Google', .7), ('US', 'Cloudflare', .3)], 'T3 Code': [('US', 'Amazon', .6), ('DE', 'Hetzner', .4)],
          'Spotify': [('NL', 'Google', .5), ('IN', 'Fastly', .5)], 'Slack': [('IN', 'Amazon', .5), ('US', 'Amazon', .5)], 'Instagram': [('IN', 'Meta', .6), ('SG', 'Meta', .4)],
          'WhatsApp': [('IN', 'Meta', .5), ('SG', 'Meta', .5)], 'X': [('US', 'X', .5), ('IN', 'Fastly', .3), ('IN', 'Apple', .2)], '~other': [('IN', 'Jio', .3), ('IE', 'Microsoft', .3), ('JP', 'Oracle', .1), ('?N', '~', .1), ('?M', 'Cloudflare', .1), ('?A', '~', .1)],
          '~bulk': [('US', 'Microsoft', .6), ('IN', 'Akamai', .4)]}
def geomock(r, dev):
    g = {'v': 2, 'c': {}, 'o': {}, 'ca': {}, 'dg': {}, 'sr': {}, 'ai': 0}
    for mac, x in dev.items():
        dg = g['dg'].setdefault(mac, {'c': {}, 'o': {}})
        for a, v in x['s'].items():
            for cc, o, sh in GEOAPP.get(a, [('IN', '~', 1)]):
                b = int(v * 2e5 * sh * (.7 + r.random() * .6))
                for d in (g, dg): d['c'][cc] = d['c'].get(cc, 0) + b; d['o'][o] = d['o'].get(o, 0) + b
                src = 'hdr' if o in ('Cloudflare', 'Fastly') else 'rdns' if o in ('Google', 'Meta') and cc != 'IN' else 'wait' if cc[0] == '?' else 'regl' if cc != 'IN' else 'lat'
                g['sr'][src] = g['sr'].get(src, 0) + b
                if o == 'Airtel' and cc == 'IN': g['ai'] += b; dg['ai'] = dg.get('ai', 0) + b
                ca = g['ca'].setdefault(cc, {}); ca[a] = ca.get(a, 0) + b
    return g
# Wi-Fi coverage: the phone "walks" between rooms; MOCK_WIFI=none pretends the page is opened remotely
WIFI = {'rooms': [{'n': 'Living room', 'r': {'5': {'sig': -41, 'link': 1201, 'rt': 2.1, 'dev': '7e:29:99:fd:af:e5', 't': 0}, '2.4': {'sig': -35, 'dev': '7e:29:99:fd:af:e5', 't': 0}}},
                  {'n': 'Bedroom', 'r': {'5': {'sig': -63, 'link': 720, 'rt': 4.0, 'dev': '7e:29:99:fd:af:e5', 't': 0}}},
                  {'n': "Roommate's room", 'r': {'5': {'sig': -74, 'link': 156, 'rt': 14.2, 'dev': '7e:29:99:fd:af:e5', 't': 0}, '2.4': {'sig': -64, 'dev': '7e:29:99:fd:af:e5', 't': 0}}},
                  {'n': 'Balcony', 'r': {}}]}
WTX = [1000, 40]
PQ = {}
LT = {}
def wifi(op, body):
    if op == 'wifi_save':
        n = str(body.get('room', ''))[:32]; r = next((x for x in WIFI['rooms'] if x['n'] == n), None)
        if not r: r = {'n': n, 'r': {}}; WIFI['rooms'].append(r)
        if not body.get('only'): r['r'][str(body.get('band'))] = {'sig': round(body['sig']), 'link': body.get('link'), 'rt': body.get('rt'), 'dev': body.get('dev'), 't': int(time.time())}
        return WIFI
    if op == 'wifi_del':
        WIFI['rooms'] = [x for x in WIFI['rooms'] if x['n'] != body.get('room')]; return WIFI
    if os.environ.get('MOCK_WIFI') == 'none': return {'rooms': WIFI['rooms']}
    WTX[0] += random.randint(40, 120); WTX[1] += random.randint(0, 9)
    return {'rooms': WIFI['rooms'], 'ip': '192.168.1.15', 'mac': '7e:29:99:fd:af:e5',
            'sta': {'sig': random.randint(-73, -68), 'band': '5', 'ssid': 'wifi-6-5G', 'link': random.choice([292, 324, 360]), 'txp': WTX[0], 'txr': WTX[1], 'idle': 20}}
def state():
    t = time.time()
    s = json.loads(json.dumps(FX))
    s['ts'] = int(t)
    s['router']['uptime'] = int(FX['router']['uptime'] + t - T0)
    s['router']['cpu'] = round(8 + rnd.random() * 8, 1)
    s['router']['cpu_hist'] = [round(7 + rnd.random() * 10, 1) for _ in range(60)]
    s['router']['mem_hist'] = [round(54 + rnd.random() * 2, 1) for _ in range(60)]
    s['router']['flash'] = {'total': 169532, 'used': 19560, 'free': 145136}
    s['router']['ramdisk'] = {'total': 234572, 'used': 16010, 'free': 218562}
    s['router']['nd'] = {'collector_kb': 3420, 'httpd_kb': 1680, 'data_kb': 412, 'tmp_kb': 196}
    s['router']['ssh'] = {'ok': True, 'listening': True, 'iface': 'LAN', 'type': 'all', 'port': 22, 'sw': 'AOT5222ZY_R_1.3', 'checked': int(t - 40)}
    s['router']['fw'] = 'AOT5222ZY_R_1.3'
    tot = 0
    apps = {}
    for d in s['devices']:
        base = {'192.168.1.11': 190e6, '192.168.1.5': 3e6, '192.168.1.8': 6e6, '192.168.1.13': 1.5e6}.get(d['ip'], 2e4 + rnd.random() * 3e5)
        d['down'] = int(base * (0.85 + rnd.random() * .3)); d['up'] = int(d['down'] * .05)
        tot += d['down']
        d['spark'] = [round(base * (0.8 + rnd.random() * .4) / 1e6, 2) for _ in range(30)]
        d['act'] = [round(max(0, (base / 1e6) * (0.2 + rnd.random()) * (1 if rnd.random() < .7 else .1)), 2) for _ in range(96)]
        d['sigh'] = [d['sig'] + rnd.randint(-4, 4) for _ in range(96)]
        d['name'] = names.get(d['mac']); d['blocked'] = blocked.get(d['mac'], False)
        doms = DOMS.get(d['ip'], [])
        d['doms'] = [[k, v] for k, v in doms]
        a = {}
        for k, v in doms:
            ap = appof(k)
            if ap: a[ap] = a.get(ap, 0) + v; apps[ap] = apps.get(ap, 0) + v
        d['apps'] = sorted([[k, v] for k, v in a.items()], key=lambda x: -x[1])
        d['conn'] = int(t - T0 + rnd.randint(300, 7000))
        ua = [[k, rnd.randint(1, 6) if i < 2 else 0, int(t - (0 if i < 2 else rnd.randint(30, 500)))] for i, (k, _) in enumerate(d['apps'])]
        d['using'] = {'apps': ua, 'sites': [['warp.dev', 3], ['akadns.net', 1]] if d['ip'] == '192.168.1.5' else [], 'ips': rnd.randint(0, 20),
                      'p2p': [6881, 84] if d['ip'] == '192.168.1.11' else None}
        if d['ip'] in MDNS: d['md'] = MDNS[d['ip']]
    # the Mac is mirroring to the TV over AirPlay
    by = {d['ip']: d for d in s['devices']}
    if '192.168.1.8' in by and '192.168.1.5' in by:
        tv, mac = by['192.168.1.8'], by['192.168.1.5']
        mac['up'] = int(tv['down'] * 1.05)
        tv['using']['cast'] = {'from': mac['mac'], 'kind': 'AirPlay'}; mac['using']['castto'] = {'to': tv['mac'], 'kind': 'AirPlay'}
    s['offline'] = [{'mac': 'f8:ab:05:17:44:94', 'ip': '192.168.1.7', 'last': int(t - 5400), 'name': names.get('f8:ab:05:17:44:94'), 'blocked': blocked.get('f8:ab:05:17:44:94', False)},
                    {'mac': '60:32:b1:18:25:30', 'ip': '192.168.1.3', 'last': int(t - 20000), 'name': None, 'blocked': False}]
    s['wan']['down'] = int(tot * 1.02); s['wan']['up'] = int(tot * .05)
    s['wan']['today_rx'] = int(48e9 + (t - T0) * 2e7); s['wan']['today_tx'] = int(3.1e9)
    s['wan']['spark'] = [round(tot / 1e6 * (0.9 + rnd.random() * .2), 1) for _ in range(60)]
    s['hist'] = HIST
    s['dns'] = {'today': 18402 + int(t - T0), 'cached': 9100, 'fwd': 6200, 'fail': 12, 'logging': True,
                'apps': sorted([[k, v] for k, v in apps.items()], key=lambda x: -x[1])}
    if rnd.random() < .7:
        d = rnd.choice([x for x in s['devices'] if DOMS.get(x['ip'])])
        dom = rnd.choice(DOMS[d['ip']])[0]
        FEED.append([int(t), d['ip'], dom, 'tcp' if rnd.random() < .8 else 'udp', 443, rnd.randint(500, 9_000_000)]); del FEED[:-80]
    s['feed'] = FEED
    s['days'] = ['2026-11-29','2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05']
    s['events'] = EVENTS
    s['adblock'] = adstate()
    s['sync'] = {'on': True, 'queued': 412, 'last_ok': int(t - 140), 'err': None}
    s['retry'] = {'5': [0, 0, 0, 1, 1, 2, 6], '2.4': [0, 0, 0, 0, 0, 0, 1]}
    return s
AB = {'on': False, 'since': 0, 'allow': ['spclient.wg.spotify.com']}
ABTOP = [['googleads.g.doubleclick.net', 412], ['app-measurement.com', 298], ['graph.facebook.com', 0], ['ads.mopub.com', 141], ['analytics.tiktok.com', 96], ['securepubads.g.doubleclick.net', 77], ['data.mistat.xiaomi.com', 61]]
def adstate():
    on = AB['on']; busy = on and time.time() - AB['since'] < 4
    top = [x for x in ABTOP if x[1] and x[0] not in AB['allow']]
    return {'on': on, 'busy': busy, 'count': 0 if busy or not on else 80608 - len(AB['allow']), 'updated': int(time.time() - 3 * 3600),
            'today': 1873 if on and not busy else 0, 'top': top if on and not busy else [], 'allow': AB['allow'], 'msg': None}
class H(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=WWW, **k)
    def log_message(self, *a): pass
    def j(self, code, obj, extra=None):
        b = json.dumps(obj).encode(); self.send_response(code); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def auth(self):
        ck = self.headers.get('Cookie', '')
        return f'lookout_key={KEY}' in ck or f'nd_key={KEY}' in ck  # nd_key: rename-shim, one release
    def route(self, method):
        u = urlparse(self.path)
        if u.path.startswith('/lt/'):   # stands in for the history Worker (worker/src/index.ts)
            if os.environ.get('MOCK_LT') == 'none': return self.j(404, {'error': 'not found'})
            H = LT.get('h') or LT.setdefault('h', ins(200, 30))
            ks = sorted(H['days'])
            if u.path == '/lt/hello': return self.j(200, {'n': len(ks), 'first': ks[0], 'last': ks[-1]})
            if u.path == '/lt/days':
                f = parse_qs(u.query).get('from', [''])[0]; time.sleep(.6)
                return self.j(200, {'days': {k: v for k, v in H['days'].items() if k >= f}, 'out': [[int(time.time()) - 86400 * 120, int(time.time()) - 86400 * 120 + 1500, 'drop', 'line']]})
            return self.j(404, {})
        if not u.path.startswith('/api/'): return super().do_GET() if method == 'GET' else self.j(405, {})
        if not self.auth(): return self.j(401, {'error': 'key'})
        q = parse_qs(u.query); op = q.get('op', ['state'])[0]
        if op == 'state': return self.j(200, state())
        if op == 'wifi': return self.j(200, wifi(op, {}))
        if op == 'ins':
            if os.environ.get('MOCK_INS') == 'none': return self.j(404, {'error': 'no insights yet'})
            o = ins()
            if q.get('map', [''])[0] == '1':   # pretend a location check: 30 servers, one every 2 s, from the first map request
                PQ.setdefault('t0', time.time()); k = min(30, int((time.time() - PQ['t0']) / 2))
                o['pq'] = {'todo': 30 - k, 'done': k, 't': int(time.time()), 't0': int(PQ['t0'])}
            return self.j(200, o)
        if op == 'day':
            d = q.get('date', [''])[0]
            if d == '2026-11-29': return self.j(404, {'error': 'no data for that day'})
            r = random.Random(d); dev = {}
            for x in FX['devices']:
                doms = DOMS.get(x['ip'], [])
                app = {}
                for k, v in doms:
                    ap = appof(k)
                    if ap: app[ap] = app.get(ap, 0) + v * r.randint(5, 40)
                dev[x['mac']] = {'b': int(r.random() * 9e9), 'q': r.randint(50, 9000), 'dom': {k: v * r.randint(5, 40) for k, v in doms}, 'app': app}
            dev['f8:ab:05:17:44:94'] = {'b': 12_000_000, 'q': 40, 'dom': [], 'app': []}
            return self.j(200, {'day': d, 'dev': dev, 'rx': int(r.random() * 6e10), 'tx': int(r.random() * 5e9), 'dns': r.randint(9000, 40000)})
        if op == 'pcap':
            m = q.get('mac', [''])[0]
            if m not in caps: return self.j(404, {'error': 'no capture'})
            b = bytes.fromhex('d4c3b2a1020004000000000000000000ffff000001000000')
            self.send_response(200); self.send_header('Content-Type', 'application/vnd.tcpdump.pcap'); self.send_header('Content-Disposition', f'attachment; filename="{m.replace(":","")}.pcap"'); self.end_headers(); self.wfile.write(b); return
        if method != 'POST': return self.j(405, {'error': 'POST required'})
        n = int(self.headers.get('Content-Length', 0) or 0); body = json.loads(self.rfile.read(n) or b'{}')
        if op in ('wifi_save', 'wifi_del'): return self.j(200, wifi(op, body))
        if op == 'adblock':
            AB['on'] = bool(body.get('on')); AB['since'] = time.time(); return self.j(200, {'ok': True, 'on': AB['on']})
        if op == 'adblock_update': return self.j(200, {'ok': True})
        if op == 'adblock_allow':
            d = body.get('domain', ''); AB['allow'] = [x for x in AB['allow'] if x != d] + ([d] if body.get('allow', True) else []); return self.j(200, {'ok': True})
        m = body.get('mac', '')
        if op == 'rename': names[m] = body.get('name') or None; return self.j(200, {'ok': True})
        if op == 'block': blocked[m] = True; return self.j(200, {'ok': True, 'blocked': True})
        if op == 'unblock': blocked.pop(m, None); return self.j(200, {'ok': True, 'blocked': False})
        if op == 'capture': caps[m] = time.time(); return self.j(200, {'ok': True, 'ready_in': 31})
        return self.j(400, {'error': 'op'})
    def do_GET(self): self.route('GET')
    def do_POST(self): self.route('POST')
port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
print(f'http://127.0.0.1:{port}/  (key: {KEY})', flush=True)
ThreadingHTTPServer(('127.0.0.1', port), H).serve_forever()
