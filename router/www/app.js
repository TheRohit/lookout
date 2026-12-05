/* netdash UI: renders /api/x?op=state, refreshes every 2 s. */
(() => {
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const API = 'api/x';
const ICON = {
  pc:'<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4"/>',
  laptop:'<rect x="4" y="5" width="16" height="10" rx="1.5"/><path d="M2 19h20"/>',
  phone:'<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  tablet:'<rect x="4.5" y="2.5" width="15" height="19" rx="2"/><path d="M11 18.5h2"/>',
  tv:'<rect x="2.5" y="4" width="19" height="13" rx="1.5"/><path d="M8 21h8"/>',
  iot:'<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/>',
  unknown:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/>',
  radio:'<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3"/>',
  gw:'<rect x="2.5" y="8" width="19" height="8" rx="1.5"/><path d="M6 12h.01M9 12h.01"/>',
  globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  p2p:'<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="M8.5 6h7M7.3 8.2l3.4 7.6M16.7 8.2l-3.4 7.6"/>',
  link:'<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'
};
const svgI = (k, s = 20) => `<svg class="li" viewBox="0 0 24 24" width="${s}" height="${s}">${ICON[k] || ICON.unknown}</svg>`;
const APPS = window.ND_APPS || {}, BRAND = window.ND_BRAND || {};
const brandSvg = (b, s) => { const x = BRAND[b]; if (!x) return '';
  return x.img ? `<img src="${x.img}" width="${s}" height="${s}" alt="" class="bimg">`
    : `<svg class="brand" viewBox="0 0 24 24" width="${s}" height="${s}" style="fill:${x.c}"><path d="${x.p}"/></svg>`; };
const appLogo = (n, s) => { const a = APPS[n];
  if (!a) return `<span class="ltr" style="font-size:${Math.round(s * .6)}px">${esc(n.slice(0, 2))}</span>`;
  if (a.g) return window.ND_GOOGLE_G.replace(/SZ/g, s);
  if (a.img) return `<img src="${a.img}" width="${s}" height="${s}" alt="" class="bimg">`;
  return `<svg class="brand" viewBox="0 0 24 24" width="${s}" height="${s}" style="fill:${a.fg || '#fff'}"><path d="${a.p}"/></svg>`; };
const appTile = (n, s, cls = '') => { const a = APPS[n] || {};
  const bg = a.img ? 'var(--card)' : (a.bg || 'var(--soft)');
  return `<span class="atile ${cls} ${a.border || a.img ? 'bd' : ''}" style="background:${bg}">${appLogo(n, s)}</span>`; };

/* ---------- formatting ---------- */
const mbps = bps => { const v = bps / 1e6; return v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v >= 1 ? v.toFixed(1) : v >= .01 ? v.toFixed(2) : v > 0 ? '<0.01' : '0'; };
const bytes = b => b >= 1e12 ? (b / 1e12).toFixed(2) + ' TB' : b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : b >= 1e3 ? Math.round(b / 1e3) + ' KB' : b + ' B';
const dur = s => { s = Math.max(0, Math.floor(s)); const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return d ? `${d}d ${h}h ${m}m` : h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m ${String(s % 60).padStart(2, '0')}s`; };
const ago = ts => { const s = Date.now() / 1000 - ts; return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : new Date(ts * 1000).toLocaleString(); };
const clock = ts => new Date(ts * 1000).toTimeString().slice(0, 8);
const isRandom = mac => /^.[26ae]/i.test(mac);
const kb = k => { const v = k / 1000; return v >= 1000 ? (v / 1000).toFixed(1) + ' GB' : v >= 100 ? Math.round(v) + ' MB' : v >= 1 ? v.toFixed(1) + ' MB' : Math.round(k) + ' KB'; };
const num = v => typeof v === 'number' && isFinite(v);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const bandOf = r => r.band === 5 ? '5' : '2.4';

/* ---------- device identity ---------- */
const OUI = { '38:9b:73': 'tcl', 'd8:d6:68': 'tuya', '60:32:b1': 'tplink', '3c:f7:5d': 'airtel' };
// hostnames read better with spaces: MacBookPro -> MacBook Pro, Family-room-TV -> Family room TV
const prettyHost = h => h ? h.replace(/^(MacBook)(Pro|Air)/i, '$1 $2').replace(/^(iPhone|iPad|iMac)(?=[A-Z0-9])/, '$1 ').replace(/[-_]+/g, ' ').trim() : h;
// what a device says about itself over mDNS (name, model, services) beats any guess
const SVC = { airplay: 'AirPlay', raop: 'AirPlay audio', cast: 'Google Cast', homekit: 'HomeKit', spotify: 'Spotify Connect', printer: 'printing', firetv: 'Fire TV', androidtv: 'Android TV remote' };
function mdKind(md) {
  if (!md) return null;
  const m = md.m || '', s = new Set(md.s || []), mf = (md.mf || '').trim();
  if (/^AppleTV/i.test(m)) return { ic: 'tv', brand: 'apple', kind: 'Apple TV' };
  if (/^AudioAccessory/i.test(m)) return { ic: 'iot', brand: 'apple', kind: 'HomePod' };
  if (/^MacBookAir/i.test(m)) return { ic: 'laptop', brand: 'apple', kind: 'MacBook Air' };
  if (/^MacBookPro/i.test(m)) return { ic: 'laptop', brand: 'apple', kind: 'MacBook Pro' };
  if (/^(iMac|Macmini|MacPro|MacStudio)/i.test(m)) return { ic: 'pc', brand: 'apple', kind: 'Mac' };
  if (/^(MacBook|Mac\d)/i.test(m)) return { ic: 'laptop', brand: 'apple', kind: 'Mac' };
  if (/^iPhone/i.test(m)) return { ic: 'phone', brand: 'apple', kind: 'iPhone' };
  if (/^iPad/i.test(m)) return { ic: 'tablet', brand: 'apple', kind: 'iPad' };
  if (s.has('cast')) return /mini|audio|home|speaker|hub/i.test(m) && !/tv/i.test(m) ? { ic: 'iot', brand: null, kind: m || 'Google speaker' } : { ic: 'tv', brand: null, kind: m || 'Chromecast' };
  if (s.has('firetv')) return { ic: 'tv', brand: null, kind: 'Fire TV' };
  if (s.has('companion')) return { ic: null, brand: 'apple', kind: 'Apple device' };
  if (s.has('airplay') && mf) { const b = mf.toLowerCase(); return { ic: 'tv', brand: BRAND[b] ? b : null, kind: `${mf} TV` }; }
  if (s.has('airplay')) return { ic: 'tv', brand: null, kind: 'AirPlay TV' };
  if (s.has('androidtv')) return { ic: 'tv', brand: 'android', kind: 'Android TV' };
  if (s.has('printer')) return { ic: 'iot', brand: null, kind: 'Printer' };
  if (s.has('homekit')) return { ic: 'iot', brand: null, kind: 'HomeKit device' };
  return null;
}
function classify(d) {
  const h = (d.name || d.host || '').toLowerCase();
  const apps = new Set((d.apps || []).map(a => a[0]));
  const doms = (d.doms || []).map(x => x[0]).join(' ');
  let ic = 'unknown', brand = OUI[(d.mac || '').slice(0, 8)] || null, kind = 'Unknown device', guess = false, byDom = false;
  if (/iphone/.test(h)) { ic = 'phone'; brand = 'apple'; kind = 'iPhone'; }
  else if (/ipad/.test(h)) { ic = 'tablet'; brand = 'apple'; kind = 'iPad'; }
  else if (/mac|imac/.test(h)) { ic = 'laptop'; brand = 'apple'; kind = 'Mac'; }
  else if (/^desktop-|^laptop-|windows/.test(h)) { ic = /^laptop-/.test(h) ? 'laptop' : 'pc'; brand = 'windows'; kind = 'Windows PC'; }
  else if (/oneplus/.test(h)) { ic = 'phone'; brand = 'oneplus'; kind = 'OnePlus phone'; }
  else if (/android|galaxy|redmi|pixel|vivo|oppo|realme|poco/.test(h)) { ic = 'phone'; brand = 'android'; kind = 'Android phone'; }
  else if (/tv|bravia|roku|firetv|chromecast/.test(h)) { ic = 'tv'; kind = 'TV'; brand = brand || null; }
  else if (/espressif|esp_|esp-/.test(h)) { ic = 'iot'; brand = 'espressif'; kind = 'Smart-home device'; }
  else if (/zhimi|xiaomi|mi-|yeelink|lumi/.test(h)) { ic = 'iot'; brand = 'xiaomi'; kind = 'Xiaomi device'; }
  else if (/^ps[345]|playstation/.test(h) || apps.has('PlayStation') || /playstation\.(net|com)/.test(doms)) { ic = 'tv'; brand = 'playstation'; kind = /ps5/.test(h + ' ' + doms) ? 'PlayStation 5' : /ps4/.test(h + ' ' + doms) ? 'PlayStation 4' : 'PlayStation'; byDom = !h; }
  else if (brand === 'tuya') { ic = 'iot'; kind = 'Tuya smart device'; }
  else if (brand === 'tcl') { ic = 'tv'; kind = 'TCL TV'; }
  else if (brand === 'tplink') { ic = 'gw'; kind = 'TP-Link router'; }
  else {
    guess = true;
    if ((apps.has('iCloud') || apps.has('Apple')) && !/gstatic|android/.test(doms)) { brand = 'apple'; ic = 'phone'; kind = 'Likely an Apple device'; }
    else if (/connectivitycheck|android\.|play\.googleapis|stayfree/.test(doms)) { brand = 'android'; ic = 'phone'; kind = 'Likely an Android phone'; }
    else if (apps.has('Microsoft') || /msftconnecttest|windowsupdate/.test(doms)) { brand = 'windows'; ic = 'laptop'; kind = 'Likely a Windows PC'; }
    else if (apps.has('Grammarly') || /signaler-pa|clients6\.google|chrome/.test(doms)) { brand = 'chrome'; ic = 'laptop'; kind = 'Likely a laptop with Chrome'; }
    else if (apps.has('Tuya')) { brand = 'tuya'; ic = 'iot'; kind = 'Likely a Tuya smart device'; }
    else if (apps.has('Xiaomi')) { brand = 'xiaomi'; ic = 'iot'; kind = 'Likely a Xiaomi device'; }
    else guess = false;
  }
  const mk = mdKind(d.md);
  if (mk) { if (mk.ic) ic = mk.ic; if (mk.brand) brand = mk.brand; kind = mk.kind; guess = false; }
  const label = d.name || (d.md && d.md.n) || prettyHost(d.host) || (byDom ? kind : null) || (guess ? kind.replace('Likely ', '').replace(/^an? /, '').replace(/^./, c => c.toUpperCase()) : null) || `Device ${d.mac.slice(-8)}`;
  return { ic, brand, kind, label, guess };
}
const devIcon = (d, s = 20) => d._c.brand && BRAND[d._c.brand] ? brandSvg(d._c.brand, s) : svgI(d._c.ic, s);

/* ---------- state ---------- */
const VIEWS = ['dash', 'ins', 'map', 'wifi', 'topo', 'radios', 'clients', 'flows', 'logs', 'settings'];
const S = { view: 'dash', range: 'd1', series: 'wan', band: '5', sel: null, md: false, fopen: false, tab: 'logs', q: '', bands: { '5': true, '2.4': true }, types: {}, status: { on: true, off: false }, caps: {} };
const root = document.documentElement;
let D = null, failCount = 0, busy = false, keyTried = false;
try { const v = JSON.parse(localStorage.getItem('nd_ui') || '{}'); if (VIEWS.includes(v.view)) S.view = v.view; if (['h1', 'd1', 'w1', 'm1'].includes(v.range)) S.range = v.range; if (v.redact) root.classList.add('redact'); } catch (e) {}
if (!root.dataset.theme) root.dataset.theme = 'light';
const saveUI = () => { try { localStorage.setItem('nd_ui', JSON.stringify({ view: S.view, range: S.range, theme: root.dataset.theme, redact: root.classList.contains('redact') })); } catch (e) {} };

function toast(msg, kind = '') { const t = $('toast'); t.textContent = msg; t.className = 'toast show ' + kind; clearTimeout(toast.t); toast.t = setTimeout(() => t.className = 'toast', 3200); }

/* ---------- in-page dialog (replaces prompt/confirm) ---------- */
const dlg = $('dlg');
let pend = null;
const fin = v => { const r = pend; pend = null; if (dlg.open) dlg.close(); if (r) r(v); };
function ask(o) {
  if (!dlg.showModal) return Promise.resolve(o.input ? prompt(o.title + '\n' + o.body, o.value || '') : (confirm(o.title + '\n' + o.body) || null));
  fin(null);
  return new Promise(res => {
    $('dlgT').textContent = o.title; $('dlgB').textContent = o.body;
    const inp = $('dlgI'), ok = $('dlgOk'); inp.hidden = !o.input; inp.value = o.value || ''; inp.placeholder = o.hint || ''; inp.setAttribute('aria-label', o.label || o.title);
    ok.textContent = o.ok || 'OK'; ok.className = 'btn ' + (o.danger ? 'dngf' : 'pri');
    pend = res; dlg.showModal();
    if (o.input) { inp.focus(); inp.select(); } else (o.danger ? $('dlgX') : ok).focus();
  });
}
$('dlgF').addEventListener('submit', e => { e.preventDefault(); fin($('dlgI').hidden ? true : $('dlgI').value); });
$('dlgX').addEventListener('click', () => fin(null));
dlg.addEventListener('cancel', e => { e.preventDefault(); fin(null); });
dlg.addEventListener('close', () => fin(null));
dlg.addEventListener('mousedown', e => { if (e.target === dlg) fin(null); });

/* ---------- API ---------- */
async function api(op, body) {
  const opt = body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {};
  const r = await fetch(`${API}?op=${op}`, { cache: 'no-store', credentials: 'same-origin', ...opt });
  if (r.status === 401) { showKey(keyTried ? 'That key was not accepted. Check it and try again.' : ''); throw new Error('key'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
function showKey(err) {
  fin(null);
  const was = $('keybox').hidden; $('keybox').hidden = false; $('app').inert = true; $('keyerr').textContent = err || '';
  if (was || err) setTimeout(() => { $('keyin').focus(); $('keyin').select(); }, 50);
}
$('keyform').addEventListener('submit', e => {
  e.preventDefault(); const k = $('keyin').value.trim();
  if (!k) { $('keyerr').textContent = 'Enter the access key.'; return $('keyin').focus(); }
  document.cookie = `nd_key=${encodeURIComponent(k)}; path=/; max-age=31536000; SameSite=Strict`;
  keyTried = true; $('keyerr').textContent = ''; $('keybox').hidden = true; $('app').inert = false; poll();
});

const setLive = (bad, txt) => { const l = $('live'); if (l.dataset.s === txt) return; l.dataset.s = txt; l.className = 'pill' + (bad ? ' bad' : ''); l.innerHTML = '<span class="d"></span>' + txt; };
async function poll() {
  if (busy) return; busy = true;
  try {
    const j = await api('state');
    if (keyTried) { keyTried = false; $('keyin').value = ''; }
    D = j; failCount = 0; prep();
    const s = getSelection(); // don't wipe text the user is selecting to copy
    if (!(s && !s.isCollapsed && $('main').contains(s.anchorNode))) render();
    setLive(false, 'Live');
  } catch (e) {
    if (e.message !== 'key' && ++failCount > 1) setLive(true, e.message === 'collector not running' ? 'Collector stopped' : 'Reconnecting');
  }
  busy = false;
}
setInterval(() => { if (!document.hidden && $('keybox').hidden) poll(); }, 2000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && $('keybox').hidden) poll(); });

const byTraffic = (a, b) => ((b._s ?? b._t) - (a._s ?? a._t)) || a._c.label.localeCompare(b._c.label) || a.mac.localeCompare(b.mac);
// the device list is ordered by traffic, but holds its order while someone is using it so rows don't jump
// the list re-sorts by speed every poll, except while you're pointing at it or just touched/scrolled it
let ord = [], usedAt = 0, overList = false;
const EMA = {};
$('clist').addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') overList = true; });
$('clist').addEventListener('pointerleave', () => { overList = false; if (D && S.view === 'clients') drawList(); });
['pointerdown', 'wheel', 'touchmove', 'keydown'].forEach(ev => $('clist').addEventListener(ev, () => usedAt = Date.now(), { passive: true }));
function prep() {
  D.devices = D.devices || []; D.offline = D.offline || []; D.radios = D.radios || []; D.hist = D.hist || {}; D.wan = D.wan || {}; D.router = D.router || {};
  D.dns = Object.assign({ today: 0, cached: 0, fwd: 0, fail: 0, apps: [] }, D.dns);
  D.devices.forEach(d => { d._c = classify(d); d.down = d.down || 0; d.up = d.up || 0; d._t = d.down + d.up; d.me = !!D.you && d.ip === D.you; d._s = EMA[d.mac] = EMA[d.mac] == null ? d._t : EMA[d.mac] * .6 + d._t * .4; d.band = String(d.band) === '5' ? '5' : '2.4'; d.offline = false; });
  D.offline.forEach(d => { d._c = classify(d); d._t = 0; d.offline = true; });
  D.byMac = {}; D.devices.concat(D.offline).forEach(d => D.byMac[d.mac] = d);
  redactNames();
  if (!S.sel || !D.byMac[S.sel]) S.sel = [...D.devices].sort(byTraffic)[0]?.mac || null;
}

/* ---------- charts ---------- */
function drawBig() {
  const svg = $('big'), W = svg.clientWidth, H = svg.clientHeight; if (!W || !D) return;
  const h = D.hist[S.range] || {}, conn = S.series === 'flows';
  const N = { h1: 60, d1: 144, w1: 168, m1: 120 }[S.range], cut = a => (a || []).slice(-N);
  const down = cut(conn ? h.c : S.series === 'wifi' ? h.w : h.d), up = S.series === 'wan' ? cut(h.u) : [], cc = conn ? [] : cut(h.c);
  const L = 2, R = 40, T = 26, B = 24;
  const max = Math.max(conn ? 10 : 50, ...down, ...up) * 1.1, pow = 10 ** Math.floor(Math.log10(max / 5));
  const step = [1, 2, 5, 10].map(m => m * pow).find(s => max / s <= 5), top = Math.ceil(max / step) * step;
  const x = i => L + (i / (N - 1)) * (W - L - R), y = v => Math.round(T + (H - T - B) * (1 - v / top)), off = N - down.length;
  const tick = v => v >= 1e4 ? (v / 1e3) + 'k' : v;
  let g = '';
  for (let v = 0; v <= top + step / 2; v += step) g += `<line x1="${L}" x2="${W - R}" y1="${y(v) + .5}" y2="${y(v) + .5}" class="gl"/><text x="${W - R + 8}" y="${y(v) + 4}" class="axt">${tick(v)}</text>`;
  g += `<text x="${W}" y="12" text-anchor="end" class="axt">${conn ? 'Open connections' : 'Mbps'}</text>`;
  if ($('showConn').checked && cc.length) {
    const cm = Math.max(...cc, 1), bw = (W - L - R) / N, o = N - cc.length;
    cc.forEach((c, i) => { const hh = (H - T - B) * (c / cm) * .85; g += `<rect x="${(L + (i + o) * bw).toFixed(1)}" y="${(H - B - hh).toFixed(1)}" width="${(bw + .4).toFixed(1)}" height="${hh.toFixed(1)}" class="cbar"/>`; });
  }
  const path = (a, o) => a.map((v, i) => `${i ? 'L' : 'M'}${x(i + o).toFixed(1)} ${(T + (H - T - B) * (1 - v / top)).toFixed(1)}`).join(' ');
  const area = (a, o, cls, line) => a.length > 1 ? `<path d="${path(a, o)} L${x(a.length - 1 + o).toFixed(1)} ${y(0)} L${x(o).toFixed(1)} ${y(0)}Z" class="${cls}"/><path d="${path(a, o)}" class="${line}"/>` : '';
  g += area(down, off, 'fa-d', 'ln-d') + area(up, N - up.length, 'fa-u', 'ln-u');
  if (down.length < 2) { const m = `First point in ${S.range === 'h1' ? 'a minute' : S.range === 'd1' ? '10 minutes' : S.range === 'w1' ? 'an hour' : '6 hours'}.`;
    g += `<text x="${(L + W - R) / 2}" y="${H / 2 - 8}" text-anchor="middle" class="empty">${W > 520 ? 'History builds up from the moment the collector starts. ' + m : `<tspan x="${(L + W - R) / 2}">History builds up as the collector runs.</tspan><tspan x="${(L + W - R) / 2}" dy="18">${m}</tspan>`}</text>`; }
  const lbl = { h1: ['60 min ago', '45', '30', '15', 'Now'], d1: ['24 h ago', '18 h', '12 h', '6 h', 'Now'], w1: ['7 days ago', '5 d', '3.5 d', '2 d', 'Now'], m1: ['30 days ago', '22 d', '15 d', '7 d', 'Now'] }[S.range];
  lbl.forEach((t, i) => g += `<text x="${L + (W - L - R) * i / 4}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}" class="axt">${t}</text>`);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = g;
  svg.setAttribute('aria-label', `${conn ? 'Open connections' : S.series === 'wifi' ? 'Wi-Fi throughput' : 'Internet throughput'} history, ${lbl[0].replace(' ago', '')}`);
  $('legendD').textContent = conn ? 'Open connections' : S.series === 'wifi' ? 'Wi-Fi to devices' : 'Download';
  $('legU').hidden = S.series !== 'wan'; $('legC').hidden = conn;
  setOn('#ctab button', b => b.dataset.s === S.series); setOn('#range button', b => b.dataset.r === S.range);
  const tt = (D.hist.tot || {})[S.range], full = { h1: 3600, d1: 86400, w1: 604800, m1: 2592000 }[S.range];
  if (tt) {
    const sp = tt.span >= full * .95 ? { h1: 'Last hour', d1: 'Last 24 h', w1: 'Last 7 days', m1: 'Last 30 days' }[S.range]
      : tt.span < 7200 ? `Last ${Math.max(1, Math.round(tt.span / 60))} min` : tt.span < 172800 ? `Last ${Math.round(tt.span / 3600)} h` : `Last ${(tt.span / 86400).toFixed(1)} days`;
    $('totLbl').textContent = sp;
    $('actTot').textContent = S.series === 'wifi' ? `${bytes(tt.w)} to devices` : `↓ ${bytes(tt.rx)} ↑ ${bytes(tt.tx)}`;
    $('totBox').title = `${sp}: ${bytes(tt.rx + tt.tx)} through the internet link (${bytes(tt.rx)} down, ${bytes(tt.tx)} up), ${bytes(tt.w)} sent to Wi-Fi devices.`;
  } else { $('totLbl').textContent = 'Today'; $('actTot').textContent = bytes((D.wan.today_rx || 0) + (D.wan.today_tx || 0)); }
}
const setOn = (sel, f) => document.querySelectorAll(sel).forEach(b => { const on = f(b); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
function spark(a, w, h, cls, fill) {
  if (!a || a.length < 2) return '';
  const m = Math.max(...a, .001), p = a.map((v, i) => `${(i / (a.length - 1) * w).toFixed(1)},${(h - 1 - (v / m) * (h - 3)).toFixed(1)}`).join(' ');
  return `<polygon points="0,${h} ${p} ${w},${h}" class="${fill}"/><polyline points="${p}" class="${cls}"/>`;
}

/* ---------- router health ---------- */
function healthRows(r) {
  const f = r.flash || {}, t = r.ramdisk || {}, used = num(r.mem_total) && num(r.mem_avail) && r.mem_total > 0 ? r.mem_total - r.mem_avail : null;
  const part = (a, b) => num(a) && num(b) && b > 0 ? Math.min(100, Math.max(0, a / b * 100)) : null;
  return [
    ['CPU', num(r.cpu) ? Math.round(r.cpu) + '%' : '—', num(r.cpu) ? r.cpu : null, r.cpu_hist],
    ['Memory', used != null ? `${kb(used)} of ${kb(r.mem_total)}` : '—', part(used, r.mem_total), r.mem_hist],
    ['Flash storage', f.total > 0 && num(f.free) ? `${kb(f.free)} free of ${kb(f.total)}` : '—', part(f.used, f.total)],
    ['RAM disk', t.total > 0 && num(t.used) ? `${kb(t.used)} of ${kb(t.total)}` : '—', part(t.used, t.total)],
    ['Connections', num(r.conntrack) && r.conntrack_max > 0 ? `${r.conntrack.toLocaleString()} of ${r.conntrack_max.toLocaleString()}` : '—', part(r.conntrack, r.conntrack_max)]
  ];
}
const syncTxt = s => !s || !s.on ? 'Off' : s.err ? `Upload failing, will retry (${esc(String(s.err).trim().split(' ').slice(1).join(' ') || 'no response')})` : s.last_ok ? `On, last upload ${ago(s.last_ok)}` : 'On, uploads once an hour';
const ndLine = r => { const n = r.nd || {}, ram = (n.collector_kb || 0) + (n.httpd_kb || 0) + (n.tmp_kb || 0); return ram || n.data_kb ? `Dashboard uses ${kb(ram)} RAM, ${kb(n.data_kb || 0)} of flash.` : ''; };
function drawHealth() {
  const r = D.router;
  $('hLoad').textContent = r.load ? 'Load ' + r.load : '';
  $('hRows').innerHTML = healthRows(r).map(([n, v, p, hist]) => { const sp = hist && hist.filter(num).length > 1 ? hist.filter(num).slice(-60) : null;
    return `<div class="hm ${hist ? '' : 'wide'}"><span>${n}<em>${esc(v)}</em></span><i role="img" aria-label="${n} ${p == null ? 'unknown' : Math.round(p) + '%'}"><b style="width:${p == null ? 0 : Math.max(1, p)}%" class="${p >= 90 ? 'r' : p >= 75 ? 'y' : ''}"></b></i>${hist ? `<svg viewBox="0 0 72 30" preserveAspectRatio="none" aria-hidden="true">${sp ? spark(sp, 72, 30, 'ln-mini', 'fa-none') : ''}</svg>` : ''}</div>`; }).join('');
  $('hNd').textContent = ndLine(r) + (D.sync && D.sync.on ? ' Cloud log: ' + syncTxt(D.sync).replace(/^On, /, '') + '.' : ''); $('hNd').hidden = !$('hNd').textContent;
}

/* ---------- ad blocker ---------- */
const adPend = { on: null, at: 0 };  // show the toggle as flipped until the router confirms
function adState() {
  const a = D.adblock || { on: false, allow: [], top: [], count: 0, today: 0 };
  if (adPend.on != null && (a.on === adPend.on || Date.now() - adPend.at > 20000)) adPend.on = null;
  return adPend.on == null ? a : { ...a, on: adPend.on, busy: adPend.on && !a.count };
}
const adDomains = a => `${(a.count || 0).toLocaleString()} domains${a.updated ? `, list updated ${ago(a.updated)}` : ''}`;
function drawAd() {
  const a = adState(); $('adOn').checked = a.on;
  $('dnsAd').textContent = a.on ? (a.today || 0).toLocaleString() : 'Off';
  let h;
  if (!a.on) h = '<p class="muted small adoff">Blocks ads, trackers and malware sites for every device on your network.</p>';
  else if (a.busy && !a.count) h = '<p class="muted small adoff">Downloading the block list. This takes a few seconds.</p>';
  else {
    const pct = D.dns.today ? a.today / D.dns.today * 100 : 0, top = (a.top || []).slice(0, 5);
    h = `<div class="adnum"><b>${(a.today || 0).toLocaleString()}</b><span>blocked today${a.today && D.dns.today ? `, ${pct < 10 ? pct.toFixed(1) : Math.round(pct)}% of lookups` : ''}</span></div>`
      + (top.length ? `<ul class="adtop" aria-label="Most blocked today">${top.map(([d, n]) => `<li><span class="brk" title="${esc(d)}">${esc(d)}</span><em>${n.toLocaleString()}</em><button class="linkbtn" data-allow="${esc(d)}" aria-label="Allow ${esc(d)}">Allow</button></li>`).join('')}</ul>` : '<p class="dim small adoff">Nothing blocked yet today.</p>')
      + `<p class="dim small admeta">${adDomains(a)}${a.busy ? ', updating' : ''}.</p>`;
  }
  if (a.msg) h += `<p class="red small admeta">${esc(a.msg)}</p>`;
  const b = $('adBody'); if (b.dataset.h !== h) { b.innerHTML = h; b.dataset.h = h; }
}
function drawAdSettings() {
  const a = adState(); $('adOn2').checked = a.on;
  const status = !a.on ? 'Off' : a.busy && !a.count ? 'Downloading the block list' : `On, blocking ${adDomains(a)}`;
  const h = `<dt>Status</dt><dd>${esc(status)}</dd>
    <dt>Block list</dt><dd><a href="https://github.com/StevenBlack/hosts" target="_blank" rel="noopener">StevenBlack Unified</a>, ads and malware. Refreshed daily around 4 AM.</dd>
    <dt>Blocked today</dt><dd>${(a.today || 0).toLocaleString()}</dd>
    <dt>Router memory</dt><dd>About 17 MB while on</dd>
    <dt>Not covered</dt><dd>Devices using Private DNS (Android), iCloud Private Relay, or secure DNS in the browser look up names themselves, so their ads aren't blocked.</dd>
    <dt>List</dt><dd><button class="btn" id="adUpdate"${a.busy ? ' disabled' : ''}>${a.busy ? 'Updating' : 'Update now'}</button>${a.msg ? ` <span class="red small">${esc(a.msg)}</span>` : ''}</dd>`;
  if ($('adProps').dataset.h !== h) { $('adProps').innerHTML = h; $('adProps').dataset.h = h; }
  const l = (a.allow || []).map(d => `<li><span>${esc(d)}</span><button class="btn" data-unallow="${esc(d)}" aria-label="Block ${esc(d)} again">Block again</button></li>`).join('') || '<li class="dim small">None yet.</li>';
  if ($('allowList').dataset.h !== l) { $('allowList').innerHTML = l; $('allowList').dataset.h = l; }
}
async function toggleAd(on) {
  adPend.on = on; adPend.at = Date.now(); drawAd(); drawAdSettings();
  try { await api('adblock', { on }); toast(on ? 'Ad blocker turned on' : 'Ad blocker turned off'); }
  catch (e) { adPend.on = null; if (e.message !== 'key') toast(`Couldn't change the ad blocker: ${e.message === 'Failed to fetch' ? 'the router is not answering' : e.message}`, 'bad'); }
  drawAd(); drawAdSettings();
}
const DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
async function allowDomain(d, allow) {
  const a = D.adblock || {};
  try {
    await api('adblock_allow', { domain: d, allow });
    a.allow = (a.allow || []).filter(x => x !== d).concat(allow ? [d] : []);
    if (allow) a.top = (a.top || []).filter(x => x[0] !== d);
    toast(allow ? `${d} is allowed` : `${d} is blocked again`);
  } catch (e) { if (e.message !== 'key') toast(`That didn't work: ${e.message}`, 'bad'); }
  drawAd(); drawAdSettings();
}

/* ---------- dashboard ---------- */
function drawDash() {
  const r = D.router, w = D.wan, devs = D.devices, dq = D.dns;
  $('gwName').textContent = r.model || 'Router'; $('gwIp').textContent = r.lan_ip || '—'; $('gwFw').textContent = r.fw || ''; $('gwSoc').textContent = r.soc || '';
  $('cntR').textContent = D.radios.length; $('cntC').textContent = devs.length; $('cntF').textContent = r.conntrack >= 1000 ? (r.conntrack / 1000).toFixed(1) + 'k' : r.conntrack ?? '–';
  const crashes = (D.events || []).filter(e => e[1] === 'router' && e[2] === 'crash' && Date.now() / 1000 - e[0] < 86400);
  $('sysUp').innerHTML = esc(dur(r.uptime || 0)) + (crashes.length ? ` <span class="tag red" title="Last crash ${esc(ago(crashes.at(-1)[0]))}. Details in Logs.">${crashes.length} ${crashes.length === 1 ? 'crash' : 'crashes'} in 24 h</span>` : '')
    + (r.ssh && r.ssh.ok === false ? ` <span class="tag red" title="${esc(sshTxt(r.ssh))}">SSH down</span>` : '');
  $('wanIp').textContent = w.ip || '—';
  $('usage').textContent = bytes((w.today_rx || 0) + (w.today_tx || 0));
  $('thru').innerHTML = `<span>↓ ${mbps(w.down || 0)}</span><span>↑ ${mbps(w.up || 0)} Mbps</span>`;
  $('mini').innerHTML = spark(w.spark, 260, 34, 'ln-mini', 'fa-none');
  const L = w.lat || {}, lt = v => v == null ? '—' : Math.round(v) + ' ms';
  $('l1').textContent = lt(L.cf); $('l2').textContent = lt(L.g); $('l3').textContent = lt(L.isp);
  const r5 = D.radios.find(x => x.band === 5), r2 = D.radios.find(x => x.band !== 5);
  const wrow = (lbl, rr, opts) => `<span class="lbl">${lbl}</span>` + [20, 40, 80, 160].map(v => `<span class="${rr && rr.width === v ? 'sel' : ''}"${opts.includes(v) ? '' : ' aria-hidden="true"'}>${opts.includes(v) ? v : ''}</span>`).join('');
  $('widths').innerHTML = wrow('5 GHz', r5, [20, 40, 80, 160]) + wrow('2.4 GHz', r2, [20, 40]);
  $('dnsQ').textContent = dq.today.toLocaleString();
  $('dnsC').textContent = dq.cached + dq.fwd ? Math.round(dq.cached / (dq.cached + dq.fwd) * 100) + '%' : '—';
  $('dnsNote').hidden = !!dq.logging;
  // top tiles
  $('tRadios').innerHTML = D.radios.map(x => { const n = devs.filter(d => d.band === bandOf(x)).length;
    return `<button class="tile w" data-go="radios" title="${esc(x.ssid)}"><span class="sq ${x.band === 5 ? 'on' : ''}">${svgI('radio')}</span><small>${bandOf(x)} GHz<br><i>${plural(n, 'device')}</i></small></button>`; }).join('');
  $('tClients').innerHTML = [...devs].sort(byTraffic).slice(0, 5).map(d => `<button class="tile${d.me ? ' me' : ''}" data-dev="${esc(d.mac)}" title="${esc(d._c.label)}${d.me ? ' (this device)' : ''}: ↓ ${mbps(d.down)} Mbps"><span class="sq">${devIcon(d)}${d.me ? '<i class="you">You</i>' : ''}</span><small>${esc(d._c.label)}</small></button>`).join('') || '<p class="dim small" style="margin:0">No devices online.</p>';
  const apps = dq.apps.slice(0, 10);
  $('tApps').innerHTML = apps.length ? apps.map(([n, c]) => `<button class="tile" data-app="${esc(n)}" title="${esc(n)}: ${c} lookups recently">${appTile(n, 20, 'sq')}<small>${esc(n)}</small></button>`).join('')
    : `<p class="dim small" style="margin:0">${dq.logging ? 'No app traffic seen yet.' : 'Turns on with DNS logging.'}</p>`;
  // retries + health
  const rv = (D.retry || {})[S.band] || [0, 0, 0, 0, 0, 0, 0];
  const cols = ['#F28B8B', '#F6B97A', '#E8D36B', '#B9DD8E', '#8ED6A5', '#6FD293', '#55CC81'], rl = ['35% or more', '25%', '20%', '15%', '10%', '5%', '0%'];
  $('retry').innerHTML = rv.map((v, i) => `<div ${v ? `style="background:${cols[i]}"` : ''} title="${plural(v, 'device')} at ${rl[i]} retries">${v || ''}</div>`).join('');
  setOn('#bandsel button', b => b.dataset.b === S.band);
  const pct = (a, b) => b ? Math.round(a / b * 100) : 100, col = v => v >= 90 ? 'green' : v >= 70 ? 'yellow' : 'red';
  const good = devs.filter(d => d.sig > -70).length, fast = devs.filter(d => (d.link_tx || 0) >= 100).length, ipok = devs.filter(d => d.ip).length;
  const dnsok = dq.fwd + dq.cached ? pct(dq.fwd + dq.cached - dq.fail, dq.fwd + dq.cached) : 100;
  const all = Math.round((pct(good, devs.length) + pct(fast, devs.length) + pct(ipok, devs.length) + dnsok) / 4);
  $('connAll').textContent = all + '%'; $('connAll').className = col(all);
  $('conn4').innerHTML = [['Good signal', pct(good, devs.length)], ['Fast link', pct(fast, devs.length)], ['Has IP', pct(ipok, devs.length)], ['DNS answered', dnsok]]
    .map(([n, v]) => `<span title="${n}: ${v}%"><small>${n}</small><i><b style="width:${v}%" class="${col(v)[0]}"></b></i><em class="${col(v)}">${v}%</em></span>`).join('');
  // signal spread
  // device logos on the signal line; devices that would overlap stack above/below it
  const tr = $('dtrack'), TW = tr.clientWidth || 600, R = 14, GAP = 30, lanes = [0, -1, 1, -2, 2, -3, 3], end = {};
  const pts = devs.filter(d => d.sig).map(d => ({ d, f: Math.min(1, Math.max(0, (d.sig + 90) / 60)) })).sort((a, b) => a.f - b.f || a.d.mac.localeCompare(b.d.mac));
  pts.forEach(p => { const x = p.f * TW; p.lane = lanes.find(l => end[l] == null || x - end[l] >= GAP) ?? 0; end[p.lane] = x; });
  const up = Math.max(0, ...pts.map(p => -p.lane)), dn = Math.max(0, ...pts.map(p => p.lane)), cy = R + 4 + up * GAP;
  tr.style.height = (cy + R + 4 + dn * GAP) + 'px'; tr.querySelector('.line').style.top = (cy - 2) + 'px';
  const ph = pts.map(({ d, f, lane }) => { const tip = `${d._c.label}${d.me ? ' (you)' : ''}, ${d.sig} dBm, ${d.band} GHz`;
    return `<button class="pt${d.band === '2.4' ? ' b24' : ''}${d.sig <= -70 ? ' weak' : ''}${d.me ? ' me' : ''}" style="left:${(f * 100).toFixed(2)}%;top:${cy + lane * GAP - R}px" data-dev="${esc(d.mac)}" data-tip="${esc(tip)}" aria-label="${esc(tip)}">${devIcon(d, 14)}</button>`; }).join('');
  if (tr.dataset.h !== ph) { tr.querySelectorAll('.pt').forEach(n => n.remove()); tr.insertAdjacentHTML('beforeend', ph); tr.dataset.h = ph; }
  const weak = devs.filter(d => d.sig <= -70).length;
  $('densMsg').textContent = weak ? `${weak} device${weak > 1 ? 's are' : ' is'} far from the router (−70 dBm or weaker).` : 'Every device has a good signal.';
  $('densOk').className = 'ok ' + (weak ? 'warnc' : '');
  drawHealth(); drawAd(); drawBig();
}

/* ---------- clients ---------- */
function visible() {
  const q = S.q.toLowerCase();
  return [...D.devices, ...D.offline].filter(d => (d.offline ? S.status.off : S.status.on && S.bands[d.band]) && S.types[d._c.kind] !== false &&
    (!q || [d._c.label, d.ip, d.mac, d._c.kind, d.host, ...(d.apps || []).map(x => x[0]), ...(d.doms || []).map(x => x[0])].join(' ').toLowerCase().includes(q)))
    .sort((a, b) => (a.offline - b.offline) || (pos(a) - pos(b)) || byTraffic(a, b));
}
const pos = d => { const i = ord.indexOf(d.mac); return i < 0 ? 1e9 : i; };
function drawFilters() {
  const devs = D.devices;
  $('fOn').textContent = devs.length; $('fOff').textContent = D.offline.length;
  $('f5').textContent = devs.filter(d => d.band === '5').length; $('f24').textContent = devs.filter(d => d.band === '2.4').length;
  const kinds = {}; [...devs, ...(S.status.off ? D.offline : [])].forEach(d => kinds[d._c.kind] = (kinds[d._c.kind] || 0) + 1);
  const html = Object.entries(kinds).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => `<label><input type="checkbox" data-type="${esc(k)}" ${S.types[k] !== false ? 'checked' : ''}>${esc(k)} <span>${n}</span></label>`).join('');
  if (drawFilters.h !== html) $('fType').innerHTML = drawFilters.h = html;
  document.querySelectorAll('#fpane input[data-status]').forEach(i => i.checked = S.status[i.dataset.status]);
  document.querySelectorAll('#fpane input[data-band]').forEach(i => i.checked = S.bands[i.dataset.band]);
  const n = (!S.status.on) + S.status.off + (!S.bands['5']) + (!S.bands['2.4']) + Object.values(S.types).filter(v => v === false).length;
  $('fToggle').textContent = n ? `Filters (${n})` : 'Filters'; $('fToggle').setAttribute('aria-expanded', S.fopen); $('fReset').hidden = !n;
  $('v-clients').classList.toggle('fopen', S.fopen); $('v-clients').classList.toggle('showd', S.md);
}
function drawList() {
  const held = overList || Date.now() - usedAt < 4000 || $('clist').contains(document.activeElement);
  if (!held || !ord.length) ord = [...D.devices].sort(byTraffic).map(d => d.mac);
  const v = visible();
  $('clist').innerHTML = v.map(d => `<li data-dev="${esc(d.mac)}" tabindex="0" class="${d.mac === S.sel ? 'sel' : ''} ${d.offline ? 'offl' : ''} ${d.me ? 'me' : ''}" role="option" aria-selected="${d.mac === S.sel}">
    <span class="st ${d.offline ? 'off' : d.blocked ? 'blk' : ''}"></span><span class="ic">${devIcon(d, 16)}</span><b>${esc(d._c.label)}</b>${d.me ? '<span class="you">You</span>' : ''}<em>${d.blocked ? 'Blocked' : d.offline ? ago(d.last) : mbps(d._s ?? d._t) + ' Mbps'}</em><svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></li>`).join('')
    || `<li class="empty-li">${S.q ? `Nothing matches “${esc(S.q)}”.` : 'No devices match these filters.'}</li>`;
  $('clistCount').textContent = `${v.length} shown`;
}
/* ---------- using now (open connections + lookups in the last 10 min) ---------- */
const HEAVY = [['Speedtest', 'Running a speed test on'], ['Netflix', 'Streaming'], ['YouTube', 'Watching'], ['Prime Video', 'Streaming'], ['JioHotstar', 'Streaming'],
  ['Disney+', 'Streaming'], ['SonyLIV', 'Streaming'], ['ZEE5', 'Streaming'], ['Apple TV', 'Streaming'], ['Twitch', 'Watching'], ['Crunchyroll', 'Streaming'], ['Vimeo', 'Watching'],
  ['Steam', 'Downloading from'], ['Epic Games', 'Downloading from'], ['Xbox', 'Downloading from'], ['PlayStation', 'Gaming on'], ['Battle.net', 'Downloading from'],
  ['EA', 'Downloading from'], ['Ubisoft', 'Downloading from'], ['GeForce NOW', 'Cloud gaming on'], ['App Store', 'Downloading from'],
  ['Riot Games', 'Playing'], ['BGMI', 'Playing'], ['Call of Duty', 'Playing'], ['Roblox', 'Playing'], ['Minecraft', 'Playing'], ['Free Fire', 'Playing'], ['Supercell', 'Playing'],
  ['Spotify', 'Listening on'], ['Apple Music', 'Listening on'], ['JioSaavn', 'Listening on'], ['SoundCloud', 'Listening on'],
  ['Zoom', 'On a call in'], ['Google Meet', 'On a call in'], ['Teams', 'On a call in'], ['Discord', 'On'], ['Instagram', 'Scrolling'], ['TikTok', 'Scrolling'],
  ['iCloud', 'Syncing with'], ['OneDrive', 'Syncing with'], ['Google Drive', 'Syncing with'], ['Dropbox', 'Syncing with']];
const PLUMBING = /(^|\.)(akadns|akamaiedge|akamai|akamaized|edgekey|edgesuite|cloudfront|amazonaws|cloudflare|fastly|azureedge|trafficmanager|googleusercontent|1e100|gvt1|gvt2)\.(net|com)$/;
function usingNow(d) {
  if (d.offline) return '';
  const u = d.using || {}, all = u.apps || [], apps = all.filter(a => a[1] > 0).slice(0, 9), looked = all.filter(a => !(a[1] > 0)).slice(0, 6), sites = (u.sites || []).filter(s => !PLUMBING.test(s[0])).slice(0, 4);
  const conn = n => n ? plural(n, 'connection') : '';
  let likely = '';
  const castName = k => k === 'AirPlay' ? 'AirPlay' : 'a cast stream', other = m => esc((D.byMac[m] || {})._c?.label || 'another device');
  if (u.cast) likely = `<span class="atile md soft">${svgI('tv', 16)}</span><span>Receiving ${castName(u.cast.kind)} from ${other(u.cast.from)}, probably. ${mbps(d.down)} Mbps is coming from that device over Wi-Fi.</span>`;
  else if (u.castto) likely = `<span class="atile md soft">${svgI('tv', 16)}</span><span>Sending ${castName(u.castto.kind)} to ${other(u.castto.to)}, probably. ${mbps(d.up)} Mbps is going to it over Wi-Fi.</span>`;
  else if (d.down >= 1e6) {
    const h = HEAVY.find(([n]) => apps.some(a => a[0] === n && (a[1] > 0 || (!a[3] && Date.now() / 1000 - a[2] < 300))));
    if (h) likely = `${appTile(h[0], 14, 'md')}<span>${h[1]} ${esc(h[0])}, probably. The device is pulling ${mbps(d.down)} Mbps.</span>`;
    else if (u.p2p) likely = `<span class="atile md soft">${svgI('p2p', 16)}</span><span>Probably peer-to-peer traffic (like torrents) at ${mbps(d.down)} Mbps.</span>`;
  }
  const chip = (ic, name, sub, on, tip) => `<div class="uchip${on ? ' on' : ''}" title="${esc(tip || name)}">${ic}<div><b>${esc(name)}</b><span>${on ? '<i class="ud" aria-hidden="true"></i>' : ''}${esc(sub)}</span></div></div>`;
  const chips = [
    ...apps.map(([n, c]) => chip(appTile(n, 14, 'md'), n, `${c} open now`, true, `${n}: ${conn(c)} open right now`)),
    ...sites.map(([s, c]) => chip(`<span class="atile md soft">${svgI('globe', 16)}</span>`, s, `${c} open now`, true, `${s}: ${conn(c)} open right now`)),
    u.p2p ? chip(`<span class="atile md soft">${svgI('p2p', 16)}</span>`, 'Peer-to-peer', `${plural(u.p2p[1], 'peer')}, port ${u.p2p[0]}`, true, 'Many connections to plain IP addresses from one port. Usually torrents or game peer traffic.') : '',
    u.ips && !u.p2p ? chip(`<span class="atile md soft">${svgI('link', 16)}</span>`, 'Other connections', `${u.ips} unnamed`, false, 'Connections to IP addresses the router has no DNS name for yet.') : ''
  ].filter(Boolean).join('');
  return `<div class="card unow">
      <div class="hhead"><b>Using now</b><span class="grow"></span><span class="dim small">↓ ${mbps(d.down)} Mbps  ↑ ${mbps(d.up)} Mbps</span></div>
      ${likely ? `<div class="ulikely">${likely}</div>` : ''}
      ${chips ? `<div class="ugrid">${chips}</div>` : `<p class="dim small upad">Nothing active right now.</p>`}
      ${looked.length ? `<p class="dim small upad ulook">Looked up, no connection: ${looked.map(([n, , ts, bg]) => `<span class="inl" title="${esc(n)}: ${bg ? 'background check-in' : 'looked up'} ${ago(ts)}">${appLogo(n, 13)}${esc(n)}${bg ? ' (background)' : ''}</span>`).join(', ')}</p>` : ''}
      <p class="dim small upad unote">Apps with open connections right now. Lookups alone (like a browser preloading a page) don't count. The router can't measure speed per app.</p>
    </div>`;
}
function mdLine(md) {
  if (!md) return '';
  const ss = md.s || [], svc = ss.filter(k => !(k === 'raop' && ss.includes('airplay'))).map(k => SVC[k]).filter(Boolean), model = [md.mf, md.m].filter(Boolean).join(' ');
  const parts = [svc.length ? `Offers ${svc.length > 1 ? svc.slice(0, -1).join(', ') + ' and ' + svc.at(-1) : svc[0]}.` : '', model ? `Model ${model}.` : ''].filter(Boolean);
  return parts.length ? `<p class="dim small mdl" title="What the device announces about itself on the network (mDNS)">${esc(parts.join(' '))}</p>` : '';
}
function drawDetail() {
  const d = D.byMac[S.sel], box = $('detail');
  if (!d) { box.innerHTML = '<div class="card pad dim">Pick a device from the list.</div>'; return; }
  const r = D.radios.find(x => bandOf(x) === d.band) || {};
  const act = d.act || [], sig = d.sigh || [];
  const W = 1000, H = 110;
  const line = (a, f, cls) => a.length > 1 ? `<path d="${a.map((v, i) => `${i ? 'L' : 'M'}${(W - (a.length - 1 - i) * (W / 95)).toFixed(1)} ${(H - 6 - f(v) * (H - 16)).toFixed(1)}`).join(' ')}" class="${cls}"/>` : '';
  const am = Math.max(1, ...act);
  const health = act.length > 1 ? `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Signal and activity, last 24 hours">${line(act, v => v / am, 'ln-d') + line(sig, v => v ? Math.min(1, Math.max(0, (v + 90) / 60)) : 0, 'ln-g')}</svg>`
    : '<p>The 24-hour chart fills in every 15 minutes.</p>';
  const evs = (D.events || []).filter(e => e[1] === d.mac).slice(-30).reverse();
  const warnI = '<svg class="warn" viewBox="0 0 24 24" aria-label="Warning"><path d="M12 3 2 21h20L12 3zM12 10v4M12 17.5h.01"/></svg>';
  const tbl = S.tab === 'logs'
    ? `<table><thead><tr><th>Description</th><th class="r">When</th></tr></thead><tbody>${evs.map(e => `<tr><td>${e[2] === 'warn' ? warnI : ''}${esc(e[3])}</td><td class="r dim nowrap">${ago(e[0])}</td></tr>`).join('') || '<tr><td colspan="2" class="dim">Nothing logged for this device since the collector started.</td></tr>'}</tbody></table>`
    : S.tab === 'flows'
    ? `<table><thead><tr><th>Destination</th><th>App</th><th>Protocol</th><th class="r">Port</th><th class="r">Data</th></tr></thead><tbody>${(d.flows || []).map(f => `<tr><td class="brk">${esc(f[0])}</td><td>${f[4] ? `<span class="inl">${appTile(f[4], 10, 'mini')}${esc(f[4])}</span>` : '<span class="dim">—</span>'}</td><td>${esc(f[1]).toUpperCase()}</td><td class="r">${esc(f[2])}</td><td class="r nowrap">${bytes(f[3])}</td></tr>`).join('') || '<tr><td colspan="4" class="dim">No open internet connections right now.</td></tr>'}</tbody></table>`
    : `<table><thead><tr><th>Domain</th><th class="r">Lookups (recent)</th></tr></thead><tbody>${(d.doms || []).map(x => `<tr><td class="brk">${esc(x[0])}</td><td class="r">${esc(x[1])}</td></tr>`).join('') || `<tr><td colspan="2" class="dim">${D.dns.logging ? 'No lookups recently.' : 'Turns on with DNS logging.'}</td></tr>`}</tbody></table>`;
  const cap = S.caps[d.mac], left = cap ? Math.ceil((cap - Date.now()) / 1000) : 0;
  const hop = (ic, t, ...sub) => `<div class="hop"><div class="hi">${ic}</div><div class="hx"><b>${t}</b>${sub.filter(Boolean).map(x => `<span>${x}</span>`).join('')}</div></div>`;
  const sx = box.querySelector('.tblwrap')?.scrollLeft || 0;
  box.innerHTML = `
    <button class="linkbtn dback" data-back><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>Devices</button>
    <div class="card dhead">
      <div class="dtitle"><span class="bigico">${devIcon(d, 28)}</span><div><h2>${esc(d._c.label)}</h2><p>${esc(d._c.kind)}${d._c.guess ? ' (guessed from its traffic)' : ''}${d.me ? ' <span class="tag blu">This device</span>' : ''}${d.blocked ? ' <span class="tag red">Blocked</span>' : ''}${d.offline ? ' <span class="tag">Offline</span>' : ''}</p>${mdLine(d.md)}</div></div>
      <div class="dstats">
        <span>Download<b>${d.offline ? '—' : mbps(d.down) + ' Mbps'}</b></span><span>Upload<b>${d.offline ? '—' : mbps(d.up) + ' Mbps'}</b></span>
        <span>Signal<b class="${d.sig <= -70 ? 'yellow' : ''}">${d.sig ? d.sig + ' dBm' : '—'}</b></span><span>Link<b>${d.link_tx ? Math.round(d.link_tx) + ' Mbps' : '—'}</b></span>
      </div>
    </div>
    <div class="card path" role="group" aria-label="Path to the internet">
      ${hop(devIcon(d), esc(d._c.label), esc(d.ip || '—'), `<span class="mono">${esc(d.mac)}</span>${isRandom(d.mac) ? ' (private)' : ''}`)}
      <div class="wire dash"><span>${d.link_tx ? Math.round(d.link_tx) + ' Mbps' : ''}</span></div>
      ${d.offline ? hop(svgI('radio'), 'Wi-Fi', 'Not connected') : hop(svgI('radio'), `${d.band} GHz radio`, `Ch. ${esc(d.channel || r.channel || '—')}, ${esc(r.width || '—')} MHz`)}
      <div class="wire"></div>
      ${hop(svgI('gw'), esc(D.router.model || 'Router'), esc(D.router.lan_ip || ''))}
      <div class="wire"><span>${D.wan.lat && D.wan.lat.isp ? Math.round(D.wan.lat.isp) + ' ms' : ''}</span></div>
      ${hop(brandSvg('airtel', 20), 'Airtel Fiber', esc(D.wan.ip || ''))}
    </div>
    ${usingNow(d)}
    <div class="card">
      <div class="hhead"><b>Last 24 hours</b><span class="chipx"><i class="sw-g"></i>Signal</span><span class="chipx"><i class="sw-d"></i>Activity</span><span class="grow"></span><span class="dim small">${d.offline ? 'Last seen ' + ago(d.last) : 'Connected ' + (d.conn ? dur(d.conn) : d.first ? 'since ' + ago(d.first) : '')}</span></div>
      <div class="health">${health}</div>
      <div class="appsrow">${(d.apps || []).slice(0, 8).map(([n, c]) => `<span title="${esc(n)}: ${esc(c)} lookups">${appTile(n, 10, 'mini')}${esc(n)} <em>${esc(c)}</em></span>`).join('') || `<span class="dim">${D.dns.logging ? 'No app traffic recently.' : 'App breakdown turns on with DNS logging.'}</span>`}</div>
    </div>
    <div class="card">
      <div class="tabsx" role="tablist">${[['logs', 'Connectivity logs'], ['flows', 'Connections'], ['doms', 'Talks to']].map(([k, l]) => `<button role="tab" data-tab="${k}" class="${S.tab === k ? 'on' : ''}" aria-selected="${S.tab === k}">${l}</button>`).join('')}</div>
      <div class="tblwrap" role="tabpanel">${tbl}</div>
      <div class="btns">
        ${d.offline ? '' : `<button class="btn pri" data-act="capture" ${left > 0 ? 'aria-disabled="true"' : ''}>${left > 0 ? `Capturing… ${left} s` : 'Capture 30 seconds'}</button>`}
        ${cap && left <= 0 ? `<a class="btn" data-dl href="${API}?op=pcap&mac=${encodeURIComponent(d.mac)}" download="${d.mac.replace(/:/g, '')}.pcap">Download capture</a>` : ''}
        <button class="btn" data-act="rename">Rename</button>
        <span class="grow"></span>
        <button class="btn ${d.blocked ? '' : 'dng'}" data-act="${d.blocked ? 'unblock' : 'block'}">${d.blocked ? 'Unblock' : 'Block internet'}</button>
      </div>
    </div>`;
  if (sx) box.querySelector('.tblwrap').scrollLeft = sx;
}

/* ---------- topology: fixed-size nodes on a tree, laid out to fit the width ---------- */
function drawTopo() {
  const box = $('topoBox'), cw = Math.floor(box.clientWidth - 34); if (cw < 120 || !D) return;
  const NH = 44, G = 22, RG = 12, BUS = 26, R = 7, RW = 196;
  let NW = 168, links = '', out = '';
  const now = performance.now() / 1000; // negative delays keep the moving dots in phase across redraws
  const byName = (a, b) => a._c.label.localeCompare(b._c.label) || a.mac.localeCompare(b.mac);
  const groups = [['5', 'f5'], ['2.4', 'f24']].map(([b, cls]) => ({ label: b + ' GHz radio', cls, r: D.radios.find(x => bandOf(x) === b), list: D.devices.filter(d => d.band === b).sort(byName) })).filter(g => g.r || g.list.length);
  const gsvg = inner => `<svg width="20" height="20" viewBox="0 0 24 24" class="li">${inner}</svg>`;
  const glyphFor = d => { const br = d._c.brand && BRAND[d._c.brand];
    return br ? (br.img ? `<image href="${br.img}" width="20" height="20"/>` : `<svg width="20" height="20" viewBox="0 0 24 24"><path d="${br.p}" style="fill:${br.c}"/></svg>`) : gsvg(ICON[d._c.ic] || ICON.unknown); };
  // node: x,y = top-left corner
  const node = (x, y, w, label, sub, glyph, mac) => `<g class="node" ${mac ? `data-dev="${esc(mac)}" tabindex="0" role="button" aria-label="${esc(label + ', ' + sub)}"` : ''} transform="translate(${x} ${y})"><title>${esc(label)}</title>
    <rect x=".5" y=".5" width="${w - 1}" height="${NH - 1}" rx="9"/><g transform="translate(11 12)">${glyph}</g>
    <svg x="40" width="${w - 48}" height="${NH}"><text y="19" class="nt">${esc(label)}</text><text y="33" class="ns">${esc(sub)}</text></svg></g>`;
  // rounded polyline through points
  const rp = pts => { let d = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length - 1; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], [x2, y2] = pts[i + 1], a = Math.hypot(x1 - x0, y1 - y0), b = Math.hypot(x2 - x1, y2 - y1), q = Math.min(R, a / 2, b / 2);
      if (q > 0) d += ` L${x1 - (x1 - x0) / a * q} ${y1 - (y1 - y0) / a * q} Q${x1} ${y1} ${x1 + (x2 - x1) / b * q} ${y1 + (y2 - y1) / b * q}`; }
    const l = pts[pts.length - 1]; return d + ` L${l[0]} ${l[1]}`; };
  const link = (p, bps, cls) => { const sp = bps > 50e6 ? .45 : bps > 5e6 ? .9 : bps > 2e5 ? 1.8 : bps > 2e4 ? 3.5 : 0;
    links += `<path class="link" d="${p}"/>${sp ? `<path class="flow ${cls}" d="${p}" style="animation-duration:${sp}s;animation-delay:-${(now % sp).toFixed(3)}s"/>` : ''}`; };
  // a radio's devices: bus under the radio, one trunk per column, a short stub into each node
  const block = (g, bx, top, cols, dropX) => {
    const unit = NW + G, n = g.list.length, busY = top + BUS / 2, tx = c => bx + G / 2 + c * unit, used = Math.min(cols, n);
    if (!n) return top + RG;
    link(rp([[dropX, top], [dropX, busY], ...(dropX === tx(0) ? [] : [[tx(0), busY]])]), g.bps, g.cls);
    if (used > 1 || dropX > tx(0)) links += `<path class="link" d="M${tx(0)} ${busY} H${Math.max(dropX, tx(used - 1))}"/>`;
    g.list.forEach((d, i) => { const row = Math.floor(i / cols), c = i % cols, y = top + BUS + row * (NH + RG), yc = y + NH / 2;
      link(rp([[tx(c), row ? yc - NH - RG - R : busY], [tx(c), yc], [tx(c) + G / 2, yc]]), d._t, d.down > 50e6 ? 'fhot' : g.cls);
      out += node(tx(c) + G / 2, y, NW, d._c.label + (d.me ? ' (you)' : ''), `${d.sig ? d.sig + ' dBm, ' : ''}↓ ${mbps(d.down)} Mbps`, glyphFor(d), d.mac); });
    return top + BUS + Math.ceil(n / cols) * (NH + RG);
  };
  groups.forEach(g => g.bps = g.list.reduce((s, d) => s + d._t, 0));
  const isp = brandSvg('airtel', 20).replace('<img', '<image').replace(/class="bimg"|alt=""/g, '').replace('src=', 'href=');
  const rsub = g => g.r ? `Ch. ${g.r.channel}, ${g.r.width} MHz, ${g.list.length} online` : `${g.list.length} online`;
  const GAP = 26, unit = NW + G, maxCols = Math.floor((cw - G / 2 - GAP * (groups.length - 1)) / unit);
  let hgt;
  if (groups.length && maxCols >= groups.length && cw >= 600) {
    // wide: radios side by side, spare columns go to the group with the most rows
    groups.forEach(g => g.cols = 1);
    for (let left = maxCols - groups.length; left > 0; left--) {
      const g = groups.filter(g => g.cols < g.list.length).sort((a, b) => Math.ceil(b.list.length / b.cols) - Math.ceil(a.list.length / a.cols))[0];
      if (!g) break; g.cols++;
    }
    const total = groups.reduce((s, g) => s + g.cols * unit, 0) + GAP * (groups.length - 1), TW = 196, cx = Math.round(cw / 2);
    let bx = Math.max(0, Math.round((cw - total - G / 2) / 2));
    out += node(cx - TW / 2, 1, TW, 'Airtel Fiber', D.wan.ip || '', isp) + node(cx - TW / 2, NH + 29, TW, D.router.model || 'Router', `${D.router.lan_ip || ''}, ${D.devices.length} online`, gsvg(ICON.gw));
    link(`M${cx} ${NH + 1} V${NH + 29}`, (D.wan.down || 0) + (D.wan.up || 0), 'f5');
    const gy = 2 * NH + 29, ry = gy + 52; hgt = ry + NH;
    groups.forEach(g => { const rcx = Math.round(bx + G + (g.cols * unit - G) / 2), my = (gy + ry) / 2;
      link(`M${cx} ${gy} C${cx} ${my + 8}, ${rcx} ${my - 8}, ${rcx} ${ry}`, g.bps, g.cls);
      out += node(rcx - RW / 2, ry, RW, g.label, rsub(g), gsvg(ICON.radio));
      hgt = Math.max(hgt, block(g, bx, ry + NH, g.cols, rcx)); bx += g.cols * unit + GAP; });
  } else {
    // narrow: an indented tree, one level per step
    let cols = Math.max(1, Math.floor((cw - G) / unit));
    if (cols === 1) NW = Math.max(120, Math.min(300, cw - 2 * G));
    out += node(0, 1, NW, 'Airtel Fiber', D.wan.ip || '', isp) + node(0, NH + RG + 9, NW, D.router.model || 'Router', `${D.router.lan_ip || ''}, ${D.devices.length} online`, gsvg(ICON.gw));
    link(`M${G} ${NH + 1} V${NH + RG + 9}`, (D.wan.down || 0) + (D.wan.up || 0), 'f5');
    let y = 2 * NH + RG + 9, prev = y; hgt = y + RG;
    groups.forEach((g, i) => { const top = (i ? hgt : y + RG), yc = top + NH / 2;
      link(rp([[G / 2, i ? prev - R : y], [G / 2, yc], [G, yc]]), g.bps, g.cls); prev = yc;
      out += node(G, top, Math.min(cw - G, Math.max(NW, RW)), g.label, rsub(g), gsvg(ICON.radio));
      hgt = Math.max(top + NH + RG, block(g, G, top + NH, cols, G + G / 2)); });
  }
  hgt = Math.ceil(hgt - RG + 2);
  const svg = $('topo'); svg.setAttribute('viewBox', `0 0 ${cw + 2} ${hgt}`); svg.setAttribute('width', cw + 2); svg.setAttribute('height', hgt);
  $('topoL').innerHTML = links;
  $('topoN').innerHTML = out;
  const me = D.devices.find(d => d.me); if (me) $('topoN').querySelector(`g[data-dev="${me.mac}"]`)?.classList.add('me');
}

/* ---------- radios, flows, logs, settings ---------- */
function drawRadios() {
  $('radioRows').innerHTML = D.radios.map(r => { const n = D.devices.filter(d => d.band === bandOf(r)), ws = n.filter(d => d.sig);
    const avg = ws.length ? Math.round(ws.reduce((s, d) => s + d.sig, 0) / ws.length) + ' dBm' : '—';
    return `<tr><td><span class="tag ${r.band === 5 ? 'b' : ''}">${bandOf(r)} GHz</span></td><td>${esc(r.ssid)}</td><td>${esc(r.channel)}</td><td>${esc(r.width)} MHz</td><td class="r">${r.txpower != null ? esc(r.txpower) + ' dBm' : '—'}</td><td class="r">${n.length}</td><td class="r">${avg}</td><td class="r">${mbps(n.reduce((s, d) => s + d._t, 0))} Mbps</td></tr>`; }).join('')
    || '<tr><td colspan="8" class="dim">No radios reported.</td></tr>';
}
let seenFlows = null;
function drawFlows() {
  const f = (D.feed || []).slice().reverse(), ip2 = {}, now = new Set(); D.devices.forEach(d => { if (d.ip) ip2[d.ip] = d; });
  $('log').innerHTML = f.map(r => { const d = ip2[r[1]], k = r.join('|'); now.add(k);
    return `<tr class="${seenFlows && !seenFlows.has(k) ? 'new' : ''}"><td class="dim nowrap">${clock(r[0])}</td><td class="nowrap">${d ? `<button class="linkbtn" data-dev="${esc(d.mac)}"><span class="inl">${devIcon(d, 14)}${esc(d._c.label)}</span></button>` : esc(r[1])}</td><td class="brk">${esc(r[2])}</td><td><span class="tag ${r[3] === 'tcp' ? 'b' : ''}">${esc(r[3]).toUpperCase()}</span></td><td class="r">${esc(r[4])}</td><td class="r nowrap">${bytes(r[5])}</td></tr>`; }).join('')
    || '<tr><td colspan="6" class="dim">New connections show up here as devices open them.</td></tr>';
  seenFlows = now;
}
function drawEvents() {
  const ev = (D.events || []).slice().reverse().slice(0, 200);
  const who = e => { const d = D.byMac[e[1]];
    if (e[1] === 'router') return `<span class="inl">${svgI('gw', 14)}${esc(D.router.model || 'Router')}</span>`;
    return d ? `<button class="linkbtn" data-dev="${esc(e[1])}"><span class="inl">${devIcon(d, 14)}${esc(d._c.label)}</span></button>` : `<span class="mono">${esc(e[1])}</span>`; };
  const tag = { warn: '<span class="tag yel">Warning</span> ', crash: '<span class="tag red">Crash</span> ', reboot: '<span class="tag">Restart</span> ',
    ssh: '<span class="tag red">SSH</span> ', fw: '<span class="tag red">Firmware</span> ' };
  $('evRows').innerHTML = ev.map(e => `<tr><td class="dim nowrap" title="${esc(new Date(e[0] * 1000).toLocaleString())}">${ago(e[0])}</td><td class="nowrap">${who(e)}</td><td>${tag[e[2]] || ''}${esc(e[3]).replace(/\b([0-9a-f]{2}:){5}[0-9a-f]{2}\b/gi, m => esc((D.byMac[m.toLowerCase()] || {})._c?.label || m))}</td></tr>`).join('')
    || '<tr><td colspan="3" class="dim">Events appear as devices join, leave, or have trouble.</td></tr>';
}
/* ---------- daily history (7 day files on the router) ---------- */
const DAYC = {};
let dayPick = null, dayBusy = false;
const dayName = d => { const t = new Date(), y = new Date(t - 864e5);
  const loc = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  return d === loc(t) ? 'Today' : d === loc(y) ? 'Yesterday' : new Date(d + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }); };
async function drawDays() {
  const days = (D.days || []).slice().reverse(), sel = $('daySel');
  if (!dayPick || !days.includes(dayPick)) dayPick = days[0] || null;
  const opts = days.map(d => `<option value="${esc(d)}"${d === dayPick ? ' selected' : ''}>${esc(dayName(d))}</option>`).join('');
  if (sel.dataset.o !== opts) { sel.innerHTML = opts; sel.dataset.o = opts; sel.value = dayPick || ''; }
  const put = (sum, rows) => { if ($('daySum').textContent !== sum) $('daySum').textContent = sum; if ($('dayRows').dataset.h !== rows) { $('dayRows').innerHTML = rows; $('dayRows').dataset.h = rows; } };
  if (!dayPick) return put('History starts once the collector has run for a while.', '');
  let j = DAYC[dayPick];
  if (!j || (dayPick === days[0] && Date.now() - j._at > 6e4)) {
    if (dayBusy) return; dayBusy = true; const want = dayPick;
    try { const r = await api('day&date=' + want); r._at = Date.now(); DAYC[want] = r; }
    catch (e) { if (e.message !== 'key' && !DAYC[want]) DAYC[want] = { _at: Date.now(), _err: /no data/.test(e.message) ? (want === days[0] ? 'Nothing saved for today yet. The router writes it every 30 minutes.' : 'No usage was saved for this day.') : 'Could not load this day. Try again in a moment.' }; }
    dayBusy = false; if (want !== dayPick || S.view !== 'logs') return; j = DAYC[want]; if (!j) return;
  }
  if (j._err) return put(j._err, '');
  const devs = Object.entries(j.dev || {}).filter(([, x]) => x && (x.b > 0 || x.q > 0)).sort((a, b) => (b[1].b || 0) - (a[1].b || 0));
  const top = (o, n) => Object.entries(o && !Array.isArray(o) ? o : {}).filter(([k]) => k !== '(other)').sort((a, b) => b[1] - a[1]).slice(0, n);
  const sum = `Internet ${bytes(j.rx || 0)} down, ${bytes(j.tx || 0)} up. ${(j.dns || 0).toLocaleString()} DNS lookups.${dayPick === days[0] ? ' Today updates every 30 minutes.' : ''}`;
  const rows = devs.map(([mac, x]) => { const d = D.byMac[mac];
    const who = d ? `<button class="linkbtn" data-dev="${esc(mac)}"><span class="inl">${devIcon(d, 14)}${esc(d._c.label)}</span></button>` : `<span class="mono">${esc(mac)}</span>`;
    const apps = top(x.app, 4).map(([n, c]) => `<span title="${esc(n)}: ${c} lookups">${appTile(n, 10, 'mini')}<span class="an">${esc(n)}</span></span>`).join('');
    const sites = top(x.dom, 4).map(([k]) => esc(k)).join(', ');
    return `<tr><td class="nowrap">${who}</td><td class="r nowrap">${bytes(x.b || 0)}</td><td><div class="dapps">${apps || '<span class="dim">—</span>'}</div></td><td class="dsites small">${sites || '<span class="dim">—</span>'}</td></tr>`; }).join('')
    || '<tr><td colspan="4" class="dim">No device traffic recorded for this day.</td></tr>';
  put(sum, rows);
}
const sshTxt = g => !g ? 'Not checked yet' : g.ok === false
  ? (g.iface && g.iface !== 'LAN' ? `Switched off (${g.iface}). lookout is switching it back on.` : 'Not answering on port 22. lookout restarts it after 2 minutes.')
  : `On for the LAN, port ${g.port || 22}${g.listening ? ', answering' : ''}. Checked ${ago(g.checked)}.`;
function drawSettings() {
  drawAdSettings();
  const r = D.router;
  $('setInfo').innerHTML = `<dt>Router</dt><dd>${esc(r.model)}, ${esc(r.soc)}</dd><dt>Firmware</dt><dd>${esc(r.fw)}</dd><dt>SSH</dt><dd>${esc(sshTxt(r.ssh))}</dd><dt>Uptime</dt><dd>${dur(r.uptime || 0)}</dd>
    ${healthRows(r).map(([k, v], i) => `<dt>${['Processor', 'Memory used', 'Flash storage', 'RAM disk (wiped on reboot)', 'Connections tracked'][i]}</dt><dd>${esc(v)}${i || v === '—' ? '' : ' busy' + (r.load ? ', load ' + esc(r.load) : '')}</dd>`).join('')}
    <dt>Dashboard footprint</dt><dd>${ndLine(r).replace('Dashboard uses ', '').replace(/\.$/, '') || '—'}</dd><dt>DNS logging</dt><dd>${D.dns.logging ? 'On' : 'Off'}</dd><dt>Cloud log (Turso)</dt><dd>${syncTxt(D.sync)}</dd>
    <dt>Blocked devices</dt><dd>${D.devices.concat(D.offline).filter(d => d.blocked).map(d => esc(d._c.label)).join(', ') || 'None'}</dd>
    <dt>Theme</dt><dd>${root.dataset.theme === 'dark' ? 'Dark' : 'Light'}</dd>
    <dt>Data last updated</dt><dd>${clock(D.ts)}</dd>`;
}

/* ---------- redact (hide IPs, MACs, names, domains for screenshots) ---------- */
// Wraps sensitive text in <nd-r> (blurred by CSS while html.redact is on). A custom tag, so
// container rules like `.x>span` never style it. SVG text can't hold HTML, so the <text> itself gets .sen.
const RX_BASE = String.raw`\b(?:\d{1,3}\.){3}\d{1,3}\b|\b[0-9a-f]{2}(?::[0-9a-f]{2}){5}\b|\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}\b`;
let RX = new RegExp(RX_BASE, 'gi'), rxKey = '';
const SKIP = 'script,style,pre,textarea,input,select,nd-r,.sen,title,#redact';
function redactNames() {
  const n = new Set();
  D.devices.concat(D.offline).forEach(d => { if (d.name || d.host || /^Device /.test(d._c.label)) n.add(d._c.label); if (d.name) n.add(d.name); if (d.host) n.add(d.host); if (d.md && d.md.n) n.add(d.md.n); });
  D.radios.forEach(r => r.ssid && n.add(String(r.ssid)));
  const GENERIC = /^(i?phone|ipad|ipod|mac|imac|mac ?mini|macbook( pro| air)?|apple tv|android( phone| tv)?|tv|smart tv|laptop|desktop|pc|tablet|watch|printer|camera|speaker)$/i;
  const list = [...n].filter(x => x && x.length > 2 && !GENERIC.test(x.trim())).sort((a, b) => b.length - a.length), key = list.join('\n');
  if (key === rxKey) return; rxKey = key;
  RX = new RegExp(list.map(x => '(?<![\\w])' + x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w])').concat(RX_BASE).join('|'), 'gi');
}
function redactText(t) {
  const p = t.parentNode, v = t.nodeValue; if (!p || !v || !v.trim() || p.closest?.(SKIP)) return;
  RX.lastIndex = 0; if (!RX.test(v)) return;
  if (p.namespaceURI === 'http://www.w3.org/2000/svg') return p.classList.add('sen');
  const f = document.createDocumentFragment(); let i = 0; RX.lastIndex = 0;
  for (const m of v.matchAll(RX)) { if (m.index > i) f.append(v.slice(i, m.index)); const r = document.createElement('nd-r'); r.textContent = m[0]; f.append(r); i = m.index + m[0].length; }
  if (i < v.length) f.append(v.slice(i)); p.replaceChild(f, t);
}
function redactScan(el) {
  if (el.nodeType === 3) return redactText(el);
  if (el.nodeType !== 1 || el.closest(SKIP)) return;
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), a = []; while (w.nextNode()) a.push(w.currentNode); a.forEach(redactText);
}
// MutationObserver callbacks run before paint, so re-rendered text never shows unblurred
const redactMO = new MutationObserver(rs => rs.forEach(r => r.type === 'characterData' ? redactText(r.target) : r.addedNodes.forEach(redactScan)));
function setRedact(on) {
  root.classList.toggle('redact', on); const b = $('redact');
  b.setAttribute('aria-pressed', on); b.title = on ? 'Show sensitive details' : 'Hide sensitive details (for screenshots)';
  b.setAttribute('aria-label', on ? 'Show sensitive details' : 'Hide sensitive details');
  if (on) { redactScan(document.body); redactMO.observe(document.body, { childList: true, subtree: true, characterData: true }); } else redactMO.disconnect();
}

/* ---------- render + wiring ---------- */
// re-rendering replaces nodes, so remember which control had focus and give it back
function fkey(el) {
  if (!el || el === document.body || el.id) return null;
  const host = el.parentElement && el.parentElement.closest('[id]'); if (!host) return null;
  const a = [...el.attributes].filter(x => /^data-/.test(x.name) && x.name !== 'data-tip').map(x => `[${x.name}="${x.value.replace(/["\\]/g, '\\$&')}"]`).join('');
  return a ? `#${host.id} ${el.tagName.toLowerCase()}${a}` : null;
}
const keep = fn => { const k = fkey(document.activeElement); fn(); if (k && (!document.activeElement || document.activeElement === document.body)) document.querySelector(k)?.focus({ preventScroll: true }); };
function render() {
  setOn('.rail button[data-view]', b => b.dataset.view === (S.view === 'wifi' ? 'radios' : S.view));
  document.querySelectorAll('.rail button[data-view]').forEach(b => { b.removeAttribute('aria-pressed'); if (b.classList.contains('on')) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === 'v-' + S.view));
  if (!D) return;
  $('brandTitle').textContent = D.router.model || '';
  keep({ dash: drawDash, clients: () => { drawFilters(); drawList(); drawDetail(); }, topo: drawTopo, radios: drawRadios, flows: drawFlows, logs: () => { drawEvents(); drawDays(); }, settings: drawSettings, ins: () => window.LK_INS && window.LK_INS.draw(), map: () => window.LK_MAP && window.LK_MAP.draw(), wifi: () => window.LK_WIFI && window.LK_WIFI.draw() }[S.view]);
}
let listTop = 0;
const go = (view, mac) => {
  tip.style.display = 'none'; S.view = view; S.fopen = false; S.md = !!mac; if (mac) S.sel = mac; saveUI(); render(); $('main').scrollTop = 0; $('detail').scrollTop = 0;
  if (view === 'clients' && mac) document.querySelector('#clist li.sel')?.scrollIntoView({ block: 'nearest' });
};
const pick = mac => { S.sel = mac; S.md = true; listTop = $('main').scrollTop; drawFilters(); drawList(); drawDetail(); $('detail').scrollTop = 0; if ($('detail').offsetParent && !$('clist').offsetParent) $('main').scrollTop = 0; };

async function act(kind) {
  const d = D.byMac[S.sel]; if (!d) return;
  const mac = d.mac, back = k => document.querySelector(`#detail [data-act="${k}"]`)?.focus();
  try {
    if (kind === 'rename') {
      let n = await ask({ title: `Rename ${d._c.label}`, body: `${mac}${d.ip ? ' · ' + d.ip : ''}. Leave empty to go back to the automatic name.`, input: true, label: 'Device name', hint: d.host || d._c.label, value: d.name || '', ok: 'Save' });
      if (n === null) return back(kind);
      n = n.replace(/[\x00-\x1f<>"]/g, '').trim().slice(0, 40);
      await api('rename', { mac, name: n }); (D.byMac[mac] || d).name = n || null; toast(n ? `Renamed to ${n}` : 'Name reset');
    } else if (kind === 'block' || kind === 'unblock') {
      if (kind === 'block' && !await ask({ title: `Block internet for ${d._c.label}?`, body: 'It gets kicked off Wi-Fi and can reconnect, but nothing reaches the internet until you unblock it.', ok: 'Block', danger: true })) return back(kind);
      await api(kind, { mac }); (D.byMac[mac] || d).blocked = kind === 'block'; toast(`${d._c.label} ${kind}ed`);
    } else if (kind === 'capture') {
      if (!d.ip) return toast('This device has no IP address yet.', 'bad');
      if (S.caps[mac] > Date.now()) return;
      await api('capture', { mac, ip: d.ip }); const until = S.caps[mac] = Date.now() + 31000; toast('Capturing 30 seconds of traffic');
      const t = setInterval(() => {
        const done = Date.now() > until, here = S.view === 'clients' && S.sel === mac && !dlg.open;
        if (here) keep(drawDetail);
        if (done) { clearInterval(t); toast(`Capture of ${D.byMac[mac]?._c.label || mac} is ready to download`); }
      }, 1000);
    }
    prep(); render(); back(kind === 'block' ? 'unblock' : kind === 'unblock' ? 'block' : kind);
  } catch (e) { if (e.message !== 'key') toast(`That didn't work: ${e.message === 'Failed to fetch' ? 'the router is not answering' : e.message}`, 'bad'); }
}

document.addEventListener('click', e => {
  const t = e.target; if (!t.closest) return;
  const v = t.closest('.rail button[data-view]'); if (v) return go(v.dataset.view);
  const g = t.closest('[data-go]'); if (g) return go(g.dataset.go);
  const r = t.closest('#range button'); if (r) { S.range = r.dataset.r; saveUI(); return drawBig(); }
  const c = t.closest('#ctab button'); if (c) { S.series = c.dataset.s; return drawBig(); }
  const b = t.closest('#bandsel button'); if (b) { S.band = b.dataset.b; return drawDash(); }
  const tb = t.closest('[data-tab]'); if (tb) { S.tab = tb.dataset.tab; drawDetail(); return document.querySelector(`#detail [data-tab="${S.tab}"]`)?.focus(); }
  const a = t.closest('[data-act]'); if (a) return act(a.dataset.act);
  if (t.closest('[data-back]')) { S.md = false; drawFilters(); $('main').scrollTop = listTop; return (document.querySelector('#clist li.sel') || $('q')).focus({ preventScroll: true }); }
  if (t.closest('#fToggle')) { S.fopen = true; drawFilters(); return $('fDone').focus(); }
  if (t.closest('#fDone')) { S.fopen = false; drawFilters(); return $('fToggle').focus(); }
  if (t.closest('#fReset')) { S.status = { on: true, off: false }; S.bands = { '5': true, '2.4': true }; S.types = {}; drawFilters.h = ''; drawFilters(); return drawList(); }
  const al = t.closest('[data-allow]'); if (al) return allowDomain(al.dataset.allow, true);
  const un = t.closest('[data-unallow]'); if (un) return allowDomain(un.dataset.unallow, false);
  if (t.closest('#adUpdate')) { t.closest('#adUpdate').disabled = true; return api('adblock_update', {}).then(() => toast('Updating the block list'), e => e.message !== 'key' && toast(`That didn't work: ${e.message}`, 'bad')); }
  const ap = t.closest('[data-app]'); if (ap) { S.q = $('q').value = ap.dataset.app; go('clients'); const f = visible()[0]; if (f) { S.sel = f.mac; drawList(); drawDetail(); } return toast(`Showing devices that use ${ap.dataset.app}`); }
  const d = t.closest('[data-dev]'); if (d) { if (S.view === 'clients') pick(d.dataset.dev); else go('clients', d.dataset.dev); }
});
document.addEventListener('keydown', e => {
  const t = e.target; if (!t.matches || !t.matches('li[data-dev], g[data-dev]')) return;
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); t.dispatchEvent(new MouseEvent('click', { bubbles: true })); document.querySelector(`#clist li[data-dev="${t.dataset.dev}"]`)?.focus(); }
  else if (t.tagName === 'LI' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); (e.key === 'ArrowDown' ? t.nextElementSibling : t.previousElementSibling)?.focus(); }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'adOn' || t.id === 'adOn2') return toggleAd(t.checked);
  if (t.id === 'showConn') return drawBig();
  if (t.id === 'daySel') { dayPick = t.value; return drawDays(); }
  if (t.dataset.band) S.bands[t.dataset.band] = t.checked;
  else if (t.dataset.type) S.types[t.dataset.type] = t.checked;
  else if (t.dataset.status) S.status[t.dataset.status] = t.checked;
  else return;
  drawFilters(); drawList();
});
$('q').addEventListener('input', e => { S.q = e.target.value.trim(); drawList(); });
const themeLabel = () => { const dark = root.dataset.theme === 'dark'; $('theme').setAttribute('aria-label', `Switch to ${dark ? 'light' : 'dark'} theme`); document.querySelector('meta[name=theme-color]').content = dark ? '#1B1C1F' : '#FFFFFF'; };
$('redact').addEventListener('click', () => { setRedact(!root.classList.contains('redact')); saveUI(); });
$('theme').addEventListener('click', () => { root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'; themeLabel(); saveUI(); if (S.view === 'settings') render(); });
$('allowForm').addEventListener('submit', e => {
  e.preventDefault(); const d = $('allowIn').value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, '');
  if (!DOMAIN.test(d) || d.length > 253) { $('allowErr').textContent = 'Enter a domain like example.com.'; return $('allowIn').focus(); }
  $('allowErr').textContent = ''; $('allowIn').value = ''; allowDomain(d, true);
});
$('signout').addEventListener('click', () => { document.cookie = 'nd_key=; path=/; max-age=0; SameSite=Strict'; keyTried = false; $('keyin').value = ''; showKey('Signed out. Enter the key to sign back in.'); });
$('l2ico').outerHTML = window.ND_GOOGLE_G.replace(/SZ/g, 15); $('l3ico').outerHTML = brandSvg('airtel', 15);
const tip = $('tip');
const showTip = e => { const p = e.target.closest?.('.pt'); if (!p) return; tip.textContent = p.dataset.tip; tip.style.display = 'block'; const r = p.getBoundingClientRect(); tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, r.left + r.width / 2 - tip.offsetWidth / 2)) + 'px'; tip.style.top = Math.max(4, r.top - tip.offsetHeight - 8) + 'px'; };
const hideTip = e => { if (e.target.closest?.('.pt')) tip.style.display = 'none'; };
document.addEventListener('mouseover', showTip); document.addEventListener('focusin', showTip);
document.addEventListener('mouseout', hideTip); document.addEventListener('focusout', hideTip);
$('main').addEventListener('scroll', () => tip.style.display = 'none', { passive: true });
// charts and the map are drawn in real pixels, so redraw them when their box changes width
const watch = (el, fn) => { let w = 0; const f = () => { const n = el.clientWidth; if (n && n !== w) { w = n; if (D) fn(); } };
  if (window.ResizeObserver) new ResizeObserver(f).observe(el); else addEventListener('resize', f); };
watch($('big'), drawBig); watch($('topoBox'), drawTopo);
// what the newer pages (insights.js) use from here
window.LK = { api, esc, toast, appTile, svgI, devIcon, D: () => D };
themeLabel(); setRedact(root.classList.contains('redact')); render(); poll();
})();
