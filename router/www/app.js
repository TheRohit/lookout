/* lookout UI: renders /api/x?op=state, refreshes every 2 s. The state document is read only by
   model.js (LOOKOUT_MODEL.load); everything here works on the view model it returns. */
(() => {
const { $: _$, esc, plural, dkey, ago, toast, copyText, downloadCSV, saveUI: saveKit, setTheme: kitTheme } = window.LOOKOUT_KIT;   // kit.js
const _el = new Map();
const $ = id => { let el = _el.get(id); if (el && el.isConnected) return el; el = _$(id); if (el) _el.set(id, el); else _el.delete(id); return el; };
const { call, say } = window.LOOKOUT_CALL;   // call.js
const ICON = {
  pc:'<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4"/>',
  laptop:'<rect x="4" y="5" width="16" height="10" rx="1.5"/><path d="M2 19h20"/>',
  phone:'<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  tablet:'<rect x="4.5" y="2.5" width="15" height="19" rx="2"/><path d="M11 18.5h2"/>',
  tv:'<rect x="2.5" y="4" width="19" height="13" rx="1.5"/><path d="M8 21h8"/>',
  light:'<path d="M9 17c0-4-4-4-4-8a7 7 0 0 1 14 0c0 4-4 4-4 8zM10 21h4"/>',
  camera:'<rect x="3" y="3" width="18" height="14" rx="4"/><circle cx="12" cy="10" r="4"/><path d="M12 17v4M7 21h10"/>',
  speaker:'<rect x="5" y="2" width="14" height="20" rx="2"/><circle cx="12" cy="14" r="4"/><circle cx="12" cy="6" r="1"/>',
  plug:'<path d="M8 3v5M16 3v5M4 8h16M6 8v4a6 6 0 0 0 12 0V8M12 18v4"/>',
  climate:'<path d="M9 13V5a3 3 0 0 1 6 0v8a5 5 0 1 1-6 0ZM12 9v8M18 5h3M18 9h2"/><circle cx="12" cy="17" r="1"/>',
  console:'<path d="M8 6h8q4 0 5 6l1 5q0 4-4 1l-3-3H9l-3 3q-4 3-4-1l1-5q1-6 5-6ZM6 11h4M8 9v4M15 12h.1M18 10h.1"/>',
  printer:'<path d="M6 8V3h12v5M6 17H3V8h18v9h-3M6 13h12v8H6zM17 10.5h1"/>',
  server:'<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h1M7 16.5h1"/>',
  wearable:'<rect x="5" y="5" width="14" height="14" rx="4"/><path d="M8 5l1-3h6l1 3M8 19l1 3h6l1-3M12 9v3l2 1"/>',
  vacuum:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="9" r="2"/><path d="M4 16q8 3 16 0"/>',
  appliance:'<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M5 7h14M8 4.5h1"/><circle cx="12" cy="14" r="4"/>',
  media:'<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M10 9l5 3-5 3z"/>',
  hub:'<path d="M4 10l8-7 8 7v10H4z"/><circle cx="12" cy="14" r="2.5"/>',
  sensor:'<circle cx="12" cy="12" r="2"/><path d="M8 8a6 6 0 0 0 0 8M16 8a6 6 0 0 1 0 8M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>',
  lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>',
  network:'<path d="M12 8v4M5 16v-4h14v4"/><rect x="9" y="2" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="5" rx="1"/><rect x="16" y="16" width="6" height="5" rx="1"/>',
  storage:'<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0"/>',
  board:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M6 8h6v6H6zM16 7h5M16 11h5M16 15h5M6 17h.1M10 17h.1"/>',
  vehicle:'<path d="M3 17v-5l3-6h12l3 6v5H3ZM4 11h16M6 14h1M17 14h1M5 17v2M19 17v2"/>',
  energy:'<path d="M14 2L4 14h7l-1 8 10-12h-7z"/>',
  audio:'<rect x="2" y="7" width="20" height="10" rx="2"/><circle cx="17" cy="12" r="2"/><path d="M5 11h6M5 14h2"/>',
  reader:'<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 7h8M8 11h8M8 15h5M12 19h.1"/>',
  iot:'<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/>',
  unknown:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/>',
  radio:'<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3"/>',
  ap:'<rect x="4" y="14" width="16" height="6" rx="2"/><path d="M8 17h.01M8.5 10.5a5 5 0 0 1 7 0M6 8a8.5 8.5 0 0 1 12 0"/>',
  gw:'<rect x="2.5" y="8" width="19" height="8" rx="1.5"/><path d="M6 12h.01M9 12h.01"/>',
  globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  p2p:'<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="M8.5 6h7M7.3 8.2l3.4 7.6M16.7 8.2l-3.4 7.6"/>',
  link:'<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  eth:'<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M8 19v-4h8v4M8.5 9.5h.01M12 9.5h.01M15.5 9.5h.01"/>'
};
const svgI = (k, s = 20) => `<svg class="li" viewBox="0 0 24 24" width="${s}" height="${s}">${ICON[k] || ICON.unknown}</svg>`;
const APPS = window.LOOKOUT_APPS || {}, BRAND = window.LOOKOUT_BRAND || {};   // icons.js (always shipped); an app missing from it gets coloured initials
const INLINE_APPS = {
  DigiCert: { bg: '#00629B', p: 'M12 2 4 5.5v6c0 5 3.4 9.5 8 10.5 4.6-1 8-5.5 8-10.5v-6L12 2zm-1.2 12.8-3.3-3.3 1.4-1.4 1.9 1.9 4.3-4.3 1.4 1.4-5.7 5.7z' },
  Google: { bg: '#4285F4', p: 'M21.8 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.5c-.2 1.2-1 2.3-2 3v2.5h3.2c1.9-1.7 3.1-4.3 3.1-7.3zM12 22c2.7 0 5-.9 6.7-2.4l-3.2-2.5c-.9.6-2.1 1-3.5 1-2.7 0-5-1.8-5.8-4.3H2.9v2.6C4.6 19.7 8 22 12 22zM6.2 13.8c-.2-.6-.3-1.2-.3-1.8s.1-1.2.3-1.8V7.6H2.9C2.3 8.9 2 10.4 2 12s.3 3.1.9 4.4l3.3-2.6zM12 5.9c1.5 0 2.8.5 3.9 1.5l2.9-2.9C17 2.9 14.7 2 12 2 8 2 4.6 4.3 2.9 7.6l3.3 2.6C7 7.7 9.3 5.9 12 5.9z' },
  Apple: { bg: '#111', p: 'M15.4 6.5c-.8 0-2-.9-3.3-.9-1.7 0-3.3 1-4.2 2.5-1.8 3-.5 7.5 1.3 10 .8 1.2 1.8 2.5 3.2 2.5 1.3-.1 1.8-.8 3.3-.8s2 .8 3.3.8c1.4 0 2.2-1.2 3.1-2.4.9-1.4 1.3-2.8 1.4-2.8-.1 0-2.6-1-2.7-4 0-2.5 2-3.7 2.1-3.8-1.2-1.7-3-1.9-3.6-2-1.7-.1-3 .9-3.9.9zm2.8-2.6c.7-.8 1.2-2 1-3.1-1 0-2.2.7-2.9 1.5-.6.7-1.2 1.9-1 3 1.1.1 2.2-.6 2.9-1.4z' },
  Cloudflare: { bg: '#F38020', p: 'M18.2 17.5H6.5a3.5 3.5 0 0 1-.4-7 5.5 5.5 0 0 1 10.6-1.3 4 4 0 0 1 1.5 7.7v.6z' },
  Amazon: { bg: '#FF9900', fg: '#111', p: 'M4 15.5c4.7 3.2 11.1 3.4 15.8.2.5-.3.1-1-.5-.7-4.2 2.4-10.1 2.3-14.6-.4-.6-.4-1.2.4-.7.9zm16.6 1.5c.3-.3 1.4-1.2 1.8-.7.3.5-.1 2.1-.6 2.8-.3.5-.8.2-.6-.3.3-.6.6-1.4.4-1.6-.2-.2-1 .1-1.3.2-.4.1-.5-.2.3-.4zM14.7 13c-.3 0-.6-.2-.7-.5-.4.5-1.1.8-1.9.8-1.4 0-2.3-.9-2.3-2.2 0-1.6 1.4-2.4 3.4-2.4h.7v-.4c0-.9-.6-1.3-1.5-1.3-.7 0-1.3.3-1.5.9l-1.5-.3C9.8 6.4 11 5.6 12.6 5.6c2 0 3.1 1 3.1 2.8v2.9c0 .4.2.7.5.9l-.9.8h-.6zm-.8-3.2h-.6c-1.1 0-1.8.4-1.8 1.2 0 .6.4 1 1.1 1 .8 0 1.3-.5 1.3-1.4v-.8z' },
  GitHub: { bg: '#181717', p: 'M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.7c-2.8.6-3.4-1.3-3.4-1.3-.5-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.4 1.1 3 .8.1-.6.4-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.3-.5-1.3.1-2.7 0 0 .8-.3 2.8 1a9.6 9.6 0 0 1 5 0c1.9-1.3 2.8-1 2.8-1 .5 1.4.2 2.4.1 2.7.7.7 1 1.6 1 2.7 0 3.9-2.4 4.7-4.6 5 .4.3.7.9.7 1.9V21c0 .3.2.6.7.5A10 10 0 0 0 12 2z' },
  Microsoft: { bg: '#2F2F2F', p: 'M2 2h9.5v9.5H2V2zm10.5 0H22v9.5h-9.5V2zM2 12.5h9.5V22H2v-9.5zm10.5 0H22V22h-9.5v-9.5z' },
  'Prime Video': { bg: '#00A8E1', p: 'M6 5h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm4.5 2.5v5l4-2.5-4-2.5zM5 17.2c4.4 2.3 9.6 2.3 14 0l.8 1.2c-5 2.6-10.6 2.6-15.6 0l.8-1.2z' },
  Firebase: { bg: '#DD2C00', p: 'M5.8 17.4 8.5 3.6c.2-.8 1.3-.9 1.6-.1l2.4 4.5 2.7-2.6c.6-.6 1.6-.2 1.7.6l1.4 11.4-6.3 3.5c-.4.2-.8.2-1.2 0l-5-3.5z' },
  Vewd: { bg: '#1D4ED8', p: 'M4 6h3.5L12 16.2 16.5 6H20l-6.4 13h-3.2L4 6z' },
  Nuvio: { bg: '#6D28D9', p: 'M5 18V6h3l6.5 7.6V6H19v12h-3L9.5 10.4V18H5z' }
};
const _icoC = new Map(), _icPut = (k, v) => { if (_icoC.size >= 512) _icoC.clear(); _icoC.set(k, v); return v; };
const DOM_RULES = [
  [/(?:^|\.)(?:amazonvideo|primevideo|aiv-cdn|aiv-delivery|pv-cdn)\.(?:com|net)$/, 'Prime Video'],
  [/(?:^|\.)(?:amazonaws|awsstatic|aws\.amazon|media-amazon|a2z|amazon)\.(?:com|co\.[a-z]{2}|[a-z]{2})$/, 'Amazon'],
  [/(?:^|\.)(?:crashlytics|firebaseio|firebaseapp|firebaseremoteconfig)\.(?:com|io)$/, 'Firebase'],
  [/(?:^|\.)(?:app-ads-services|app-measurement|googleapis|gstatic|googleusercontent|googlesyndication|googletagmanager|googleadservices|google-analytics|gvt[12]|1e100|google)\.(?:com|net|org|co\.[a-z]{2}|[a-z]{2})$/, 'Google'],
  [/(?:^|\.)(?:googlevideo|youtube|ytimg|youtu)\.(?:com|be)$/, 'YouTube'],
  [/(?:^|\.)(?:icloud|icloud-content)\.com$/, 'iCloud'],
  [/(?:^|\.)(?:ls\.apple|apple|mzstatic|aaplimg|push\.apple|cdn-apple)\.(?:com|net)$/, 'Apple'],
  [/(?:^|\.)(?:cloudflare|cloudflare-dns|cloudflareinsights|workers)\.(?:com|net|dev)$/, 'Cloudflare'],
  [/(?:^|\.)digicert\.com$/, 'DigiCert'],
  [/(?:^|\.)vewd\.(?:com|io|tv)$/, 'Vewd'],
  [/(?:^|\.)nuvio\.(?:tv|com|io)$/, 'Nuvio'],
  [/(?:^|\.)(?:github|githubusercontent|githubassets|github)\.(?:com|io)$/, 'GitHub'],
  [/(?:^|\.)(?:microsoft|msn|live|office|windowsupdate|msftconnecttest|azureedge|trafficmanager)\.(?:com|net)$/, 'Microsoft'],
  [/(?:^|\.)(?:akamaiedge|akamai|akamaized)\.net$/, 'Akamai'],
  [/(?:^|\.)(?:fastly|fastlylb)\.net$/, 'Fastly'],
  [/(?:^|\.)(?:fbcdn|facebook|fbsbx)\.(?:com|net)$/, 'Facebook'],
  [/(?:^|\.)(?:cdninstagram|instagram)\.com$/, 'Instagram'],
  [/(?:^|\.)whatsapp\.(?:net|com)$/, 'WhatsApp'],
  [/(?:^|\.)(?:netflix|nflxvideo)\.(?:com|net)$/, 'Netflix'],
  [/(?:^|\.)(?:spotify|scdn)\.(?:com|co)$/, 'Spotify'],
  [/(?:^|\.)(?:discord|discordapp|discord)\.(?:com|gg)$/, 'Discord'],
  [/(?:^|\.)(?:reddit|redd|redditmedia)\.(?:com|it)$/, 'Reddit'],
  [/(?:^|\.)(?:openai|chatgpt|oaiusercontent)\.com$/, 'ChatGPT'],
  [/(?:^|\.)(?:anthropic\.com|claude\.ai)$/, 'Claude'],
  [/(?:^|\.)(?:steamstatic|steampowered|steamserver)\.(?:com|net)$/, 'Steam'],
  [/(?:^|\.)(?:tiktok|tiktokcdn|tiktokv)\.com$/, 'TikTok'],
  [/(?:^|\.)zoom\.us$/, 'Zoom'],
  [/(?:^|\.)(?:byteoversea|bytedance)\.com$/, 'ByteDance'],
  [/(?:^|\.)playstation\.(?:net|com)$/, 'PlayStation'],
  [/(?:^|\.)xboxlive\.com$/, 'Xbox'],
  [/(?:^|\.)twitch\.tv$/, 'Twitch'],
  [/(?:^|\.)dropbox\.com$/, 'Dropbox'],
  [/(?:^|\.)slack\.com$/, 'Slack'],
];
const favRoot = h => {
  if (!h || typeof h !== 'string') return '';
  const s = h.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  if (!s || !s.includes('.') || /^\d+\.\d+\.\d+\.\d+$/.test(s) || s.includes(':') || /\.(lan|local|home|arpa|internal|localhost)$/i.test(s)) return '';
  const p = s.split('.');
  if (p.length <= 2) return s;
  const t2 = p.slice(-2).join('.');
  return /^(?:co|org|net|gov|ac)\.[a-z]{2}$|^com\.au$/.test(t2) && p.length >= 3 ? p.slice(-3).join('.') : t2;
};
const appForDomain = h => {
  if (!h || typeof h !== 'string') return null;
  const s = h.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  if (!s || !s.includes('.') || /^\d+\.\d+\.\d+\.\d+$/.test(s) || s.includes(':')) return null;
  const v2r = window.V2 && window.V2.DOM_RULES;
  if (v2r) for (let i = 0; i < v2r.length; i++) if (v2r[i][0].test(s)) return v2r[i][1];
  for (let i = 0; i < DOM_RULES.length; i++) if (DOM_RULES[i][0].test(s)) return DOM_RULES[i][1];
  return null;
};
const resolveApp = n => {
  if (Object.prototype.hasOwnProperty.call(APPS, n)) return { k: n, a: APPS[n] };
  if (Object.prototype.hasOwnProperty.call(INLINE_APPS, n)) return { k: n, a: INLINE_APPS[n] };
  const mapped = appForDomain(n);
  if (mapped && Object.prototype.hasOwnProperty.call(APPS, mapped)) return { k: mapped, a: APPS[mapped] };
  if (mapped && Object.prototype.hasOwnProperty.call(INLINE_APPS, mapped)) return { k: mapped, a: INLINE_APPS[mapped] };
  return null;
};
const initials = n => window.V2 && window.V2.monogramLetter ? window.V2.monogramLetter(n) : (String(n || '?').trim()[0] || '?').toUpperCase();
const initBg = n => window.V2 && window.V2.monogramBg ? window.V2.monogramBg(n) : (() => { let h = 0; for (const c of String(n)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return `hsl(${h % 360} 46% 46%)`; })();
const brandSvg = (b, s, inSvg = false) => {
  const key = typeof b === 'string' ? b.toLowerCase() : '';
  if (!key || !Object.prototype.hasOwnProperty.call(BRAND, key)) return '';
  const x = BRAND[key];
  if (!x) return '';
  if (x.g && window.LOOKOUT_GOOGLE_G) return window.LOOKOUT_GOOGLE_G.replace(/SZ/g, s);
  const ck = `b:${key}:${s}:${inSvg ? 1 : 0}`; const hit = _icoC.get(ck); if (hit) return hit;
  if (typeof x.img === 'string' && x.img.startsWith('data:image/')) {
    const cls = key === 'wiz' ? 'bimg wiz' : 'bimg';
    return _icPut(ck, inSvg ? `<image class="${cls}" href="${x.img}" width="${s}" height="${s}"/>`
      : `<img src="${x.img}" width="${s}" height="${s}" alt="" class="${cls}" decoding="sync">`);
  }
  if (typeof x.p !== 'string' || !x.p) return '';
  const fc = x.c || 'currentColor', fa = fc.startsWith('var(') ? 'currentColor' : fc;
  return _icPut(ck, `<svg class="brand" viewBox="0 0 24 24" width="${s}" height="${s}" fill="${fa}" style="fill:${fc}"><path d="${x.p}"/></svg>`);
};
const appLogo = (n, s, onTile) => { const ck = `a:${n}:${s}:${onTile ? 1 : 0}`;
  const hit = _icoC.get(ck); if (hit) return hit;
  const r = resolveApp(n);
  if (!r) return _icPut(ck, `<span class="ltr${onTile ? ' c' : ''}" style="font-size:${Math.round(s * .6)}px">${esc(initials(n))}</span>`);
  const a = r.a;
  if (a.g && window.LOOKOUT_GOOGLE_G) return _icPut(ck, window.LOOKOUT_GOOGLE_G.replace(/SZ/g, s));
  if (a.img) return _icPut(ck, `<img src="${a.img}" width="${s}" height="${s}" alt="" class="bimg" decoding="sync">`);
  const fg = a.fg || '#fff';
  return _icPut(ck, `<svg class="brand" viewBox="0 0 24 24" width="${s}" height="${s}" fill="${fg}" style="fill:${fg}"><path d="${a.p}"/></svg>`); };
const appTile = (n, s, cls = '') => { const ck = `t:${n}:${s}:${cls}`;
  const hit = _icoC.get(ck); if (hit) return hit;
  const r = resolveApp(n), a = r && r.a;
  const bg = !a ? initBg(n) : a.img ? 'var(--card)' : (a.bg || 'var(--soft)');
  return _icPut(ck, `<span class="atile ${cls} ${a && (a.border || a.img) ? 'bd' : ''}" style="background:${bg}">${appLogo(n, s, true)}</span>`); };
const domTile = (h, s, cls = 'mini') => {
  if (resolveApp(h)) return appTile(h, s, cls);
  const root = favRoot(h);
  if (!root) return `<span class="atile ${cls} soft">${svgI('globe', s)}</span>`;
  const ck = `d:${root}:${s}:${cls}`, hit = _icoC.get(ck);
  if (hit) return hit;
  return _icPut(ck, `<span class="atile ${cls}" style="background:${initBg(root)}"><span class="ltr c" style="font-size:${Math.round(s * .58)}px">${esc(initials(root))}</span></span>`);
};
const domLnk = (h, lbl) => window.V2 && window.V2.domLink ? window.V2.domLink(h, lbl) : esc(lbl || h);

/* ---------- formatting ---------- */
const mbps = bps => { const v = bps / 1e6; return v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v >= 1 ? v.toFixed(1) : v >= .01 ? v.toFixed(2) : v > 0 ? '<0.01' : '0'; };
const bytes = b => b >= 1e12 ? (b / 1e12).toFixed(2) + ' TB' : b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : b >= 1e3 ? Math.round(b / 1e3) + ' KB' : b + ' B';
const dur = s => { s = Math.max(0, Math.floor(s)); const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return d ? `${d}d ${h}h ${m}m` : h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m ${String(s % 60).padStart(2, '0')}s`; };
const clock = ts => new Date(ts * 1000).toTimeString().slice(0, 8);
const isRandom = mac => /^.[26ae]/i.test(mac);
const kb = k => { const v = k / 1000; return v >= 1000 ? (v / 1000).toFixed(1) + ' GB' : v >= 100 ? Math.round(v) + ' MB' : v >= 1 ? v.toFixed(1) + ' MB' : Math.round(k) + ' KB'; };
const num = v => typeof v === 'number' && isFinite(v);
const mbpsOr = v => v == null ? '—' : mbps(v);   // a device with no rate source shows a dash, never 0
const mb = b => kb(b / 1024);                      // bytes, shown the way the kB figures always were
const BANDS = ['5', '2.4', '6'];
const widths = (b, r) => {
  const def = b === '2.4' ? [20, 40] : b === '6' ? [20, 40, 80, 160, 320] : [20, 40, 80, 160];
  const list = r && Array.isArray(r.widths_mhz) && r.widths_mhz.length ? [...r.widths_mhz] : def;
  const cur = r && +r.width_mhz;
  if (cur && !list.includes(cur)) { list.push(cur); list.sort((a, c) => a - c); }
  return list;
};
const CONN = { '5': '5 GHz', '2.4': '2.4 GHz', '6': '6 GHz', wired: 'Wired', up: 'On the main router', unknown: 'Other' };
const connOf = d => away(d) ? 'up' : d.link === 'wifi' ? d.band || 'unknown' : d.link;
const connName = k => k === 'up' ? AWAY() : CONN[k];
const normalizeEventText = s => String(s || '')
  .replace(/Connected via Wired LAN\s*\((phy0-ap\d*)\)/gi, 'Connected via 2.4 GHz Wi-Fi ($1)')
  .replace(/Connected via Wired LAN\s*\((phy1-ap\d*)\)/gi, 'Connected via 5 GHz Wi-Fi ($1)')
  .replace(/Connected via Wired LAN\s*\((phy2-ap\d*)\)/gi, 'Connected via 6 GHz Wi-Fi ($1)');
const fmtPortLabel = p => {
  const s = String(p || '').trim();
  if (!s) return 'Wired LAN';
  if (/^phy0-ap/i.test(s)) return '2.4 GHz Wi-Fi';
  if (/^phy1-ap/i.test(s)) return '5 GHz Wi-Fi';
  if (/^phy2-ap/i.test(s)) return '6 GHz Wi-Fi';
  if (/^phy\d+-sta|^wwan/i.test(s)) return `Uplink (${s})`;
  return `Wired LAN (${s})`;
};
const linkTxt = d => away(d) ? AWAY() : d.link === 'wifi' ? `${d.node ? apName(d) + ', ' : ''}${d.held ? 'link unknown' : `${d.band} GHz${d.sig ? `, ${d.sig} dBm` : ''}`}` : d.link === 'wired' ? `${/^phy\d+-ap/i.test(d.port || '') ? fmtPortLabel(d.port) : 'Wired'}${d.node ? `, on ${apName(d)}` : ''}${d.port && !/^phy\d+-ap/i.test(d.port) ? `, port ${d.port}` : ''}` : 'Connection type not known';
function snap() {
  if (D._snap) return D._snap;
  const devs = D.devices, wifi = [], own = [], home = [], local = [], byNode = new Map(), byIp = new Map();
  for (let i = 0; i < devs.length; i++) {
    const d = devs[i];
    if (d.link === 'wifi') {
      wifi.push(d);
      if (!d.node) own.push(d);
      if (!d.held) home.push(d);
    }
    if (!away(d)) local.push(d);
    if (d.node) {
      let a = byNode.get(d.node);
      if (!a) byNode.set(d.node, a = []);
      a.push(d);
    }
    byIp.set(d.ip || d.mac, d);
  }
  const apRadiosByNode = new Map(), apRadioById = new Map();
  for (let i = 0; i < D.apRadios.length; i++) {
    const r = D.apRadios[i];
    if (r.id) apRadioById.set(r.id, r);
    if (r.node) {
      let a = apRadiosByNode.get(r.node);
      if (!a) apRadiosByNode.set(r.node, a = []);
      a.push(r);
    }
  }
  const radioById = new Map(), radioByBand = new Map();
  for (let i = 0; i < D.radios.length; i++) {
    const r = D.radios[i];
    if (r.id) radioById.set(r.id, r);
    if (!radioByBand.has(r.band)) radioByBand.set(r.band, r);
  }
  const feedAps = [], liveAps = [], liveApSet = new Set(), apOrder = new Map();
  for (let i = 0; i < D.aps.length; i++) {
    const n = D.aps[i], k = PM.nodeKey(n);
    if (!apOrder.has(k)) apOrder.set(k, i + 1);
    if (PM.apShares(n)) {
      feedAps.push(n);
      if (byNode.has(k) || apRadiosByNode.has(k)) { liveAps.push(n); liveApSet.add(n); }
    }
  }
  const segById = new Map(), roleCount = Object.create(null), lanNets = [], lanNetIds = new Set();
  for (let i = 0; i < D.segments.length; i++) {
    const s = D.segments[i];
    if (s.id) {
      if (!segById.has(s.id)) segById.set(s.id, s);
      if (!D.ap && s.listed) { lanNets.push(s); lanNetIds.add(s.id); }
    }
    if (s.role) roleCount[s.role] = (roleCount[s.role] || 0) + 1;
  }
  const netLabelById = new Map();
  for (let i = 0; i < D.segments.length; i++) {
    const s = D.segments[i];
    if (!s.id || netLabelById.has(s.id)) continue;
    netLabelById.set(s.id, i === 0 ? 'Main' : s.role === 'guest' && roleCount.guest === 1 ? 'Guest' : s.role === 'iot' && roleCount.iot === 1 ? 'IoT' : s.id);
  }
  let netsOn = false, firstSeg = null;
  if (lanNetIds.size > 1) {
    for (let i = 0; i < local.length; i++) {
      const seg = local[i].segment;
      if (lanNetIds.has(seg)) {
        if (firstSeg === null) firstSeg = seg;
        else if (seg !== firstSeg) { netsOn = true; break; }
      }
    }
  }
  const roamNodeById = new Map(), roamTopByMac = new Map();
  if (D.roaming) {
    for (const n of D.roaming.nodes) roamNodeById.set(n.id, n);
    for (const e of D.roaming.top) if (e.similar && e.between.length === 2 && !roamTopByMac.has(e.mac)) roamTopByMac.set(e.mac, e);
  }
  return (D._snap = { wifi, own, home, local, byNode, byIp, apRadiosByNode, apRadioById, radioById, radioByBand, feedAps, liveAps, liveApSet, apOrder, segById, lanNets, lanNetIds, netLabelById, netsOn, roamNodeById, roamTopByMac });
}
const wifiDevs = () => snap().wifi;
/* Access points that share their devices (nodes[] source ubus): a Wi-Fi device on one carries its id (d.node; null: on
   this box). Their radios are D.apRadios. ownWifi: the devices on this box's own radios. */
const apOf = d => d && d.node ? D.nodeById[d.node] || null : null;
const apName = d => (apOf(d) || {}).name || 'Access point';
const ownWifi = () => snap().own;
// every Wi-Fi device in the home with a reading: this box's and the access points' (a held one's link is not known now)
const homeWifi = () => wifiDevs().filter(d => !d.held);
// where a device's signal is measured, for a tip: "on Upstairs" (nothing for this box's own when no access point shares)
const onWhere = d => d.node ? `on ${apName(d)}` : liveAps().length ? `on the ${BOX()}` : '';
const feedAps = () => snap().feedAps;
// the ones with something to show: devices or radios (an access point that never answered has neither)
const liveAps = () => snap().liveAps;
/* An access point (D.ap): another router has the internet link. What only that router can show
   (connections, DNS, the ad blocker, blocking, the map) is left out here, not explained on every
   card; Settings says it once. Devices behind the uplink port (d.upstream) are connected to the
   main router, so they are not counted as this box's. */
const apOff = f => D.ap && D.cap(f).why === 'ap_mode';
// Wi-Fi anywhere in the home: this box's own, or an access point's that shares its radios
const wifiAny = () => D.has('wifi') || D.apRadios.length > 0;
const BOX = () => D.bridge ? 'modem' : D.ap ? 'access point' : 'router', Box = () => D.bridge ? 'Modem' : D.ap ? 'Access point' : 'Router';
// When the port to the main router is not known (vendor firmware), only Wi-Fi devices are surely this box's:
// the rest are on one of its cable ports or on the main router, and it cannot tell which.
// The same goes for a box with one wired interface for everything (uplink.shared): behind it is "a cable or the main router".
const portKnown = () => !!(D.uplink && D.uplink.ifname), portSure = () => portKnown() && !D.uplink.shared;
const away = d => !d.offline && (d.upstream || (D.ap && !portKnown() && d.link !== 'wifi'));
const AWAY = () => portSure() ? 'On the main router' : 'Cable or main router';
const onMain = d => d.upstream && portSure();
const localDevs = () => snap().local;
/* Every network a router serves (a guest bridge, IoT and camera VLANs): devices carry the segment
   they are on, and lan.segments[].listed marks the networks whose devices the router lists (only a
   router on stock firmware reads more than its main LAN: none is marked on the vendor firmware or
   an access point). The Devices filter lists those networks, and shows only when devices online
   here are on two of them or more. */
const lanNets = () => snap().lanNets;
const everyNet = () => lanNets().length > 0;
const netKey = d => d.segment || '';
const netsOn = () => snap().netsOn;
// a device on none of the listed networks passes the network filter only while it filters nothing
const netPass = d => snap().lanNetIds.has(d.segment) ? S.nets[d.segment] !== false : !Object.values(S.nets).includes(false);
/* One name per network, everywhere (filter, row tag, device page): the first network is "Main",
   the only guest or IoT network "Guest" / "IoT", any other as the owner named it in the settings. */
const netLabel = id => snap().netLabelById.get(id) ?? (id || '');
const segOf = d => snap().segById.get(d.segment) || null;
const wanName = () => !D.ap || D.bridge ? 'Internet' : D.uplink && D.uplink.counted === 'wifi' ? 'Wi-Fi' : 'Main router';
/* the ISP: wan.isp (config, else the owner of the WAN address); its logo when icons.js has one, else initials */
const ispName = () => D.isp || 'ISP';
const ispShort = () => D.isp || 'Provider';
const ispKey = () => { const n = D.isp; if (!n) return null; const w = n.split(/\s+/)[0]; return APPS[n] ? n : APPS[w] ? w : null; };
const ispTile = s => D.isp ? appTile(ispKey() || ispShort(), s, 'mini') : svgI('globe', s + 4);   // no name known: a plain globe, not initials of a placeholder
const ispGlyph = (s, inSvg) => { const k = ispKey(), a = k && APPS[k];
  if (!D.isp) return svgI('globe', s);
  if (k && BRAND[k.toLowerCase()]) return brandSvg(k.toLowerCase(), s, inSvg);
  if (a && !a.img && !a.g) return `<svg width="${s}" height="${s}" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="${a.bg || 'var(--soft)'}"/><path d="${a.p}" transform="translate(4 4) scale(.667)" fill="${a.fg || '#fff'}"/></svg>`;
  return `<svg width="${s}" height="${s}" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="${initBg(ispShort())}"/><text x="12" y="16" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">${esc(initials(ispShort()))}</text></svg>`; };

/* ---------- device identity ---------- */
const TYPES = window.LOOKOUT_IDENTITY.types;
let typeStore;
try { typeStore = window.sessionStorage; } catch (_) { /* Storage disabled. */ }
const identity = window.LOOKOUT_IDENTITY.memory(typeStore);
const SVC = { airplay: 'AirPlay', raop: 'AirPlay audio', cast: 'Google Cast', homekit: 'HomeKit', spotify: 'Spotify Connect', printer: 'printing', firetv: 'Fire TV', androidtv: 'Android TV remote' };
const defaultIcon = (d, s = 20, inSvg = false) => (d && d._c && brandSvg(d._c.brand, s, inSvg)) || svgI(d && d._c && d._c.ic, s);
const devIcon = (d, s = 20, inSvg = false) => customIcon(deviceIcons.get(d.mac), s, inSvg) || defaultIcon(d, s, inSvg);

/* ---------- state ---------- */
const VIEWS = ['dash', 'ins', 'map', 'wifi', 'channels', 'topo', 'radios', 'aps', 'clients', 'vpn', 'flows', 'perf', 'logs', 'settings', 'sync', 'remote', 'wifimgmt', 'lan', 'firewall', 'storage', 'backup', 'tools'];
const S = { view: 'dash', ap: null, range: 'd1', series: 'wan', hi: null, show: { d: true, u: true, c: true }, sel: null, md: false, fopen: false, tab: 'overview', q: '', deviceSort: 'traffic', bands: {}, rband: 'all', types: {}, status: { on: true, off: false }, caps: {}, nets: {}, aps: {} };   // bands, nets, aps: connection, network and access point filters, key -> false when hidden
const root = document.documentElement;
let D = null, failCount = 0, busy = false;
/* Before the first answer the page shows what it showed last time. An access point is remembered
   (per browser), so its dashboard does not open as a router's and then rearrange itself. */
const AP_KEY = 'lookout_ap', AP_PAGES = ['flows', 'map', 'aps', 'vpn'];   // (aps: the access points are named on the main router; vpn: devices are routed there)
const apNote = on => { document.documentElement.toggleAttribute('data-ap', !!on); try { on ? localStorage.setItem(AP_KEY, D && D.bridge ? 'bridge' : '1') : localStorage.removeItem(AP_KEY); } catch (e) { /* private window */ } };
function apFirstPaint() {
  let was = null; try { was = localStorage.getItem(AP_KEY); } catch (e) { /* private window */ }
  if (was !== '1' && was !== 'bridge') return;
  const box = was === 'bridge' ? 'modem' : 'access point';
  document.documentElement.setAttribute('data-ap', '');
  placeRadios(true); $('cardA').hidden = true; $('rH2').textContent = `${box[0].toUpperCase() + box.slice(1)} health`; $('wFar').textContent = `Far from the ${box}`;
  document.querySelectorAll('.rail button[data-view]').forEach(b => { if (AP_PAGES.includes(b.dataset.view)) b.hidden = true; });
}
{ const v = window.LOOKOUT_KIT.ui();
  if (['h1', 'd1', 'w1', 'm1'].includes(v.range)) S.range = v.range;
  if (['traffic', 'name', 'seen'].includes(v.deviceSort)) S.deviceSort = v.deviceSort;
  $('cSort').value = S.deviceSort;
  if (v.redact) root.classList.add('redact');
}   // the page comes from the address (routes below)
if (!root.dataset.theme) root.dataset.theme = 'light';
const saveUI = () => saveKit({ range: S.range, deviceSort: S.deviceSort });

// Device icons are private to this router. Load them separately from the live feed.
let deviceIcons = new Map(), iconEdit, iconRequest, iconRetryAt = 0;
function loadDeviceIcons(retry = false) {
  if (iconRequest || (!retry && Date.now() < iconRetryAt)) return;
  const target = deviceIcons;
  iconRequest = call('x', 'device_icons').then(({ icons }) => {
    if (target !== deviceIcons) return;
    // A save can finish before this read. Keep local replacements and removals.
    for (const [mac, png] of Object.entries(icons || {})) if (!target.has(mac)) target.set(mac, png);
    if (iconEdit && iconEdit.value === undefined) {
      previewIcon();
      if ($('iconStatus').textContent === iconWarning) $('iconStatus').textContent = '';
    }
    if (target.size && D) render();
  }, () => {
    if (target !== deviceIcons) return;
    iconRequest = null;
    iconRetryAt = Date.now() + 30000;
    if (iconEdit && iconEdit.value === undefined && !$('iconStatus').textContent) $('iconStatus').textContent = iconWarning;
  });
}
const iconWarning = 'Couldn’t load saved icons. You can still edit this device.';
function customIcon(png, size, inSvg) {
  if (!png) return '';
  const src = 'data:image/png;base64,' + esc(png.replace(/-/g, '+').replace(/_/g, '/'));
  const attrs = `class="user-icon sen" width="${size}" height="${size}"`;
  return inSvg ? `<image ${attrs} href="${src}"/>` : `<img ${attrs} alt="" src="${src}">`;
}

// Drawing a fresh bitmap keeps the original file and its metadata off the router.
async function resizeIcon(file) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw Error('Choose a PNG, JPEG or WebP image.');
  if (file.size > 5 * 1024 * 1024) throw Error('Choose an image up to 5 MB.');
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw Error('Could not read that image. Try another file.');
  try {
    const canvas = document.createElement('canvas'), size = 48;
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d'), scale = size / Math.max(bitmap.width, bitmap.height);
    const w = bitmap.width * scale, h = bitmap.height * scale;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, (size - w) / 2, (size - h) / 2, w, h);
    return canvas.toDataURL('image/png').split(',')[1].replace(/\+/g, '-').replace(/\//g, '_');
  } finally { bitmap.close(); }
}
function previewIcon() {
  const { device, value } = iconEdit;
  const png = value ?? deviceIcons.get(device.mac);
  $('iconPreview').innerHTML = customIcon(png, 32) || defaultIcon(device, 28);
  $('iconPick').textContent = png ? 'Change icon' : 'Upload icon';
  $('iconRemove').hidden = !png;
}
$('iconPick').onclick = () => $('iconFile').click();
$('iconRemove').onclick = () => {
  iconEdit.value = '';
  previewIcon();
  $('iconStatus').textContent = 'Save to use the default icon.';
  $('iconPick').focus();
};
$('iconFile').onchange = async e => {
  const file = e.target.files[0], edit = iconEdit;
  e.target.value = '';
  if (!file || !edit) return;
  $('dlgOk').disabled = $('iconPick').disabled = $('iconRemove').disabled = true;
  $('iconStatus').textContent = 'Preparing icon…';
  try {
    const value = await resizeIcon(file);
    if (edit !== iconEdit) return;
    edit.value = value;
    previewIcon();
    $('iconStatus').textContent = 'Save to use this icon.';
  } catch (err) {
    if (edit === iconEdit) $('iconStatus').textContent = err.message;
  } finally {
    if (edit === iconEdit) $('dlgOk').disabled = $('iconPick').disabled = $('iconRemove').disabled = false;
  }
};

/* ---------- in-page dialog (replaces prompt/confirm) ---------- */
const dlg = $('dlg');
let pend = null;
const fin = v => {
  const r = pend;
  pend = null;
  iconEdit = null;
  $('dlgType').onchange = null;
  if (dlg.open) dlg.close();
  if (r) r(v);
};
function ask(o) {
  if (!dlg.showModal) return Promise.resolve(o.input ? prompt(o.title + '\n' + o.body, o.value || '') : (confirm([o.title, o.body, ...(o.list || []).map(r => r.join(': '))].join('\n')) || null));
  fin(null);
  return new Promise(res => {
    $('dlgT').textContent = o.title; $('dlgB').textContent = o.body;
    const dl = $('dlgL'); dl.hidden = !o.list; dlg.setAttribute('aria-describedby', o.list ? 'dlgB dlgL' : 'dlgB'); dl.innerHTML = (o.list || []).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
    const inp = $('dlgI'), ok = $('dlgOk'); inp.hidden = !o.input; inp.maxLength = o.max || 40; inp.value = o.value || ''; inp.placeholder = o.hint || ''; inp.setAttribute('aria-label', o.label || o.title);
    const type = $('dlgType'), note = $('dlgTypeNote');
    type.hidden = note.hidden = $('dlgTypeLabel').hidden = !o.device;
    if (o.device) {
      const d = o.device, current = d.device_type || 'auto';
      const auto = d.device_type ? window.LOOKOUT_IDENTITY.classify({ ...d, device_type: null }) : d._c;
      type.innerHTML = `<option value="auto">Automatic (${esc(auto.kind)})</option>` + Object.entries(TYPES).map(([id, label]) => `<option value="${id}">${label}</option>`).join('');
      type.disabled = !!d.private;
      type.value = current;
      if (!type.value) type.value = 'auto';
      const explain = () => {
        note.textContent = d.private ? 'Privacy mode hides your saved type. Turn it off to change the type.' : typeNote(d, auto, type.value);
        iconEdit.device = { ...d, _c: type.value === 'auto' ? auto : window.LOOKOUT_IDENTITY.classify({ ...d, device_type: type.value }) };
        previewIcon();
      };
      type.onchange = explain;
    }
    dlg.classList.toggle('device-edit', !!o.device);
    $('dlgIcon').hidden = $('dlgName').hidden = !o.device;
    ok.disabled = $('iconPick').disabled = $('iconRemove').disabled = false;
    $('iconStatus').textContent = $('iconPreview').textContent = '';
    if (o.device) {
      iconEdit = { device: o.device };
      type.onchange();
    }
    ok.textContent = o.ok || 'OK'; ok.className = 'btn ' + (o.danger ? 'dngf' : 'pri');
    pend = res; dlg.showModal();
    if (o.input) { inp.focus(); inp.select(); } else (o.danger ? $('dlgX') : ok).focus();
  });
}
$('dlgF').addEventListener('submit', e => {
  e.preventDefault();
  if ($('dlgOk').disabled) return;
  const input = $('dlgI');
  if (iconEdit) fin({ name: input.value, device_type: iconEdit.device.private ? undefined : $('dlgType').value, icon: iconEdit.value });
  else fin(input.hidden ? true : input.value);
});
$('dlgX').addEventListener('click', () => fin(null));
dlg.addEventListener('cancel', e => { e.preventDefault(); fin(null); });
dlg.addEventListener('close', () => fin(null));
dlg.addEventListener('mousedown', e => { if (e.target === dlg) fin(null); });

/* ---------- sign-in ---------- */
// POST op=login sets an HttpOnly cookie, so page scripts never hold the key. Any request answered
// 401 brings this box up (call.js onAuth); requests and their failures are call.js's.
function showKey(err) {
  resetAgLink();
  clearHistoryCache();
  deviceIcons = new Map();
  iconRequest = null;
  iconRetryAt = 0;
  $('iconPreview').textContent = '';
  identity.clear();
  fin(null);
  const was = $('keybox').hidden; $('keybox').hidden = false; $('app').inert = true; $('keyerr').textContent = err || '';
  if (was || err) setTimeout(() => { $('keyin').focus(); $('keyin').select(); }, 50);
  if (was) keyWho();
}
// which box this is, before signing in: with several lookouts on one network, their sign-in boxes
// look alike. Its hello (op=hello, no sign-in) answers only on the home network, by its address.
function keyWho() {
  const M = window.LOOKOUT_MODEL;
  if (!M || !M.peerHome(location.hostname)) return;
  const w = $('keyWho');
  fetch('api/x?op=hello', { credentials: 'omit', cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(h => {
    if (!h || !M.peerText(h.name) || (h.mode !== 'ap' && h.mode !== 'router')) return;
    w.textContent = `${h.name} · ${h.mode === 'ap' ? 'Access point' : 'Router'} · ${location.hostname}`; w.hidden = false;
  }).catch(() => {});
}
window.LOOKOUT_CALL.onAuth(() => { lastStateRev = null; lastEvRev = null; lastRawEvents = null; rawDoc = null; pushStop(); clearTimeout(pollTimer); showKey(''); });
let sessionExpired = false, feederStopped = false;
window.LOOKOUT_CALL.onSession(() => {
  sessionExpired = true; resetAgLink(); pushStop(); clearTimeout(pollTimer);
  const l = $('live');
  l.dataset.s = 'session'; l.className = 'pill bad'; l.style.cursor = 'pointer';
  l.innerHTML = '<span class="d"></span>Session expired · Reload';
  l.onclick = () => location.reload();
});
const signedIn = () => { $('keyin').value = ''; $('keyerr').textContent = ''; $('keybox').hidden = true; $('app').inert = false; lastStateRev = null; sessionExpired = false; poll(true); };
$('keyform').addEventListener('submit', async e => {
  e.preventDefault(); const k = $('keyin').value.trim();
  if (!k) { $('keyerr').textContent = 'Enter the access key.'; return $('keyin').focus(); }
  $('keyerr').textContent = 'Checking…';
  try { await window.LOOKOUT_CALL.login({ key: k }); }
  catch (f) { $('keyerr').textContent = f.kind === 'auth' ? 'That key was not accepted. Check it and try again.' : `Could not sign in. ${say(f)}`; return $('keyin').select(); }
  signedIn();
});
// LuCI's Status → lookout opens the page with a one-time code in the fragment (luci-app-lookout)
const luciCode = (location.hash.match(/^#luci=([0-9a-f]{32})$/) || [])[1];
if (luciCode) {
  history.replaceState(null, '', location.pathname + location.search);
  window.LOOKOUT_CALL.login({ handoff: luciCode }).then(signedIn,
    () => showKey('The sign-in link from LuCI has expired. Open lookout from LuCI again, or enter the key.'));
}

const SEL_HOLD = 15000; let selAt = 0;   // when the text selection last changed
const LIVE_VIEWS = new Set(['dash', 'clients', 'flows', 'topo', 'radios', 'aps']);
let lastStateSig = null, lastStateRendered = false, lastStateRev = null, lastEvRev = null, lastRawEvents = null, lastPollAt = 0, pollTimer = null, emaRtt = 0, pageVer = null;
// The API adds the viewer to each response, even when the collector file is unchanged.
const stateSig = r => r && r.ts ? [r.ts, r.router && r.router.uptime_s || 0, r.devices && r.devices.length || 0, r.events && r.events.length || 0,
  r.you && r.you.mac || '', typeof r.you === 'string' ? r.you : r.you && r.you.ip || ''].join('|') : '';
const setLive = (bad, txt) => { const l = $('live'); if (l.dataset.s === txt) return; l.dataset.s = txt; l.className = 'pill' + (bad ? ' bad' : ''); l.style.cursor = ''; l.onclick = null; l.innerHTML = '<span class="d"></span>' + txt; };
/* The document as the router sent it (events included), kept so the next answer can be only what
   changed (model.js applyDelta). A delta that does not fit is dropped and the whole document asked
   for; so is the document every few minutes, which also refreshes the "You" mark (30 s while the
   router has not found this device yet). */
let rawDoc = null, rawFullAt = 0;
const sinceOK = () => !!rawDoc && Date.now() - rawFullAt < (rawDoc.you && rawDoc.you.mac ? 300000 : 30000);
/* Push: the router's own web server says with a document when it can hold a stream open
   (op=events). The page then stops asking and each tick's delta arrives by itself, while a live
   page is showing. Any doubt goes back to asking op=state, which is always right: a delta that does
   not fit, a "resync", a stream that ends, or one that stays silent while the router has news
   (PUSH_QUIET; after three of those the page keeps asking for good). */
const PUSH_QUIET = 8000;
let pushOn = false, es = null, esSeen = 0, pushBad = 0, pushNext = 0;
function pushStop() { if (es) { es.close(); es = null; } }
// (not over a slow or metered link, where a proxy in between may hold a stream back: there the
// page keeps asking, and still gets only what changed)
const pushWanted = () => pushOn && pushBad < 3 && !!rawDoc && typeof EventSource === 'function' && !document.hidden && LIVE_VIEWS.has(S.view)
  && $('keybox').hidden && !sessionExpired && !feederStopped && Date.now() >= pushNext
  && emaRtt < 150 && !(navigator.connection && navigator.connection.saveData);
function pushStart() {
  if (es || !pushWanted()) return;
  const id = PM.stateId(rawDoc); if (!id) return;
  const src = new EventSource('api/x?op=events&since=' + encodeURIComponent(id));
  let got = false;
  es = src; esSeen = Date.now();
  const again = () => { if (!busy) poll(); };
  src.addEventListener('delta', e => {
    if (es !== src) return;
    esSeen = Date.now();
    let d = null; try { d = JSON.parse(e.data); } catch (x) { d = null; }
    if (d && rawDoc && d.to === PM.stateId(rawDoc)) return;   // a request got there first
    const doc = d && rawDoc ? PM.applyDelta(rawDoc, d) : null;
    if (!doc) return again();
    got = true; pushBad = 0; failCount = 0; lastPollAt = Date.now();
    if (d.ev) lastEvRev = d.ev;
    if (Array.isArray(doc.events)) lastRawEvents = doc.events;
    rawDoc = doc;
    if (!take(doc)) return;
    paint(); setLive(false, 'Live');
    schedulePoll();
  });
  src.addEventListener('resync', () => { if (es !== src) return; esSeen = Date.now(); again(); });
  // ended (the router closes a stream after ten minutes) or refused: ask as before, and open the
  // next one from there. One that never delivered counts against push.
  src.onerror = () => { if (es !== src) return; pushStop(); if (!got) pushBad++; pushNext = Date.now() + (got ? 1000 : 15000); schedulePoll(true); };
}
function pollDelay(quick) {
  if (quick) return 1200;
  if (failCount > 0) return Math.min(15000, 2000 * Math.pow(2, Math.min(failCount - 1, 3)));
  if (es) return Math.max(1000, PUSH_QUIET - (Date.now() - Math.max(esSeen, lastPollAt)));   // only when the stream has been silent
  const p = window.V2 && window.V2.prefs;
  const userMs = p && p.refreshInterval ? Math.max(2, Number(p.refreshInterval) || 2) * 1000 : 0;
  const save = !!(navigator.connection && navigator.connection.saveData);
  const slow = save || emaRtt >= 450, remote = slow || emaRtt >= 150;
  if (!LIVE_VIEWS.has(S.view)) return Math.max(userMs, remote ? 10000 : 6000);
  return Math.max(userMs, slow ? 6000 : remote ? 4000 : 2000);
}
function schedulePoll(quick) {
  clearTimeout(pollTimer);
  if (document.hidden || !$('keybox').hidden || sessionExpired || feederStopped) return;
  if (!quick && window.V2 && window.V2.prefs && window.V2.prefs.autoRefresh === false) return;
  if (!quick && window.V2 && window.V2.isStaticToolView && window.V2.isStaticToolView()) {
    pollTimer = setTimeout(() => schedulePoll(), 5000);
    return;
  }
  pollTimer = setTimeout(() => { if (!document.hidden && $('keybox').hidden && !sessionExpired && !feederStopped) poll(); }, pollDelay(quick));
}
// a whole document (as sent, or a delta applied): prepared once, even if a selection delays its
// first paint. false: the page is being replaced (a newer lookout than this page's scripts).
function take(raw, force) {
  const sig = stateSig(raw);
  if (!(force || !D || !sig || sig !== lastStateSig)) return true;
  D = window.LOOKOUT_MODEL.load(raw);
  // If an intermediate cache served an older HTML after an upgrade, force one cache-busting reload.
  if (pageVer === null) pageVer = (document.querySelector('meta[name="lookout-version"]') || {}).content || '';
  if (pageVer && D.version && pageVer !== D.version) {
    let reloaded = null;
    try { reloaded = sessionStorage.getItem('lookout_reloaded_ver'); } catch (e) {}
    if (reloaded !== D.version) {
      try { sessionStorage.setItem('lookout_reloaded_ver', D.version); } catch (e) {}
      const u = new URL(location.href); u.searchParams.set('_v', D.version);
      pushStop(); location.replace(u.toString()); return false;
    }
  }
  apNote(D.ap); prep();
  const active = new Map();
  for (const d of D.devices) {
    const points = PM.sampleRates(deviceRates.get(d.mac) || [], d, D.ts);
    if (points.length) active.set(d.mac, points);
  }
  deviceRates = active;
  lastStateSig = sig; lastStateRendered = false;
  return true;
}
function paint() {
  if (!D || lastStateRendered) return;
  // don't wipe text the user is selecting to copy; a selection left behind (15 s untouched, or the tab
  // just came back) no longer holds the page still, or it would never update again
  const s = getSelection();
  const held = !!(s && !s.isCollapsed && $('main').contains(s.anchorNode) && Date.now() - selAt < SEL_HOLD);
  if (!held) render();
  lastStateRendered = !held;
}
async function poll(force) {
  if (busy || sessionExpired || feederStopped) return; busy = true;
  clearTimeout(pollTimer);
  const first = !D, t0 = Date.now();
  const prefetched = first && !force && window.__lkState ? window.__lkState : null;
  if (prefetched) window.__lkState = null;
  let staleFast = false, gotEv = null, again = false;
  try {
    const q = first ? { fast: 1 } : force ? null : { ev: lastRawEvents && lastEvRev ? lastEvRev : null, since: sinceOK() ? PM.stateId(rawDoc) || null : null };
    const quiet = es && Date.now() - esSeen >= PUSH_QUIET;
    const raw = await call('x', 'state', null, q, {
      rev: force ? null : lastStateRev,
      prefetched,
      onRev: r => { lastStateRev = r; },
      onMeta: m => { if (m && m.stale) staleFast = true; if (m && m.ev) gotEv = m.ev; if (m && m.push) pushOn = true; }
    });
    const rtt = Date.now() - t0;
    if (!prefetched) emaRtt = emaRtt ? emaRtt * 0.7 + rtt * 0.3 : rtt;
    lastPollAt = Date.now();
    failCount = 0;
    let doc = raw;
    if (raw !== null && raw.delta === 1) {
      // what changed since the document the page holds
      if (rawDoc && raw.to === PM.stateId(rawDoc)) doc = null;   // the stream got there first
      else {
        doc = rawDoc ? PM.applyDelta(rawDoc, raw) : null;
        // (asked again at once only when this request named a document: an answer to one that did
        // not cannot be a delta, and must not be asked for in a loop)
        if (!doc) { rawDoc = null; lastStateRev = null; again = !!(q && q.since); }
        else { if (raw.ev) lastEvRev = raw.ev; if (Array.isArray(doc.events)) lastRawEvents = doc.events; }
      }
    } else if (raw !== null && es && rawDoc && raw.router && rawDoc.router && raw.router.uptime_s < rawDoc.router.uptime_s) {
      doc = null;   // answered before the stream's last delta: the page already holds a newer document
    } else if (raw !== null) {
      if (Array.isArray(raw.events)) lastRawEvents = raw.events;
      else if (lastRawEvents) raw.events = lastRawEvents;
      if (gotEv) lastEvRev = gotEv;
      rawFullAt = Date.now();
    }
    if (doc !== null) {
      rawDoc = doc;
      // the router had news the open stream did not bring: it is not getting through
      if (quiet && es) { pushStop(); pushBad++; pushNext = Date.now() + 15000; }
      if (!take(doc, force)) { busy = false; return; }
      if (first && D && D.ts && Date.now() / 1000 - D.ts > 5) staleFast = true;
    }
    paint();
    setLive(false, 'Live');
    loadBg(staleFast);
    loadDeviceIcons();
    if (!again) pushStart();
  } catch (f) {
    if (f.status === 403 && f.code === 'setup') { busy = false; location.replace('setup.html' + location.hash); return; }
    if (f.status === 403 && f.code === 'feeder') { feederStopped = true; busy = false; feederPage(f.body && f.body.main, f.body && f.body.port); return; }
    if (f.kind !== 'auth' && f.kind !== 'session' && ++failCount > 1) setLive(true, f.code === 'collector not running' ? 'lookout stopped' : 'Reconnecting');
  }
  busy = false;
  if (again) return poll();   // a delta that did not fit: the whole document, now (rawDoc is gone, so no delta is asked for)
  schedulePoll(staleFast);
}
document.addEventListener('visibilitychange', () => { selAt = 0; if (!document.hidden && $('keybox').hidden && !sessionExpired && !feederStopped) poll(); else { pushStop(); clearTimeout(pollTimer); } });
addEventListener('online', () => { failCount = 0; if (!document.hidden && $('keybox').hidden && !sessionExpired && !feederStopped) poll(); });
document.addEventListener('selectionchange', () => { selAt = Date.now(); });

const byTraffic = (a, b) => ((b._s ?? b._t) - (a._s ?? a._t)) || a._c.label.localeCompare(b._c.label) || a.mac.localeCompare(b.mac);
// the device list is ordered by traffic, but holds its order while someone is using it so rows don't jump
// the list re-sorts by speed every poll, except while you're pointing at it or just touched/scrolled it
let ord = [], ordIdx = new Map(), usedAt = 0, overList = false, prepRev = 0;
const EMA = Object.create(null);
$('clist').addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') overList = true; });
let touchHold = false, tapStart = null, lastTapPick = 0;
$('clist').addEventListener('pointerleave', () => { overList = false; if (D && S.view === 'clients' && !touchHold) drawList(); });
['wheel', 'touchmove', 'keydown'].forEach(ev => $('clist').addEventListener(ev, () => { usedAt = Date.now(); if (ev === 'touchmove') tapStart = null; }, { passive: true }));
const clearTouchHold = () => { touchHold = false; tapStart = null; };
document.addEventListener('pointerup', clearTouchHold);
document.addEventListener('pointercancel', clearTouchHold);
$('clist').addEventListener('pointerdown', e => {
  usedAt = Date.now();
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (e.target.closest && e.target.closest('[data-quickblk], button, a, input')) { tapStart = null; return; }
  const row = e.target.closest && e.target.closest('li[data-device-mac], li[data-dev]');
  if (!row) { tapStart = null; return; }
  touchHold = true;
  tapStart = { mac: row.dataset.deviceMac || row.dataset.dev, x: e.clientX, y: e.clientY, t: Date.now() };
}, { passive: true });
$('clist').addEventListener('pointerup', e => {
  touchHold = false;
  if (!tapStart) return;
  const s = tapStart; tapStart = null;
  if (e.target.closest && e.target.closest('[data-quickblk], button, a, input')) return;
  if (Math.abs(e.clientX - s.x) <= 14 && Math.abs(e.clientY - s.y) <= 14 && (Date.now() - s.t) < 800 && s.mac) {
    lastTapPick = Date.now();
    pick(s.mac);
  }
});
$('clist').addEventListener('pointercancel', clearTouchHold);
$('clist').addEventListener('click', e => {
  if (e.target.closest && e.target.closest('[data-quickblk], button, a, input')) return;
  const row = e.target.closest && e.target.closest('li[data-device-mac], li[data-dev]');
  if (!row) return;
  e.stopPropagation();
  if (Date.now() - lastTapPick < 500) { e.preventDefault(); return; }
  const mac = row.dataset.deviceMac || row.dataset.dev;
  if (mac) pick(mac);
});
function prep() {   // UI-only derived fields on top of the view model: classification and smoothed speed
  prepRev++;
  identity.apply(D.devices.concat(D.offline));
  for (let i = 0; i < D.devices.length; i++) {
    const d = D.devices[i];
    d._t = (d.down_bps || 0) + (d.up_bps || 0);
    d._s = EMA[d.mac] = EMA[d.mac] == null ? d._t : EMA[d.mac] * .6 + d._t * .4;
  }
  for (let i = 0; i < D.offline.length; i++) D.offline[i]._t = 0;
  for (const mac in EMA) if (!D.byMac[mac]) delete EMA[mac];
  if (root.classList.contains('redact')) redactNames();
  if (!S.sel || !D.byMac[S.sel]) {
    let best = null;
    for (let i = 0; i < D.devices.length; i++) {
      const d = D.devices[i];
      if (!best || byTraffic(d, best) < 0) best = d;
    }
    S.sel = best?.mac || null;
  }
}

const setOn = (sel, f) => document.querySelectorAll(sel).forEach(b => { const on = f(b); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });

/* ---------- router health ---------- */
// one row per resource: k label, v text, p percent used (null = unknown), tip for Settings
const STIER = { flash: ['Flash storage', 'History and settings, kept across reboots.'], usb: ['USB storage', 'History and settings on the USB stick, kept across reboots.'], ram: ['RAM disk', 'Temporary storage held in memory. It is wiped when the router reboots.'] };
function healthRows(r) {
  const used = num(r.mem_total_bytes) && num(r.mem_avail_bytes) && r.mem_total_bytes > 0 ? r.mem_total_bytes - r.mem_avail_bytes : null, ct = r.conntrack;
  const part = (a, b) => num(a) && num(b) && b > 0 ? Math.min(100, Math.max(0, a / b * 100)) : null;
  return {
    cpu: { k: 'Processor', sk: 'Processor', v: num(r.cpu_pct) ? Math.round(r.cpu_pct) + '%' : '—', p: r.cpu_pct, tip: 'Load average. Above the number of cores means work is queueing.' },
    mem: { k: 'Memory', sk: 'Memory used', v: used != null ? `${mb(used)} of ${mb(r.mem_total_bytes)}` : '—', p: part(used, r.mem_total_bytes) },
    store: r.storage.filter(s => num(s.total_bytes)).map(s => { const [k, t0] = STIER[s.tier] || ['Storage', ''], tip = D.ap ? t0.replace('the router', 'the ' + BOX()) : t0, u = num(s.free_bytes) != null ? s.total_bytes - s.free_bytes : null;
      return { k, sk: k, tip: tip + (s.path ? ` ${s.path}` : ''), v: u == null ? '—' : s.tier === 'ram' ? `${mb(u)} of ${mb(s.total_bytes)}` : `${mb(s.free_bytes)} free of ${mb(s.total_bytes)}`, p: part(u, s.total_bytes) }; }),
    conn: { k: 'Connections', sk: 'Connections tracked', v: num(ct.count) && ct.max > 0 ? `${ct.count.toLocaleString()} of ${ct.max.toLocaleString()}` : '—', p: part(ct.count, ct.max),
      tip: D.has('flows') ? '' : esc(D.why('flows')) }
  };
}
const syncTxt = s => !s || !s.on ? (D.cap('sync').why === 'not_configured' ? 'Not set up' : 'Off') : s.err ? 'Uploads failing, retrying' : s.last_ok ? `On, last sent ${ago(s.last_ok)}` : 'On, nothing sent yet';
const ndTxt = r => { const n = r.self, ram = (n.collector_rss_bytes || 0) + (n.httpd_rss_bytes || 0) + (n.run_bytes || 0); const t = (r.storage.find(s => s.role === 'data') || {}).tier;
  return ram || n.data_bytes ? `${mb(ram)} RAM, ${mb(n.data_bytes || 0)} of ${t === 'usb' ? 'the USB stick' : t === 'ram' ? 'memory' : 'flash'}` : '—'; };

/* ---------- ad blocker ---------- */
const adPend = { on: null, at: 0 };  // show the toggle as flipped until the router confirms
function adState() {   // null: no ad blocker on this router
  const a = D.adblock; if (!a || !D.has('adblock')) return null;
  if (adPend.on != null && (a.on === adPend.on || Date.now() - adPend.at > 20000)) adPend.on = null;
  return adPend.on == null ? a : { ...a, on: adPend.on, busy: adPend.on && !a.count };
}
const AD_RO = 'Managed by AdGuard Home. Change it there; lookout only shows it.';
/* AdGuard Home in place of the built-in list: installed from the firmware's package feed by the router
   (adguard_install), taken back out (adguard_remove). AG.busy: which of the two is running */
const AG = { busy: null, until: null };
/* Read-only link, independent of the block list and DNS source. Only check on entry
   to Settings → Blocking (including after a failed check), never on the dashboard refresh tick. */
const linkAG = { data: null, uncertain: false, busy: '', error: '', visited: false, at: 0, epoch: 0 };
function agReason(code) {
  return ({
    adguard_internal: 'The router could not finish the check. Try again or check the router logs.',
    adguard_auth: 'Sign-in failed. Check the username and password before trying again.',
    adguard_wait: 'Too many sign-in attempts. Wait 15 minutes before trying again.',
    adguard_large: 'The server returned too much data to check its lists.',
    adguard_redirect: 'The server redirected the request. Finish setup or use its final web address.',
    adguard_unreachable: 'The router cannot reach the server. Check the address and port.',
    adguard_invalid: 'Check the web address and make sure the server has finished setup.',
    adguard_tls: 'Check that the certificate matches the address and the router trusts it.',
    adguard_no_curl: 'Install curl on the router to connect over HTTPS.',
    adguard_storage: 'The router could not read or save a valid connection. Check its storage.',
    adguard_unsupported: 'Connections are not available on access points.',
    adguard_busy: 'Another change is in progress. Try again shortly.'
  })[code] || 'Could not check the connection. Try again.';
}
// Match adguard_http.normalize before submitting. Only the router can check DNS.
function agAddress(url) {
  const m = /^(https?):\/\/([a-z0-9.-]+)(?::(\d{1,5}))?\/?$/i.exec(url);
  if (!m || url.length > 270) return false;
  const host = m[2].toLowerCase(), port = m[3];
  if (port && (+port < 1 || +port > 65535)) return false;
  if (m[1].toLowerCase() === 'http') return !!port && (host === 'localhost' || host === '127.0.0.1');
  const parts = host.split('.');
  if (host.length > 253 || parts.some(s => !s || s.length > 63 || s.startsWith('-') || s.endsWith('-'))) return false;
  if (!parts.every(s => /^(?:\d+|0x[0-9a-f]*)$/.test(s))) return true;
  if (parts.length !== 4 || !parts.every(s => /^(?:0|[1-9]\d{0,2})$/.test(s) && +s <= 255)) return false;
  const [a, b] = parts.map(Number);
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}
function agCredentials(user, password, url = '') {
  if (/^https:/i.test(url) && (!user || !password)) return 'Enter both a username and a password for HTTPS.';
  const bytes = s => new TextEncoder().encode(s).length;
  if (!!user !== !!password) return 'Enter both a username and a password, or leave both blank.';
  if (user.includes(':') || /[\x00-\x1f\x7f]/.test(user + password)) return 'Remove control characters and any colon in the username.';
  if (bytes(user) > 128 || bytes(password) > 512) return 'Use up to 128 bytes for the username and 512 for the password.';
  return '';
}
function agSummary(r) {
  if (r.state === 'absent') return 'View protection and blocklists without changing DNS.';
  if (r.state === 'interrupted') return r.retry
    ? 'Installation stopped before setup finished. You can retry the installation.'
    : 'Setup files remain from an earlier installation. Check them over SSH before retrying. See the recovery steps in the dashboard guide.';
  if (r.reason === 'adguard_binding') return 'The web interface uses a different address. Use HTTPS with a trusted certificate or let the server listen on 127.0.0.1.';
  const address = r.url ? ' · <span class="sen">' + esc(r.url) + '</span>' : '';
  if (r.state === 'detected' && !r.url) return 'Detected, but the web address is unknown. Choose Connect to enter it manually.';
  if (r.state === 'detected') return 'Detected' + address + '<br>Connect to check protection and blocklists without changing DNS.';
  if (r.state === 'unavailable') return 'Unavailable' + address + '<br>' + (r.reason === 'adguard_auth'
    ? 'Automatic checks paused. Reconnect with the current username and password.' : esc(agReason(r.reason)));
  const details = [];
  if (typeof r.protection === 'boolean') details.push('Protection ' + (r.protection ? 'on' : 'off'));
  if (typeof r.filtering === 'boolean') details.push('Filtering ' + (r.filtering ? 'on' : 'off'));
  for (const [k, label] of [['rules', 'rule'], ['lists', 'list']]) if (Number.isSafeInteger(r[k])) details.push(r[k].toLocaleString() + ' ' + label + (r[k] === 1 ? '' : 's'));
  return 'Connected' + address + (r.version ? ' · ' + esc(r.version) : '') + (details.length ? '<br>' + details.join(' · ') : '');
}
function closeAgForm() {
  $('agPassword').value = ''; $('agForm').reset(); $('agForm').hidden = true; $('agEdit').setAttribute('aria-expanded', 'false');
  $('agActions').hidden = false;
  linkAG.error = '';
  $('agError').textContent = '';
}
function resetAgLink() {
  linkAG.epoch++; linkAG.uncertain = false; linkAG.data = null; linkAG.busy = ''; linkAG.error = ''; linkAG.visited = false; linkAG.at = 0;
  closeAgForm(); $('agLink').hidden = true; put('agSummary', '');
}
const agActive = () => S.view === 'settings' && S.section === 'blocking' && !D.ap && !sessionExpired && $('keybox').hidden;
const agRetry = () => linkAG.data?.state === 'interrupted' && linkAG.data.retry === true;
const agCanInstall = () => agActive() && !linkAG.busy && !linkAG.error && (linkAG.data?.state === 'absent' || agRetry()) && $('agForm').hidden;
function drawAgLink(a) {
  if (!agActive() || (a?.managed && a.engine === 'adguard') || AG.busy) {
    if (!$('agLink').hidden || linkAG.data || linkAG.busy) resetAgLink();
    return;
  }
  if (!linkAG.visited) {
    linkAG.visited = true;
    if (linkAG.data?.reason !== 'adguard_auth' && (!linkAG.at || Date.now() - linkAG.at > 60000)) requestAgLink('status');
  }
  const { data, busy, error } = linkAG, state = data?.state;
  const saved = state === 'connected' || state === 'unavailable';
  const editing = !$('agForm').hidden;
  // An existing working probe already displays this server. Never hide a
  // separately saved login, even if the probe starts working later.
  const covered = a?.engine === 'adguard' && !a.msg && !saved && !editing && !error && state !== 'interrupted';
  $('agLink').hidden = state === 'managed' || state === 'unsupported' || covered;
  if ($('agLink').hidden) return;
  const compact = state === 'absent' && !editing && !error;
  $('agTitle').textContent = saved ? 'Read-only connection' : 'Existing DNS blocker';
  $('agInfo').hidden = compact;
  const previous = saved && data.url && error && editing && !linkAG.uncertain;
  put('agSummary', busy === 'status' ? 'Checking connection…'
    : linkAG.uncertain ? 'The request was interrupted. Refresh to confirm which connection is saved.'
    : previous ? 'Previous connection still saved · <span class="sen">' + esc(data.url) + '</span>'
    : data ? agSummary(data)
    : 'Status unknown. A verified connection will replace any saved connection.');
  $('agError').textContent = error;
  $('agEdit').hidden = (!data && busy === 'status') || agRetry();
  $('agEdit').textContent = saved ? 'Reconnect' : compact ? 'Connect existing DNS blocker' : 'Connect';
  $('agRefresh').hidden = compact || data?.reason === 'adguard_auth' || (!data && busy === 'status');
  $('agForget').hidden = !saved;
  $('agActions').hidden = editing || ($('agEdit').hidden && $('agForget').hidden && $('agRefresh').hidden);
  $('agForget').textContent = busy === 'disconnect' ? 'Disconnecting…' : 'Disconnect';
  $('agSave').textContent = busy === 'connect' ? 'Verifying…' : 'Verify and connect';
  for (const el of $('agLink').querySelectorAll('button,input')) el.disabled = !!busy;
}
async function requestAgLink(action, fields = {}, reconcile = false) {
  if (!agActive() || linkAG.busy) return;
  const epoch = linkAG.epoch;
  linkAG.busy = action; linkAG.error = '';
  if (action !== 'status' || reconcile) drawAdSettings();
  try {
    const r = await call('x', 'adguard_connection', { action, ...fields });
    if (epoch !== linkAG.epoch) return;
    if (!r?.ok || !['absent','detected','connected','unavailable','managed','unsupported','interrupted'].includes(r.state)) throw new Error();
    linkAG.data = r; linkAG.uncertain = false;
    if (!reconcile || $('agForm').hidden || ['unsupported','managed'].includes(r.state)) closeAgForm();
  } catch (f) {
    if (epoch !== linkAG.epoch) return;
    if (action !== 'status' && (f.kind === 'network' || f.kind === 'timeout')) {
      // The worker may have saved the change before its reply went missing.
      // Read once without resubmitting credentials or resetting the form.
      linkAG.uncertain = true; linkAG.busy = '';
      return requestAgLink('status', {}, true);
    }
    if (action === 'status') {
      if (linkAG.data?.state === 'connected' || linkAG.data?.state === 'unavailable') linkAG.uncertain = true;
      else linkAG.data = null;
    }
    linkAG.error = agReason(f.code);
  }
  if (epoch !== linkAG.epoch) return;
  linkAG.at = linkAG.error ? 0 : Date.now(); linkAG.busy = '';
  if (agActive()) {
    drawAdSettings();
    if (reconcile && !$('agForm').hidden) $('agPassword').focus();
    else if (action === 'connect' && linkAG.error && !$('agForm').hidden) $(linkAG.error === agReason('adguard_auth') ? 'agPassword' : 'agUrl').focus();
    else if (action !== 'status') $('agEdit').focus({ preventScroll: true });
  }
}
$('agRefresh').onclick = () => { requestAgLink('status'); drawAdSettings(); };
$('agEdit').onclick = () => {
  $('agUser').value = ''; $('agPassword').value = '';
  $('agUrl').value = linkAG.data?.url || ''; $('agHttp').hidden = location.protocol !== 'http:';
  $('agForm').hidden = false; $('agActions').hidden = true; $('agEdit').setAttribute('aria-expanded', 'true');
  linkAG.error = ''; drawAdSettings(); $('agUrl').focus();
};
$('agCancel').onclick = () => { closeAgForm(); drawAdSettings(); $('agEdit').focus(); };
$('agForm').onsubmit = e => {
  e.preventDefault();
  const url = $('agUrl').value.trim(), user = $('agUser').value, password = $('agPassword').value;
  const error = agCredentials(user, password, url) || (!agAddress(url) && agReason('adguard_invalid'));
  if (error) { linkAG.error = error; $('agError').textContent = error; return; }
  $('agPassword').value = '';
  requestAgLink('connect', { url, user, password });
};
$('agForget').onclick = async () => {
  const epoch = linkAG.epoch;
  const yes = await ask({ title: 'Disconnect this server?', ok: 'Disconnect',
    body: 'The router forgets the saved address and sign-in details. DNS and blocking settings stay the same.' });
  if (yes && epoch === linkAG.epoch) requestAgLink('disconnect');
};
window.addEventListener('pagehide', resetAgLink);

const MBs = b => `${Math.max(1, Math.round((b || 0) / 1048576))} MB`;
const AG_WHY = {
  flash: g => `Needs about ${MBs((g.installed || 0) + 8388608)} of free storage; this router has ${MBs(g.free)}.`,
  ram: () => 'Needs a router with at least 256 MB of memory.',
  firewall: () => "The router's firewall lets connections in from the internet, so it isn't offered.",
  dns_port: () => "Another DNS server already answers on this router, so it isn't offered.",
  port_3000: () => "Something on the router already uses port 3000, which AdGuard Home's page needs.",
  memory: g => `It needs about ${MBs(g.memNeed)} of free memory to install; this router has ${MBs(g.memFree)} free now.`
};
function agRows(a) {   // the Settings rows about AdGuard Home ('' when there is nothing to say)
  // after a switch the router restarts lookout: stay busy until it reports the other engine
  if (AG.busy && AG.until && ((AG.busy === 'install') === (a.engine === 'adguard') || Date.now() > AG.until)) AG.busy = AG.until = null;
  const g = a.adguard;
  if (a.engine === 'adguard' && a.managed) {
    const busy = AG.busy === 'remove';
    if (AG.busy === 'drop' && AG.until && (!a.extra_list || Date.now() > AG.until)) AG.busy = AG.until = null;
    const drop = AG.busy === 'drop';
    return (a.extra_list ? sRow('Extra list', `<button class="btn2 ghost" id="agDrop"${drop ? ' disabled' : ''}>${drop ? 'Removing' : 'Remove it'}</button>`, 'StevenBlack Unified, which earlier versions of lookout added. It repeats most of AdGuard Home\'s own list and uses about 50 MB of memory.', 'agextra') : '')
      + sRow('AdGuard Home', `<a href="${esc(a.link || '#')}" target="_blank" rel="noopener">Open ↗</a><button class="btn2 ghost" id="agPass">Copy password</button>`, 'Sign in to its page as lookout. Rules per device, its query log and more lists are set there.', 'agui')
      + `<div tabindex="0" data-k="agback" data-tip="Removes AdGuard Home and frees its storage. The built-in list and your allowed domains come back."><span class="k">Built-in list instead</span><span class="v"><button class="btn2 ghost" id="agRemove"${busy ? ' disabled' : ''}>${busy ? 'Switching back' : 'Switch back'}</button></span></div>`;
  }
  if (a.engine === 'adguard' || !g || (!agCanInstall() && AG.busy !== 'install')) return '';
  if (!g.can) return sRow('AdGuard Home', '<span class="dimv">Not available</span>', esc((AG_WHY[g.why] || (() => "This router can't run it."))(g)), 'agno');
  const busy = AG.busy === 'install';
  if (agRetry()) return sRow('Unfinished installation', '<button class="btn2 ghost" id="agInstall">Retry installation</button>', 'Finish setting up the package already on this router.', 'agoffer');
  return `<div tabindex="0" data-k="agoffer" data-tip="Blocks about 200,000 domains with its own list, and adds rules per device and its own query log. Uses about ${MBs(g.mem)} of memory and ${MBs(g.installed)} of storage."><span class="k">AdGuard Home</span><span class="v"><button class="btn2 ghost" id="agInstall"${busy || AG.busy ? ' disabled' : ''}>${busy ? 'Installing' : 'Switch to AdGuard Home'}</button></span></div>`;
}
async function agInstall() {
  const g = (D.adblock || {}).adguard; if (!g || !g.can || AG.busy || !agCanInstall()) return;
  const free = (b, what) => b ? `${MBs(what)}; ${MBs(b)} is free now.` : `${MBs(what)}.`;
  const yes = await ask({ title: agRetry() ? 'Retry installation?' : 'Switch to AdGuard Home?', ok: agRetry() ? 'Retry installation' : 'Install AdGuard Home',
    body: 'It takes over from the built-in list: about 200,000 domains blocked with its own list, rules per device and its own query log. The built-in list turns off.',
    list: [['Memory', `About ${free(g.memFree, g.mem)}`], ['Storage', agRetry() ? 'The package is already installed.' : free(g.free, g.installed)],
      ['Downloads', agRetry() ? 'About 5 MB each day for the list.' : `${MBs(g.download)} now from the OpenWrt package feed, then its list (about 5 MB) every day.`],
      ['Name lookups', "Every device's lookups go through it. They pause for a few seconds while it starts."],
      ['Switching back', 'Here, at any time. It removes AdGuard Home and frees its memory and storage; the built-in list and your allowed domains come back.']] });
  if (!yes || !agCanInstall()) return;
  AG.busy = 'install'; drawAdSettings(); toast('Installing AdGuard Home. This can take a minute or two.');
  try { await call('x', 'adguard_install', {}, undefined, { long: true }); toast('AdGuard Home is on. Copy password signs you in to its page.'); AG.until = Date.now() + 60000; }
  catch (f) { failed(f, "Couldn't switch to AdGuard Home."); AG.busy = null; }
  drawAdSettings();
}
async function agRemove() {
  if (AG.busy) return;
  const yes = await ask({ title: 'Switch back to the built-in list?', ok: 'Switch back', danger: true,
    body: 'AdGuard Home is removed with its settings and lists, and the built-in list blocks again. Name lookups pause for a few seconds.' });
  if (!yes) return;
  AG.busy = 'remove'; drawAdSettings();
  try { await call('x', 'adguard_remove', {}, undefined, { long: true }); toast('Back on the built-in list'); AG.until = Date.now() + 60000; }
  catch (f) { failed(f, "Couldn't switch back."); AG.busy = null; }
  drawAdSettings();
}
async function agDrop() {
  if (AG.busy) return;
  AG.busy = 'drop'; drawAdSettings();
  // stays Removing until the router reports the list gone (its next read, a few seconds)
  try { await call('x', 'adguard_drop_list', {}); toast("Removed. AdGuard Home's memory goes down over the next few minutes."); AG.until = Date.now() + 30000; }
  catch (f) { failed(f, "Couldn't remove the list."); AG.busy = null; }
  drawAdSettings();
}
// the password is shown, selected, before it is copied: Copy is then a fresh click, which browsers
// over plain http need, and it can still be copied by hand if the browser refuses
async function agPass() {
  let r; try { r = await call('x', 'adguard_login', {}); } catch (f) { failed(f); return; }
  const yes = await ask({ title: 'Sign-in for AdGuard Home', body: 'User name: lookout. Password:', input: true, value: r.pass, max: 64, label: 'Password', ok: 'Copy password' });
  if (yes) await copyText(r.pass, 'Password copied. The user name is lookout.');
}
// a card for a feature this router can't provide: the card keeps its title and says why (caps.<f>.why)
function offCard(el, title, why, gone) {
  el = typeof el === 'string' ? $(el) : el; el.hidden = !!gone; if (gone) return true;
  const off = !!why; el.classList.toggle('off', off);
  let n = el.querySelector(':scope > .capnote'); if (!off) { if (n) n.remove(); return off; }
  if (!n) { n = document.createElement('div'); n.className = 'capnote'; el.prepend(n); }
  put(n, `<div class="th"><h2>${esc(title)}</h2></div><div class="wait"><div class="xbig">Not available</div><div class="sub">${esc(why)}</div></div>`);
  return off;
}
const adDomains = a => `${(a.count || 0).toLocaleString()} domains${a.updated ? `, list updated ${ago(a.updated)}` : ''}`;
const sRow = (k, v, tip, id) => `<div${tip ? ` tabindex="0" data-k="${id}" data-tip="${tip}"` : ''}><span class="k">${k}</span><span class="v">${v}</span></div>`;   // data-k lets keep() give focus back
const sSt = (k, t) => `${SI(k)}<span>${t}</span>`;
const adUpd = { at: 0, focus: false };   // Update now: show it as running for a few seconds even if the router finishes between two refreshes
function drawAdSettings() {
  const a = adState(), q = D.dns.today;
  drawAgLink(a);
  offCard($('adOn2').closest('.card2'), 'Ad blocker', a ? '' : D.why('adblock'), apOff('adblock')); offCard($('allowForm').closest('.card2'), 'Allowed domains', a ? '' : D.why('adblock'), apOff('adblock'));
  $('sDeny').hidden = !a?.managed || a.engine === 'adguard';
  if (!a) return;
  const loading = a.on && a.busy && !a.count, busy = a.busy || Date.now() - adUpd.at < 4000, ro = !a.managed; $('adOn2').checked = a.on; $('adOn2').disabled = ro;
  $('allowForm').hidden = ro;
  if (!a.on) put('sAdTop', `<div class="xstat"><div class="xbig xstate">Off</div><div class="sub">Blocks ads, trackers and malware sites for every device on your network.</div></div>`);
  else if (loading) put('sAdTop', `<div class="xstat"><div class="xbig xstate">Starting</div><div class="sub">Downloading the block list. This takes a few seconds.</div></div>`);
  else { const pct = q.queries ? a.blocked_today / q.queries * 100 : 0;
    put('sAdTop', `<div class="duo"><div class="xstat"${a.blocked_today && q.queries ? ` tabindex="0" data-k="today" data-tip="${pct < 10 ? pct.toFixed(1) : Math.round(pct)}% of today's ${q.queries.toLocaleString()} lookups"` : ''}><div class="k">Blocked today</div><div class="xbig">${(a.blocked_today || 0).toLocaleString()}</div></div>
      <div class="xstat"><div class="k">Domains on the list</div><div class="xbig">${(a.count || 0).toLocaleString()}</div></div></div>`); }
  const ae = document.activeElement, upd = ae && ae.id === 'adUpdate' || adUpd.focus && !busy && S.view === 'settings' && (!ae || ae === document.body);   // a disabled button drops focus; hand it back
  if (!busy) adUpd.focus = false;
  if (put('sAdKv', (a.on && !loading ? sRow('Status', sSt('ok', 'On')) : '')
    + (ro ? sRow('Managed by', '<span>AdGuard Home</span>', AD_RO, 'ro')
      : (a.engine === 'adguard' ? ((ls => sRow(ls.length > 1 ? 'Block lists' : 'Block list', `<span>${esc(ls.join(', ') || 'None turned on')}</span>`, `AdGuard Home refreshes ${ls.length > 1 ? 'them' : 'it'} every day.`, 'list'))(a.extra_list ? a.lists.filter(n => n !== 'StevenBlack Unified') : a.lists))
        : sRow('Block list', `<a href="https://github.com/StevenBlack/hosts" target="_blank" rel="noopener">StevenBlack Unified ↗</a>`, 'Ads and malware. Refreshed daily around 4 AM.', 'list'))
      + `<div><span class="k">List updated</span><span class="v"><span${a.updated && !busy ? '' : ' class="dimv"'}>${busy ? 'Updating' : a.updated ? esc(ago(a.updated)) : 'Not yet'}</span><button class="btn2 ghost" id="adUpdate"${busy ? ' disabled' : ''}>${busy ? 'Updating' : 'Update now'}</button></span></div>`
      + (a.engine !== 'adguard' ? sRow('Router memory', '<span>About 17 MB while on</span>') : a.rss ? sRow('Router memory', `<span>About ${MBs(a.rss)} while on</span>`) : ''))
    + agRows(a)) && upd && $('adUpdate')) $('adUpdate').focus({ preventScroll: true });
  put('sAdMsg', a.msg ? esc(a.msg) : '');
  put('denyList', a.deny.map(d => `<li><span class="dm sen">${esc(d)}</span><button class="btn2 ghost" data-undeny="${esc(d)}" aria-label="Remove ${esc(d)}">Remove</button></li>`).join(''));
  $('denyList').hidden = !a.deny.length;
  const l = a.allow || [];
  put('alNote', ro ? 'set in AdGuard Home' : l.length ? `${plural(l.length, 'domain')}, never blocked` : 'never blocked');
  put('allowList', l.map(d => `<li><span class="dm" data-tip="${esc(esc(d))}">${esc(d)}</span>${ro ? '' : `<button class="btn2 ghost" data-unallow="${esc(d)}" aria-label="Block ${esc(d)} again">Block again</button>`}</li>`).join(''));
  $('allowList').hidden = !l.length; $('allowNone').hidden = !!l.length; put('allowNone', ro ? esc(AD_RO) : 'None yet.');
}
async function toggleAd(on) {
  adPend.on = on; adPend.at = Date.now(); drawAd(); drawAdSettings();
  try { await call('x', 'adblock', { on }); toast(on ? 'Ad blocker turned on' : 'Ad blocker turned off'); }
  catch (f) { adPend.on = null; failed(f, "Couldn't change the ad blocker."); }
  drawAd(); drawAdSettings();
}
const DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
async function allowDomain(d, allow) {
  const a = D.adblock || {};
  if (allow && a.deny?.includes(d)) return toast('Remove this domain from Blocked domains first.', 'bad');
  try {
    await call('x', 'adblock_allow', { domain: d, allow });
    a.allow = (a.allow || []).filter(x => x !== d).concat(allow ? [d] : []);
    if (allow) a.top = (a.top || []).filter(x => x[0] !== d);
    toast(allow ? `${d} is allowed` : `${d} is blocked again`);
  } catch (f) { failed(f); }
  drawAd(); drawAdSettings();
}

/* ---------- Home ---------- */
/* write only when something changed, so a 2 s refresh touches a handful of nodes */
/* download / upload arrows drawn like the icon set, not font glyphs */
const ADN = '<svg class="arr" viewBox="0 0 24 24" aria-label="down"><path d="M12 4v15M5.5 13l6.5 6.5 6.5-6.5"/></svg>', AUP = '<svg class="arr" viewBox="0 0 24 24" aria-label="up"><path d="M12 20V5M5.5 11 12 4.5l6.5 6.5"/></svg>';
const put = (el, h) => { el = typeof el === 'string' ? $(el) : el; if (el.__h !== h) { el.innerHTML = h; el.__h = h; return true; } return false; };
const setTxt = (el, t) => { el = typeof el === 'string' ? $(el) : el; if (el.textContent !== t) el.textContent = t; };
const setTip = (el, t) => { el = typeof el === 'string' ? $(el) : el; if (el.dataset.tip !== t) el.dataset.tip = t; };
const setHid = (el, h) => { el = typeof el === 'string' ? $(el) : el; h = !!h; if (el.hidden !== h) el.hidden = h; };
const nowS = () => Date.now() / 1000;
const SI = k => window.LOOKOUT_KIT.SI[k];   // status glyphs (kit.js)
// a request that failed: say why, unless it was a sign-in (the sign-in box is already showing)
const failed = (f, what = "That didn't work.", own) => { const t = say(f, own); if (t) toast(`${what} ${t}`, 'bad'); };
const SW = { ok: 'OK', slow: 'Needs a look', drop: 'Problem', off: 'Off' };
const gl = k => `<span class="gl">${SI(k)}<span class="sr">${SW[k]}: </span></span>`;
const clk = ts => { const d = new Date(ts * 1000), h = d.getHours(); return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
const hourLb = ts => { const h = new Date(ts * 1000).getHours(); return `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`; };
const dayLb = ts => new Date(ts * 1000).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const durH = s => { s = Math.max(0, Math.floor(s)); const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`; };
const SPK = h => `<svg viewBox="0 0 100 ${h}" preserveAspectRatio="none" aria-hidden="true"><polygon/><polyline/></svg><i></i>`;
function sparkInto(box, a, lo) {
  a = (a || []).filter(num);
  const vis = a.length > 1 ? '' : 'hidden';
  if (box.style.visibility !== vis) box.style.visibility = vis;
  if (a.length < 2) { box.__sp = ''; return; }
  let els = box.__spEl;
  if (!els || !els.poly.isConnected) {
    const svg = box.querySelector('svg');
    els = box.__spEl = { H: +svg.getAttribute('viewBox').split(' ')[3], poly: box.querySelector('polyline'), pgon: box.querySelector('polygon'), dot: box.querySelector('i') };
    box.__sp = '';
  }
  const sig = `${lo ?? ''}|${a.join(',')}`;
  if (box.__sp === sig) return;
  box.__sp = sig;
  let m = .001, mn = lo == null ? 0 : lo;
  for (let i = 0; i < a.length; i++) {
    if (a[i] > m) m = a[i];
    if (lo != null && a[i] < mn) mn = a[i];
  }
  const W = 100, H = els.H, span = m - mn || 1, y = v => H - 2 - (v - mn) / span * (H - 6);
  const pts = new Array(a.length);
  for (let i = 0; i < a.length; i++) pts[i] = `${(i / (a.length - 1) * W).toFixed(2)},${y(a[i]).toFixed(1)}`;
  const p = pts.join(' ');
  els.poly.setAttribute('points', p); els.pgon.setAttribute('points', `0,${H} ${p} ${W},${H}`);
  els.dot.style.top = (y(a[a.length - 1]) / H * 100) + '%';
}
const crashList = () => D.events.filter(e => e.who === 'router' && e.kind === 'crash' && nowS() - e.ts < 86400).sort((a, b) => b[0] - a[0]);
/* the cause is read out of the crash event's own text ("Kernel crash in the Wi-Fi driver (<module>), function ..."); no match, no claim */
// (escaped text: a number keeps its unit on the same line, "-69 dBm" never wraps before "dBm")
const unitNb = h => h.replace(/(\d) (dBm|GHz|MHz|Mbps|ms|s|min)\b/g, '$1&nbsp;$2');
const crashWhy = e => { const m = /crash in (?:the )?(.+?)(?:,| function\b|\.\s|\.$|$)/i.exec(e && e.text || ''); return m && m[1] ? m[1].trim() : ''; };

/* 1. router card: the answer first, then what the line is doing, then identity */
function drawHero() {
  const ap = D.ap, u = D.uplink || {};
  // an access point's third ping goes to the main router, which answers with the internet down: it does not count towards the verdict
  const w = D.wan, r = D.router, L = w.latency_ms, ls = (ap ? [L.cloudflare, L.google] : [L.cloudflare, L.google, L.isp]).filter(num).sort((a, b) => a - b), med = ls.length ? ls[Math.floor(ls.length / 2)] : null;
  const st = med == null ? 'drop' : med > 60 ? 'slow' : 'ok', sp = w.spark_down_mbps;
  put('gName', esc(r.model || 'Router')); put('gSub', `${D.bridge ? 'Bridge mode · ' : ap ? 'Access point · ' : ''}up ${esc(durH(r.uptime_s || 0))}`);
  if (D.bridge) {
    // no route out of a bridge, so no ping: what passes through its line port says whether the line works
    // a quiet moment is not a fault: idle only when nothing passed in the whole recent window, and then grey
    const flow = (w.down_bps || 0) + (w.up_bps || 0) > 0 || (w.spark_down_mbps || []).some(v => v > 0), fb = flow ? 'ok' : 'off';
    put('hNum', `${mbps(w.down_bps || 0)}<small>Mbps down</small>`);
    setTip('hNum', 'Download speed of the whole home, measured where the internet line enters this modem.');
    put('hCap', `<span>${gl(fb)}<b>${flow ? 'Internet traffic is passing through' : 'No internet traffic right now'}</b></span>`);
  } else {
  put('hNum', med == null ? '—<small>no ping reply</small>' : `${Math.round(med)}<small>ms ping</small>`);
  setTip('hNum', ap ? 'The slower of the two internet ping times below, measured from this access point every few seconds.' : 'The middle of the three ping times below, measured from the router every few seconds.');
  put('hCap', `<span>${gl(st)}<b>${st === 'drop' ? (ap && !num(L.isp) ? 'Main router is not answering' : 'Internet looks down') : st === 'slow' ? 'Internet is up, but slow to answer' : 'Internet is working'}</b></span>`
    );   // crashes are told once, in Router health just below
  }
  const lt = v => num(v) ? Math.round(v) + ' ms' : '—';
  setHid('hPings', !!D.bridge);
  const pings = [
    ['cloudflare', 'Cloudflare', '1.1.1.1', L.cloudflare, appTile('Cloudflare', 11, 'mini')],
    ['google', 'Google', '8.8.8.8', L.google, appTile('Google', 11, 'mini')],
    ap ? ['isp', 'Main router', esc(u.gateway_ip4 || 'the router that connects to the internet'), L.isp, svgI('gw', 15)]
       : ['isp', esc(ispShort()), `the first hop in ${D.isp ? esc(D.isp) + "'s" : 'your provider’s'} network`, L.isp, ispTile(11)]
  ];
  const actDns = !ap && !D.bridge ? dnsProvider() : null;
  const actIdx = actDns ? pings.findIndex(p => p[0] === actDns) : -1;
  if (actIdx > 0) pings.unshift(pings.splice(actIdx, 1)[0]);
  put('hPings', D.bridge ? '' : pings.map(([id, n, to, v, tile]) =>
    `<span tabindex="0" data-tip="${n}, ${to}: ${num(v) ? v.toFixed(1) + ' ms' : 'no reply'}${id === actDns ? ' (active DNS)' : ''}" aria-label="${n} ${lt(v)}">${tile}${lt(v)}</span>`).join(''));
  const fmtRateUnit = bps => {
    const v = Number(bps) || 0;
    if (v >= 1e6) return { val: mbps(v), unit: 'Mbps' };
    if (v > 0) return { val: v >= 1e5 ? Math.round(v / 1e3).toString() : (v / 1e3).toFixed(v >= 1e4 ? 0 : 1), unit: 'Kbps' };
    return { val: '0', unit: 'Mbps' };
  };
  const dnR = fmtRateUnit(w.down_bps || 0), upR = fmtRateUnit(w.up_bps || 0);
  const useKbps = dnR.unit === 'Kbps' || upR.unit === 'Kbps';
  const showUnit = (w.down_bps || 0) >= 1e6 || (w.up_bps || 0) >= 1e6 ? 'Mbps' : (useKbps ? 'Kbps' : 'Mbps');
  put('hDn', showUnit === 'Kbps' ? dnR.val : mbps(w.down_bps || 0));
  put('hUp', showUnit === 'Kbps' ? upR.val : mbps(w.up_bps || 0));
  const hNowLbl = document.querySelector('.hnow .row .note');
  const hUnitEl = document.querySelector('.hnow .hrate small');
  if (hUnitEl) hUnitEl.textContent = showUnit;
  const ageS = w.speed_ts ? Math.max(0, Math.floor(Date.now() / 1000 - Number(w.speed_ts))) : 0;
  if (hNowLbl) hNowLbl.textContent = (w.speed_ts && ageS > 15) ? `Right now · stale (${ageS}s)` : 'Right now';
  const hSpark = $('hSpark');
  sparkInto(hSpark, sp);
  let spMax = 0;
  for (let i = 0; i < sp.length; i++) if (sp[i] > spMax) spMax = sp[i];
  const peakMbps = Math.max(spMax, (Number(w.peak_down_bps) || 0) / 1e6);
  const srcNote = w.speed_src ? ` · ${w.speed_src}` : '';
  setTip(hSpark, sp.length > 1 ? `Download over the last ${sp.length} samples, peak ${peakMbps.toFixed(1)} Mbps${srcNote}` : '');
  const c = r.conntrack.count, today = `<span class="v tnum">${bytes((w.today_rx_bytes || 0) + (w.today_tx_bytes || 0))}</span>`, since = `Since midnight: ↓ ${bytes(w.today_rx_bytes || 0)} ↑ ${bytes(w.today_tx_bytes || 0)}`;
  // an access point: what passed through it (its uplink port, or its Wi-Fi when the port is not known), and where the main router is
  put('hKv', D.bridge ? `<div tabindex="0" data-tip="${since}. Counted where the internet line enters this modem${u.ifname ? ' (' + esc(u.ifname) + ')' : ''}: every device's internet traffic."><span class="k">Internet today</span>${today}</div>
    <div><span class="k">Online here</span><span class="v tnum">${plural(localDevs().length, 'device')}</span></div>
    <div><span class="k">Router</span><span class="v sen tnum">${esc(u.gateway_ip4 || 'connected by cable')}</span></div>
    <div><span class="k">This modem</span><span class="v sen tnum">${esc(u.ip4 || r.lan_ip || '—')}</span></div>`
    : ap ? `<div tabindex="0" data-tip="${since}. ${u.counted === 'wifi' ? 'Counted on the Wi-Fi radios, so devices on a cable are left out.' : `Counted on ${u.ifname ? 'port ' + esc(u.ifname) + ', ' : ''}the link to the main router.`}"><span class="k">${u.counted === 'wifi' ? 'Over Wi-Fi today' : 'Through this access point today'}</span>${today}</div>
    <div><span class="k">Online here</span><span class="v tnum">${plural(localDevs().length, 'device')}</span></div>
    <div><span class="k">Main router</span><span class="v sen tnum">${esc(u.gateway_ip4 || '—')}</span></div>
    <div><span class="k">This access point</span><span class="v sen tnum">${esc(u.ip4 || r.lan_ip || '—')}</span></div>`
    : `<div tabindex="0" data-tip="${since}"><span class="k">Data used today</span>${today}</div>
    <div><span class="k">Online</span><span class="v tnum">${plural(D.devices.length, 'device')}${num(c) ? `, ${c >= 1e4 ? (c / 1e3).toFixed(1) + 'k' : c.toLocaleString()} conns` : ''}</span></div>
    <div><span class="k">${ispTile(11)}${esc(ispName())}</span><span class="v"><a href="https://speed.cloudflare.com/" target="_blank" rel="noopener">Speedtest ↗</a></span></div>
    <div><span class="k">WAN IP</span><span class="v sen tnum">${esc(w.ip4 || '—')}</span></div>
    <div><span class="k">LAN IP</span><span class="v sen tnum">${esc(r.lan_ip || '—')}</span></div>`);
  put('hFoot', [r.firmware, r.soc].filter(Boolean).map(esc).join(' · '));
}

/* 2. traffic chart (canvas) */
const HR = { h1: [60, 60, 'Last hour'], d1: [144, 600, 'Last 24 hours'], w1: [168, 3600, 'Last 7 days'], m1: [120, 21600, 'Last 30 days'] };
const G = {};   // geometry of the last draw, for hover
const dashV = $('v-dash'), cv = $('cCv'), xtip = $('xtip');
const cssv = n => getComputedStyle(dashV).getPropertyValue(n).trim() || getComputedStyle(root).getPropertyValue(n).trim();
const rgba = (hex, a) => { const m = hex.replace('#', ''), n = parseInt(m.length === 3 ? m.replace(/./g, '$&$&') : m, 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };
function hser() {
  const N = HR[S.range][0], h = D.history[S.range], cut = a => a.slice(-N), s = S.series;
  if (s === 'flows') return [{ k: 'd', a: cut(h.c), col: '--cat-1', name: 'Open connections', unit: '', fill: true }];
  if (s === 'wifi') return [{ k: 'd', a: cut(h.w), col: '--cat-3', name: 'Wi-Fi to devices', unit: 'Mbps', fill: true }];
  return [{ k: 'd', a: cut(h.d), col: '--cat-1', name: 'Download', unit: 'Mbps', fill: true }, { k: 'u', a: cut(h.u), col: '--cat-2', name: 'Upload', unit: 'Mbps' }];
}
const cTabChips = [...document.querySelectorAll('#cTab .chip')];
function drawChartHead() {
  if ((S.series === 'flows' && !D.has('flows')) || (S.series === 'wifi' && !wifiAny())) S.series = 'wan';
  const wifiOnly = D.ap && D.uplink && D.uplink.counted === 'wifi';   // then the first series already is the Wi-Fi
  if (S.series === 'wifi' && wifiOnly) S.series = 'wan';
  const hasFlows = D.has('flows'), hasWifi = wifiAny(), wn = wanName();
  let visTabs = 0;
  for (let i = 0; i < cTabChips.length; i++) {
    const b = cTabChips[i], s = b.dataset.s;
    const hid = (s === 'flows' && !hasFlows) || (s === 'wifi' && (!hasWifi || wifiOnly));
    if (b.hidden !== hid) b.hidden = hid;
    if (!hid) visTabs++;
    if (s === 'wan' && b.textContent !== wn) b.textContent = wn;
    const on = s === S.series;
    b.classList.toggle('on', on);
    const ap = String(on);
    if (b.getAttribute('aria-pressed') !== ap) b.setAttribute('aria-pressed', ap);
  }
  setHid('cTab', visTabs < 2);   // one choice is no choice
  setTxt('cH2', wifiOnly ? 'Wi-Fi traffic' : 'Traffic');
  const [N, step, name] = HR[S.range], tt = D.history.totals[S.range], ser = hser(), a = ser[0].a, r = D.router, w = D.wan, ct = r.conntrack;
  setTxt($('cRange').children[1], name);
  // a young install has less than the full range: say how much the total really covers
  const low = !tt || tt.span_s >= N * step * .95 ? name.toLowerCase() : tt.span_s < 7200 ? `last ${Math.max(1, Math.round(tt.span_s / 60))} min` : tt.span_s < 172800 ? `last ${Math.round(tt.span_s / 3600)} h` : `last ${(tt.span_s / 86400).toFixed(1)} days`;
  const dt = '<span class="dt"> · </span>', when = t => S.range === 'h1' || S.range === 'd1' ? clk(t) : dayLb(t);
  let pk = ''; if (a.length) { const m = Math.max(...a), t = nowS() - (a.length - 1 - a.indexOf(m)) * step; pk = `${dt}peak ${m.toLocaleString()}${S.series === 'flows' ? '' : ' Mbps'} at ${when(t)}`; }
  if (S.series === 'flows') { put('cBig', num(ct.count) ? ct.count.toLocaleString() : '—'); put('cSub', `connections open now${ct.max > 0 ? ` of ${ct.max.toLocaleString()} allowed` : ''}${pk}`); }
  else if (S.series === 'wifi') { put('cBig', tt && num(tt.wifi_bytes) ? bytes(tt.wifi_bytes) : '—'); put('cSub', `sent to Wi-Fi devices in the ${low}${pk}`); }
  else if (tt) { put('cBig', bytes(tt.rx_bytes + tt.tx_bytes)); put('cSub', `in the ${low}${dt}${ADN}${bytes(tt.rx_bytes)} ${AUP}${bytes(tt.tx_bytes)}${pk}`); }
  else { put('cBig', bytes((w.today_rx_bytes || 0) + (w.today_tx_bytes || 0))); put('cSub', `today${pk}`); }
  const lg = ser.map(s => [s.k, s.name, s.col, '']); if (S.series !== 'flows' && D.has('flows')) lg.push(['c', 'Connections', '--cat-o', 'bar']);
  put('cLeg', lg.map(([k, n, c, cls]) => `<button class="lgt" data-k="${k}" aria-pressed="${S.show[k]}" style="--c:var(${c})"><i class="${cls}"></i>${n}</button>`).join(''));
}
function drawChart() {
  const box = $('cPlot'), W = box.clientWidth, H = box.clientHeight; if (!W || !D) return;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const [N, step, name] = HR[S.range], h = D.history[S.range], conn = S.series === 'flows', all = hser(), ser = all.filter(s => S.show[s.k]), cc = h.c.slice(-N), now = nowS();
  const strip = !conn && S.show.c && cc.length > 1 && D.has('flows');
  const tt = D.history.totals[S.range], spanS = (N - 1) * step;
  const crashEvs = [];
  for (let i = 0; i < D.events.length; i++) {
    const e = D.events[i];
    if (e.who === 'router' && e.kind === 'crash' && now - e.ts < spanS) crashEvs.push(e);
  }
  const cKey = `${W}x${H}@${dpr}|${root.dataset.theme}|${S.range}|${S.series}|${S.hi ?? ''}|${+S.show.d}${+S.show.u}${+S.show.c}|${+D.has('flows')}|${wanName()}|${Math.floor(now / 60)}|${tt ? `${tt.rx_bytes},${tt.tx_bytes}` : ''}|${crashEvs.map(e => e.ts).join(',')}|${all.map(s => s.a.join(',')).join(';')}|${strip ? cc.join(',') : ''}`;
  if (cv.__ck === cKey) return;
  cv.__ck = cKey;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
  const L = 0, R = 40, T = 28, B = 22, SH = strip ? 44 : 0, y0 = H - B - SH - (strip ? 14 : 0), x1 = W - R;
  const cs = getComputedStyle(dashV), rcs = getComputedStyle(root);
  const gv = n => cs.getPropertyValue(n).trim() || rcs.getPropertyValue(n).trim();
  const t3 = gv('--t3'), t1 = gv('--t1'), hair = gv('--hair'), tile = gv('--tile'), font = gv('--font') || 'Inter, sans-serif';
  let maxVal = 10;
  for (let i = 0; i < ser.length; i++) {
    const a = ser[i].a;
    for (let j = 0; j < a.length; j++) if (a[j] > maxVal) maxVal = a[j];
  }
  const max = maxVal * 1.12, pow = 10 ** Math.floor(Math.log10(max / 4));
  const stp = [1, 2, 5, 10].map(m => m * pow).find(s => max / s <= 4), top = Math.ceil(max / stp) * stp;
  const x = i => L + 4 + (i / (N - 1)) * (x1 - L - 8), y = v => T + (y0 - T) * (1 - v / top);
  let maxLen = strip ? cc.length : 1;
  for (let i = 0; i < all.length; i++) if (all[i].a.length > maxLen) maxLen = all[i].a.length;
  Object.assign(G, { N, step, x, y, x1, y0, ser, strip, cc, lo: N - maxLen });
  c.font = `11px ${font}`; c.textBaseline = 'middle';
  // one axis: subtle hairline dashed grid, labels in the right gutter
  c.setLineDash([2, 4]);
  for (let v = 0; v <= top + stp / 2; v += stp) { const yy = Math.round(y(v)) + .5; c.strokeStyle = v === 0 ? hair : rgba(t3, .22); c.lineWidth = 1; c.beginPath(); if (v === 0) c.setLineDash([]); c.moveTo(L, yy); c.lineTo(x1, yy); c.stroke(); if (v === 0) c.setLineDash([2, 4]);
    c.fillStyle = t3; c.textAlign = 'left'; c.fillText(v >= 1e4 ? v / 1e3 + 'k' : String(+v.toFixed(1)), x1 + 8, yy); }
  c.setLineDash([]);
  c.textAlign = 'right'; c.fillStyle = t3; c.fillText(conn ? 'Open' : 'Mbps', W, 8);
  const xl = S.range === 'h1' ? ['60 min ago', '45', '30', '15', 'Now'] : S.range === 'd1' ? [0, 1, 2, 3].map(i => hourLb(now - (4 - i) * 21600)).concat('Now')
    : S.range === 'w1' ? ['7 days ago', '5 d', '3.5 d', '2 d', 'Now'] : ['30 days ago', '22 d', '15 d', '7 d', 'Now'];
  xl.forEach((t, i) => { c.textAlign = i === 0 ? 'left' : i === 4 ? 'right' : 'center'; c.fillStyle = i === 4 ? t1 : t3; c.fillText(t, i === 0 ? L : i === 4 ? x1 : x(i / 4 * (N - 1)), H - 8); });
  // connections: its own small panel under the chart, sharing the time axis (no second y-axis on the main plot)
  if (strip) { const cm = Math.max(...cc, 1), sy = H - B, bw = Math.max(1.5, Math.min(4, (x1 - L) / N * .5)), o = N - cc.length;
    c.fillStyle = gv('--cat-o'); cc.forEach((v, i) => { if (!v) return; const hh = Math.max(2, (SH - 16) * v / cm); c.beginPath(); if (c.roundRect) c.roundRect(x(i + o) - bw / 2, sy - hh, bw, hh, bw / 2); else c.rect(x(i + o) - bw / 2, sy - hh, bw, hh); c.fill(); });
    c.fillStyle = t3; c.textAlign = 'left'; c.fillText('Open connections', L, sy - SH + 6); c.fillText(cm >= 1e3 ? (cm / 1e3).toFixed(1) + 'k' : cm, x1 + 8, sy - (SH - 16)); }
  // crash markers: a dashed line down the plot, glyph on top (the glyph is a real button over the canvas)
  const marks = crashEvs.map(e => [e, Math.round(x((N - 1) * (1 - (now - e.ts) / spanS))) + .5]);
  if (marks.length) {
    const dropCol = rgba(gv('--drop'), .7);
    marks.forEach(([, xx]) => { c.strokeStyle = dropCol; c.setLineDash([3, 3]); c.beginPath(); c.moveTo(xx, 22); c.lineTo(xx, y0); c.stroke(); c.setLineDash([]); });
  }
  const mk = marks.map(([e]) => e.ts).join(), mtip = e => { const why = crashWhy(e); return `<b>${Box()} crashed</b> at ${clk(e.ts)}, ${esc(ago(e.ts))}.${why ? ` ${esc(why.replace(/^./, s => s.toUpperCase()))}.` : ''} Details in Logs.`; };
  if (box.__m !== mk) { box.__m = mk; box.querySelectorAll('.mark').forEach(n => n.remove());
    if (marks.length) box.insertAdjacentHTML('beforeend', marks.map(([e]) => `<button class="mark" data-go="logs" data-lf="crash" data-at="${e.ts}" aria-label="${Box()} crashed at ${clk(e.ts)}">${SI('drop')}</button>`).join('')); }
  if (marks.length) box.querySelectorAll('.mark').forEach((b, i) => { b.style.left = marks[i][1] + 'px'; b.dataset.tip = mtip(marks[i][0]); });
  // the series: smooth monotone cubic curves, soft vertical gradient fading to 0, ringed live-head dot
  const lkc = window.LK_CHARTS;
  ser.forEach(s => { const a = s.a, o = N - a.length, col = gv(s.col); if (a.length < 2) return;
    const pts = a.map((v, i) => [x(i + o), y(v)]);
    if (s.fill) { c.beginPath(); if (lkc) lkc.canvasMonotone(c, pts, { minY: T, maxY: y0 }); else pts.forEach(([px, py], i) => i ? c.lineTo(px, py) : c.moveTo(px, py));
      c.lineTo(pts[pts.length - 1][0], y0); c.lineTo(pts[0][0], y0); c.closePath();
      const g = c.createLinearGradient(0, T, 0, y0); g.addColorStop(0, rgba(col, .28)); g.addColorStop(1, rgba(col, 0)); c.fillStyle = g; c.fill(); }
    c.beginPath(); if (lkc) lkc.canvasMonotone(c, pts, { minY: T, maxY: y0 }); else pts.forEach(([px, py], i) => i ? c.lineTo(px, py) : c.moveTo(px, py));
    c.strokeStyle = col; c.lineWidth = 2; c.lineJoin = 'round'; c.lineCap = 'round'; c.stroke();
    if (S.hi == null) { const lp = pts[pts.length - 1];
      c.fillStyle = rgba(col, .22); c.beginPath(); c.arc(lp[0], lp[1], 6.5, 0, 7); c.fill();
      c.fillStyle = col; c.strokeStyle = tile; c.lineWidth = 1.8; c.beginPath(); c.arc(lp[0], lp[1], 3.5, 0, 7); c.fill(); c.stroke(); } });
  if (all[0].a.length < 2) { c.font = `13px ${font}`; c.textAlign = 'center'; c.fillStyle = t3;
    c.fillText(`No history yet. First point in ${S.range === 'h1' ? 'a minute' : S.range === 'd1' ? '10 minutes' : S.range === 'w1' ? 'an hour' : '6 hours'}.`, (L + x1) / 2, (T + y0) / 2, x1 - L - 16); c.font = `11px ${font}`; }
  // direct label on the peak of the main series
  const m = ser.find(s => s.k === 'd');
  if (m && m.a.length > 1 && S.hi == null) { const mx = Math.max(...m.a), px = x(m.a.indexOf(mx) + N - m.a.length), py = y(mx), tx = conn ? mx.toLocaleString() : mx + ' Mbps';
    c.fillStyle = gv(m.col); c.strokeStyle = tile; c.lineWidth = 2; c.beginPath(); c.arc(px, py, 3.5, 0, 7); c.fill(); c.stroke();
    c.font = `500 11px ${font}`; const tw = c.measureText(tx).width, lx = Math.min(x1 - tw / 2 - 2, Math.max(L + tw / 2 + 2, px)); c.textAlign = 'center'; c.lineWidth = 4; c.strokeStyle = tile; c.strokeText(tx, lx, py - 12); c.fillStyle = t1; c.fillText(tx, lx, py - 12); }
  // hover / keyboard cursor
  if (S.hi != null) { const xx = Math.round(x(S.hi)) + .5; c.strokeStyle = gv('--hair-2'); c.lineWidth = 1; c.beginPath(); c.moveTo(xx, T - 6); c.lineTo(xx, strip ? H - B : y0); c.stroke();
    ser.forEach(s => { const v = s.a[S.hi - (N - s.a.length)]; if (v == null) return; c.fillStyle = gv(s.col); c.strokeStyle = tile; c.lineWidth = 2; c.beginPath(); c.arc(x(S.hi), y(v), 4, 0, 7); c.fill(); c.stroke(); }); }
  const low = name.toLowerCase();
  cv.setAttribute('aria-label', (conn ? `Open connections, ${low}.` : `${S.series === 'wifi' ? 'Wi-Fi' : wanName()} traffic, ${low}${tt ? `: ${bytes(tt.rx_bytes)} down, ${bytes(tt.tx_bytes)} up` : ''}.`) + ' Use the left and right arrow keys to read values.');
}
function chartTip() {
  if (S.hi == null) return xtip.classList.remove('on');
  const { N, step, x, y, ser, cc } = G, t = nowS() - (N - 1 - S.hi) * step, r = cv.getBoundingClientRect(), at = a => a[S.hi - (N - a.length)];
  const when = S.range === 'm1' || S.range === 'w1' ? dayLb(t) + ', ' + hourLb(t) : clk(t);
  xtip.innerHTML = `<b>${when}</b>` + ser.filter(s => at(s.a) != null).map(s => `<br>${s.name} ${at(s.a).toLocaleString()}${s.unit ? ' ' + s.unit : ''}`).join('') + (G.strip && at(cc) != null ? `<br>${at(cc).toLocaleString()} connections` : '');
  xtip.classList.add('on'); const w = xtip.offsetWidth, h = xtip.offsetHeight, vw = root.clientWidth, top = Math.min(...ser.map(s => y(at(s.a) ?? 0)), G.y0);
  xtip.style.left = Math.max(8, Math.min(vw - w - 8, r.left + x(S.hi) - w / 2)) + 'px'; xtip.style.top = Math.max(8, r.top + top - h - 12) + 'px';
}
const hover = i => { if (i === S.hi || !G.N) return; S.hi = i; drawChart(); chartTip(); };
const hclamp = i => Math.max(G.lo, Math.min(G.N - 1, i));
cv.addEventListener('pointermove', e => { if (!G.N) return; const r = cv.getBoundingClientRect(), f = (e.clientX - r.left - 4) / (G.x1 - 8); hover(f < -.01 || f > 1.02 ? null : hclamp(Math.round(f * (G.N - 1)))); });
cv.addEventListener('pointerleave', () => hover(null));
cv.addEventListener('blur', () => hover(null));
cv.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowRight: 1, Home: -1e9, End: 1e9 }[e.key]; if (!d || !G.N) return; e.preventDefault(); hover(hclamp((S.hi ?? G.N - 1) + (S.hi == null && d === -1 ? 0 : d))); });
// Escape dismisses the visible tooltip first, even when focus is elsewhere.
function dismissTooltip(e) {
  if (e.key !== 'Escape') return;
  const plot = S.view === 'perf' && document.querySelector('.pfplot .pftip:not([hidden])');
  if (!xtip.classList.contains('on') && !plot) return;
  e.preventDefault(); e.stopPropagation();
  xtip.classList.remove('on');
  if (S.hi != null) hover(null);
  // Performance owns its crosshairs and redraws them from its hover state.
  if (plot) plot.parentElement.dispatchEvent(new Event('pointerleave'));
}
document.addEventListener('keydown', dismissTooltip, true);

/* 3. radios, top devices, top apps */
const tilesN = (el, max = 10) => Math.max(3, Math.min(max, Math.floor((el.clientWidth + 4) / 74)));
/* An access point has no ad blocker card and no "Top apps", which leaves its left column short:
   the radios go there (#cardRd) and the devices take the whole row. Also called before the first
   answer when this was an access point last time, so nothing jumps when the answer arrives. */
function placeRadios(alone) {
  if (window.V2 && window.V2.bentoActive) return;
  alone = !!alone;
  if (placeRadios.__a === alone) return;
  placeRadios.__a = alone;
  const tops = $('cardTop').querySelector('.tops'), rg = $('tRad').closest('.tg');
  if (alone !== (rg.parentNode === $('cardRd'))) alone ? $('cardRd').append(rg) : tops.prepend(rg);
  $('cardRd').hidden = !alone; $('tApp').closest('.tg').hidden = alone; tops.classList.toggle('one', alone);
}
/* the same rule as usingNow(): measured per-flow speeds when flow_bytes is ok, else media-CDN + freshness guess. */
const likelyLead = d => PM.usingLead(d, { flowBytes: D.has('flow_bytes'), now: nowS() });
const IDLE_BPS = 8e4;   // 10 KB/s
function drawWho() {
  const devs = localDevs();
  // An access point has no ad blocker card, which leaves the left column short: the radios go
  // there and the devices take the whole row. Done before the tiles are counted (their width changes).
  const alone = apOff('adblock') && apOff('dns');
  placeRadios(alone);
  // batch layout width reads before any DOM writes in this card
  const tDevEl = $('tDev'), tAppEl = $('tApp');
  const nd = tilesN(tDevEl, alone ? 24 : 10);
  const na = alone ? 0 : tilesN(tAppEl);
  let wired = 0;
  const bandCnt = Object.create(null);
  for (let i = 0; i < devs.length; i++) {
    const d = devs[i];
    if (d.link === 'wired') wired++;
    else if (d.band && !d.node) bandCnt[d.band] = (bandCnt[d.band] || 0) + 1;
  }
  put('tRn', D.radios.length ? plural(D.radios.length, 'radio') : '');
  put('tRad', D.radios.map(x => { const b = x.band, n = bandCnt[b] || 0, opts = widths(b, x);
    return `<button data-go="radios" aria-label="${b} GHz, ${esc(x.ssid)}, channel ${esc(x.channel)}, ${esc(x.width_mhz)} MHz wide, ${plural(n, 'device')}"><span class="sq">${svgI('radio', 18)}</span>
      <span class="l1"><b>${b} GHz</b><span>${plural(n, 'device')}</span></span>
      <span class="l2"><span><span class="sen">${esc(x.ssid)}</span> · channel ${esc(x.channel)}</span></span>
      <span class="l2" style="justify-content:flex-start"><span class="wsel" role="img" aria-label="Channel width ${esc(x.width_mhz)} MHz" data-tip="Channel width in use: ${esc(x.width_mhz)} MHz">${opts.map(v => `<span class="${v === x.width_mhz ? 'on' : ''}">${v}</span>`).join('')}<span style="padding-left:2px">MHz</span></span></span></button>`; }).join('')
    + (wired ? `<button data-go="clients" aria-label="Wired, ${plural(wired, 'device')}"><span class="sq">${svgI('eth', 18)}</span><span class="l1"><b>Wired</b><span>${plural(wired, 'device')}</span></span><span class="l2"><span>connected by cable</span></span></button>` : '')
    || `<span class="note">${D.has('wifi') ? 'No radios reported.' : esc(D.why('wifi'))}</span>`);
  // alone in the row: one line of as many as fit when that is 8 or more, else two lines (a phone)
  const top = [...devs].sort((a, b) => (b.down_bps || 0) - (a.down_bps || 0) || b._t - a._t || a.mac.localeCompare(b.mac)).slice(0, alone && nd >= 8 ? nd : nd * 2);
  // not all of them fit: say so, and lead to the rest
  const dall = $('tDall'), dallTxt = `All ${devs.length}`;
  setHid(dall, top.length >= devs.length);
  if (dall.textContent !== dallTxt) { dall.textContent = dallTxt; dall.setAttribute('aria-label', `All ${devs.length} devices`); }
  if (tDevEl.__n !== nd) { tDevEl.__n = nd; tDevEl.style.setProperty('--n', nd); }
  put('tDn', devs.length ? 'download speed now' : '');
  put(tDevEl, top.map(d => { const nr = d.down_bps == null, idle = !nr && d.down_bps < IDLE_BPS, lk = likelyLead(d), lb = esc(d._c.label);
    const lkTip = !lk ? ''
      : lk.kind === 'app' ? `<br>${lk.verb} ${esc(lk.name)}${lk.measured ? ` (${mbps(lk.bps)} Mbps)` : ', probably'}`
      : lk.kind === 'site' ? `<br>Pulling ${mbps(lk.bps)} Mbps from ${esc(lk.name)}${lk.measured ? '' : ', probably'}`
      : `<br>${lk.measured ? 'Peer-to-peer traffic' : 'Probably peer-to-peer traffic'}`;
    return `<button class="tile${idle || nr ? ' idle' : ''}" data-dev="${esc(d.mac)}" data-tip="${esc(`<b>${lb}</b>${d.me ? ' (this device)' : ''}<br>${nr ? 'No speed reading for this device' : `↓ ${mbps(d.down_bps)} ↑ ${mbpsOr(d.up_bps)} Mbps`}${lkTip}<br>${esc(linkTxt(d))}`)}"><span class="sq dv">${devIcon(d, 22)}${d.me ? '<i class="you">You</i>' : ''}${lk && lk.kind === 'app' ? appTile(lk.name, 12, 'badge') : ''}</span><span class="v">${nr ? '—' : idle ? 'idle' : mbps(d.down_bps) + ' Mbps'}</span><span class="nm">${lb}</span></button>`; }).join('') || '<span class="note" style="grid-column:1 / -1">No devices online.</span>');
  if (alone) return;   // Top apps section is hidden on access points: skip computing and painting it
  // apps: how many devices have a live connection to each; the decayed lookup count only breaks ties
  const q = D.dns, look = Object.fromEntries(q.apps), agg = {};
  devs.forEach(d => ((d.using && d.using.apps) || []).forEach(([n, c]) => { if (c > 0) (agg[n] = agg[n] || []).push(d._c.label); }));
  const apps = Object.entries(agg).sort((a, b) => b[1].length - a[1].length || (look[b[0]] || 0) - (look[a[0]] || 0) || a[0].localeCompare(b[0])).slice(0, na * 2);
  if (tAppEl.__n !== na) { tAppEl.__n = na; tAppEl.style.setProperty('--n', na); }
  put('tAn', apps.length ? 'devices connected to each' : '');
  put(tAppEl, apps.map(([n, ds]) => `<button class="tile" data-app="${esc(n)}" data-tip="${esc(`<b>${esc(n)}:</b> ${ds.map(esc).join(', ')}`)}">${appTile(n, 24, 'sq')}<span class="v">${plural(ds.length, 'device')}</span><span class="nm">${esc(n)}</span></button>`).join('')
    || `<span class="note" style="grid-column:1 / -1">${!D.has('dns') ? esc(D.why('dns')) : !D.has('flows') ? esc(D.why('flows')) : q.logging ? 'No device has a named app open right now.' : 'App names come from DNS logging, which is switched off.'}</span>`);
}

/* 4. Wi-Fi: retries per device, four health checks, every device along the signal axis */
function drawWifi() {
  if (offCard('cardW', 'Wi-Fi', wifiAny() ? '' : D.why('wifi'))) return;
  const devs = homeWifi(), far1 = devs.some(d => d.node) ? 'Weak signal' : `Far from the ${BOX()}`, q = D.dns.today, n = devs.length, pct = (a, b) => b ? a / b * 100 : 100, asked = q.forwarded + q.cached;
  const { fast, total } = PM.fastLinks(devs);
  const { good, total: sigTotal } = PM.goodSignals(devs);
  const ipok = devs.filter(d => d.ip || d.node).length;
  const dnsok = D.has('dns') && asked ? pct(asked - q.failed, asked) : 100;
  const chk = [['Good signal', sigTotal ? pct(good, sigTotal) : null, `${good} of ${sigTotal}`, 'Stronger than −70 dBm'], ['Fast link', total ? pct(fast, total) : null, `${fast} of ${total}`, 'At least 24 Mbps on 2.4 GHz, 100 Mbps on 5 and 6 GHz']].concat(D.ap ? [] : [['Has IP', pct(ipok, n), `${ipok} of ${n}`, 'Got an address from the router'], ['DNS answered', dnsok, !D.has('dns') ? '—' : (dnsok >= 99.95 ? '100' : dnsok.toFixed(1)) + '%', D.has('dns') ? `${q.failed} of ${asked.toLocaleString()} lookups went unanswered` : esc(D.why('dns')).replace(/\.$/, '')]]);
  const scored = chk.filter(c => c[1] != null);
  const all = scored.length ? Math.round(scored.reduce((s, c) => s + c[1], 0) / scored.length) : 100, g = v => v >= 90 ? 'ok' : v >= 50 ? 'slow' : 'drop';   // amber for partial, red only when under half
  const none = n === 0 || !scored.length;   // nothing on Wi-Fi: no score, no ticks (0 of 0 is not "every device is fine")
  const sum = PM.wifiSummary(devs, BOX());
  // read swarm width before mutating DOM above it to avoid forced synchronous layout
  const tr = $('wSwarm'), TW = tr.clientWidth;
  put('wBig', none ? '—<span class="sr"> No Wi-Fi health score</span>' : `${all}%<span class="sr"> Wi-Fi health</span>`);
  put('wSub', sum.kind === 'none' || sum.kind === 'off' ? `<span>${esc(sum.text)}</span>` : `<span class="itx">${gl(sum.kind)}<span>${esc(sum.text)}</span></span>`);   // .itx: wrapped lines start under the text, not under the icon
  const wBig = $('wBig');
  setTip(wBig, 'Wi-Fi health: the average of the available checks below.');
  if (wBig.tabIndex !== 0) wBig.tabIndex = 0;
  $('wChk').classList.toggle('two', chk.length === 2); setTxt('wFar', far1);
  put('wChk', chk
    .map(([k, v, t, tip]) => v == null || (none && k !== 'DNS answered') ? `<div tabindex="0" data-tip="${k}: ${tip}."><div class="k"><span>${k}</span></div><div class="bar"></div><div class="v dim">—</div></div>`
      : `<div tabindex="0" data-tip="${k}: ${Math.round(v)}%. ${tip}."><div class="k"><span>${k}</span></div><div class="bar"><b style="width:${v}%;background:var(--${g(v)})"></b></div><div class="v">${SI(g(v))}<span class="sr">${SW[g(v)]}: </span>${t}</div></div>`).join(''));
  // signal: one marker per device on a dBm axis; markers that would collide stack upwards
  if (!TW) return;
  const dia = innerWidth <= 760 ? 24 : 28, PAD = dia / 2 + 2, GAP = dia + 4, f = s => Math.min(1, Math.max(0, (s + 90) / 60)), px = s => PAD + f(s) * (TW - 2 * PAD), end = [];
  const pts = devs.filter(d => d.sig).sort((a, b) => a.sig - b.sig || a.mac.localeCompare(b.mac)).map(d => { const x = px(d.sig); let l = 0; while (end[l] != null && x - end[l] < GAP) l++; end[l] = x; return { d, x, l }; });
  const lanes = Math.max(1, end.length), hgt = lanes * GAP + 40;
  const ph = `${TW}|` + pts.map(({ d, x, l }) => { const far = d.sig <= -70, lb = esc(d._c.label);
    return `<button class="pt${d.band === '2.4' ? ' b24' : ''}${far ? ' weak' : ''}${d.me ? ' me' : ''}" style="left:${x.toFixed(1)}px;bottom:${8 + l * GAP}px" data-dev="${esc(d.mac)}" data-tip="${esc(`<b>${lb}</b>${d.me ? ' (you)' : ''}<br>${d.sig} dBm, ${d.band} GHz${onWhere(d) ? ' ' + esc(onWhere(d)) : ''}${far ? `<br>${far1}` : ''}`)}" aria-label="${lb}, ${d.sig} dBm, ${d.band} GHz${onWhere(d) ? ' ' + esc(onWhere(d)) : ''}${far ? `, ${far1.toLowerCase()}` : ''}">${devIcon(d, 14)}</button>`; }).join('');
  if (tr.__h !== ph) { tr.__h = ph; tr.querySelectorAll('.pt').forEach(x => x.remove()); tr.insertAdjacentHTML('beforeend', ph.slice(ph.indexOf('|') + 1));
    tr.style.minHeight = hgt + 'px'; tr.querySelector('.far').style.width = px(-70) + 'px';
    $('wTicks').innerHTML = [-90, -80, -70, -60, -50, -40, -30].map(s => `<span class="${s === -70 ? 'cur' : ''}" style="left:${px(s)}px">${s === -90 ? 'Weaker' : s === -30 ? 'Stronger' : String(s).replace('-', '−')}</span>`).join(''); }
}
function drawRetry() {
  // one row per band on a shared scale; one dot per device, so one device still reads as a position on the scale
  if (!wifiAny()) return;
  const devs = homeWifi().filter(d => d.node ? d.retry != null : D.has('wifi_retries'));
  const radioBands = new Set();
  for (let i = 0; i < D.radios.length; i++) radioBands.add(D.radios[i].band);
  for (let i = 0; i < D.apRadios.length; i++) radioBands.add(D.apRadios[i].band);
  const bands = BANDS.filter(b => radioBands.has(b));
  if (!D.has('wifi_retries') && !devs.length) { put('wRet', ''); return put('wRetN', esc(D.why('wifi_retries'))); }
  const TH = [0, 5, 10, 15, 20, 25, 35], LB = ['0%', '5%', '10%', '15%', '20%', '25%', '35%+'];
  const byBand = new Map();
  let low = 0;
  const bad = [];
  for (let i = 0; i < devs.length; i++) {
    const d = devs[i], rt = d.retry || 0;
    if (rt < 5) low++;
    else if (rt >= 10) bad.push(d);
    let bs = byBand.get(d.band);
    if (!bs) byBand.set(d.band, bs = [[], [], [], [], [], [], []]);
    const idx = rt >= 35 ? 6 : rt >= 25 ? 5 : rt >= 20 ? 4 : rt >= 15 ? 3 : rt >= 10 ? 2 : rt >= 5 ? 1 : 0;
    bs[idx].push(d);
  }
  bad.sort((a, b) => b.retry - a.retry);
  put('wRet', '<span></span>' + LB.map(l => `<span class="h">${l}</span>`).join('') + bands.map(b => {
    const bs = byBand.get(b) || [[], [], [], [], [], [], []];
    return `<span class="bn">${b} GHz</span>` + TH.map((_, i) => { const a = bs[i], cls = i >= 5 ? ' d' : i >= 2 ? ' s' : '', show = a.slice(0, a.length > 8 ? 7 : 8);
      return `<span class="c${a.length ? ' on' : ''}${cls}" role="img" aria-label="${b} GHz, ${LB[i]} retries: ${plural(a.length, 'device')}">${show.map(d => `<i tabindex="0" data-tip="${esc(`<b>${esc(d._c.label)}</b><br>${(d.retry || 0).toFixed(1)}% of packets resent, ${b} GHz${onWhere(d) ? ' ' + esc(onWhere(d)) : ''}`)}"></i>`).join('')}${a.length > show.length ? `<span style="font-size:8px">+${a.length - show.length}</span>` : ''}</span>`; }).join(''); }).join(''));
  put('wRetN', !devs.length ? 'Nothing is connected over Wi-Fi.' : bad.length ? `${esc(bad[0]._c.label)} resends ${Math.round(bad[0].retry)}% of its packets on ${bad[0].band} GHz${bad[0].node ? ` (${esc(apName(bad[0]))})` : ''}${bad.length > 1 ? `, and ${plural(bad.length - 1, 'other')} 10% or more` : ''}. ${low} of ${devs.length} stay under 5%.` : `${low} of ${devs.length} devices resend under 5% of packets.`);
}

/* 5. router health, ad blocker */
const ssh = () => D.ssh_guard;   // vendor extra (caps.vendor has 'ssh_guard'), absent on stock OpenWrt
function drawHealth() {
  const r = D.router, rows = healthRows(r), crashes = crashList(), why = crashWhy(crashes[0]), used = num(r.mem_total_bytes) && num(r.mem_avail_bytes) ? r.mem_total_bytes - r.mem_avail_bytes : null, mp = rows.mem.p, g = ssh();
  put('rWarn', (crashes.length ? `<div class="inset xr act">${SI('drop')}<div><b><span class="sr">Problem: </span>${crashes.length} ${crashes.length === 1 ? 'crash' : 'crashes'} in the last 24 h</b><small>Last at ${clk(crashes[0].ts)}. ${why ? `Cause: ${esc(why)}.` : 'The cause was not recorded.'}</small></div><button class="btn2 ghost" data-go="logs" data-lf="crash">Logs</button></div>` : '')
    + (g && g.ok === false ? `<div class="inset xr">${SI('drop')}<div><b><span class="sr">Problem: </span>SSH is down</b><small>${esc(sshTxt(g))}</small></div></div>` : ''));
  setHid('rWarn', !$('rWarn').__h);
  const duo = $('rDuo');
  if (!duo.__el) {
    duo.innerHTML = `<div class="xstat"><div class="k"><span>Processor</span></div><div class="bn2"><span class="xbig"></span><span class="note" tabindex="0" data-tip="Load average. Above the number of cores means work is queueing."></span></div><div class="spk sm q t" id="rCpu" tabindex="0">${SPK(28)}</div></div>
      <div class="xstat"><div class="k"><span>Memory</span></div><div class="bn2"><span class="xbig"></span><span class="note"></span></div><div class="spk sm q t" id="rMem" tabindex="0">${SPK(28)}</div></div>`;
    const xs = duo.children;
    duo.__el = {
      cpuBig: xs[0].querySelector('.xbig'), cpuNote: xs[0].querySelector('.note'), cpuSpk: $('rCpu'),
      memBig: xs[1].querySelector('.xbig'), memNote: xs[1].querySelector('.note'), memSpk: $('rMem'),
    };
  }
  const de = duo.__el;
  setTxt(de.cpuBig, num(r.cpu_pct) ? Math.round(r.cpu_pct) + '%' : '—');
  setHid(de.cpuNote, !num(r.load1));
  if (num(r.load1)) setTxt(de.cpuNote, `load ${r.load1.toFixed(2)}`);
  setTip(de.cpuSpk, `Processor, last ${r.cpu_hist.length} samples`);
  setTxt(de.memBig, mp == null ? '—' : Math.round(mp) + '%');
  setHid(de.memNote, used == null);
  if (used != null) setTxt(de.memNote, `${mb(used).replace(/ MB$/, / MB$/.test(mb(r.mem_total_bytes)) ? '' : ' MB')} of ${mb(r.mem_total_bytes)}`);
  setTip(de.memSpk, `Memory, last ${r.mem_hist.length} samples`);
  setTxt('rH2', `${Box()} health`);
  sparkInto(de.cpuSpk, r.cpu_hist); sparkInto(de.memSpk, r.mem_hist, 50);
  put('rBars', [...(apOff('flows') ? [] : [rows.conn]), ...rows.store].map(({ k, v, p }) => `<div><span>${k}</span><span class="v">${esc(v)}</span><span class="bar" role="img" aria-label="${k} ${p == null ? 'unknown' : Math.round(p) + '% used'}"><b style="width:${p == null ? 0 : Math.max(1, p)}%${p == null ? ';min-width:0' : ''}" class="${p >= 90 ? 'r' : p >= 75 ? 'y' : ''}"></b></span></div>`).join(''));
}
function drawAd() {
  const a = adState(), q = D.dns.today;
  if (offCard('cardA', 'Ad blocker', a ? '' : D.why('adblock'), apOff('adblock'))) return;
  const adOn = $('adOn');
  if (adOn.checked !== !!a.on) adOn.checked = !!a.on;
  if (adOn.disabled !== !a.managed) adOn.disabled = !a.managed;
  let list = '', sub;
  const adBig = $('adBig');
  adBig.classList.toggle('xstate', !a.on || !!(a.busy && !a.count));
  if (!a.on) { put(adBig, 'Off'); sub = 'Blocks ads, trackers and malware sites for every device on your network.'; }
  else if (a.busy && !a.count) { put(adBig, 'On'); sub = 'Downloading the block list. This takes a few seconds.'; }
  else { const pct = q.queries ? a.blocked_today / q.queries * 100 : 0;
    put(adBig, (a.blocked_today || 0).toLocaleString()); sub = `ads and trackers blocked today${a.blocked_today && q.queries ? `, ${pct < 10 ? pct.toFixed(1) : Math.round(pct)}% of all lookups` : ''}`;
    list = a.top.slice(0, 3).map(([d, c]) => `<div><span class="dm" data-tip="${esc(esc(d))}">${esc(d)}</span><span class="v">${c.toLocaleString()}</span>${a.managed ? `<button class="btn2 ghost" data-allow="${esc(d)}" aria-label="Allow ${esc(d)}">Allow</button>` : ''}</div>`).join('') || '<div><span class="note">Nothing blocked yet today.</span></div>'; }
  put('adSub', sub + (a.managed ? '' : `<br>${esc(AD_RO)}`) + (a.msg ? `<span class="itx">${gl('drop')}<span>${esc(a.msg)}</span></span>` : '')); put('adList', list); setHid('adList', !list);
  const tip = a.on && a.count ? `Block list: ${adDomains(a)}${a.busy ? ', updating' : ''}.` : '';
  setTip(adBig, tip);
  if (tip) { if (adBig.tabIndex !== 0) adBig.tabIndex = 0; } else if (adBig.hasAttribute('tabindex')) adBig.removeAttribute('tabindex');
  put('adDuo', `<div class="xstat"><div class="k">Lookups today</div><div class="xbig">${D.has('dns') ? q.queries.toLocaleString() : '—'}</div></div><div class="xstat"><div class="k">Answered from cache</div><div class="xbig">${D.has('dns') && q.cached + q.forwarded ? Math.round(q.cached / (q.cached + q.forwarded) * 100) + '%' : '—'}</div></div>`);
}
/* 6. access points (nodes[]): only once the owner named one, or confirmed another lookout working as one */
// "1.8 ms" under Answering; when it is not: when it last answered
// Some routers report only an upper bound for sub-millisecond replies.
const deviceLatency = ms => ms == null ? '' : ms <= 1 ? '≤1 ms' : Math.round(ms) + ' ms';
const apLat = n => n.latency_ms == null ? '' : `${n.latency_ms < 10 ? n.latency_ms.toFixed(1) : Math.round(n.latency_ms)} ms`;
const apWhen = n => n.state === 'down' ? (n.last_ok ? `Last answered ${ago(n.last_ok)}` : 'Has not answered yet') : n.state === 'ok' ? (PM.apShares(n) && n.stations != null ? plural(n.stations, 'device') : apLat(n)) : '';
const apAddr = n => n.ip || (n.why === 'no_address' ? 'Address not found' : 'Looking for its address');
function drawAps() {
  const l = D.aps;
  setHid('cardAp', !l.length); if (!l.length) return;
  const down = l.filter(n => n.state === 'down').length;
  put('apNote', down ? `${down} of ${l.length} not answering` : plural(l.length, 'access point'));
  put('apList', l.map(n => { const st = PM.apState(n), w = apWhen(n);
    return `<li${n.state === 'down' ? ' class="down"' : ''} data-apgo="${esc(n.id)}" tabindex="0" role="link" aria-label="${esc(n.name)}: ${esc(st.t)}. Open its page."><span class="sq">${svgI('ap', 16)}</span><span class="apn"><b>${esc(n.name)}</b><small class="nw">${esc(apAddr(n))}</small></span>`
      + `<span class="aps"><span class="itx">${gl(st.k)}<span>${st.t}</span></span>${w ? `<small>${esc(w)}</small>` : ''}</span></li>`; }).join(''));
}

function drawDashDiag() {
  const el = $('dgBody'), note = $('dgNote'), badge = $('dgBadge');
  if (!el) return;
  if (!D) {
    el.innerHTML = `<div class="dim small" style="margin:auto 0;">Loading link &amp; latency telemetry…</div>`;
    return;
  }
  const dg = D.diagnostics || {};
  const devs = Array.isArray(D.devices) ? D.devices : [];
  const active = Array.isArray(dg.active) ? dg.active : [];
  const evs = Array.isArray(dg.events) ? dg.events : [];
  const warnDevs = devs.filter(d => d && d.diag && d.diag.status === 'warn');
  const cnt = Math.max(active.length + warnDevs.length, Number(dg.affected_devices) || 0);
  const isWarn = dg.status === 'warn' || cnt > 0;
  const ispMs = dg.isp_ping_ms != null ? dg.isp_ping_ms : (D.wan && D.wan.latency_ms && D.wan.latency_ms.isp != null ? Math.round(D.wan.latency_ms.isp) : null);
  if (note) note.textContent = ispMs != null ? `WAN ${ispMs} ms` : '';
  if (badge) {
    const bh = `<span style="padding:3px 9px;border-radius:999px;font-size:11.5px;font-weight:600;background:${isWarn ? 'rgba(245,158,11,.14)' : 'rgba(34,197,94,.14)'};color:${isWarn ? '#d97706' : '#16a34a'};">${isWarn ? `${cnt} Issue${cnt === 1 ? '' : 's'}` : 'Healthy'}</span>`;
    if (badge.__h !== bh) { badge.innerHTML = bh; badge.__h = bh; }
  }

  const alerts = [
    ...active.map(a => `<div style="padding:8px 10px;border-radius:9px;background:rgba(245,158,11,.10);border:1px solid rgba(245,158,11,.26);font-size:12px;"><b style="color:#b45309;">${esc(a.title)}</b><div class="dim small" style="margin-top:2px;">${esc(a.detail)}</div></div>`),
    ...warnDevs.slice(0, 6).map(d => {
      const iss = (d.diag && d.diag.issues && d.diag.issues[0]) || { title: 'Link Issue', detail: '' };
      return `<div data-dev="${esc(d.mac)}" style="cursor:pointer;padding:8px 10px;border-radius:9px;background:rgba(245,158,11,.10);border:1px solid rgba(245,158,11,.26);font-size:12px;"><b style="color:#b45309;">${esc(d._c ? d._c.label : (d.name || d.ip))}: ${esc(iss.title)}</b><div class="dim small" style="margin-top:2px;">${esc(iss.detail)}</div></div>`;
    })
  ].join('');

  const recent = evs.slice(0, 8).map(e => {
    const dt = e.ts ? new Date(e.ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
    return `<div ${e.mac ? `data-dev="${esc(e.mac)}" style="cursor:pointer;display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-top:1px solid var(--hair);font-size:12px;"` : `style="display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-top:1px solid var(--hair);font-size:12px;"`}>` +
      `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><b>${esc(e.title)}</b></span>` +
      `<span class="dim small nowrap">${esc(dt)}</span></div>`;
  }).join('');

  const topBox = `<div style="flex:1 1 0;min-height:130px;max-height:215px;display:flex;flex-direction:column;border-radius:12px;background:var(--inset);border:1px solid var(--hair);padding:10px 12px;overflow:hidden;">` +
    `<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;flex:none;"><b style="font-size:12px;">Active Alerts</b><span class="dim small">${active.length + warnDevs.length} active</span></div>` +
    `<div style="flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:6px;padding-right:2px;">` +
    (alerts || `<div style="padding:10px 12px;border-radius:9px;background:rgba(34,197,94,.08);border:1px solid rgba(34,197,94,.22);font-size:12px;color:#15803d;">No active ping spikes or Wi-Fi rate drops right now.</div>`) +
    `</div></div>`;

  const botBox = `<div style="flex:1 1 0;min-height:130px;max-height:215px;display:flex;flex-direction:column;border-radius:12px;background:var(--inset);border:1px solid var(--hair);padding:10px 12px;overflow:hidden;">` +
    `<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;flex:none;"><b style="font-size:12px;">Recent Latency &amp; Link Incidents</b><span class="dim small">${evs.length} logged</span></div>` +
    `<div style="flex:1;overflow-y:auto;padding-right:2px;">` +
    (recent || `<p class="dim small" style="margin:4px 0 0;">No recent incidents logged.</p>`) +
    `</div></div>`;

  const h = topBox + botBox;
  if (el.__h !== h) { el.innerHTML = h; el.__h = h; }
}
function drawDash() { drawHero(); drawChartHead(); drawChart(); drawDashDiag(); drawWho(); drawWifi(); drawRetry(); drawHealth(); drawAd(); drawAps(); if (window.V2 && window.V2.renderOverviewTop && !drawDash._v2Once) { drawDash._v2Once = true; window.V2.renderOverviewTop(); } }

/* ---------- clients ---------- */
function visible() {
  const s = snap(), nf = s.netsOn, af = s.liveAps.length > 0, lanIds = s.lanNetIds;
  const hasHiddenNet = nf && Object.values(S.nets).includes(false);
  const df = (window.V2 && window.V2.devFilter) || 'all';
  const src = (df === 'blocked' || df === 'all') ? D.devices.concat(D.offline)
    : df === 'online' ? D.devices
    : df === 'offline' ? D.offline
    : S.status.on && S.status.off ? D.devices.concat(D.offline) : S.status.on ? D.devices : S.status.off ? D.offline : [];
  const devices = [];
  for (let i = 0; i < src.length; i++) {
    const d = src[i];
    if (df === 'blocked' && !d.blocked) continue;
    if (df === 'online' && (d.offline || d.blocked)) continue;
    if (df === 'offline' && !d.offline) continue;
    if (!d.offline && S.bands[connOf(d)] === false) continue;
    if (S.types[d._c.kind] === false) continue;
    if (nf && !(lanIds.has(d.segment) ? S.nets[d.segment] !== false : !hasHiddenNet)) continue;
    if (af && !apPass(d)) continue;
    devices.push(d);
  }
  return PM.filterDevices(devices, S.q, S.deviceSort, (a, b) => (pos(a) - pos(b)) || byTraffic(a, b));
}
function deviceDownload() {
  const v = D && visible();
  if (!v?.length) return;
  downloadCSV(`lookout-devices-${dkey(new Date())}.csv`,
    ['name', 'ipv4', 'mac', 'status', 'connection', 'wifi_band_ghz', 'download_bps', 'upload_bps', 'last_seen_unix'],
    v.map(PM.deviceCSVRow));
}
const pos = d => { const i = ordIdx.get(d.mac); return i == null ? 1e9 : i; };
// the access point filter: shown once an access point shares its devices; 'self' is this box's own Wi-Fi. Only Wi-Fi
// devices belong to one: a wired or unknown link has no key, is not counted, and the filter leaves it alone
const apKey = d => d.node || (d.link === 'wifi' ? 'self' : null);
const apsOn = () => liveAps().length > 0;
const apPass = d => { const k = apKey(d); return !k || S.aps[k] !== false; };
const apL = d => apsOn() && d.node && !d.offline ? `<span class="netl">${esc(apName(d))}</span>` : '';
function drawFilters() {
  const s = snap(), devs = D.devices, off = D.offline;
  const fOn = $('fOn'), fOff = $('fOff'), nOn = String(devs.length), nOff = String(off.length);
  if (fOn.textContent !== nOn) fOn.textContent = nOn;
  if (fOff.textContent !== nOff) fOff.textContent = nOff;
  const nf = s.netsOn, af = s.liveAps.length > 0;
  const cn = Object.create(null), nc = Object.create(null), ac = Object.create(null), kinds = Object.create(null);
  for (let i = 0; i < devs.length; i++) {
    const d = devs[i], ck = connOf(d), nk = netKey(d), ak = apKey(d), tk = d._c.kind;
    cn[ck] = (cn[ck] || 0) + 1;
    if (nf) nc[nk] = (nc[nk] || 0) + 1;
    if (af && ak) ac[ak] = (ac[ak] || 0) + 1;
    kinds[tk] = (kinds[tk] || 0) + 1;
  }
  if (S.status.off) {
    for (let i = 0; i < off.length; i++) {
      const d = off[i], nk = netKey(d), ak = apKey(d), tk = d._c.kind;
      if (nf) nc[nk] = (nc[nk] || 0) + 1;
      if (af && ak) ac[ak] = (ac[ak] || 0) + 1;
      kinds[tk] = (kinds[tk] || 0) + 1;
    }
  }
  // connection: the Wi-Fi bands this router has, then wired and unknown when any device is
  const wiredCap = D.has('wired_hosts') && D.cap('wired_hosts').ok && !(D.ap && !portKnown());
  const ck = ['5', '2.4', '6', 'wired', 'up', 'unknown'].filter(k => cn[k] || s.radioByBand.has(k) || (k === 'wired' && wiredCap));   // port unknown: nothing can be told to be on a cable here
  const ch = ck.map(k => `<label><input type="checkbox" data-band="${k}" ${S.bands[k] !== false ? 'checked' : ''}>${connName(k)} <span>${cn[k] || 0}</span></label>`).join('');
  if (drawFilters.c !== ch) $('fConn').innerHTML = drawFilters.c = ch;
  // network: every network the router serves, with how many devices are on each (offline ones too when shown)
  // (each with its subnet under the name: shown on phones too, not only on hover)
  const nh = (nf ? s.lanNets : []).map(x => `<label class="netf"><input type="checkbox" data-net="${esc(x.id)}"><i>${esc(netLabel(x.id))}${x.cidr4 ? `<small>${esc(x.cidr4)}</small>` : ''}</i> <span>${nc[x.id] || 0}</span></label>`).join('');
  if (drawFilters.n !== nh) $('fNet').innerHTML = drawFilters.n = nh;   // (ticks set below: a toggle keeps its focus)
  $('fNet').parentNode.hidden = !nf;
  // access point: this box, then each one that shares its devices, with how many are on each
  const ah = (af ? [...(D.radios.length ? [{ id: 'self', name: 'This ' + BOX() }] : []), ...s.liveAps] : []).map(n => `<label><input type="checkbox" data-apf="${esc(PM.nodeKey(n))}">${esc(n.name)} <span>${ac[PM.nodeKey(n)] || 0}</span></label>`).join('');
  if (drawFilters.a !== ah) $('fAp').innerHTML = drawFilters.a = ah;
  $('fAp').parentNode.hidden = !af;
  const html = Object.entries(kinds).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => `<label><input type="checkbox" data-type="${esc(k)}" ${S.types[k] !== false ? 'checked' : ''}>${esc(k)} <span>${n}</span></label>`).join('');
  if (drawFilters.h !== html) $('fType').innerHTML = drawFilters.h = html;
  $('fType').parentNode.hidden = !html;   // no devices yet: no empty Device type heading
  const cbs = $('fpane').querySelectorAll('input[type="checkbox"]');
  for (let idx = 0; idx < cbs.length; idx++) {
    const i = cbs[idx], ds = i.dataset;
    const want = ds.status ? !!S.status[ds.status] : ds.band ? S.bands[ds.band] !== false : ds.net != null ? S.nets[ds.net] !== false : ds.apf ? S.aps[ds.apf] !== false : ds.type ? S.types[ds.type] !== false : i.checked;
    if (i.checked !== want) i.checked = want;
  }
  const statusDiff = (S.status.on && S.status.off) ? 0 : ((!S.status.on ? 1 : 0) + (!S.status.off ? 1 : 0));
  const n = statusDiff + Object.values(S.bands).filter(v => v === false).length + Object.values(S.types).filter(v => v === false).length + (nf ? s.lanNets.filter(x => S.nets[x.id] === false).length : 0)
    + (af ? ['self', ...s.liveAps.map(PM.nodeKey)].filter(k => S.aps[k] === false).length : 0);
  const badge = $('fBadge'); if (badge) { badge.hidden = !n; badge.textContent = n; }
  $('fToggle').setAttribute('aria-expanded', S.fopen); $('fReset').hidden = !n;
  $('v-clients').classList.toggle('fopen', S.fopen); $('v-clients').classList.toggle('showd', S.md);
}
// Keep the target under a finger through pointerup and the subsequent click.
let pressed = null, pressTimer;
function releasePress() {
  clearTimeout(pressTimer);
  pressed = null;
}
$('v-clients').addEventListener('pointerdown', e => {
  clearTimeout(pressTimer);
  pressed = e.pointerId;
  // A release outside the window can go unreported.
  pressTimer = setTimeout(releasePress, 3000);
});
for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, e => {
  if (e.pointerId === pressed) releasePress();
}, true);
window.addEventListener('blur', releasePress);
function drawList() {
  if (pressed != null) return;
  const clist = $('clist');
  const held = overList || Date.now() - usedAt < 4000 || clist.contains(document.activeElement);
  if (!held || !ord.length) {
    ord = [...D.devices].sort(byTraffic).map(d => d.mac);
    ordIdx = new Map();
    for (let i = 0; i < ord.length; i++) ordIdx.set(ord[i], i);
  }
  const v = visible();
  const net = v.length ? '' : netEmpty();
  const cntOn = D.devices.filter(x => !x.blocked).length;
  const cntBlk = D.devices.filter(x => x.blocked).length + D.offline.filter(x => x.blocked).length;
  const cntOff = D.offline.length;
  if ($('v2CntOn')) $('v2CntOn').textContent = cntOn;
  if ($('v2CntBlk')) $('v2CntBlk').textContent = cntBlk;
  if ($('v2CntOff')) $('v2CntOff').textContent = cntOff;
  if ($('v2CntAll')) $('v2CntAll').textContent = D.devices.length + D.offline.length;
  const v2St = (window.V2 && window.V2.staticMacs) || {};
  const canBlkRow = D.has('block');
  const hasNet = netsOn(), hasAp = apsOn(), hasVpn = vpnOk(), vpnConns = hasVpn ? D.vpn.conns : null;
  const today = getAllKnownDays()[0] || dkey(new Date());
  if (S.view === 'clients' && !S.md) ensureDevDays([today]);
  const dayRecs = DAYC[today] && !DAYC[today]._err && DAYC[today].dev && !Array.isArray(DAYC[today].dev) ? DAYC[today].dev : {};
  const devDataBytes = d => {
    const x = dayRecs[d.mac];
    const db = x ? Math.max(+(x.b || 0), (+(x.rx || 0)) + (+(x.tx || 0))) : 0;
    if (db > 0) return db;
    return !d.offline && Array.isArray(d.flows) ? d.flows.reduce((s, f) => s + (+f[3] || 0), 0) : 0;
  };
  const fmtSigBars = sig => {
    const dbm = -Math.abs(Number(sig) || 0);
    if (!sig || dbm === 0) return '';
    const lv = dbm >= -58 ? 4 : dbm >= -68 ? 3 : dbm >= -76 ? 2 : 1;
    const cls = lv >= 3 ? 'g' : lv === 2 ? 'a' : 'r';
    return `<span class="v2-sig-bars ${cls}" aria-hidden="true">${[1, 2, 3, 4].map(n => `<i${n <= lv ? ' class="f"' : ''}></i>`).join('')}</span>`;
  };
  const fmtConn = d => {
    if (d.offline) return d.last_seen ? `Offline · ${ago(d.last_seen)}` : 'Offline';
    if (away(d)) return onMain(d) ? 'Main router' : 'Remote';
    if (d.link === 'wifi') return `${esc(d.band)} GHz${d.sig ? ` · ${fmtSigBars(d.sig)}<span class="${d.sig <= -70 ? 'yellow' : ''} tnum">${d.sig > 0 ? '-' : ''}${d.sig} dBm</span>` : ''}`;
    if (d.link === 'wired') return /^phy\d+-ap/i.test(d.port || '') ? esc(fmtPortLabel(d.port)) : `Wired${d.port ? ` · Port ${esc(d.port)}` : ''}${d.speed_mbps ? ` (${d.speed_mbps}M)` : ''}`;
    return 'Local LAN';
  };
  const fmtPing = d => !d.offline && num(d.latency_ms) ? (d.latency_ms < 1 ? d.latency_ms.toFixed(1) : d.latency_ms < 10 ? d.latency_ms.toFixed(1) : Math.round(d.latency_ms)) + ' ms' : '—';
  const rows = new Array(v.length);
  for (let i = 0; i < v.length; i++) {
    const d = v[i], dv = hasVpn ? PM.vpnDev(d, vpnConns) : null, vblk = !!dv && dv.state === 'blocked';
    const ip = d.ip || d.ip6[0];
    const metaParts = [
      ip ? `<span class="sen">${esc(ip)}</span>` : '',
      d.mac ? `<span class="sen mono">${esc(d.mac)}</span>` : ''
    ].filter(Boolean);
    const nl = hasNet && netOf(d) ? `<span class="netl">${esc(netLabel(d.segment))}</span>` : '';
    const al = hasAp && d.node && !d.offline ? `<span class="netl">${esc(apName(d))}</span>` : '';
    const vl = dv && dv.state !== 'off' ? '<span class="netl vpnl">VPN</span>' : '';
    const spd = d.blocked ? 'Blocked' : vblk && !d.offline ? 'No internet' : d.offline || d.down_bps == null ? '—' : `↓ ${mbps(d.down_bps)} / ↑ ${mbpsOr(d.up_bps)} Mbps`;
    const db = devDataBytes(d), dataTxt = db > 0 ? bytes(db) : (d.offline ? '—' : '0 B');
    const stCls = d.offline ? 'off' : d.blocked || vblk ? 'blk' : '';
    const actSpd = !d.offline && !d.blocked && !vblk && (d._t || 0) >= 10e3;
    const isStatic = !!v2St[String(d.mac || '').toLowerCase()];
    const blkBtn = (!d.me && (canBlkRow || d.blocked))
      ? `<button type="button" class="v2-row-blk${d.blocked ? ' un' : ''}" data-quickblk="${esc(d.mac)}" data-qact="${d.blocked ? 'unblock' : 'block'}">${d.blocked ? 'Unblock' : 'Block'}</button>`
      : `<span class="v2-row-blk-sp" aria-hidden="true">${d.me ? '—' : ''}</span>`;
    rows[i] = `<li data-dev="${esc(d.mac)}" data-device-mac="${esc(d.mac)}" tabindex="0" class="${d.mac === S.sel ? 'sel' : ''} ${d.offline ? 'offl' : ''} ${d.me ? 'me' : ''}" role="option" aria-selected="${d.mac === S.sel}">
      <div class="cdev"><span class="st ${stCls}"></span><span class="ic${d.offline ? ' is-off' : ''}">${devIcon(d, 18)}</span><span class="cmain"><span class="cname"><b>${esc(d._c.label)}</b>${d.me ? '<span class="you">You</span>' : ''}${isStatic ? '<span class="tag static">STATIC</span>' : ''}${d.blocked ? '<span class="tag red">Blocked</span>' : ''}${nl}${al}${vl}</span><span class="cmeta">${metaParts.join(' · ')}</span></span></div>
      <span class="cconn">${fmtConn(d)}</span>
      <span class="cping">${fmtPing(d)}</span>
      <span class="cspeed${actSpd ? ' act' : ''}">${spd}</span>
      <span class="cdata">${dataTxt}</span>
      ${blkBtn}
      <svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></li>`;
  }
  put(clist, rows.join('') || net);
  const any = D.devices.length + D.offline.length, empty = $('cEmpty');
  setHid(clist, !v.length && !net);
  setHid(empty, !!v.length || !!net);
  const msg = (() => {
    if (!any) return '<b role="status">No devices yet</b><span>Devices appear here when they connect to your network.</span>';
    if (window.V2 && window.V2.devFilter === 'blocked') {
      const bDevs = (window.V2.blocks && window.V2.blocks.devices) || {};
      const appMacs = Object.keys(bDevs).filter(m => Object.values(bDevs[m] || {}).some(Boolean));
      if (appMacs.length) {
        const names = appMacs.slice(0, 6).map(m => {
          const dv = D.byMac[m] || D.byMac[String(m).toLowerCase()];
          const lbl = (dv && (dv.name || dv.host || (dv._c && dv._c.label))) || m;
          return `<button type="button" class="linkbtn blue" data-dev="${esc(m)}">${esc(lbl)}</button>`;
        }).join(', ');
        return `<b role="status">No fully paused devices</b><span>${appMacs.length} device${appMacs.length === 1 ? ' has' : 's have'} per-device app blocks: ${names}${appMacs.length > 6 ? ` +${appMacs.length - 6} more` : ''}.</span><button type="button" class="btn" data-v2tool="appblock">Open Block Applications</button>`;
      }
    }
    return '<b role="status">No matching devices</b><span>Try a different search or clear the filters.</span><button class="btn" id="cClear">Clear filters</button>';
  })();
  if (!empty.hidden) put(empty, msg);
  const cMore = $('cMore');
  if (cMore.disabled !== !v.length) cMore.disabled = !v.length;
  $('v-clients').classList.toggle('nodev', !any);
  setTxt('clistCount', `${v.length} shown`);
}
/* ---------- using now (open connections + live speeds when flow_bytes is ok + lookups in the last 10 min) ---------- */
function usingNow(d) {
  if (d.offline || apOff('flows')) return '';
  if (!D.has('flows')) return `<div class="card unow" data-widget-key="dev_now"><div class="hhead"><b>Using now</b></div><p class="dim small upad unote">${esc(D.why('flows'))}</p></div>`;
  const fb = D.has('flow_bytes'), u = d.using || {}, all = u.apps || [], looked = all.filter(a => !(a[1] > 0)).slice(0, 6);
  const rateOf = new Map();
  if (fb && Array.isArray(u.rates)) for (const r of u.rates) if (Array.isArray(r) && r.length >= 4) rateOf.set(`${r[1]}:${r[0]}`, { dn: r[2], up: r[3], tot: r[2] + r[3] });
  const conn = n => n ? plural(n, 'connection') : '';
  let likely = '';
  const castName = k => k === 'AirPlay' ? 'AirPlay' : 'a cast stream', other = m => esc((D.byMac[m] || {})._c?.label || 'another device');
  if (u.cast) likely = `<span class="atile md soft">${svgI('tv', 16)}</span><span>Receiving ${castName(u.cast.kind)} from ${other(u.cast.from)}, probably. ${mbpsOr(d.down_bps)} Mbps is coming from that device over Wi-Fi.</span>`;
  else if (u.castto) likely = `<span class="atile md soft">${svgI('tv', 16)}</span><span>Sending ${castName(u.castto.kind)} to ${other(u.castto.to)}, probably. ${mbpsOr(d.up_bps)} Mbps is going to it over Wi-Fi.</span>`;
  else {
    const lead = likelyLead(d);
    if (lead) {
      if (lead.kind === 'app') likely = `${appTile(lead.name, 14, 'md')}<span>${lead.measured ? `${lead.verb} ${esc(lead.name)} · ${mbps(lead.bps)} Mbps.` : `${lead.verb} ${esc(lead.name)}, probably. The device is pulling ${mbps(d.down_bps)} Mbps.`}</span>`;
      else if (lead.kind === 'site') likely = `<span class="atile md soft">${svgI('globe', 16)}</span><span>${lead.measured ? `Pulling ${mbps(lead.bps)} Mbps from ${esc(lead.name)}.` : `Pulling ${mbps(d.down_bps)} Mbps from ${esc(lead.name)}, probably.`}</span>`;
      else if (lead.kind === 'p2p') likely = `<span class="atile md soft">${svgI('p2p', 16)}</span><span>${lead.measured ? `Peer-to-peer traffic (like torrents) at ${mbps(lead.bps)} Mbps.` : `Probably peer-to-peer traffic (like torrents) at ${mbps(d.down_bps)} Mbps.`}</span>`;
    }
  }
  const chip = (ic, name, sub, on, tip) => `<div class="uchip${on ? ' on' : ''}" title="${esc(tip || name)}">${ic}<div><b>${esc(name)}</b><span>${on ? '<i class="ud" aria-hidden="true"></i>' : ''}${esc(sub)}</span></div></div>`;
  const subFor = (r, c) => r && r.dn >= 10e3 ? `${mbps(r.dn)} Mbps · ${c} open` : r && r.up >= 10e3 ? `↑ ${mbps(r.up)} Mbps · ${c} open` : `${c} open now`;
  const tipFor = (name, r, c) => r && r.tot >= 10e3 ? `${name}: ↓ ${mbps(r.dn)} ↑ ${mbps(r.up)} Mbps, ${conn(c)} open` : `${name}: ${conn(c)} open right now`;
  const byRate = (a, b) => (b.r ? b.r.tot : 0) - (a.r ? a.r.tot : 0) || b.c - a.c;
  const appItems = all.filter(a => a[1] > 0).map(([n, c]) => ({ k: 'app', n, c, r: rateOf.get('app:' + n) })).sort(byRate).slice(0, 9);
  const siteItems = (u.sites || []).filter(s => !PM.USING_PLUMBING.test(s[0])).map(([s, c]) => ({ k: 'site', n: s, c, r: rateOf.get('site:' + s) })).sort(byRate).slice(0, 4);
  const items = rateOf.size
    ? [...appItems, ...siteItems].sort((a, b) => (b.r ? b.r.tot : 0) - (a.r ? a.r.tot : 0) || (a.k === b.k ? b.c - a.c : a.k === 'app' ? -1 : 1))
    : [...appItems, ...siteItems];
  const chips = [
    ...items.map(({ k, n, c, r }) => chip(k === 'app' ? appTile(n, 14, 'md') : `<span class="atile md soft">${svgI('globe', 16)}</span>`, n, subFor(r, c), true, tipFor(n, r, c))),
    u.p2p ? chip(`<span class="atile md soft">${svgI('p2p', 16)}</span>`, 'Peer-to-peer', `${plural(u.p2p[1], 'peer')}, port ${u.p2p[0]}`, true, 'Many connections to plain IP addresses from one port. Usually torrents or game peer traffic.') : '',
    u.ips && !u.p2p ? chip(`<span class="atile md soft">${svgI('link', 16)}</span>`, 'Other connections', `${u.ips} unnamed`, false, 'Connections to IP addresses the router has no DNS name for yet.') : ''
  ].filter(Boolean).join('');
  return `<div class="card unow" data-widget-key="dev_now">
      <div class="hhead"><b>Using now</b><span class="grow"></span><span class="dim small">${d.down_bps == null ? 'no speed reading' : `${ADN}${mbps(d.down_bps)} Mbps ${AUP}${mbpsOr(d.up_bps)} Mbps`}</span></div>
      ${likely ? `<div class="ulikely">${likely}</div>` : ''}
      ${chips ? `<div class="ugrid">${chips}</div>` : `<p class="dim small upad">${D.has('dns') ? 'Nothing active right now.' : esc(D.why('dns'))}</p>`}
      ${looked.length ? `<p class="dim small upad ulook">Looked up, no connection: ${looked.map(([n, , ts, bg]) => `<span class="inl" title="${esc(n)}: ${bg ? 'background check-in' : 'looked up'} ${ago(ts)}">${appLogo(n, 13)}${esc(n)}${bg ? ' (background)' : ''}</span>`).join(', ')}</p>` : ''}
      ${fb ? '' : `<p class="dim small upad unote" tabindex="0" data-tip="${esc(D.why('flow_bytes'))}">Open connections only; per-app speed isn't measured.</p>`}
    </div>`;
}
function typeNote(d, auto, selected) {
  const c = d._c, ss = d.mdns?.services || [];
  const svc = ss.filter(k => !(k === 'raop' && ss.includes('airplay'))).map(k => SVC[k]).filter(Boolean);
  const model = c.family && c.model ? `${c.family} (${c.model})` : c.model;
  const reason = selected === 'auto' ? auto.reason : selected === d.device_type ? c.reason : 'This choice overrides automatic detection.';
  return [reason, model, svc.length ? `Offers ${svc.join(', ')}` : ''].filter(Boolean).join(' · ');
}

function deviceHeading(d) {
  const c = d._c, type = [c.kind, c.maker].filter(Boolean).join(' · ');
  const vpn = !d.offline && vpnDv(d);
  const state = d.offline ? '<span class="tag">Offline</span>'
    : vpn ? `<span class="tag${vpn.tag.cls ? ' ' + vpn.tag.cls : ''}">${esc(vpn.tag.t)}</span>` : '';
  return `<div class="dtitle">
    <span class="bigico">${devIcon(d, 28)}</span>
    <div><h2>${esc(c.label)}</h2>
      <p><button class="linkbtn dtype" data-act="rename" aria-haspopup="dialog" aria-label="${esc(type)} — edit name and type" title="Name and type">${esc(type)}
        <svg class="li" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5 4 4M4 16 17 3a2.8 2.8 0 0 1 4 4L8 20l-5 1Z"/></svg></button>${netOf(d)}${d.node && !d.offline ? `<span class="aplocation">On ${esc(apName(d))}</span>` : ''}
        ${d.me ? '<span class="tag blu">This device</span>' : ''} ${d.blocked ? '<span class="tag red">Blocked</span>' : ''} ${state}</p>
      ${away(d) ? `<p class="dim small">${onMain(d) ? 'On the main router, not on this access point.' : 'On a cable here or on the main router. This access point can only tell for Wi-Fi.'}</p>` : ''}
    </div>
  </div>`;
}

function mdLine(md) {
  if (!md) return '';
  const ss = md.services || [], svc = ss.filter(k => !(k === 'raop' && ss.includes('airplay'))).map(k => SVC[k]).filter(Boolean), model = [md.maker, md.model].filter(Boolean).join(' ');
  const parts = [svc.length ? `Offers ${svc.length > 1 ? svc.slice(0, -1).join(', ') + ' and ' + svc.at(-1) : svc[0]}.` : '', model ? `Model ${model}.` : ''].filter(Boolean);
  return parts.length ? `<p class="dim small mdl" title="What the device announces about itself on the network (mDNS)">${esc(parts.join(' '))}</p>` : '';
}

// Which of the box's networks a device is on (guest, a VLAN's name), said only when it is not
// the main one (the first segment), and not for a device that is not connected here.
const netOf = d => D.segments.length > 1 && d.segment && d.segment !== D.segments[0].id && !d.offline && !away(d) ? ` · ${esc(netLabel(d.segment))} network` : '';
// ... and in the Devices list, while the network filter shows
const netL = d => netsOn() && netOf(d) ? `<span class="netl">${esc(netLabel(d.segment))}</span>` : '';
/* ---------- VPN on a device (the page itself is vpn.js): the list's VPN label, the title tag, the path's hop and the
   control above the device's actions. model.js vpnDev has the words; op=vpn_device the change. ---------- */
const vpnOk = () => !D.ap && D.has('vpn') && !!D.vpn;
const vpnDv = d => vpnOk() ? PM.vpnDev(d, D.vpn.conns) : null;
const vpnL = d => { const dv = vpnDv(d); return dv && dv.state !== 'off' ? '<span class="netl vpnl">VPN</span>' : ''; };   // (3 letters: never cut; the name gives way)
const vpnBlk = d => (vpnDv(d) || {}).state === 'blocked';
const VPN_SHIELD = '<path d="M12 3 5 5.8v5.4c0 4.4 2.9 8.2 7 9.8 4.1-1.6 7-5.4 7-9.8V5.8L12 3Z"/>';
// what "Same as <connection>" means, under each choice's label (the option itself stays short enough for a phone)
const VPN_DOWN = { block: 'no internet until it is back', direct: 'the normal connection until it is back' };
const VPN_NOT = { needs_firewall: 'needs a firewall change first', missing: 'needs WireGuard reinstalled first' };
// a connection that can't take a device yet says why (the VPN page has the fix)
const vpnWhyNot = c => VPN_NOT[c.state] ? `${c.name} ${VPN_NOT[c.state]}. Open the VPN page to finish it.` : '';
function vpnCtl(d) {
  if (!vpnOk() || away(d)) return `<div class="vpnc" role="group" aria-labelledby="vpnH"><div class="lk-vpn-hdr"><div><b id="vpnH">VPN</b><div id="vpnS" class="dim small">${esc(away(d) ? 'Remote device' : 'Unavailable')}</div></div></div></div>`;
  const cs = D.vpn.conns, dv = vpnDv(d), c = dv && dv.conn;
  if (!cs.length) return `<div class="vpnc" role="group" aria-labelledby="vpnH"><div class="lk-vpn-hdr"><div><b id="vpnH">VPN</b><div id="vpnS" class="dim small">No tunnel configured</div></div></div><p class="vpnq"><button class="linkbtn blue" data-go="vpn">Add a VPN tunnel</button></p></div>`;
  const one = cs.length === 1, c1 = cs[0], dis = one && !c && VPN_NOT[c1.state];
  const sub = c ? c.name : dis ? vpnWhyNot(c1) : 'VPN Connection';
  const ctl = one
    ? `<label class="sw" style="flex-shrink:0;margin:0;"><input type="checkbox" role="switch" data-vpn="via" value="${esc(c1.id)}" aria-labelledby="vpnH" aria-describedby="vpnS"${c ? ' checked' : ''}${dis ? ' disabled' : ''}><i aria-hidden="true"></i></label>`
    : `<select class="vsel lk-vpn-topsel" data-vpn="via" aria-labelledby="vpnH" aria-describedby="vpnS"><option value="">Off</option>${cs.map(x => `<option value="${esc(x.id)}"${c && c.id === x.id ? ' selected' : ''}${VPN_NOT[x.state] && !(c && c.id === x.id) ? ' disabled' : ''}>${esc(x.name)}${VPN_NOT[x.state] && !(c && c.id === x.id) ? ` (${VPN_NOT[x.state].replace(' first', '')})` : ''}</option>`).join('')}</select>`;
  let h = `<div class="lk-vpn-hdr"><div><b id="vpnH">VPN</b><div id="vpnS" class="dim small">${esc(sub)}</div></div>${ctl}</div>`;
  if (c) {
    const v = d.vpn, opt = (val, t, on) => `<option value="${val}"${on ? ' selected' : ''}>${esc(t)}</option>`;
    h += `<div class="lk-vpn-2col">
      <div class="lk-vpn-opt"><label for="dvVpnDown">If VPN stops</label><select class="vsel" id="dvVpnDown" data-vpn="down">${opt('inherit', `Same as ${c.name}`, !v.down)}${opt('block', 'No internet', v.down === 'block')}${opt('direct', 'Normal internet', v.down === 'direct')}</select></div>
      <div class="lk-vpn-opt"><label for="dvVpnDns">DNS lookups</label><select class="vsel" id="dvVpnDns" data-vpn="dns">${opt('inherit', `Same as ${c.name}`, v.dns == null)}${c.dns4.length ? opt('vpn', 'Via VPN', v.dns === true) : ''}${opt('router', 'Via router', v.dns === false)}</select></div>
    </div>`;
  }
  return `<div class="vpnc" role="group" aria-labelledby="vpnH">${h}</div>`;
}
// turning it on asks first (what happens if the VPN stops, a private Wi-Fi address, what is open now); off needs no OK
async function vpnSet(d, via) {
  const label = d._c.label, mac = d.mac;
  if (!via) {
    await call('x', 'vpn_device', { mac }); (D.byMac[mac] || d).vpn = null;
    return toast(`${label} uses the normal connection again`);
  }
  const c = D.vpn.conns.find(x => x.id === via); if (!c) return;
  const down = (d.vpn && d.vpn.via === via && d.vpn.down) || c.down;
  const body = [c.state === 'off' ? `${c.name} is turned off right now. Once you turn it back on, everything this device does online goes through ${c.name}.`
    : `Everything it does online goes through ${c.name}. ${down === 'direct' ? `If ${c.name} stops, it uses the normal connection until it is back.` : `If ${c.name} stops, it has no internet until it is back or you turn this off.`}`,
    isRandom(mac) ? 'It uses a private Wi-Fi address. If it changes that address, it leaves the VPN.' : '',
    PM.vpnFwdNote(d),
    !PM.vpnCuts(D.cap('vpn').flush) ? 'What it has open now may stay on the normal connection for a few minutes.' : ''].filter(Boolean).join(' ');
  if (!await ask({ title: `Send ${label} through ${c.name}?`, body, ok: 'Send through VPN' })) return false;
  const r = await call('x', 'vpn_device', { mac, via });
  (D.byMac[mac] || d).vpn = r && r.vpn ? r.vpn : { via, down: null, dns: null, state: c.state === 'up' ? 'on' : c.down === 'direct' ? 'direct' : 'blocked' };
  toast(`${label} goes through ${c.name} now`);
}
document.addEventListener('change', async e => {
  const t = e.target; if (!t.matches || !t.matches('#detail [data-vpn]')) return;
  const d = D && D.byMac[S.sel]; if (!d) return;
  const k = t.dataset.vpn, was = d.vpn;
  try {
    if (k === 'via') { if (await vpnSet(d, t.type === 'checkbox' ? (t.checked ? t.value : '') : t.value) === false) { t.blur(); return drawDetail(true); } }
    else {
      const body = { mac: d.mac, via: was.via, down: was.down || 'inherit', dns: was.dns == null ? 'inherit' : was.dns ? 'vpn' : 'router', [k]: t.value };
      const r = await call('x', 'vpn_device', body); (D.byMac[d.mac] || d).vpn = r && r.vpn ? r.vpn : { ...was, [k]: t.value === 'inherit' ? null : k === 'dns' ? t.value === 'vpn' : t.value };
      toast('Saved');
    }
  } catch (f) { failed(f, "Couldn't change it.", { vpn_not_ready: vpnWhyNot((D.vpn.conns.find(x => x.id === (k === 'via' ? t.value : was && was.via)) || {})) || undefined }); }
  t.blur(); prep(); drawList(); drawDetail(true);
  document.querySelector(`#detail [data-vpn="${k}"]`)?.focus({ preventScroll: true });
});
// the network filter leaves nothing (the other filters alone would show something): say which networks are empty, offer the rest
function netEmpty() {
  if (S.q || !netsOn() || !Object.values(S.nets).includes(false)) return '';
  const keep = S.nets; S.nets = {}; const any = visible().length; S.nets = keep;
  if (!any) return '';
  const names = lanNets().filter(s => S.nets[s.id] !== false).map(s => netLabel(s.id));
  const what = names.length === 1 ? `the ${names[0]} network` : names.length ? `the ${names.slice(0, -1).join(', ')} or ${names.at(-1)} networks` : 'any network';
  return `<li class="empty-li netsnone"><div class="dnone"><b>Nothing on ${esc(what)} right now</b><p>Devices show up here within a minute of connecting to it.</p><button class="linkbtn blue" data-netall>Show every network</button></div></li>`;
}
/* Roaming: a device's moves between this box's radios ('self') and the access points that share their devices.
   Each node keeps one colour on every device: this box, then the access points in Settings order (never the blue of
   the activity line); a node no longer listed (an access point removed) takes a colour no listed one has, else grey. */
const ROAM_PAL = [2, 4, 5, 9, 6, 8, 10, 7, 3, 1];   // (the first ones the most apart)
const roamIds = () => ['self', ...D.nodes.filter(n => !n.self && PM.apShares(n)).map(PM.nodeKey)];
const roamCols = ids => {
  const l = roamIds(), out = {}, free = ROAM_PAL.slice(l.length);
  for (const id of ids) { const i = l.indexOf(id); out[id] = i >= 0 && i < ROAM_PAL.length ? `var(--cat-${ROAM_PAL[i]})` : free.length ? `var(--cat-${free.shift()})` : 'var(--cat-o)'; }
  return out;
};
const nodeNm = (id, cap) => id === 'self' ? (cap ? 'This ' : 'this ') + BOX() : (D.nodeById[id] || {}).name || (cap ? 'Access point' : 'an access point');
const andList = l => l.length <= 2 ? l.join(' and ') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`;
const roamSince = () => D.roaming ? D.roaming.since : new Date().setHours(0, 0, 0, 0) / 1000;
// its moves today: the router's count (the Wi-Fi page adds up the same one)
const roamToday = d => d.roams_today != null ? d.roams_today : d.roams.filter(r => r[0] >= roamSince()).length;
/* the 24-hour chart's signal: one line; for a device that moved between access points, one line a node over the time
   its 5-minute readings cover, the older readings as the one line. Scaled to the readings (-110 to -20 dBm at most) with
   a few labelled dBm lines. A gap is a time with no reading there; a lone reading is a dot */
function sigLines(d, W, H) {
  const g = d.roam_sig, hist = d.link === 'wifi' ? d.sig_hist : [], n = hist.length, at = i => D.ts - (n - 1 - i) * 900;
  const g0 = g ? g.t - (g.nodes[0].v.length - 1) * g.step : Infinity;
  const series = [], old = hist.map((v, i) => at(i) < g0 ? v : 0);
  if (old.some(Boolean)) series.push({ pts: old.map((v, i) => [W - (n - 1 - i) * (W / 95), v]), cls: 'ln-g' });
  const cols = g ? roamCols(g.nodes.map(s => s.id)) : {};
  if (g) for (const s of g.nodes) series.push({ id: s.id, col: cols[s.id], pts: s.v.map((v, j) => [W - (D.ts - (g.t - (s.v.length - 1 - j) * g.step + g.step / 2)) / (95 * 900) * W, v]) });
  for (const s of series) s.pts = s.pts.map(([x, v]) => [x, x >= 0 ? v : 0]);
  const all = series.flatMap(s => s.pts.map(p => p[1])).filter(Boolean);
  if (!all.length) return null;
  const lo = Math.max(-110, Math.min(-70, Math.floor(Math.min(...all) / 10) * 10)), hi = Math.min(-20, Math.max(lo + 30, Math.ceil(Math.max(...all) / 10) * 10));
  const y = v => H - 6 - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo) * (H - 16);
  const baseY = H - 6, topY = 10, lkc = window.LK_CHARTS;
  const splitRuns = p => {
    const out = []; let cur = [];
    for (const [x, v] of p) { if (!v) { if (cur.length) { out.push(cur); cur = []; } } else cur.push([x, y(v)]); }
    if (cur.length) out.push(cur);
    return out;
  };
  const st = hi - lo > 40 ? 20 : 10, grid = [];
  for (let v = Math.ceil(lo / st) * st; v <= hi; v += st) grid.push(v);
  const defs = [], paths = [];
  series.forEach((s, si) => {
    const strokeCol = s.col || (s.cls === 'ln-g' ? 'var(--lk-dl-color,#10b981)' : 'var(--lk-ul-color,var(--v2-accent,#3b82f6))');
    const gid = `lkSigG_${si}`;
    const runs = splitRuns(s.pts);
    if (!runs.length) return;
    if (lkc) defs.push(lkc.gradDef(gid, strokeCol, 0.22, 0));
    let lastPt = null;
    runs.forEach(r => {
      if (r.length === 1) {
        paths.push(`<path d="M${r[0][0].toFixed(1)} ${r[0][1].toFixed(1)}h0.1" class="${s.cls || 'ln-r'} dot"${s.col ? ` style="stroke:${s.col}"` : ''}/>`);
      } else {
        const dLine = lkc ? lkc.monotonePath(r, { minY: topY, maxY: baseY }) : r.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`).join(' ');
        const dArea = lkc ? lkc.areaPath(r, baseY, { minY: topY, maxY: baseY }) : '';
        if (dArea) paths.push(`<path d="${dArea}" fill="url(#${gid})" opacity="0.95"/>`);
        paths.push(`<path d="${dLine}" class="${s.cls || 'ln-r'}" style="fill:none;stroke:${strokeCol};stroke-width:2;stroke-linecap:round;stroke-linejoin:round" vector-effect="non-scaling-stroke"/>`);
      }
      lastPt = r[r.length - 1];
    });
    if (lastPt && lkc) paths.push(lkc.liveDot(lastPt[0], lastPt[1], strokeCol, 3.2));
  });
  return {
    svg: (defs.length ? `<defs>${defs.join('')}</defs>` : '') + grid.map(v => `<path d="M0 ${y(v).toFixed(1)}H${W}" class="gl" stroke-dasharray="2 4" stroke-opacity="0.14"/>`).join('') + paths.join(''),
    // each label sits in the dedicated left gutter outside the SVG, aligned with its gridline
    ylab: grid.map((v, i) => `<span class="sgy" style="top:${Math.max(5, Math.min(95, y(v) / H * 100)).toFixed(1)}%">${dbm(v)}${i === grid.length - 1 ? ' dBm' : ''}</span>`).join(''),
    legend: (series[0]?.cls ? '<span class="chipx"><i class="sw-g"></i>' + (g ? 'Earlier' : 'Signal') + '</span>' : '') + (g ? g.nodes.map(s => `<span class="chipx"><i style="background:${cols[s.id]}"></i>${esc(nodeNm(s.id, true))}</span>`).join('') : ''),
    nodes: !!g
  };
}
/* Roaming card: the one place a device's moves are listed (Connectivity logs leave those lines out while it shows) */
function roamCard(d) {
  const since = roamSince(), n = roamToday(d), today = d.roams.filter(r => r[0] >= since), runs = PM.roamRuns(d.roams).reverse();
  const been = [...new Set(today.flatMap(r => [r[1], r[2]]))].map(id => nodeNm(id));
  const sum = !n ? `No moves today. It last moved ${ago(d.roams.at(-1)[0])}.`
    : n === 1 && today.length === 1 ? `Moved once today, from ${nodeNm(today[0][1])} to ${nodeNm(today[0][2])}.`
    : `Moved ${n} times today${been.length ? ` between ${andList(been)}` : ''}.`;
  const top = snap().roamTopByMac.get(d.mac) || null;
  const nw = t => `<span class="nw">${esc(t)}</span>`;
  const sig = (a, b) => a != null && b != null ? `${dbm(a)} → ${dbm(b)} dBm` : b != null ? `${dbm(b)} dBm` : '';
  const row = r => {
    const took = r.end - r.ts < 90 ? `${Math.round(r.end - r.ts)} s` : `${Math.round((r.end - r.ts) / 60)} min`;
    const what = r.n === 1 || (r.to !== r.from && !r.cut) ? `${esc(nodeNm(r.from, true))} → ${esc(nodeNm(r.to, true))}` : `Switched between ${esc(andList(r.nodes.map(id => nodeNm(id))))} ${r.n} times`;
    const sub = r.n === 1 ? [r.band && `${r.band} GHz`, sig(r.sig0, r.sig)] : r.cut ? [`in ${took}, still switching`] : r.to === r.from ? [`in ${took}, then stayed on ${nodeNm(r.to)}`]
      : [`after switching ${r.n} times in ${took}`, r.band && `${r.band} GHz`, sig(null, r.sig)];
    const s = sub.filter(Boolean);
    return `<li><time datetime="${new Date(r.end * 1000).toISOString()}">${r.end < since ? 'Yesterday ' : ''}${clk(r.end)}</time><div><b>${what}</b>${s.length ? `<span>${s.map(nw).join(' · ')}</span>` : ''}</div></li>`;
  };
  const all = S.roamAll === d.mac, MAXR = 6;
  return `<div class="card rmcard" id="roamCard">
      <div class="hhead"><b>Roaming</b></div>
      <p class="rmsum">${esc(sum)}</p>
      ${top ? `<p class="dim small rmhint">It hears ${esc(andList(top.between.map(id => nodeNm(id))))} about equally well, so it may keep switching between them.</p>` : ''}
      <ol class="rmt" aria-label="Moves in the last 24 hours, newest first">${runs.slice(0, all ? runs.length : MAXR).map(row).join('')}</ol>${runs.length > MAXR ? `<button class="linkbtn blue rmall" data-roamall="${esc(d.mac)}">${all ? 'Show fewer' : `Show all ${runs.length}`}</button>` : ''}
    </div>`;
}
let deviceRates = new Map();
function trafficChart(d) {
  if (d.offline || d.private || !d.rate_src) return '';
  const points = deviceRates.get(d.mac) || [];
  const first = points.find(p => p.down != null || p.up != null);
  const title = '<b>Live traffic</b>';
  if (!first || first.ts === D.ts) return `<div class="card ratechart">${title}<p class="dim">${first ? 'Waiting for the next speed reading…' : 'No speed readings available.'}</p></div>`;
  const span = Math.max(10, D.ts - first.ts);
  const peak = Math.max(1, ...points.flatMap(p => [p.down || 0, p.up || 0]));
  const unit = peak >= 1e6 ? 'Mbps' : 'Kbps', scale = peak >= 1e6 ? 1e6 : 1e3;
  const step = 10 ** Math.floor(Math.log10(Math.max(1, peak / scale)));
  const top = Math.ceil(peak / scale / step * 2) * step / 2;
  const label = n => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
  const lkc = window.LK_CHARTS;
  const line = (key, title, col) => {
    const runs = []; let previous = null, cur = [];
    for (const point of points) {
      if (point[key] == null) { if (cur.length) { runs.push(cur); cur = []; } previous = null; continue; }
      const x = 600 * (1 - (D.ts - point.ts) / span), y = 108 * (1 - point[key] / (top * scale));
      const join = previous && point.ts - previous.ts <= Math.max(8, D.interval_s * 3 || 0);
      if (!join && cur.length) { runs.push(cur); cur = []; }
      cur.push([x, y]);
      previous = point;
    }
    if (cur.length) runs.push(cur);
    if (!runs.length) return '';
    const gid = `lkRt_${key}`;
    let out = lkc ? `<defs>${lkc.gradDef(gid, col, 0.24, 0)}</defs>` : '';
    let lp = null;
    for (const r of runs) {
      if (r.length === 1) {
        out += `<path class="${key}" vector-effect="non-scaling-stroke" d="M${r[0][0].toFixed(2)} ${r[0][1].toFixed(2)}h0"><title>${title}</title></path>`;
      } else {
        const dLine = lkc ? lkc.monotonePath(r, { minY: 0, maxY: 108 }) : r.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join('');
        const dArea = lkc ? lkc.areaPath(r, 108, { minY: 0, maxY: 108 }) : '';
        if (dArea) out += `<path d="${dArea}" fill="url(#${gid})"/>`;
        out += `<path class="${key}" vector-effect="non-scaling-stroke" style="stroke:${col}" d="${dLine}"><title>${title}</title></path>`;
      }
      lp = r[r.length - 1];
    }
    if (lp && lkc) out += lkc.liveDot(lp[0], lp[1], col, 3.2);
    return out;
  };
  const legend = key => points.some(p => p[key] != null) ? `<span class="chartkey ${key}">${key === 'down' ? 'Download' : 'Upload'}</span>` : '';
  return `<div class="card ratechart">
    <div class="charttitle">${title}${legend('down')}${legend('up')}</div>
    <div class="rateplot">
      <div class="rateaxis"><span>${label(top)} ${unit}</span><span>${label(top / 2)}</span><span>0</span></div>
      <svg role="img" aria-label="Traffic over the last ${span} seconds, peak ${label(peak / scale)} ${unit}" viewBox="0 0 600 108" preserveAspectRatio="none">
        <path class="raterules" stroke-dasharray="2 4" stroke-opacity="0.14" vector-effect="non-scaling-stroke" d="M0 0H600 M0 54H600 M0 108H600"/>
        ${line('down', 'Download', 'var(--lk-dl-color,#10b981)')}${line('up', 'Upload', 'var(--lk-ul-color,var(--v2-accent,#3b82f6))')}
      </svg>
      <div class="ratetime"><span>${span} s ago</span><span>${Math.round(span / 2)} s ago</span><span>Now</span></div>
    </div></div>`;
}

let historyRequest = null, historyEpoch = 0;
function invalidateDays() {
  historyEpoch++;
  window.LOOKOUT_MODEL.ins.clear();
  window.LK_INS?.clear();
  window.LK_MAP?.clear();
  for (const key of Object.keys(DAYC)) delete DAYC[key];
}
function clearHistoryCache() {
  invalidateDays();
  deviceRates.clear();
  resetRecords();
}
async function fetchDay(day, controller = new AbortController()) {
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    return await call('x', 'day', null, { date: day }, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}
const calendarDay = (ts, back = 0) => {
  const date = new Date(ts * 1000);
  date.setDate(date.getDate() - back);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('-');
};
// A year of daily usage shares four date formats across both pickers.
const dateFormats = new Map();
const shortDate = (day, weekday) => {
  const d = new Date(day + 'T12:00:00');
  const year = d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric', key = weekday + '/' + year;
  if (!dateFormats.has(key)) dateFormats.set(key, new Intl.DateTimeFormat(undefined, { weekday, day: 'numeric', month: 'short', year }));
  return dateFormats.get(key).format(d);
};
// The router lists its current date last, even before the first save after midnight.
function activityDay(back = 0) {
  const last = D.days.at(-1);
  const noon = Date.parse(last + 'T12:00:00') / 1000;
  return calendarDay(Number.isFinite(noon) && Math.abs(noon - D.ts) < 129600 ? noon : D.ts, back);
}
function periodDays(range) {
  if (range === 'today' || range === 'yesterday') return [activityDay(range === 'today' ? 0 : 1)];
  if (range === 'week' || range === 'month') {
    const start = activityDay(range === 'week' ? 6 : 29);
    return D.days.filter(day => day >= start && day <= activityDay());
  }
  return [range];
}
// Only fetch dates while this view is open. A slow router sees one request at a time.
async function readDeviceDay(day) {
  if (historyRequest) return;
  const request = new AbortController();
  historyRequest = request;
  const epoch = historyEpoch;
  let entry;
  try {
    entry = await fetchDay(day, request);
  } catch (error) {
    entry = { _err: error.code === 'no data for that day' ? 'No saved data for this date.' : 'Could not read this date.' };
  }
  if (request !== historyRequest) return;
  historyRequest = null;
  if (epoch !== historyEpoch || !$('keybox').hidden) return;
  DAYC[day] = { ...entry, _at: Date.now() };
  const body = $('detail').querySelector('.recordbody'), device = D.byMac[S.sel];
  if (body && device && !device.private && S.view === 'clients' && S.tab === 'activity') {
    const html = deviceRecords(device, true);
    if (body.__h !== html) { body.innerHTML = html; body.__h = html; }
  }
}
// Pause freezes the source rows, so changing search or sort still works.
let recordsView;
function resetRecords() {
  historyRequest?.abort();
  historyRequest = null;
  recordsView = { query: '', sort: '', paused: false, source: [] };
  S.recordLimit = 50;
}
resetRecords();
function deviceRecords(d, bodyOnly = false) {
  const logs = S.tab === 'logs', range = logs ? S.logRange : S.activityRange, live = range === 'live';
  const opts = (field, label, value, choices) => `<select class="btn" data-record="${field}" aria-label="${label}">${choices.map(([key, text]) => `<option value="${esc(key)}"${key === value ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select>`;
  const events = logs ? PM.deviceLog(d, D.events, nodeNm) : [];
  const dates = logs ? [...new Set(events.map(e => calendarDay(e.ts)))] : D.days.slice().sort().reverse();
  const periods = [...(logs ? [['all', 'All events'], ['hour', 'Last hour']] : [['live', 'Live']]), ['today', 'Today'], ['yesterday', 'Yesterday'],
    ...(logs ? [] : [['week', 'Last 7 days'], ['month', 'Last 30 days']]), ...dates.filter(day => /^\d{4}-\d\d-\d\d$/.test(day) && day < (logs ? calendarDay(D.ts, 1) : activityDay(1))).map(day => [day, shortDate(day)])];
  if (!periods.some(([k]) => k === range)) periods.push([range, shortDate(range)]);
  const kind = S.activityKind;
  const head = logs ? '<b>Connectivity</b>' : opts('activityKind', 'Group activity by', kind, [['apps', 'Apps'], ['domains', 'Domains'], ['destinations', 'Destinations'], ['flows', 'Connections']]);
  const view = recordsView;
  const connection = kind === 'flows', destination = kind === 'destinations';
  const sortBy = logs ? [['newest', 'Newest first'], ['oldest', 'Oldest first'], ['name', 'Event A–Z']]
    : [...(connection && !live ? [['newest', 'Newest first'], ['oldest', 'Oldest first']] : []),
      ...(destination && live ? [['connections', 'Most open']] : []),
      ...((!live && kind !== 'domains') || (connection && D.has('flow_bytes')) ? [['bytes', 'Most data']] : []),
      ...(!destination && !connection ? [['queries', 'Most lookups']] : []), ['name', 'Name A–Z']];
  const sort = sortBy.some(([k]) => k === view.sort) ? view.sort : sortBy[0][0];
  const prompt = logs ? 'Search events' : connection ? 'Search connections' : destination ? 'Search destinations' : kind === 'apps' ? 'Search apps' : 'Search domains';
  const network = connection || destination;
  const needsSites = kind === 'domains' || (!live && network);
  const canRead = logs || ((!needsSites || D.sites) && (!live || D.has(network ? 'flows' : 'dns')));
  const pause = (live && canRead) || (logs && ['all', 'hour', 'today'].includes(range));
  if (!pause) view.paused = false;
  const controls = `<div class="recbar">${head}${opts(logs ? 'logRange' : 'activityRange', 'Time period', range, periods)}
    ${pause ? `<button type="button" class="btn" data-record-pause aria-label="${view.paused ? 'Resume' : 'Pause'} list updates">${view.paused ? 'Resume' : 'Pause'}</button>` : ''}</div>
    ${canRead ? `<div class="recfilter"><input id="recordSearch" type="search" autocomplete="off" placeholder="${prompt}" aria-label="${prompt}" value="${esc(view.query)}">
      ${opts('sort', 'Sort by', sort, sortBy)}</div>` : ''}`;
  let noMatch = false;
  function filter(records) {
    if (!view.paused) view.source = records;
    const found = PM.filterRecords(view.source, view.query, sort);
    noMatch = !found.length && !!view.source.length;
    return found;
  }
  const time = ts => `<time datetime="${new Date(ts * 1000).toISOString()}">${shortDate(calendarDay(ts))}<small>${clk(ts)}</small></time>`;
  let rows = [], message = '', note = '';
  if (logs) {
    const targetDay = range === 'today' || range === 'yesterday' ? calendarDay(D.ts, range === 'today' ? 0 : 1) : range;
    rows = filter(events.filter(e => range === 'all' || (range === 'hour' ? e.ts >= D.ts - 3600 : calendarDay(e.ts) === targetDay)))
      .map(e => `<li><span>${unitNb(esc(e.text))}</span>${time(e.ts)}</li>`);
    if (!rows.length) message = range === 'all' ? 'No connection changes recorded yet.' : 'No connection changes in this period.';
  } else {
    let records = [];
    if (needsSites && !D.sites) {
      message = 'To record sites and destinations, turn on <button class="linkbtn blue" data-go="settings" data-section="history">per-device site lists</button> in Settings.';
    } else if (live) {
      if (network && !D.has('flows')) message = esc(D.why('flows'));
      else if (!network && !D.has('dns')) message = esc(D.why('dns'));
      else if (network) {
        records = d.flows.map(([name, proto, port, size, app]) => ({ name, proto, port, bytes: D.has('flow_bytes') && num(size) ? size : null, app }));
        if (kind === 'destinations') {
          const counts = new Map();
          for (const { name } of records) counts.set(name, (counts.get(name) || 0) + 1);
          records = [...counts].map(([name, n]) => ({ name, connections: n, detail: plural(n, 'connection') }));
        }
      } else records = (kind === 'apps' ? d.apps : d.domains || []).map(([name, queries]) => ({ name, queries }));
    } else {
      const dates = periodDays(range);
      // Finish the range before retrying a slow day. Keep results visible during retries.
      const unread = dates.find(day => !DAYC[day]);
      const next = unread || dates.find(day => (DAYC[day]._err || day === activityDay()) && Date.now() - DAYC[day]._at > 60000);
      if (next) readDeviceDay(next);
      if (unread) {
        message = 'Loading history…';
      } else {
        const missing = dates.filter(day => DAYC[day]._err);
        if (missing.length) note = dates.length === 1 ? DAYC[missing[0]]._err : `${plural(missing.length, 'saved day')} unavailable.`;
        records = PM.deviceActivity(dates.map(day => DAYC[day].dev?.[d.mac]).filter(Boolean), kind);
        if (network && records.length) note += ' Based on up to 150 recent traffic samples per day.';
      }
    }
    records = filter(records);
    rows = records.slice(0, S.recordLimit).map(r => {
      const meta = [r.app, r.ip !== r.name && r.ip, r.proto && `${String(r.proto).toUpperCase()} ${r.port || ''}`, r.ts && `${shortDate(calendarDay(r.ts))}, ${clk(r.ts).replace(/ /g, '\u00a0')}`].filter(Boolean);
      const count = r.queries == null ? '' : `${r.queries.toLocaleString()} ${r.queries === 1 ? 'lookup' : 'lookups'}`;
      return `<li>${kind === 'apps' ? appTile(r.name, 12, 'mini') : ''}<span class="${kind !== 'apps' ? 'sen' : ''}">${esc(r.name)}${meta.length ? `<small>${meta.map(x => `<span class="recordpart">${esc(x)}</span>`).join(' · ')}</small>` : ''}</span><span>${r.bytes != null ? bytes(r.bytes) + (count ? `<small>${count}</small>` : '') : r.detail || count || '—'}</span></li>`;
    });
    if (!message && !rows.length && !note) message = live ? 'No recent activity.' : 'No saved activity in this period.';
    if (records.length > rows.length) rows.push('<li><button class="linkbtn blue" data-record-more>Show more</button></li>');
  }
  if (noMatch) message = 'No matches. <button type="button" class="linkbtn blue" data-clear-records>Clear search</button>';
  const body = `${message || note ? `<p class="dim">${message || note}</p>` : ''}<ul>${rows.join('')}</ul>`;
  return bodyOnly ? body : `<div class="card records">${controls}<div class="recordbody">${body}</div></div>`;
}
function refreshRecordRows() {
  const d = D.byMac[S.sel], body = $('detail').querySelector('.recordbody');
  if (body && d && !d.private) put(body, deviceRecords(d, true));
}
/* ----- Enhanced Device Analytics ----- */
const devHistInflight = new Set();
const devRtBuf = new Map();

function pushRtSample(d) {
  if (!d || !d.mac) return;
  const arr = devRtBuf.get(d.mac) || [];
  const now = Math.floor(Date.now() / 1000);
  const rx = +(d.down_bps ?? d.dl_bps ?? d.rx_bps ?? 0);
  const tx = +(d.up_bps ?? d.ul_bps ?? 0);
  if (!arr.length || now - arr[arr.length - 1].ts >= 4) {
    arr.push({ ts: now, rx: Math.max(0, rx), tx: Math.max(0, tx) });
    if (arr.length > 120) arr.shift();
    devRtBuf.set(d.mac, arr);
  }
}

function getAllKnownDays() {
  const today = dkey(new Date());
  return [...new Set([...(D.days || []), today])].sort().reverse();
}

function ensureDevDays(dates) {
  const today = getAllKnownDays()[0] || dkey(new Date());
  const need = dates.filter(dt => {
    if (!dt || devHistInflight.has(dt)) return false;
    const j = DAYC[dt];
    return !j || ((j._err || dt === today) && Date.now() - j._at > 15e3);
  });
  need.forEach(dt => {
    devHistInflight.add(dt);
    call('x', 'day', null, { date: dt })
      .then(r => { r._at = Date.now(); DAYC[dt] = r; if (S.view === 'clients' && !S.md && typeof drawList === 'function') drawList(); if (S.md && typeof drawDetail === 'function') drawDetail(true); if (window.LK_INS && typeof window.LK_INS.draw === 'function') window.LK_INS.draw(); })
      .catch(f => {
        DAYC[dt] = {
          _at: Date.now(),
          _err: f.code === 'no data for that day' ? 'No data saved for this day.' : 'Could not load day data.'
        };
      })
      .finally(() => {
        devHistInflight.delete(dt);
        if ($('detail') && S.sel) {
          const ae = document.activeElement;
          if (ae && ae.id === 'devRangeSel') ae.blur();
          drawDetail(true);
        }
      });
  });
}

function resolveDevDates(range) {
  const days = getAllKnownDays();
  const today = days[0] || dkey(new Date());
  const yestStr = dkey(new Date(Date.now() - 864e5));
  const yest = days.includes(yestStr) ? yestStr : (days[1] || yestStr);
  if (range === 'today' || range === '1h' || range === 'live') return [today];
  if (range === 'yesterday') return [yest];
  if (range === '7d') {
    const cut = dkey(new Date(Date.now() - 6 * 864e5));
    const list = days.filter(dt => dt >= cut && dt <= today);
    return list.length ? list : days.slice(0, 7);
  }
  if (range === '30d' || range === 'all') {
    const cut = dkey(new Date(Date.now() - 29 * 864e5));
    const list = days.filter(dt => dt >= cut && dt <= today);
    return list.length ? list : days;
  }
  return [range];
}

function fmtAgoShort(ts) {
  if (!ts) return '—';
  const s = Math.max(1, Math.floor(Date.now() / 1000 - ts));
  if (s < 60) return s + 's ago';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return Math.floor(s / 86400) + 'd ago';
}

function fmtClock(ts) {
  if (!ts) return '—';
  const dt = new Date(ts * 1000);
  const p = n => String(n).padStart(2, '0');
  return `${p(dt.getHours())}:${p(dt.getMinutes())}:${p(dt.getSeconds())}`;
}

let __lkCid = 0;
function renderDualChart(title, pts, iconSvg, wk) {
  const lkc = window.LK_CHARTS;
  const list = Array.isArray(pts) && pts.length ? pts : [{ rx: 0, tx: 0, lbl: 'Start' }, { rx: 0, tx: 0, lbl: 'Now' }];
  const W = 1000, H = 128, topY = 8, botY = H - 8;
  const rawMax = Math.max(1000, ...list.map(p => Math.max(p.rx || 0, p.tx || 0)));
  const maxBps = lkc && lkc.niceMax ? lkc.niceMax(rawMax * 1.12, 1000) : rawMax * 1.15;
  const fmtRate = lkc ? lkc.fmtRate : (bps => bps >= 1e6 ? (bps / 1e6).toFixed(1) + ' Mbps' : bps >= 1e3 ? Math.round(bps / 1e3) + ' Kbps' : '0 bps');
  const xAt = i => list.length > 1 ? (i / (list.length - 1)) * W : W / 2;
  const yAt = v => botY - (Math.min(maxBps, Math.max(0, v || 0)) / maxBps) * (botY - topY);

  const rxCoords = list.map((p, i) => [xAt(i), yAt(p.rx)]);
  const txCoords = list.map((p, i) => [xAt(i), yAt(p.tx)]);
  const bounds = { minY: topY, maxY: botY };
  const rxLine = lkc ? lkc.monotonePath(rxCoords, bounds) : rxCoords.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const txLine = lkc ? lkc.monotonePath(txCoords, bounds) : txCoords.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const rxArea = lkc ? lkc.areaPath(rxCoords, botY, bounds) : '';
  const txArea = lkc ? lkc.areaPath(txCoords, botY, bounds) : '';

  const gid = `lkdc_${(++__lkCid) % 999}`;
  const dlCol = 'var(--lk-dl-color,#10b981)', ulCol = 'var(--lk-ul-color,var(--v2-accent,#3b82f6))';
  const last = list[list.length - 1] || { rx: 0, tx: 0 };
  const firstLbl = list[0]?.lbl || '';
  const midLbl = list.length >= 3 ? (list[Math.floor(list.length / 2)]?.lbl || '') : '';
  const lastLbl = list[list.length - 1]?.lbl || '';
  const gridYs = [0, 1, 2, 3].map(i => yAt((maxBps * i) / 3).toFixed(1));
  const tipPts = esc(JSON.stringify(list.map(p => ({ l: p.lbl || '', s: [{ n: 'Download', v: fmtRate(p.rx), c: dlCol }, { n: 'Upload', v: fmtRate(p.tx), c: ulCol }] }))));

  return `<div class="card pad v2-dual-card"${wk ? ` data-widget-key="${esc(wk)}"` : ''}>` +
    `<div class="lk-sec-hd"><span class="lk-sec-ico">${iconSvg || '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>'}</span><b>${esc(title)}</b><span class="grow"></span>` +
      `<span class="lk-rate-pill" aria-label="Latest rate">↓ ${esc(fmtRate(last.rx))} · ↑ ${esc(fmtRate(last.tx))}</span>` +
      `<span class="lk-dc-leg"><span><i style="background:${dlCol}"></i>DL</span><span><i style="background:${ulCol}"></i>UL</span></span></div>` +
    `<div class="lk-dchart">` +
      `<div class="lk-dchart-y" aria-hidden="true"><span>${fmtRate(maxBps)}</span><span>${fmtRate(maxBps / 2)}</span><span>0 bps</span></div>` +
      `<div class="lk-dchart-plot" data-lk-pts="${tipPts}">` +
        `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(title)}">` +
          `<defs>${lkc ? lkc.gradDef(gid + 'd', dlCol, 0.28, 0) + lkc.gradDef(gid + 'u', ulCol, 0.2, 0) : ''}</defs>` +
          gridYs.map((gy, gi) => `<line x1="0" y1="${gy}" x2="${W}" y2="${gy}" stroke="currentColor" stroke-opacity="${gi === 0 ? '0.16' : '0.1'}"${gi === 0 ? '' : ' stroke-dasharray="2 4"'} stroke-width="1" vector-effect="non-scaling-stroke"/>`).join('') +
          `${txArea ? `<path d="${txArea}" fill="url(#${gid}u)"/>` : ''}` +
          `${rxArea ? `<path d="${rxArea}" fill="url(#${gid}d)"/>` : ''}` +
          `${txLine ? `<path d="${txLine}" fill="none" style="stroke:${ulCol}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/>` : ''}` +
          `${rxLine ? `<path d="${rxLine}" fill="none" style="stroke:${dlCol}" stroke-width="2.2" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/>` : ''}` +
          `${lkc && txCoords.length ? lkc.liveDot(txCoords[txCoords.length - 1][0], txCoords[txCoords.length - 1][1], ulCol, 3) : ''}` +
          `${lkc && rxCoords.length ? lkc.liveDot(rxCoords[rxCoords.length - 1][0], rxCoords[rxCoords.length - 1][1], dlCol, 3.5) : ''}` +
        `</svg>` +
      `</div>` +
      `<div class="lk-dchart-x"><span>${esc(firstLbl)}</span><span>${esc(midLbl)}</span><span>${esc(lastLbl)}</span></div>` +
    `</div>` +
  `</div>`;
}

function fmtBytesShort(b) {
  b = Math.max(0, +b || 0);
  if (b >= 1e9) return (b / 1e9).toFixed(b >= 10e9 ? 1 : 2) + ' GB';
  if (b >= 1e6) return (b / 1e6).toFixed(b >= 10e6 ? 0 : 1) + ' MB';
  if (b >= 1e3) return Math.round(b / 1e3) + ' KB';
  return Math.round(b) + ' B';
}
function fmtHrSlot(ts) {
  const dt = new Date(ts * 1000);
  return String(dt.getHours()).padStart(2, '0') + ':00';
}
function buildHourlyTraffic(d, a, rxB, txB, nowSec) {
  const _dNow = new Date((nowSec || Math.floor(Date.now() / 1000)) * 1000);
  _dNow.setMinutes(0, 0, 0);
  const endH = Math.floor(_dNow.getTime() / 1000);
  const slots = Array.from({ length: 24 }, (_, i) => {
    const ts = endH - (23 - i) * 3600;
    const hr = new Date(ts * 1000).getHours();
    return { ts, hr, rx: 0, tx: 0, lbl: i === 23 ? 'Now' : fmtHrSlot(ts), tipLbl: `${fmtHrSlot(ts)}–${String(hr).padStart(2, '0')}:59`, est: false, has: false };
  });
  const hasRealHr = a && Array.isArray(a.hrRx) && (a.hrRx.some(v => v > 0) || (a.hrTx || []).some(v => v > 0));
  let source = 'none', firstIdx = -1;
  if (hasRealHr) {
    source = 'hourly';
    const curHr = new Date(endH * 1000).getHours();
    slots.forEach((s, i) => {
      if (s.hr > curHr && i > 23 - curHr) return;
      const rx = ((a.hrRx[s.hr] || 0) * 8) / 3600;
      const tx = (((a.hrTx && a.hrTx[s.hr]) || 0) * 8) / 3600;
      if (rx > 0 || tx > 0) { s.rx = rx; s.tx = tx; s.has = true; if (firstIdx < 0) firstIdx = i; }
    });
  } else if (d && Array.isArray(d.act) && d.act.length) {
    // d.act is rolling 96 x 15-min total (rx+tx) average Mbps buckets ending at nowSec
    source = 'act';
    const totDay = (a && ((a.totRx || 0) + (a.totTx || 0))) || 0;
    const rtArr = devRtBuf.get(d.mac) || [];
    const rtSumRx = rtArr.reduce((s, p) => s + (p.rx || 0), 0);
    const rtSumTx = rtArr.reduce((s, p) => s + (p.tx || 0), 0);
    const dlRatio = totDay > 0 ? Math.max(0.05, Math.min(0.95, (a.totRx || 0) / totDay))
      : (rtSumRx + rtSumTx) > 0 ? Math.max(0.05, Math.min(0.95, rtSumRx / (rtSumRx + rtSumTx)))
      : (rxB + txB) > 0 ? Math.max(0.05, Math.min(0.95, rxB / (rxB + txB))) : 0.8;
    const nAct = d.act.length;
    const sums = Array(24).fill(0), cnts = Array(24).fill(0);
    for (let j = 0; j < nAct; j++) {
      const qFromEnd = nAct - 1 - j;
      const slotIdx = 23 - Math.floor(qFromEnd / 4);
      if (slotIdx < 0 || slotIdx >= 24) continue;
      const mbpsVal = Math.max(0, +d.act[j] || 0);
      sums[slotIdx] += mbpsVal * 1e6; // Mbps -> bps
      cnts[slotIdx]++;
    }
    slots.forEach((s, i) => {
      if (cnts[i] > 0) {
        const avgBps = sums[i] / cnts[i];
        s.rx = avgBps * dlRatio;
        s.tx = avgBps * (1 - dlRatio);
        s.est = true;
        s.has = avgBps > 0;
        if (firstIdx < 0 && (avgBps > 0 || cnts[i] > 0)) firstIdx = i;
      }
    });
  }
  // Fold live rolling samples into current hour slot so recent DL/UL appears immediately
  const rtArr = (d && devRtBuf.get(d.mac)) || [];
  if (rtArr.length) {
    const avgRx = rtArr.reduce((s, p) => s + (p.rx || 0), 0) / rtArr.length;
    const avgTx = rtArr.reduce((s, p) => s + (p.tx || 0), 0) / rtArr.length;
    if ((avgRx + avgTx) > (slots[23].rx + slots[23].tx) * 0.9 || !slots[23].has) {
      slots[23].rx = Math.max(slots[23].rx, avgRx);
      slots[23].tx = Math.max(slots[23].tx, avgTx);
      slots[23].has = (slots[23].rx + slots[23].tx) > 0;
      if (source === 'none') source = 'live';
      if (firstIdx < 0) firstIdx = 23;
    }
  } else if (!slots[23].has && (rxB > 0 || txB > 0)) {
    slots[23].rx = rxB; slots[23].tx = txB; slots[23].has = true;
    if (source === 'none') source = 'live';
    if (firstIdx < 0) firstIdx = 23;
  }
  const hasAny = slots.some(s => s.rx > 0 || s.tx > 0);
  const sinceIdx = firstIdx >= 0 ? firstIdx : 23;
  const sinceLbl = fmtHrSlot(slots[sinceIdx].ts);
  const meta = !hasAny ? '' : (sinceIdx > 0 ? `Recorded since ${sinceLbl}` : (source === 'act' ? 'Rolling 24h · from 15-min activity' : 'Rolling 24h'));
  return { slots, hasAny, meta, source, sinceIdx };
}

function renderPillBarChart(title, pts, iconSvg, wk, meta) {
  const lkc = window.LK_CHARTS;
  const list = Array.isArray(pts) && pts.length ? pts : [];
  const n = Math.max(1, list.length);
  const W = 1000, H = 128, topY = 8, botY = H - 8, plotH = botY - topY;
  const rawMax = Math.max(1000, ...list.map(p => Math.max(p.rx || 0, p.tx || 0)));
  const maxBps = lkc && lkc.niceMax ? lkc.niceMax(rawMax * 1.12, 1000) : rawMax * 1.18;
  const fmtRate = lkc ? lkc.fmtRate : (bps => bps >= 1e6 ? (bps / 1e6).toFixed(1) + ' Mbps' : bps >= 1e3 ? Math.round(bps / 1e3) + ' Kbps' : '0 bps');
  const dlCol = 'var(--lk-dl-color,#10b981)', ulCol = 'var(--lk-ul-color,var(--v2-accent,#3b82f6))';
  const gid = `lkpb_${(++__lkCid) % 999}`;
  const slotW = W / n, pad = Math.max(2, slotW * 0.16), innerW = Math.max(4, slotW - pad * 2);
  const pairGap = Math.max(1.5, Math.min(3, innerW * 0.12));
  const barW = Math.max(2.5, (innerW - pairGap) / 2);
  const gridYs = [0, 1, 2, 3].map(i => (botY - (plotH * i) / 3).toFixed(1));
  const bars = list.map((p, i) => {
    const rx = Math.max(0, p.rx || 0), tx = Math.max(0, p.tx || 0);
    const x0 = i * slotW + pad, x1 = x0 + barW + pairGap;
    if (rx <= 0 && tx <= 0) {
      return `<rect x="${x0.toFixed(1)}" y="${(botY - 2.5).toFixed(1)}" width="${innerW.toFixed(1)}" height="2.5" rx="1.2" fill="currentColor" opacity="0.14"/>`;
    }
    const out = [];
    if (rx > 0) {
      const h = Math.max(4, Math.min(plotH, (rx / maxBps) * plotH));
      out.push(`<path d="${lkc ? lkc.pillBar(x0, botY - h, barW, h, 4) : ''}" fill="url(#${gid}d)"/>`);
    } else out.push(`<rect x="${x0.toFixed(1)}" y="${(botY - 2).toFixed(1)}" width="${barW.toFixed(1)}" height="2" rx="1" fill="currentColor" opacity="0.12"/>`);
    if (tx > 0) {
      const h = Math.max(4, Math.min(plotH, (tx / maxBps) * plotH));
      out.push(`<path d="${lkc ? lkc.pillBar(x1, botY - h, barW, h, 4) : ''}" fill="url(#${gid}u)"/>`);
    } else out.push(`<rect x="${x1.toFixed(1)}" y="${(botY - 2).toFixed(1)}" width="${barW.toFixed(1)}" height="2" rx="1" fill="currentColor" opacity="0.12"/>`);
    return out.join('');
  }).join('');
  const tipPts = esc(JSON.stringify(list.map(p => ({
    l: (p.tipLbl || p.lbl || '') + (p.est ? ' (est.)' : ''),
    s: [
      { n: 'Download', v: `${fmtRate(p.rx)} · ${fmtBytesShort((p.rx || 0) * 3600 / 8)}`, c: dlCol },
      { n: 'Upload', v: `${fmtRate(p.tx)} · ${fmtBytesShort((p.tx || 0) * 3600 / 8)}`, c: ulCol }
    ]
  }))));
  const xTickIdxs = list.length === 24
    ? [0, 6, 12, 18, 23]
    : list.length >= 5
      ? [0, Math.round((list.length - 1) * 0.25), Math.round((list.length - 1) * 0.5), Math.round((list.length - 1) * 0.75), list.length - 1]
      : list.map((_, i) => i);
  const xTicks = xTickIdxs.map(idx => `<span>${esc(list[idx].lbl || '')}</span>`).join('');
  return `<div class="card pad v2-dual-card"${wk ? ` data-widget-key="${esc(wk)}"` : ''}>` +
    `<div class="lk-sec-hd"><span class="lk-sec-ico">${iconSvg || '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 20V10M12 20V4M6 20v-6"/></svg>'}</span><b>${esc(title)}</b>${meta ? `<span class="dim small lk-ch-meta">${esc(meta)}</span>` : ''}<span class="grow"></span>` +
      `<span class="lk-dc-leg"><span><i style="background:${dlCol}"></i>DL</span><span><i style="background:${ulCol}"></i>UL</span></span></div>` +
    `<div class="lk-dchart">` +
      `<div class="lk-dchart-y" aria-hidden="true"><span>${fmtRate(maxBps)}</span><span>${fmtRate(maxBps / 2)}</span><span>0 bps</span></div>` +
      `<div class="lk-dchart-plot" data-lk-pts="${tipPts}">` +
        `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(title)}">` +
          `<defs>${lkc ? lkc.gradDef(gid + 'd', dlCol, 0.94, 0.48) + lkc.gradDef(gid + 'u', ulCol, 0.9, 0.42) : ''}</defs>` +
          gridYs.map((gy, gi) => `<line x1="0" y1="${gy}" x2="${W}" y2="${gy}" stroke="currentColor" stroke-opacity="${gi === 0 ? '0.16' : '0.1'}"${gi === 0 ? '' : ' stroke-dasharray="2 4"'} stroke-width="1" vector-effect="non-scaling-stroke"/>`).join('') +
          bars +
        `</svg>` +
      `</div>` +
      `<div class="lk-dchart-x">${xTicks}</div>` +
    `</div>` +
  `</div>`;
}

function getDayDev(j, mac) {
  if (!j || j._err || !j.dev || Array.isArray(j.dev) || !mac) return null;
  if (j.dev[mac]) return j.dev[mac];
  const low = String(mac).toLowerCase();
  if (j.dev[low]) return j.dev[low];
  const up = low.toUpperCase();
  if (j.dev[up]) return j.dev[up];
  for (const [k, v] of Object.entries(j.dev)) {
    if (String(k).toLowerCase() === low) return v;
  }
  return null;
}
function buildDevAnalytics(d, range) {
  pushRtSample(d);
  const allDays = getAllKnownDays();
  const dates = resolveDevDates(range);
  ensureDevDays([...new Set([...dates, ...allDays])]);
  const today = allDays[0] || dkey(new Date());
  const loading = dates.some(dt => devHistInflight.has(dt) && !DAYC[dt]);
  const apps = new Map(), doms = new Map(), dsts = new Map();
  const flows = [], hrRx = Array(24).fill(0), hrTx = Array(24).fill(0);
  let totRx = 0, totTx = 0, totB = 0, allTimeBytes = 0, matchedDays = 0;

  for (const dt of allDays) {
    const j = DAYC[dt];
    const x = getDayDev(j, d.mac);
    if (!x) continue;
    allTimeBytes += Math.max(+(x.b || 0), (+(x.rx || 0)) + (+(x.tx || 0)));
  }

  for (const dt of dates) {
    const j = DAYC[dt];
    const x = getDayDev(j, d.mac);
    if (!x) continue;
    matchedDays++;
    const dayB = +(x.b || 0);
    const dayRx = +(x.rx || 0);
    const dayTx = +(x.tx || 0);
    totB += Math.max(dayB, dayRx + dayTx);
    totRx += dayRx;
    totTx += dayTx;

    if (x.hr && !Array.isArray(x.hr) && (dates.length === 1 || dt === today)) {
      for (const [hk, hv] of Object.entries(x.hr)) {
        const idx = +hk;
        if (idx >= 0 && idx < 24 && Array.isArray(hv)) {
          hrRx[idx] += +hv[0] || 0;
          hrTx[idx] += +hv[1] || 0;
        }
      }
    }

    const dayTs = (() => {
      const [yy, mm, dd] = String(dt).split('-').map(Number);
      return (yy && mm && dd) ? Math.min(Math.floor(new Date(yy, mm - 1, dd, 23, 59, 0).getTime() / 1000), (D && D.ts) ? D.ts : Math.floor(Date.now() / 1000)) : 0;
    })();
    const multiDay = dates.length > 1;
    if (x.ab2 && !Array.isArray(x.ab2)) {
      for (const [k, v] of Object.entries(x.ab2)) {
        if (!Array.isArray(v)) continue;
        const mk = multiDay ? `${k}::${dt}` : k;
        const c = apps.get(mk) || { name: k, rx: 0, tx: 0, fl: 0, ts: dayTs };
        c.rx += +v[0] || 0; c.tx += +v[1] || 0;
        c.fl += +v[2] || 0; const vTs = +v[3] > 946684800 ? +v[3] : 0; c.ts = (vTs && dkey(new Date(vTs * 1000)) === dt) ? Math.max(c.ts, vTs) : (c.ts || dayTs);
        apps.set(mk, c);
      }
    }
    const legacyApps = (x.app && !Array.isArray(x.app)) ? x.app
      : (x.ab && !Array.isArray(x.ab)) ? x.ab : null;
    if (legacyApps) {
      for (const [k, v] of Object.entries(legacyApps)) {
        if (k === '(other)') continue;
        const mk = multiDay ? `${k}::${dt}` : k;
        const c = apps.get(mk) || { name: k, rx: 0, tx: 0, fl: 0, ts: dayTs };
        if (c.fl === 0) c.fl += +v || 0;
        apps.set(mk, c);
      }
    }

    if (x.dom2 && !Array.isArray(x.dom2)) {
      for (const [k, v] of Object.entries(x.dom2)) {
        if (!Array.isArray(v)) continue;
        const mk = multiDay ? `${k}::${dt}` : k;
        const c = doms.get(mk) || { dom: k, rx: 0, tx: 0, fl: 0, ts: dayTs };
        c.rx += +v[0] || 0; c.tx += +v[1] || 0;
        c.fl += +v[2] || 0; const vTs = +v[3] > 946684800 ? +v[3] : 0; c.ts = (vTs && dkey(new Date(vTs * 1000)) === dt) ? Math.max(c.ts, vTs) : (c.ts || dayTs);
        doms.set(mk, c);
      }
    }
    if (x.dom && !Array.isArray(x.dom)) {
      for (const [k, v] of Object.entries(x.dom)) {
        if (k === '(other)') continue;
        const mk = multiDay ? `${k}::${dt}` : k;
        const c = doms.get(mk) || { dom: k, rx: 0, tx: 0, fl: 0, ts: dayTs };
        if (c.fl === 0) c.fl += +v || 0;
        doms.set(mk, c);
      }
    }

    if (x.dst2 && !Array.isArray(x.dst2)) {
      for (const [k, v] of Object.entries(x.dst2)) {
        if (!Array.isArray(v)) continue;
        const [host, ip] = k.split('|');
        const mk = multiDay ? `${k}::${dt}` : k;
        const c = dsts.get(mk) || {
          host: host || k, ip: ip || '', rx: 0, tx: 0, fl: 0, ts: dayTs
        };
        c.rx += +v[0] || 0; c.tx += +v[1] || 0;
        c.fl += +v[2] || 0; const vTs = +v[3] > 946684800 ? +v[3] : 0; c.ts = (vTs && dkey(new Date(vTs * 1000)) === dt) ? Math.max(c.ts, vTs) : (c.ts || dayTs);
        dsts.set(mk, c);
      }
    }
    if (Array.isArray(x.flw)) {
      for (const f of x.flw) {
        if (Array.isArray(f)) {
          flows.push({
            ts: (+f[0] > 946684800 && dkey(new Date((+f[0]) * 1000)) === dt) ? +f[0] : dayTs, app: f[1] || '', host: f[2] || '',
            ip: f[3] || '', pr: f[4] || '', pt: f[5] || '',
            rx: +f[6] || 0, tx: +f[7] || 0
          });
        }
      }
    }
  }

  if (dates.includes(today)) {
    for (const [n, cnt] of (d.apps || [])) {
      const mk = dates.length > 1 ? `${n}::${today}` : n; const c = apps.get(mk) || { name: n, rx: 0, tx: 0, fl: 0, ts: D.ts || 0 };
      if (c.fl === 0) c.fl = +cnt || 0;
      c.ts = Math.max(c.ts, D.ts || 0);
      apps.set(mk, c);
    }
    for (const [dm, cnt] of (d.domains || [])) {
      const mk = dates.length > 1 ? `${dm}::${today}` : dm; const c = doms.get(mk) || { dom: dm, rx: 0, tx: 0, fl: 0, ts: D.ts || 0 };
      if (c.fl === 0) c.fl = +cnt || 0;
      c.ts = Math.max(c.ts, D.ts || 0);
      doms.set(mk, c);
    }
    for (const f of (d.flows || [])) {
      const ck = dates.length > 1 ? `${f[0]}|::${today}` : `${f[0]}|`;
      const c = dsts.get(ck) || {
        host: f[0], ip: '', rx: 0, tx: 0, fl: 1, ts: D.ts || 0
      };
      if ((+f[3] || 0) > c.rx + c.tx) c.rx = +f[3] || 0;
      c.ts = Math.max(c.ts, D.ts || 0);
      dsts.set(ck, c);
    }
  }

  const totalBytes = Math.max(totB, totRx + totTx);
  const byTot = (a, b) => ((b.rx + b.tx) - (a.rx + a.tx)) || (b.fl - a.fl);
  return {
    range, dates, loading, matchedDays,
    totalBytes, allTimeBytes: Math.max(allTimeBytes, totalBytes),
    totRx, totTx, hrRx, hrTx,
    appList: [...apps.values()].sort(byTot),
    domList: [...doms.values()].sort(byTot),
    dstList: [...dsts.values()].sort(byTot),
    flows: flows.sort((a, b) => b.ts - a.ts)
  };
}

function getRetDays() {
  const v2d = Number(window.V2 && window.V2.retentionDays);
  if (v2d > 0) return v2d;
  const stor = D && D.router && Array.isArray(D.router.storage) ? D.router.storage.find(x => x.role === 'data') : null;
  const hd = stor && Number(stor.history_days);
  return hd > 0 ? hd : 31;
}
function fmtBinKb(kb) {
  kb = Number(kb) || 0;
  if (kb >= 1048576) return (kb / 1048576).toFixed(1) + ' GB';
  if (kb >= 1024) return Math.round(kb / 1024) + ' MB';
  return kb + ' KB';
}
function renderDevTopBar(d, range, tab) {
  const days = getAllKnownDays();
  const retD = getRetDays();
  const allLbl = retD === 365 ? 'All (12 months)' : `All (${retD} days)`;
  const rOpts = [
    ['live', 'Live'], ['1h', 'Last 1 hour'], ['all', allLbl],
    ['today', 'Today'],
    ['yesterday', 'Yesterday'],
    ...(retD >= 7 ? [['7d', 'Last 7 days']] : []),
    ...days.map(dt => [dt, `${dayName(dt)} (${dt})`])
  ].map(([k, l]) => `<option value="${esc(k)}"${range === k ? ' selected' : ''}>${esc(l)}</option>`).join('');

  const tabs = [
    ['overview', 'Overview'],
    ['live_activity', 'Live Activity'],
    ['apps', 'Applications'],
    ['doms', 'Domains'],
    ['dests', 'Destinations'],
    ['flows', 'Flows'],
    ['logs', 'Connectivity Logs']
  ];
  const btns = tabs.map(([k, l]) => {
    const isOn = tab === k;
    return `<button type="button" role="tab" aria-selected="${isOn}" class="btn${isOn ? ' on' : ''}" data-devtab="${k}">${l}</button>`;
  }).join('');

  return `<div class="card pad lk-dev-tabs" data-devtab-active="${esc(tab)}">` +
    `<div class="lk-dev-tab-pills" role="tablist">${btns}</div>` +
    `<select id="devRangeSel" style="${tab === 'overview' || tab === 'live_activity' ? 'display:none;' : ''}padding:5px 10px;border-radius:10px;font-size:12px;border:1px solid var(--v2-border,rgba(128,128,128,.25));background:var(--v2-input-bg,var(--card,transparent));color:inherit;">${rOpts}</select>` +
  `</div>`;
}





function renderDevDiagCard(d) {
  const dg = (d && d.diag) || {};
  const issues = Array.isArray(dg.issues) ? dg.issues : [];
  const evs = Array.isArray(dg.events) ? dg.events : [];
  const isWarn = dg.status === 'warn' || issues.length > 0;
  const isWifi = d.band != null || d.sig != null || d.link_tx != null;
  const linkMeta = isWifi
    ? `${d.band ? d.band + ' GHz' : 'Wi-Fi'}${d.sig != null ? ' · ' + d.sig + ' dBm' : ''}${d.link_tx ? ' · ' + Math.round(d.link_tx) + ' Mbps PHY' : ''}${d.retry != null ? ' · ' + Number(d.retry).toFixed(1) + '% retries' : ''}`
    : (d.port ? fmtPortLabel(d.port) : 'Wired / Active link');

  const body = issues.length
    ? issues.map(i => `<div style="padding:8px 10px;border-radius:10px;background:rgba(245,158,11,.10);border:1px solid rgba(245,158,11,.28);margin-top:8px;">` +
        `<div style="font-weight:600;font-size:12.5px;color:#b45309;">${esc(i.title)}</div>` +
        `<div class="dim small" style="margin-top:2px;">${esc(i.detail)}</div></div>`).join('')
    : `<p class="dim small" style="margin:6px 0 0;">No device-specific Wi-Fi rate drops, high retries, or isolated latency spikes detected right now.</p>`;

  const hist = evs.slice(0, 5).map(e => {
    const dt = e.ts ? new Date(e.ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
    return `<div style="display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-top:1px solid rgba(128,128,128,.14);font-size:12px;">` +
      `<div><b>${esc(e.title)}</b><div class="dim small">${esc(e.detail)}</div></div>` +
      `<span class="dim small nowrap">${esc(dt)}</span></div>`;
  }).join('');

  return `<div class="card pad" data-widget-key="dev_diag">` +
    `<div class="lk-sec-hd"><span class="lk-sec-ico"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 9v4m0 4h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/></svg></span>` +
    `<b>Device Link &amp; Latency Diagnostics</b><span class="dim small" style="margin-left:8px;">${esc(linkMeta)}</span><span class="grow"></span>` +
    `<span style="padding:3px 9px;border-radius:999px;font-size:11.5px;font-weight:600;background:${isWarn ? 'rgba(245,158,11,.14)' : 'rgba(34,197,94,.14)'};color:${isWarn ? '#d97706' : '#16a34a'};">${isWarn ? 'Issue Detected' : 'Link Healthy'}</span></div>` +
    body +
    (hist ? `<div style="margin-top:8px;">${hist}</div>` : '') +
    `</div>`;
}

function renderDevOverview(d, a, liveHtml, actHtml, pathHtml, statsHtml) {
  const rxB = +(d.down_bps ?? d.dl_bps ?? d.rx_bps ?? 0);
  const txB = +(d.up_bps ?? d.ul_bps ?? 0);
  const rtRaw = (devRtBuf.get(d.mac) || []).map(p => ({
    rx: p.rx, tx: p.tx, lbl: fmtClock(p.ts)
  }));
  const rtPts = rtRaw.length >= 2 ? rtRaw
    : [{ rx: 0, tx: 0, lbl: 'Live' }, { rx: rxB, tx: txB, lbl: 'Now' }];
  const hrData = buildHourlyTraffic(d, a, rxB, txB, D.ts || Math.floor(Date.now() / 1000));
  const hrPts = hrData.slots;
  const hasHr = hrData.hasAny;

  const apps = (a.appList && a.appList.length)
    ? a.appList.slice(0, 5).map(x => ({
        name: x.name,
        val: (x.rx || 0) + (x.tx || 0),
        lbl: ((x.rx || 0) + (x.tx || 0)) > 0 ? bytes((x.rx || 0) + (x.tx || 0)) : `${x.fl} hits`
      }))
    : (d.apps || []).slice(0, 5).map(([name, c]) => ({ name, val: c, lbl: `${c} hits` }));
  const maxApp = Math.max(1, ...apps.map(x => x.val));
  const topAppsCard = `<div class="card pad" data-widget-key="dev_apps" style="display:flex;flex-direction:column;justify-content:space-between;">` +
    `<div><div class="lk-sec-hd"><span class="lk-sec-ico"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg></span><b>Top Applications</b><span class="grow"></span><span class="dim small">Total Data Used: <b>${bytes(a.allTimeBytes)}</b></span></div>` +
    (apps.length ? apps.map(x => {
      const pct = Math.max(6, Math.round((x.val / maxApp) * 100));
      return `<div class="lk-app-bar-row">` +
        `<span class="inl" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(x.name)}">${appTile(x.name, 12, 'mini')}<b>${esc(x.name)}</b></span>` +
        `<div class="lk-bar-trk"><i class="lk-bar-fill" style="width:${pct}%"></i></div>` +
        `<span class="dim small nowrap lk-tabnum" style="min-width:64px;text-align:right;">${esc(x.lbl)}</span></div>`;
    }).join('') : '<p class="dim small">No application traffic recorded yet.</p>') +
    `</div></div>`;

  const rtCard = renderDualChart('Realtime Traffic', rtPts, '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>', 'dev_rt');
  const hrCard = hasHr
    ? renderPillBarChart('Traffic History', hrPts, '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 20V10M12 20V4M6 20v-6"/></svg>', 'dev_hist', hrData.meta)
    : '<div class="card pad" data-widget-key="dev_hist" style="display:flex;flex-direction:column;justify-content:space-between;"><div class="lk-sec-hd"><span class="lk-sec-ico"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 20V10M12 20V4M6 20v-6"/></svg></span><b>Traffic History</b></div><p class="dim small" style="margin:auto 0">Hourly breakdown fills in as traffic is recorded.</p></div>';
  const nowCard = liveHtml || '<div class="card pad" data-widget-key="dev_now"><div class="lk-sec-hd"><span class="lk-sec-ico"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg></span><b>Using Now</b></div><p class="dim small">No active connections.</p></div>';
  // Flat direct siblings inside unified device:<mac>:overview .v2-bento-zone!
  return rtCard + hrCard + (actHtml || '') + (statsHtml || '') + nowCard + topAppsCard;
}

function renderDevView(d, a, tab, liveHtml, actHtml, pathHtml, statsHtml) {
  if (tab === 'overview') return renderDevOverview(d, a, liveHtml, actHtml, pathHtml, statsHtml);

  S.devSort = S.devSort || {};
  S.devPaused = S.devPaused || {};
  S.devSnap = S.devSnap || {};
  const isPaused = !!S.devPaused[tab];
  const sortState = S.devSort[tab] || { col: 'ts', dir: 'desc' };
  const snapKey = `${d.mac}::${tab}::${a.range}::${sortState.col}::${sortState.dir}`;
  const canReset = isPaused || sortState.col !== 'ts' || sortState.dir !== 'desc';
  const pauseBtnHtml = `<button type="button" class="btn" data-pausetab="${tab}" style="padding:4px 10px;font-size:12px;margin-right:6px;${isPaused ? 'background:rgba(234,179,8,.16);border-color:rgba(234,179,8,.5);color:#b45309;font-weight:600;' : ''}">${isPaused ? '▶ Resume Live' : '❚❚ Pause Live'}</button>` +
    `<button type="button" class="btn" data-resetsort="${tab}" ${canReset ? '' : 'disabled'} style="padding:4px 10px;font-size:12px;margin-right:6px;${canReset ? 'border-color:rgba(37,99,235,.45);color:var(--blue,#2563eb);font-weight:600;' : 'opacity:.5;'}">↺ Reset Sort</button>`;

  // Resolve timestamp accurately for the selected range instead of always defaulting to today
  const rangeLastDate = Array.isArray(a.dates) && a.dates.length ? a.dates[a.dates.length - 1] : null;
  const rangeFallbackTs = (() => {
    if (rangeLastDate && /^\d{4}-\d{2}-\d{2}$/.test(rangeLastDate)) {
      const [yy, mm, dd] = rangeLastDate.split('-').map(Number);
      const dt = new Date(yy, mm - 1, dd, 23, 59, 0);
      if (!Number.isNaN(dt.getTime())) return Math.floor(dt.getTime() / 1000);
    }
    return d.last_seen || D.ts || Math.floor(Date.now() / 1000);
  })();

  const nowSec = (D && D.ts) ? D.ts : Math.floor(Date.now() / 1000);
  const in1h = rawTs => {
    if (a.range !== '1h') return true;
    const ts = !rawTs ? 0 : (rawTs > 1e12 ? Math.floor(rawTs / 1000) : rawTs);
    return ts > 0 && ts >= (nowSec - 3600) && ts <= nowSec;
  };
  const maxNowTs = (D && D.ts) ? D.ts : Math.floor(Date.now() / 1000);
  const clampPast = ts => (ts > maxNowTs ? maxNowTs : ts);
  const resolveTs = rawTs => {
    if (!rawTs) return clampPast(rangeFallbackTs);
    const sec = rawTs > 1e12 ? Math.floor(rawTs / 1000) : rawTs;
    // If user selected a specific past day/range (not 'all' or 'today') and rawTs is today's scrape timestamp, anchor to the selected date
    if (rangeLastDate && a.range !== 'all' && a.range !== 'today' && a.range !== '1h' && a.range !== 'live') {
      const itemDay = dkey(new Date(sec * 1000));
      if (!a.dates.includes(itemDay)) return clampPast(rangeFallbackTs);
    }
    return clampPast(sec);
  };

  const fmtD = rawTs => {
    const dt = new Date(resolveTs(rawTs) * 1000);
    return Number.isNaN(dt.getTime()) ? '—' : dt.toLocaleDateString(undefined, { month: 'short', day: '2-digit', year: 'numeric' });
  };
  const fmtT = rawTs => {
    const dt = new Date(resolveTs(rawTs) * 1000);
    return Number.isNaN(dt.getTime()) ? '—' : dt.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  };

  const sortList = (list, getters) => {
    const getter = getters[sortState.col];
    if (!getter) return list;
    const mul = sortState.dir === 'asc' ? 1 : -1;
    return list.slice().sort((x, y) => {
      const va = getter(x), vb = getter(y);
      if (typeof va === 'string' || typeof vb === 'string') {
        return String(va || '').localeCompare(String(vb || ''), undefined, { numeric: true, sensitivity: 'base' }) * mul;
      }
      return ((Number(va) || 0) - (Number(vb) || 0)) * mul;
    });
  };

  const thSort = (colKey, label, alignRight) => {
    const active = sortState.col === colKey;
    const arrow = active ? (sortState.dir === 'asc' ? ' ▲' : ' ▼') : ' ⇅';
    return `<th class="${alignRight ? 'r ' : ''}nowrap" data-sorttab="${tab}" data-sortcol="${colKey}" style="cursor:pointer;user-select:none;" title="Sort ascending / descending">${label}<span class="dim" style="font-size:10px;">${arrow}</span></th>`;
  };

  const retD = getRetDays();
  const maxRecNote = a.matchedDays ? ` · ${a.matchedDays} day${a.matchedDays === 1 ? '' : 's'} recorded` : '';
  const rLabel = (a.range === 'live' ? 'Live' : a.range === '1h' ? 'Last 1 hour' : a.range === 'all' ? `All ${retD}d${maxRecNote}` : a.range === '7d' ? '7 days' : a.range === 'today' ? 'Today' : a.range === 'yesterday' ? 'Yesterday' : a.range);
  const emptyMsg = a.loading ? 'Loading data for selected date…' : 'No records saved for this date range.';
  const u = d.using || {}, liveFlows = Array.isArray(d.flows) ? d.flows : [];

  const liveAppCounts = new Map();
  if (Array.isArray(u.apps)) u.apps.forEach(([n, c]) => { if (c > 0) liveAppCounts.set(n, c); });
  const liveDestCounts = new Map();
  liveFlows.forEach(f => {
    const h = f[0];
    if (h) liveDestCounts.set(h, (liveDestCounts.get(h) || 0) + 1);
  });

  const renderTopLiveRow = (topTitle, topTotal, topItems, liveTitle, liveRight, livePills, topWk, liveWk) => {
    const topSlice = topItems.slice(0, 5);
    const liveSlice = livePills.slice(0, 6);
    const maxV = Math.max(1, ...topSlice.map(x => x.val));
    const topBars = topSlice.length ? topSlice.map(x => {
      const pct = Math.max(6, Math.round((x.val / maxV) * 100));
      return `<div style="display:grid;grid-template-columns:minmax(130px,44%) 1fr auto;align-items:center;gap:10px;min-height:42px;margin:4px 0;">` +
        `<span class="inl" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(x.name)}">${x.icon || ''}<b>${esc(x.name)}</b></span>` +
        `<div style="height:8px;border-radius:99px;background:rgba(128,128,128,.2);overflow:hidden;"><div style="width:${pct}%;height:100%;background:#22c55e;border-radius:99px;"></div></div>` +
        `<span class="dim small nowrap" style="min-width:64px;text-align:right;">${esc(x.lbl)}</span></div>`;
    }).join('') : '<p class="dim small">No recorded usage in this range.</p>';

    const pillsHtml = liveSlice.length ? `<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;">` + liveSlice.map(p =>
      `<div class="uchip on" style="padding:8px 10px;min-height:66px;min-width:0;display:flex;align-items:center;gap:8px;border:1px solid var(--line,rgba(128,128,128,.16));border-radius:10px;" title="${esc(p.name)} — ${esc(p.sub)}">` +
        `<span style="flex-shrink:0;">${p.icon || ''}</span>` +
        `<div style="min-width:0;flex:1;"><b style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(p.name)}</b>` +
        `<span style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><i class="ud" aria-hidden="true"></i>${esc(p.sub)}</span></div>` +
      `</div>`
    ).join('') + `</div>` : '<p class="dim small">Nothing active right now.</p>';

    return `<div class="card pad"${topWk ? ` data-widget-key="${topWk}"` : ''} style="display:flex;flex-direction:column;justify-content:space-between;"><div><div class="lk-sec-hd"><span class="lk-sec-ico"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 20V10M12 20V4M6 20v-6"/></svg></span><b>${esc(topTitle)}</b><span class="grow"></span><span class="dim small">${esc(topTotal)}</span></div>${topBars}</div></div>` +
        `<div class="card pad"${liveWk ? ` data-widget-key="${liveWk}"` : ''} style="display:flex;flex-direction:column;justify-content:space-between;"><div><div class="lk-sec-hd"><span class="lk-sec-ico"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg></span><b>${esc(liveTitle)}</b><span class="grow"></span><span class="dim small">${liveRight}</span></div>${pillsHtml}</div></div>`;
  };

  const rateHdr = d.down_bps == null ? '—' : `↓ ${mbps(d.down_bps)}M ↑ ${mbpsOr(d.up_bps)}M`;
  const filterScript = `oninput="const q=this.value.toLowerCase();this.closest('.card').querySelectorAll('tbody tr').forEach(r=>r.style.display=r.textContent.toLowerCase().includes(q)?'':'none')"`;

  if (tab === 'apps') {
    const totAll = a.appList.reduce((s, x) => s + (x.rx || 0) + (x.tx || 0), 0);
    const maxRow = Math.max(1, ...a.appList.map(x => ((x.rx || 0) + (x.tx || 0)) || x.fl || 1));
    const topItems = a.appList.slice(0, 5).map(x => {
      const tot = (x.rx || 0) + (x.tx || 0);
      return { name: x.name, icon: appTile(x.name, 12, 'mini'), val: tot || x.fl, lbl: tot > 0 ? bytes(tot) : `${x.fl} hits` };
    });
    const livePills = Array.from(liveAppCounts.entries()).map(([n, c]) => ({
      name: n, icon: appTile(n, 14, 'md'), sub: `${c} open now`
    }));
    const sortedApps = sortList(a.appList.filter(x => a.range === 'live' ? ((liveAppCounts.get(x.name) || 0) > 0) : in1h(x.ts)), {
      name: x => x.name,
      open: x => liveAppCounts.get(x.name) || 0,
      flows: x => x.fl || 0,
      rx: x => x.rx || 0,
      tx: x => x.tx || 0,
      tot: x => (x.rx || 0) + (x.tx || 0),
      ts: x => resolveTs(x.ts)
    });
    const viewApps = (isPaused && S.devSnap[tab]?.key === snapKey) ? S.devSnap[tab].list : sortedApps;
    if (!isPaused) S.devSnap[tab] = { key: snapKey, list: sortedApps };
    const rows = viewApps.map((x, idx) => {
      const tot = (x.rx || 0) + (x.tx || 0);
      const open = liveAppCounts.get(x.name);
      const pct = Math.max(5, Math.round(((tot || x.fl || 0) / maxRow) * 100));
      const blkCells = window.V2 && window.V2.appBlockCellsHtml ? window.V2.appBlockCellsHtml(d.mac, x.name) : '<td class="r">—</td><td class="r">—</td>';
      return `<tr><td class="dim nowrap">${idx + 1}</td>` +
        `<td><span class="inl">${appTile(x.name, 12, 'mini')}<b>${esc(x.name)}</b></span></td>` +
        `<td class="nowrap">${open ? `<span style="color:#16a34a;font-weight:600;">● ${open} open now</span>` : '<span class="dim">—</span>'}</td>` +
        `<td class="r nowrap">${x.fl.toLocaleString()}</td>` +
        `<td class="r nowrap">${x.rx > 0 ? bytes(x.rx) : '<span class="dim">—</span>'}</td>` +
        `<td class="r nowrap">${x.tx > 0 ? bytes(x.tx) : '<span class="dim">—</span>'}</td>` +
        `<td class="r nowrap"><b>${tot > 0 ? bytes(tot) : x.fl.toLocaleString() + ' hits'}</b></td>` +
        `<td style="min-width:90px;"><div style="height:7px;border-radius:99px;background:rgba(128,128,128,.2);overflow:hidden;"><div style="width:${pct}%;height:100%;background:#22c55e;border-radius:99px;"></div></div></td>` +
        `${blkCells}` +
        `<td class="r dim nowrap">${fmtD(x.ts)}</td>` +
        `<td class="r dim nowrap">${fmtT(x.ts)}</td></tr>`;
    }).join('');
    const quickBlkHtml = window.V2 && window.V2.appQuickBlockHtml ? window.V2.appQuickBlockHtml(d.mac, a.appList.map(x => x.name)) : '';

    return renderTopLiveRow(`Top Applications (${rLabel})`, bytes(totAll), topItems, 'Live Applications (Now)', rateHdr, livePills, 'dev_top_apps', 'dev_live_apps') +
      quickBlkHtml +
      `<div class="card" data-widget-key="dev_apps_tbl"><div class="hhead pad" style="border-bottom:1px solid var(--line,rgba(128,128,128,.15));"><b>Applications (${esc(rLabel)})</b><span class="grow"></span>${pauseBtnHtml}<input type="search" placeholder="Search apps…" ${filterScript} style="padding:4px 8px;border-radius:6px;border:1px solid var(--line,rgba(128,128,128,.25));background:transparent;color:inherit;font-size:12px;"><span class="dim small" style="margin-left:8px;">Total: ${bytes(totAll)}</span></div>` +
      `<div class="tblwrap"><table><thead><tr><th class="nowrap">SR NO.</th>${thSort('name', 'APPLICATION')}${thSort('open', 'ACTIVE / OPEN')}${thSort('flows', 'FLOWS', true)}${thSort('rx', 'DOWNLOAD', true)}${thSort('tx', 'UPLOAD', true)}${thSort('tot', 'TOTAL', true)}<th>SHARE</th><th class="r nowrap">THIS DEVICE</th><th class="r nowrap">ALL DEVICES</th>${thSort('ts', 'DATE', true)}${thSort('ts', 'TIME', true)}</tr></thead><tbody>${rows || `<tr><td colspan="12" class="dim">${emptyMsg}</td></tr>`}</tbody></table></div></div>`;
  }

  if (tab === 'doms') {
    const toRootDom = h => {
      const clean = String(h || '').toLowerCase().replace(/\.$/, '');
      if (!clean || /^\d+\.\d+\.\d+\.\d+$/.test(clean) || clean.includes(':')) return clean;
      const parts = clean.split('.');
      if (parts.length <= 2) return clean;
      const sld2 = new Set(['co.in', 'org.in', 'net.in', 'gov.in', 'ac.in', 'co.uk', 'org.uk', 'com.au', 'co.jp']);
      const tail2 = parts.slice(-2).join('.');
      return sld2.has(tail2) && parts.length >= 3 ? parts.slice(-3).join('.') : tail2;
    };
    const dnsLookupMap = new Map();
    if (Array.isArray(d.domains)) {
      d.domains.forEach(([host, cnt]) => {
        const root = toRootDom(host);
        if (root) dnsLookupMap.set(root, (dnsLookupMap.get(root) || 0) + (Number(cnt) || 0));
      });
    }
    const grouped = new Map();
    a.domList.forEach(x => {
      const root = toRootDom(x.dom);
      if (!root) return;
      const gKey = a.dates.length > 1 ? `${root}::${dkey(new Date(resolveTs(x.ts) * 1000))}` : root;
      const cur = grouped.get(gKey) || { dom: root, rx: 0, tx: 0, fl: 0, lookups: 0, subs: new Set(), ts: 0 };
      cur.rx += x.rx || 0;
      cur.tx += x.tx || 0;
      cur.fl += x.fl || 0;
      cur.subs.add(x.dom);
      if ((x.ts || 0) > cur.ts) cur.ts = x.ts;
      grouped.set(gKey, cur);
    });
    dnsLookupMap.forEach((cnt, root) => {
      const cur = grouped.get(root) || { dom: root, rx: 0, tx: 0, fl: 0, lookups: 0, subs: new Set([root]), ts: 0 };
      cur.lookups = cnt;
      grouped.set(root, cur);
    });
    const baseList = Array.from(grouped.values()).sort((x, y) => ((y.rx + y.tx) - (x.rx + x.tx)) || ((y.lookups + y.fl) - (x.lookups + x.fl)));
    const totAll = baseList.reduce((s, x) => s + x.rx + x.tx, 0);
    const topItems = baseList.slice(0, 5).map(x => {
      const tot = x.rx + x.tx;
      const hits = x.lookups || x.fl;
      return { name: x.dom, icon: domTile(x.dom, 12, 'mini'), val: tot || hits, lbl: tot > 0 ? bytes(tot) : `${hits} lookups` };
    });
    const liveSites = Array.isArray(u.sites) ? u.sites.filter(s => !PM.USING_PLUMBING.test(s[0])) : [];
    const livePills = liveSites.slice(0, 8).map(([s, c]) => ({
      name: toRootDom(s) || s, icon: domTile(toRootDom(s) || s, 14, 'md'), sub: `${c} open now`
    }));
    const rootList = sortList(baseList.filter(x => a.range === 'live' ? new Set(liveSites.map(([s]) => (typeof toRootDom === 'function' ? toRootDom(s) : s) || s)).has(x.dom) : in1h(x.ts)), {
      dom: x => x.dom,
      rx: x => x.rx,
      tx: x => x.tx,
      hits: x => x.lookups || x.fl,
      ts: x => resolveTs(x.ts)
    });
    const viewDoms = (isPaused && S.devSnap[tab]?.key === snapKey) ? S.devSnap[tab].list : rootList;
    if (!isPaused) S.devSnap[tab] = { key: snapKey, list: rootList };
    const rows = viewDoms.map((x, idx) => {
      const subCount = x.subs.size;
      const hits = x.lookups > 0 ? `${x.lookups.toLocaleString()} DNS` : `${x.fl.toLocaleString()} flows`;
      return `<tr><td class="dim nowrap">${idx + 1}</td><td class="brk"><span class="inl">${domTile(x.dom, 12, 'mini')}<b>${domLnk(x.dom)}</b></span>${subCount > 1 ? `<div class="dim small">${subCount} hosts</div>` : ''}</td>` +
        `<td class="r nowrap">${x.rx > 0 ? bytes(x.rx) : '<span class="dim">—</span>'}</td>` +
        `<td class="r nowrap">${x.tx > 0 ? bytes(x.tx) : '<span class="dim">—</span>'}</td>` +
        `<td class="r nowrap">${hits}</td>` +
        `<td class="r dim nowrap">${fmtD(x.ts)}</td>` +
        `<td class="r dim nowrap">${fmtT(x.ts)}</td></tr>`;
    }).join('');
    return renderTopLiveRow(`Top Root Domains (${rLabel})`, totAll > 0 ? bytes(totAll) : `${rootList.length} domains`, topItems, 'Live Domains (Now)', rateHdr, livePills, 'dev_doms_top', 'dev_doms_live') +
      `<div class="card" data-widget-key="dev_doms_tbl"><div class="hhead pad" style="border-bottom:1px solid var(--line,rgba(128,128,128,.15));"><b>Root Domains & DNS Lookups (${esc(rLabel)})</b><span class="grow"></span>${pauseBtnHtml}<input type="search" placeholder="Search root domains…" ${filterScript} style="padding:4px 8px;border-radius:6px;border:1px solid var(--line,rgba(128,128,128,.25));background:transparent;color:inherit;font-size:12px;"></div>` +
      `<div class="tblwrap"><table><thead><tr><th class="nowrap">SR NO.</th>${thSort('dom', 'ROOT DOMAIN')}${thSort('rx', 'DOWNLOAD', true)}${thSort('tx', 'UPLOAD', true)}${thSort('hits', 'LOOKUPS / FLOWS', true)}${thSort('ts', 'DATE', true)}${thSort('ts', 'TIME', true)}</tr></thead><tbody>${rows || `<tr><td colspan="7" class="dim">${emptyMsg}</td></tr>`}</tbody></table></div></div>`;
  }

  if (tab === 'dests') {
    const totAll = a.dstList.reduce((s, x) => s + (x.rx || 0) + (x.tx || 0), 0);
    const maxRow = Math.max(1, ...a.dstList.map(x => ((x.rx || 0) + (x.tx || 0)) || x.fl || 1));
    const topItems = a.dstList.slice(0, 5).map(x => {
      const tot = (x.rx || 0) + (x.tx || 0);
      return { name: x.host, icon: domTile(x.host, 12, 'mini'), val: tot || x.fl, lbl: tot > 0 ? bytes(tot) : `${x.fl} flows` };
    });
    const livePills = Array.from(liveDestCounts.entries()).map(([h, c]) => ({
      name: h, icon: domTile(h, 14, 'md'), sub: `${c} open now`
    }));
    const sortedDests = sortList(a.dstList.filter(x => a.range === 'live' ? ((liveDestCounts.get(x.host) || liveDestCounts.get(x.ip) || 0) > 0) : in1h(x.ts)), {
      host: x => x.host,
      open: x => liveDestCounts.get(x.host) || liveDestCounts.get(x.ip) || 0,
      flows: x => x.fl || 0,
      rx: x => x.rx || 0,
      tx: x => x.tx || 0,
      tot: x => (x.rx || 0) + (x.tx || 0),
      ts: x => resolveTs(x.ts)
    });
    const viewDests = (isPaused && S.devSnap[tab]?.key === snapKey) ? S.devSnap[tab].list : sortedDests;
    if (!isPaused) S.devSnap[tab] = { key: snapKey, list: sortedDests };
    const rows = viewDests.map((x, idx) => {
      const tot = (x.rx || 0) + (x.tx || 0);
      const open = liveDestCounts.get(x.host) || liveDestCounts.get(x.ip);
      const pct = Math.max(5, Math.round(((tot || x.fl || 0) / maxRow) * 100));
      return `<tr><td class="dim nowrap">${idx + 1}</td>` +
        `<td class="brk"><span class="inl">${domTile(x.host, 12, 'mini')}<b>${domLnk(x.host)}</b></span>${x.ip && x.ip !== x.host ? `<div class="dim small">${esc(x.ip)}</div>` : ''}</td>` +
        `<td class="nowrap">${open ? `<span style="color:#16a34a;font-weight:600;">● ${open} open now</span>` : '<span class="dim">—</span>'}</td>` +
        `<td class="r nowrap">${x.fl.toLocaleString()}</td>` +
        `<td class="r nowrap">${x.rx > 0 ? bytes(x.rx) : '<span class="dim">—</span>'}</td>` +
        `<td class="r nowrap">${x.tx > 0 ? bytes(x.tx) : '<span class="dim">—</span>'}</td>` +
        `<td class="r nowrap"><b>${tot > 0 ? bytes(tot) : x.fl.toLocaleString() + ' flows'}</b></td>` +
        `<td style="min-width:90px;"><div style="height:7px;border-radius:99px;background:rgba(128,128,128,.2);overflow:hidden;"><div style="width:${pct}%;height:100%;background:#22c55e;border-radius:99px;"></div></div></td>` +
        `<td class="r dim nowrap">${fmtD(x.ts)}</td>` +
        `<td class="r dim nowrap">${fmtT(x.ts)}</td></tr>`;
    }).join('');

    return renderTopLiveRow(`Top Destinations (${rLabel})`, bytes(totAll), topItems, 'Live Destinations (Now)', rateHdr, livePills, 'dev_dests_top', 'dev_dests_live') +
      `<div class="card" data-widget-key="dev_dests_tbl"><div class="hhead pad" style="border-bottom:1px solid var(--line,rgba(128,128,128,.15));"><b>Destinations (${esc(rLabel)})</b><span class="grow"></span>${pauseBtnHtml}<input type="search" placeholder="Search destinations…" ${filterScript} style="padding:4px 8px;border-radius:6px;border:1px solid var(--line,rgba(128,128,128,.25));background:transparent;color:inherit;font-size:12px;"><span class="dim small" style="margin-left:8px;">Total: ${bytes(totAll)}</span></div>` +
      `<div class="tblwrap"><table><thead><tr><th class="nowrap">SR NO.</th>${thSort('host', 'DESTINATION')}${thSort('open', 'ACTIVE / OPEN')}${thSort('flows', 'FLOWS', true)}${thSort('rx', 'DOWNLOAD', true)}${thSort('tx', 'UPLOAD', true)}${thSort('tot', 'TOTAL', true)}<th>SHARE</th>${thSort('ts', 'DATE', true)}${thSort('ts', 'TIME', true)}</tr></thead><tbody>${rows || `<tr><td colspan="10" class="dim">${emptyMsg}</td></tr>`}</tbody></table></div></div>`;
  }

  if (tab === 'live_activity') {
    const todayKey = getAllKnownDays()[0] || dkey(new Date());
    const todayDev = (DAYC[todayKey] && !DAYC[todayKey]._err && DAYC[todayKey].dev && !Array.isArray(DAYC[todayKey].dev))
      ? DAYC[todayKey].dev[d.mac] : null;
    const liveEntries = liveFlows.map(f => ({
      live: true,
      ts: maxNowTs,
      host: f[0] || 'Connection',
      ip: '',
      app: f[4] || '',
      pr: f[1] || '',
      pt: f[2] || '',
      rx: +f[3] || 0,
      tx: 0
    }));
    const seenKeys = new Set();
    const histEntries = [];
    const pushHist = (rawTs, appN, hostN, ipN, prN, ptN, rxN, txN) => {
      const ts = clampPast(rawTs > 1e12 ? Math.floor(rawTs / 1000) : (+rawTs || 0));
      if (!ts || ts <= 946684800) return;
      if (a.range === '1h' && !in1h(ts)) return;
      const hostStr = hostN || ipN || '';
      if (!hostStr) return;
      const dk = `${ts}::${hostStr}::${appN || ''}::${prN || ''}`;
      if (seenKeys.has(dk)) return;
      seenKeys.add(dk);
      histEntries.push({
        live: false,
        ts,
        host: hostStr,
        ip: ipN && ipN !== hostStr ? ipN : '',
        app: appN || '',
        pr: prN || '',
        pt: ptN || '',
        rx: +rxN || 0,
        tx: +txN || 0
      });
    };
    (a.flows || []).forEach(f => pushHist(f.ts, f.app, f.host, f.ip, f.pr, f.pt, f.rx, f.tx));
    if (todayDev && Array.isArray(todayDev.flw)) {
      todayDev.flw.forEach(f => {
        if (Array.isArray(f)) pushHist(f[0], f[1], f[2], f[3], f[4], f[5], f[6], f[7]);
      });
    }
    if (todayDev && todayDev.dst2 && !Array.isArray(todayDev.dst2)) {
      Object.entries(todayDev.dst2).forEach(([k, v]) => {
        if (!Array.isArray(v) || !(+v[3] > 946684800)) return;
        const [hName, ipAddr] = k.split('|');
        pushHist(+v[3], '', hName || ipAddr || k, ipAddr || '', '', '', +v[0] || 0, +v[1] || 0);
      });
    }
    const combined = [...liveEntries, ...histEntries].slice(0, 200);
    const dirMul = sortState.dir === 'asc' ? 1 : -1;
    const sortedAct = combined.slice().sort((x, y) => {
      if (sortState.col === 'ts') {
        if (x.live !== y.live) return sortState.dir === 'asc' ? (x.live ? 1 : -1) : (x.live ? -1 : 1);
        return ((x.ts || 0) - (y.ts || 0)) * dirMul;
      }
      const acc = {
        host: r => r.host,
        app: r => r.app || '',
        pr: r => `${r.pr || ''}${r.pt || ''}`,
        rx: r => r.rx || 0,
        tx: r => r.tx || 0
      }[sortState.col];
      const va = acc ? acc(x) : x.ts, vb = acc ? acc(y) : y.ts;
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dirMul;
      return String(va || '').localeCompare(String(vb || '')) * dirMul;
    });
    const viewAct = (isPaused && S.devSnap[tab]?.key === snapKey) ? S.devSnap[tab].list : sortedAct;
    if (!isPaused) S.devSnap[tab] = { key: snapKey, list: sortedAct };
    const rows = viewAct.map((r, idx) => {
      const proto = r.pr ? `${esc(r.pr).toUpperCase()}${r.pt ? ':' + esc(r.pt) : ''}` : '<span class="dim">—</span>';
      const timeCell = r.live
        ? `<span style="color:#16a34a;font-weight:600;">● Active now</span><div class="dim small">${fmtT(r.ts)}</div>`
        : `<span>${fmtT(r.ts)}</span><div class="dim small">${fmtD(r.ts)}</div>`;
      return `<tr><td class="dim nowrap">${idx + 1}</td>` +
        `<td class="brk"><span class="inl">${domTile(r.host, 12, 'mini')}<b>${domLnk(r.host)}</b></span>${r.ip ? `<div class="dim small">${esc(r.ip)}</div>` : ''}</td>` +
        `<td>${r.app ? `<span class="inl">${appTile(r.app, 12, 'mini')}${esc(r.app)}</span>` : resolveApp(r.host) ? `<span class="inl">${domTile(r.host, 12, 'mini')}${esc(resolveApp(r.host).k)}</span>` : '<span class="dim">—</span>'}</td>` +
        `<td class="nowrap">${proto}</td>` +
        `<td class="r nowrap">${r.rx > 0 ? bytes(r.rx) : '<span class="dim">—</span>'}</td>` +
        `<td class="r nowrap">${r.tx > 0 ? bytes(r.tx) : '<span class="dim">—</span>'}</td>` +
        `<td class="r nowrap">${timeCell}</td></tr>`;
    }).join('');
    return `<div class="card" data-widget-key="dev_live_act" style="min-width:0;max-width:100%;overflow:hidden;"><div class="hhead pad" style="border-bottom:1px solid var(--line,rgba(128,128,128,.15));flex-wrap:wrap;gap:6px;"><b>Live Activity</b><span class="dim small" style="margin-left:4px;">${liveEntries.length} active now · latest 200</span><span class="grow"></span>${pauseBtnHtml}<input type="search" placeholder="Search website, host, app…" ${filterScript} style="padding:4px 8px;border-radius:6px;border:1px solid var(--line,rgba(128,128,128,.25));background:transparent;color:inherit;font-size:12px;max-width:100%;"></div>` +
      `<div class="tblwrap v2-tbl-scroll" style="overflow-x:auto;max-width:100%;-webkit-overflow-scrolling:touch;"><table><thead><tr><th class="nowrap">SR NO.</th>${thSort('host', 'WEBSITE / HOST')}${thSort('app', 'APPLICATION')}${thSort('pr', 'PROTOCOL')}${thSort('rx', 'DOWNLOAD', true)}${thSort('tx', 'UPLOAD', true)}${thSort('ts', 'TIME / STATUS', true)}</tr></thead><tbody>${rows || `<tr><td colspan="7" class="dim">${emptyMsg}</td></tr>`}</tbody></table></div></div>`;
  }

    if (tab === 'flows') {
    const totAll = a.flows.reduce((s, f) => s + (f.rx || 0) + (f.tx || 0), 0);
    const sortedTopFlows = a.flows.slice().sort((x, y) => ((y.rx || 0) + (y.tx || 0)) - ((x.rx || 0) + (x.tx || 0)));
    const topItems = sortedTopFlows.slice(0, 5).map(f => {
      const tot = (f.rx || 0) + (f.tx || 0);
      const label = f.app ? `${f.host || f.ip} · ${f.app}` : (f.host || f.ip || 'Flow');
      return { name: label, icon: f.app ? appTile(f.app, 12, 'mini') : domTile(f.host, 12, 'mini'), val: tot || 1, lbl: bytes(tot) };
    });
    const livePills = liveFlows.slice(0, 8).map(f => ({
      name: f[0] || 'Connection',
      icon: f[4] ? appTile(f[4], 14, 'md') : domTile(f[0], 14, 'md'),
      sub: `${String(f[1] || '').toUpperCase()}${f[2] ? ':' + f[2] : ''}${f[4] ? ' · ' + f[4] : ''}`
    }));
    const liveSeedFlows = (a.range === 'live') ? (d.flows || []).map(f => ({ ts: D.ts || nowSec, app: f[4] || '', host: f[0] || '', ip: '', pr: f[1] || '', pt: f[2] || '', rx: +f[3] || 0, tx: 0 })) : [];
      const baseFlows = (a.range === 'live' && liveSeedFlows.length) ? liveSeedFlows : a.flows.filter(f => in1h(f.ts));
      const tableFlows = sortList(baseFlows, {
      ts: f => resolveTs(f.ts),
      app: f => f.app || '',
      host: f => f.host || f.ip || '',
      pr: f => `${f.pr || ''}${f.pt || ''}`,
      rx: f => f.rx || 0,
      tx: f => f.tx || 0
    });
    const viewFlows = (isPaused && S.devSnap[tab]?.key === snapKey) ? S.devSnap[tab].list : tableFlows;
    if (!isPaused) S.devSnap[tab] = { key: snapKey, list: tableFlows };
    const rows = viewFlows.map((f, idx) =>
      `<tr><td class="dim nowrap">${idx + 1}</td><td>${f.app ? `<span class="inl">${appTile(f.app, 10, 'mini')}${esc(f.app)}</span>` : resolveApp(f.host) ? `<span class="inl">${domTile(f.host, 10, 'mini')}${esc(resolveApp(f.host).k)}</span>` : '<span class="dim">—</span>'}</td>` +
      `<td class="brk"><span class="inl">${domTile(f.host, 10, 'mini')}<b>${domLnk(f.host || f.ip)}</b></span>${f.ip && f.ip !== f.host ? `<div class="dim small">${esc(f.ip)}</div>` : ''}</td>` +
      `<td>${esc(f.pr).toUpperCase()}${f.pt ? ':' + esc(f.pt) : ''}</td>` +
      `<td class="r nowrap">${bytes(f.rx)}</td>` +
      `<td class="r nowrap">${bytes(f.tx)}</td>` +
      `<td class="r dim nowrap">${fmtD(f.ts)}</td>` +
      `<td class="r dim nowrap">${fmtT(f.ts)}</td></tr>`
    ).join('');

    return renderTopLiveRow(`Top Flows (${rLabel})`, bytes(totAll), topItems, 'Live Flows (Now)', `${liveFlows.length} open conns`, livePills, 'dev_top_flows', 'dev_live_flows') +
      `<div class="card" data-widget-key="dev_flows_tbl"><div class="hhead pad" style="border-bottom:1px solid var(--line,rgba(128,128,128,.15));"><b>Flows (${esc(rLabel)})</b><span class="grow"></span>${pauseBtnHtml}<input type="search" placeholder="Search flows…" ${filterScript} style="padding:4px 8px;border-radius:6px;border:1px solid var(--line,rgba(128,128,128,.25));background:transparent;color:inherit;font-size:12px;"><span class="dim small" style="margin-left:8px;">Total: ${bytes(totAll)}</span></div>` +
      `<div class="tblwrap"><table><thead><tr><th class="nowrap">SR NO.</th>${thSort('app', 'CLASSIFICATION')}${thSort('host', 'DESTINATION')}${thSort('pr', 'TRANSPORT')}${thSort('rx', 'DOWNLOAD', true)}${thSort('tx', 'UPLOAD', true)}${thSort('ts', 'DATE', true)}${thSort('ts', 'TIME', true)}</tr></thead><tbody>${rows || `<tr><td colspan="8" class="dim">${emptyMsg}</td></tr>`}</tbody></table></div></div>`;
  }

  const dSet = new Set(a.dates), macLow = String(d.mac || '').toLowerCase(), todayKey = dkey(new Date());
  const rawEvs = D.events.filter(e => String(e.who || '').toLowerCase() === macLow && (a.range === 'all' || dSet.has(dkey(new Date(e.ts * 1000)))) && in1h(e.ts));
  if (Array.isArray(d.roams)) {
    for (const r of d.roams) {
      const rTs = Array.isArray(r) ? +r[0] : +(r.ts || r.t || 0);
      if (!rTs || !in1h(rTs)) continue;
      if (a.range !== 'all' && !dSet.has(dkey(new Date(rTs * 1000)))) continue;
      if (rawEvs.some(e => e.kind === 'roam' && Math.abs(e.ts - rTs) < 45)) continue;
      const fromNm = Array.isArray(r) ? nodeNm(r[1], true) : nodeNm(r.from, true);
      const toNm = Array.isArray(r) ? nodeNm(r[2], true) : nodeNm(r.to, true);
      rawEvs.push({ ts: rTs, who: d.mac, kind: 'roam', text: `Roamed from ${fromNm} to ${toNm}.` });
    }
  }
  if (!rawEvs.length && !d.offline && !d.private && (a.range === 'all' || a.range === 'live' || dSet.has(todayKey))) {
    const seedTs = d.connected_s ? Math.max(1, Math.floor((D.ts || nowSec) - d.connected_s)) : (d.first_seen || nowSec);
    const seedTxt = d.link === 'wifi'
      ? `Connected to ${d.ssid || 'Wi-Fi'} (${d.band || '?'} GHz${d.channel ? ', ch. ' + d.channel : ''}${d.sig ? ', ' + d.sig + ' dBm' : ''}).`
      : d.link === 'wired'
        ? `Connected via ${fmtPortLabel(d.port)}${d.ip ? ' · ' + d.ip : ''}.`
        : `Active on local network${d.ip ? ' · ' + d.ip : ''}.`;
    rawEvs.push({ ts: seedTs, who: d.mac, kind: 'join', text: seedTxt });
  }
  rawEvs.sort((x, y) => y.ts - x.ts);
  const evs = sortList(rawEvs, {
    text: e => e.text || '',
    ts: e => resolveTs(e.ts)
  });
  const viewEvs = (isPaused && S.devSnap[tab]?.key === snapKey) ? S.devSnap[tab].list : evs;
  if (!isPaused) S.devSnap[tab] = { key: snapKey, list: evs };
  const evRows = viewEvs.map((e, idx) =>
    `<tr><td class="dim nowrap">${idx + 1}</td><td>${unitNb(esc(normalizeEventText(e.text)))}</td>` +
    `<td class="r dim nowrap">${fmtD(e.ts)}</td>` +
    `<td class="r dim nowrap">${fmtT(e.ts)}</td></tr>`
  ).join('');
  return `<div class="card"><div class="hhead pad" style="border-bottom:1px solid var(--line,rgba(128,128,128,.15));"><b>Connectivity Logs (${esc(rLabel)})</b><span class="grow"></span>${pauseBtnHtml}<input type="search" placeholder="Search events…" ${filterScript} style="padding:4px 8px;border-radius:6px;border:1px solid var(--line,rgba(128,128,128,.25));background:transparent;color:inherit;font-size:12px;"></div>` +
    `<div class="tblwrap"><table><thead><tr><th class="nowrap">SR NO.</th>${thSort('text', 'CONNECTIVITY EVENT')}${thSort('ts', 'DATE', true)}${thSort('ts', 'TIME', true)}</tr></thead><tbody>${evRows || '<tr><td colspan="4" class="dim">No join/leave events recorded for this range.</td></tr>'}</tbody></table></div></div>`;
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-devtab]');
  if (b) { S.devTab = b.dataset.devtab; drawDetail(true); return; }
  const pb = e.target.closest('[data-pausetab]');
  if (pb) {
    S.devPaused = S.devPaused || {};
    S.devSnap = S.devSnap || {};
    const t = pb.dataset.pausetab;
    S.devPaused[t] = !S.devPaused[t];
    if (!S.devPaused[t]) delete S.devSnap[t];
    drawDetail(true);
    return;
  }
  const rb = e.target.closest('[data-resetsort]');
  if (rb) {
    S.devSort = S.devSort || {};
    S.devPaused = S.devPaused || {};
    S.devSnap = S.devSnap || {};
    const t = rb.dataset.resetsort;
    S.devSort[t] = { col: 'ts', dir: 'desc' };
    S.devPaused[t] = false;
    delete S.devSnap[t];
    drawDetail(true);
    return;
  }
  const th = e.target.closest('[data-sorttab][data-sortcol]');
  if (th) {
    S.devSort = S.devSort || {};
    const t = th.dataset.sorttab, c = th.dataset.sortcol;
    const cur = S.devSort[t];
    S.devSort[t] = { col: c, dir: cur && cur.col === c && cur.dir === 'desc' ? 'asc' : 'desc' };
    drawDetail(true);
  }
});
document.addEventListener('change', e => {
  if (e.target && e.target.id === 'devRangeSel' && e.target.value) {
    S.devRange = e.target.value;
    e.target.blur();
    drawDetail(true);
  }
});
$('detail').addEventListener('input', e => {
  if (e.target.id !== 'recordSearch') return;
  recordsView.query = e.target.value;
  S.recordLimit = 50;
  refreshRecordRows();
});
$('detail').addEventListener('change', e => {
  const field = e.target.dataset.record;
  if (!field) return;
  if (field === 'sort') {
    recordsView.sort = e.target.value;
    S.recordLimit = 50;
    return refreshRecordRows();
  }
  S[field] = e.target.value;
  resetRecords();
  drawDetail(true);
  $('detail').querySelector(`[data-record="${field}"]`)?.focus({ preventScroll: true });
});
function drawDetail(force) {
  const d = D.byMac[S.sel], box = $('detail');
  if (!S.md) { if (box) box.innerHTML = ''; return; }
  const normMac = d ? String(d.mac || '').toLowerCase() : null;
  if (d && String(S.devSelMac || '').toLowerCase() !== normMac) {
    S.devSelMac = normMac;
    S.devRange = 'all';
    S.devTab = 'overview';
    // Clear device-scoped paused snapshots so data from a previous device NEVER leaks onto this one!
    S.devPaused = {};
    S.devSnap = {};
  }
  const devAna = d ? buildDevAnalytics(d, S.devRange || 'all') : null;
  // (a select being used is not swapped under the pointer by the 2 s refresh; its change redraws with force)
  if (!force && box.contains(document.activeElement) && ['SELECT', 'INPUT'].includes(document.activeElement.tagName)) return;
  const scrollEl = box.closest('main, #main, .main, .page') || document.scrollingElement || document.documentElement;
  const prevElTop = scrollEl ? scrollEl.scrollTop : 0;
  const prevWinY = window.scrollY || document.documentElement.scrollTop || 0;
  const prevWinX = window.scrollX || document.documentElement.scrollLeft || 0;
  const prevTblTop = box.querySelector('.tblwrap')?.scrollTop || 0;
  if (box.offsetHeight > 0) {
    box.style.minHeight = box.offsetHeight + 'px';
    box.style.overflowAnchor = 'none';
  }
  if (window.LK_CHARTS) window.LK_CHARTS.bindHoverTip(box, { selector: '.lk-dchart-plot[data-lk-pts]' });
  if (!d) { box.innerHTML = D.devices.length + D.offline.length ? '<div class="card pad dim">Pick a device from the list.</div>'
    : '<div class="card pad dnone"><b>No devices seen yet</b><p>Phones, laptops and TVs show up here within a minute of joining Wi-Fi or plugging in, with their speed' + (apOff('dns') ? ' and signal' : ', signal and apps') + '.</p></div>'; return; }
  const s = snap(), wifi = d.link === 'wifi', wired = d.link === 'wired', apn = wifi ? apOf(d) : null;
  const r = (d.node ? s.apRadioById.get(d.radio) : s.radioById.get(d.radio) || s.radioByBand.get(d.band)) || {};
  const act = d.act;
  const W = 1000, H = 120, sl = sigLines(d, W, H);
  const am = Math.max(1, ...act), lkc24 = window.LK_CHARTS;
  const actSlot = W / 96, actBw = Math.max(4, actSlot * 0.62), actMaxH = (H - 6) * 0.28;
  const actBars = act.length > 1 ? act.map((v, i) => {
    if (!v || v <= 0) return '';
    const bh = Math.max(3, (v / am) * actMaxH);
    const bx = W - (act.length - 1 - i) * actSlot - actBw / 2;
    if (bx + actBw < 0 || bx > W) return '';
    const by = (H - 6) - bh;
    return `<path d="${lkc24 ? lkc24.pillBar(bx, by, actBw, bh, 2) : ''}" style="fill:var(--v2-accent,#3b82f6)" opacity="0.34"/>`;
  }).join('') : '';
  const health = act.length > 1 || sl ? `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${sl ? (sl.nodes ? 'Signal on each access point' : 'Signal') + (act.length > 1 ? ' and activity' : '') : 'Activity'}, last 24 hours">${actBars}${(sl ? sl.svg : '')}</svg>`
    : `<p>${d.rate_src || wifi ? 'The 24-hour chart fills in every 15 minutes.' : onMain(d) ? `No activity reading for this device: its traffic does not pass through this ${BOX()}.` : `No activity reading for this device: the ${BOX()} does not measure its traffic.`}</p>`;
  // (a device's moves are listed in its Roaming card, not twice)
  const evs = D.events.filter(e => String(e.who || '').toLowerCase() === String(d.mac || '').toLowerCase() && !(d.roams.length && e.kind === 'roam' && e.ts >= D.ts - 86400)).slice(-30).reverse();
  const warnI = '<svg class="warn" viewBox="0 0 24 24" aria-label="Warning"><path d="M12 3 2 21h20L12 3zM12 10v4M12 17.5h.01"/></svg>';
  const fb = D.has('flow_bytes'), noSites = !D.has('dns') ? esc(D.why('dns')) : d.domains == null ? 'Per-device site lists are off, so only app totals are kept. <button class="linkbtn blue" data-go="settings">Change in Settings</button>' : '';
  const tabs = [['logs', 'Connectivity logs'], ...(apOff('flows') ? [] : [['flows', 'Connections']]), ...(apOff('dns') ? [] : [['doms', 'Talks to']])];
  if (!tabs.some(t => t[0] === S.tab)) S.tab = 'logs';
  const liveFlowList = Array.isArray(d.flows) ? d.flows : [];
  const tbl = S.tab === 'logs'
    ? `<table><thead><tr><th>Description</th><th class="r">When</th></tr></thead><tbody>${evs.map(e => `<tr><td>${e.kind === 'warn' ? warnI : ''}${unitNb(esc(e.text))}</td><td class="r dim nowrap">${ago(e.ts)}</td></tr>`).join('') || '<tr><td colspan="2" class="dim">Nothing logged for this device yet.</td></tr>'}</tbody></table>`
    : S.tab === 'flows'
    ? `<table><thead><tr><th>Destination</th><th>App</th><th>Protocol</th><th class="r">Port</th><th class="r"${fb ? '' : ` tabindex="0" data-tip="${esc(D.why('flow_bytes'))}"`}>Data</th></tr></thead><tbody>${D.has('flows') ? liveFlowList.map(f => `<tr><td class="brk">${domLnk(f[0])}</td><td>${f[4] ? `<span class="inl">${appTile(f[4], 10, 'mini')}${esc(f[4])}</span>` : '<span class="dim">—</span>'}</td><td>${esc(f[1]).toUpperCase()}</td><td class="r">${esc(f[2])}</td><td class="r nowrap">${fb && num(f[3]) ? bytes(f[3]) : '<span class="dim">—</span>'}</td></tr>`).join('') || '<tr><td colspan="5" class="dim">No open internet connections right now.</td></tr>' : `<tr><td colspan="5" class="dim">${esc(D.why('flows'))}</td></tr>`}</tbody></table>`
    : `<table><thead><tr><th>Domain</th><th class="r">Lookups (recent)</th></tr></thead><tbody>${noSites ? `<tr><td colspan="2" class="dim">${noSites}</td></tr>` : d.domains.map(x => `<tr><td class="brk">${domLnk(x[0])}</td><td class="r">${esc(x[1])}</td></tr>`).join('') || `<tr><td colspan="2" class="dim">${D.dns.logging ? 'No lookups recently.' : 'Turns on with DNS logging.'}</td></tr>`}</tbody></table>`;
  const cap = S.caps[d.mac], left = cap ? Math.ceil((cap - Date.now()) / 1000) : 0, canCap = D.has('capture'), canBlock = D.has('block');
  const hop = (ic, t, ...sub) => `<div class="hop"><div class="hi">${ic}</div><div class="hx"><b>${t}</b>${sub.filter(Boolean).map(x => `<span>${x}</span>`).join('')}</div></div>`;
  const sx = box.querySelector('.tblwrap')?.scrollLeft || 0;
  const rate = v => d.offline || v == null ? '—' : mbps(v) + ' Mbps';
  const up = away(d), U = D.uplink || {}, bare = up && d.down_bps == null;   // bare: nothing about it is measured here
  const when = d.offline ? (d.last_seen ? 'Last seen ' + ago(d.last_seen) : 'Offline') : d.connected_s ? 'Connected ' + dur(d.connected_s) : d.first_seen ? 'First seen ' + ago(d.first_seen) : '';
  const stats = up ? `<span>Connected to<b>${onMain(d) ? 'Main router' : 'Not known'}</b></span>${bare && d.first_seen ? `<span>First seen<b>${ago(d.first_seen)}</b></span>` : ''}`
    : wifi ? `<span>Signal<b class="${d.sig <= -70 ? 'yellow' : ''}">${d.sig ? d.sig + ' dBm' : '—'}</b></span><span>Link<b>${d.held ? 'Unknown' : d.tx_bps ? Math.round(d.tx_bps / 1e6) + ' Mbps' : '—'}</b></span>`
    : wired ? `<span>Port<b>${esc(d.port || '—')}</b></span><span>Link<b>${d.speed_mbps ? d.speed_mbps + ' Mbps' : '—'}</b></span>`
    : `<span>Connection<b>${d.offline ? '—' : 'Not known'}</b></span><span>Link<b>—</b></span>`;
  const via = d.offline ? hop(svgI('radio'), 'Network', 'Not connected')
    : up ? ''
    : wifi && d.node ? hop(svgI('ap'), esc(apName(d)), d.held ? `Link unknown${apn && apn.last_ok ? `: it last answered ${ago(apn.last_ok)}` : ''}` : `${d.band} GHz, ch. ${esc(d.channel || r.channel || '—')}${r.width_mhz ? `, ${esc(r.width_mhz)} MHz` : ''}`)
    : wifi ? hop(svgI('radio'), `${d.band} GHz radio`, `Ch. ${esc(d.channel || r.channel || '—')}, ${esc(d.width_mhz || r.width_mhz || '—')} MHz`)
    : wired && d.node ? hop(svgI('ap'), esc(apName(d)), d.port ? `Cable, port ${esc(d.port)}` : 'Cable')
    : wired ? hop(svgI('eth'), 'Wired', d.port ? `Port ${esc(d.port)}` : 'Connected by cable')
    : hop(svgI('unknown'), 'Local network', D.has('wifi') ? 'Wi-Fi or cable, not known' : esc(D.why('wifi')));
  const wire1Rate = wifi && d.tx_bps && !d.held ? Math.round(d.tx_bps / 1e6) + ' Mbps' : wired && d.speed_mbps ? d.speed_mbps + ' Mbps' : '';
  const fmtLat = v => num(v) ? (v < 10 ? v.toFixed(1) : Math.round(v)) + ' ms' : '';
  const wire1 = [wire1Rate, fmtLat(d.latency_ms)].filter(Boolean).join(' · ');
  const lanLat = D.wan && D.wan.latency_ms && num(D.wan.latency_ms.lan) ? fmtLat(D.wan.latency_ms.lan) : '';
  const topBar = d ? renderDevTopBar(d, S.devRange || 'all', S.devTab || 'overview') : '';
  const liveHtml = d && !d.private ? usingNow(d) : '';
  const actHtml = d && !(d.private || (bare && act.length < 2)) ? `<div class="card pad lk-24h-card" data-widget-key="dev_24h" style="display:flex;flex-direction:column;justify-content:space-between;">
      <div><div class="lk-sec-hd"><span class="lk-sec-ico"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg></span><b>Last 24 Hours</b>${sl ? sl.legend : ''}<span class="chipx"><i class="sw-d"></i>Activity</span><span class="grow"></span><span class="dim small">${when}</span></div>
      <div class="lk-24h-chart${sl ? ' has-y' : ''}">${sl ? `<div class="health-y" aria-hidden="true">${sl.ylab}</div>` : ''}<div class="health">${health}</div>${act.length > 1 || sl ? '<div class="hax" aria-hidden="true"><span>24 h ago</span><span>12 h ago</span><span>Now</span></div>' : ''}</div></div>
      <div class="appsrow"${apOff('dns') ? ' hidden' : ''}>${d.apps.slice(0, 8).map(([n, c]) => `<span title="${esc(n)}: ${esc(c)} lookups">${appTile(n, 10, 'mini')}${esc(n)} <em>${esc(c)}</em></span>`).join('') || `<span class="dim">${!D.has('dns') ? esc(D.why('dns')) : D.dns.logging ? 'No app traffic recently.' : 'App breakdown turns on with DNS logging.'}</span>`}</div>
    </div>` : '<div class="card pad" data-widget-key="dev_24h" style="display:flex;flex-direction:column;justify-content:space-between;"><div class="lk-sec-hd"><span class="lk-sec-ico"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg></span><b>Last 24 Hours</b></div><p class="dim small" style="margin:auto 0">24-hour activity history is hidden or unavailable for this device.</p></div>';
  const isOv = (S.devTab || 'overview') === 'overview', isMob = window.innerWidth <= 768;
  const isActiveFlow = !d.offline && ((d.down_bps || 0) + (d.up_bps || 0)) > 10000;
  const heroNode = nd =>
    `<div class="lk-hn${nd.active ? ' on' : ''}" title="${esc(nd.title)}${nd.sub1 ? ' · ' + esc(nd.sub1) : ''}">` +
      `<div class="lk-hn-ic">${nd.ic}</div>` +
      `<div class="lk-hn-t">${esc(nd.title)}</div>` +
      `${nd.sub1 ? `<div class="lk-hn-s">${esc(nd.sub1)}</div>` : ''}` +
    `</div>`;
  const heroWire = (w, rev) =>
    `<div class="lk-hw${w.active && isActiveFlow ? ' flow' : ''}${rev ? ' rev' : ''}">` +
      `<span class="lk-hw-ln"></span>` +
      `${w.active && isActiveFlow ? '<i class="lk-hw-dot" aria-hidden="true"></i>' : ''}` +
      `${w.label ? `<em class="lk-hw-ms">${esc(w.label)}</em>` : ''}` +
    `</div>`;

  const vpnHop = !d.offline && vpnDv(d) && vpnDv(d).hop ? vpnDv(d).hop : null;
  const ispNodeData = D.ap && !D.bridge
    ? { ic: svgI('gw'), title: 'Main Router', sub1: U.gateway_ip4 || '', sub2: '', active: !d.offline }
    : { ic: ispGlyph(18), title: ispName(), sub1: D.wan.ip4 || '', sub2: '', active: !d.offline };
  const routerNodeData = {
    ic: svgI(D.ap ? 'radio' : 'gw'),
    title: D.router.model || Box(),
    sub1: D.ap ? (U.ip4 || D.router.lan_ip || '') : ((segOf(d) || {}).ip4 || D.router.lan_ip || ''),
    sub2: '',
    active: !d.offline
  };
  const devNodeData = {
    ic: devIcon(d, 18) || svgI(d._c && d._c.ic, 18),
    title: d._c.label,
    sub1: d.ip || d.ip6.find(a => !/^fe80:/i.test(a)) || '—',
    sub2: esc(d.mac),
    active: !d.offline
  };
  const viaNodeData = d.offline
    ? { ic: svgI('radio'), title: 'Network', sub1: 'Not connected', sub2: '', active: false }
    : up ? null
    : wifi && d.node ? { ic: svgI('ap'), title: apName(d), sub1: d.held ? 'Link unknown' : `${d.band} GHz · Ch. ${d.channel || r.channel || '—'}`, sub2: '', active: true }
    : wifi ? { ic: svgI('radio'), title: `${d.band} GHz Radio`, sub1: `Ch. ${d.channel || r.channel || '—'}, ${d.width_mhz || r.width_mhz || '—'} MHz`, sub2: '', active: true }
    : wired && d.node ? { ic: svgI('ap'), title: apName(d), sub1: d.port ? `Cable · Port ${d.port}` : 'Cable', sub2: '', active: true }
    : wired ? { ic: svgI('eth'), title: 'Wired', sub1: d.port ? `Port ${d.port}` : 'Connected by LAN cable', sub2: '', active: true }
    : { ic: svgI('unknown'), title: 'Local Network', sub1: 'Wi-Fi or cable', sub2: '', active: true };

  // Build full ordered hop chain (supports 2..N chained nodes including VPN and AP parent chains)
  const ispLat = num(D.wan.latency_ms.isp) && !D.bridge ? Math.round(D.wan.latency_ms.isp) + ' ms' : '';
  const chainNodes = [];
  const chainWires = [];
  const pushHop = (nodeData, wireLabel, wireActive) => {
    if (chainNodes.length) chainWires.push({ label: wireLabel || '', active: wireActive });
    chainNodes.push(nodeData);
  };

  if (vpnHop) {
    pushHop({ ic: `<svg class="li" viewBox="0 0 24 24" width="18" height="18">${VPN_SHIELD}</svg>`, title: vpnHop.name, sub1: vpnHop.server || 'VPN tunnel', sub2: '', active: true });
    pushHop(ispNodeData, 'VPN', true);
  } else {
    pushHop(ispNodeData);
  }

  if (up) {
    pushHop(routerNodeData, num(U.latency_ms) ? Math.round(U.latency_ms) + ' ms' : '', !d.offline);
    pushHop(devNodeData, '', !d.offline);
  } else {
    pushHop(routerNodeData, D.ap && !D.bridge ? (num(U.latency_ms) ? Math.round(U.latency_ms) + ' ms' : '') : ispLat, !d.offline);

    // Walk any upstream AP parent chain (Router -> AP1 -> AP2 -> ... -> leaf AP), for both Wi-Fi and wired devices
    const leafApNode = d.node ? apOf(d) : null;
    const apChain = [];
    if (!d.offline && leafApNode) {
      const seen = new Set();
      let cur = leafApNode;
      while (cur && !seen.has(PM.nodeKey(cur))) {
        seen.add(PM.nodeKey(cur));
        apChain.unshift(cur);
        const pid = cur.parent && cur.parent.node;
        cur = pid ? D.nodes.find(x => !x.self && PM.nodeKey(x) === pid) : null;
      }
    }
    const apWireLabel = ap => ap && ap.parent && ap.parent.port ? 'Port ' + ap.parent.port : (ap && num(ap.latency_ms) ? Math.round(ap.latency_ms) + ' ms' : '');
    if (apChain.length > 1) {
      for (let i = 0; i < apChain.length - 1; i++) {
        const apMid = apChain[i];
        pushHop({
          ic: svgI('ap'),
          title: apMid.name,
          sub1: apMid.ip || (apMid.state === 'ok' ? 'Access Point' : PM.apState(apMid).t),
          sub2: '',
          active: apMid.state !== 'down'
        }, apWireLabel(apMid), apMid.state !== 'down');
      }
      const leafAp = apChain[apChain.length - 1];
      if (viaNodeData) pushHop(viaNodeData, apWireLabel(leafAp) || lanLat, !d.offline);
    } else if (viaNodeData) {
      pushHop(viaNodeData, apWireLabel(leafApNode) || lanLat, !d.offline);
    }
    pushHop(devNodeData, wire1, !d.offline);
  }

  // Desktop: sleek horizontal chain. Mobile (Overview only): aligned 2-column snake grid with continuous dashed lines
  let heroTopoHtml = '';
  if (isMob && isOv) {
    const mRows = [], totalRows = Math.ceil(chainNodes.length / 2);
    for (let rIdx = 0; rIdx < totalRows; rIdx++) {
      const i0 = rIdx * 2, i1 = i0 + 1, hasSecond = i1 < chainNodes.length, rev = (rIdx % 2) === 1;
      const n0 = chainNodes[i0], n1 = hasSecond ? chainNodes[i1] : null;
      const w = hasSecond ? (chainWires[i0] || { label: '', active: !d.offline }) : null;
      if (!rev) {
        mRows.push(heroNode(n0) + (hasSecond ? heroWire(w, false) + heroNode(n1) : '<div></div><div></div>'));
      } else {
        mRows.push((hasSecond ? heroNode(n1) + heroWire(w, true) : '<div></div><div></div>') + heroNode(n0));
      }
      if (rIdx < totalRows - 1) {
        const bw = chainWires[i1] || { label: '', active: !d.offline };
        const vFlow = bw.active && isActiveFlow;
        const vCell = `<div class="lk-mw-v${vFlow ? ' flow' : ''}"><span class="lk-mw-vln"></span>${vFlow ? '<i class="lk-mw-vdot" aria-hidden="true"></i>' : ''}${bw.label ? `<em class="lk-hw-ms">${esc(bw.label)}</em>` : ''}</div>`;
        mRows.push(`<div class="lk-mw-brow">${rev ? vCell + '<div></div><div></div>' : '<div></div><div></div>' + vCell}</div>`);
      }
    }
    heroTopoHtml = `<div class="lk-mtopo">${mRows.join('')}</div>`;
  } else {
    heroTopoHtml = `<div class="lk-htopo${chainNodes.length > 5 ? ' wrap' : ''}">${chainNodes.map((nd, idx) => (idx ? heroWire(chainWires[idx - 1] || { label: '', active: !d.offline }, false) : '') + heroNode(nd)).join('')}</div>`;
  }

  // Device Statistics Card: smooth spark-area header + balanced 2x2 KPI mini-tiles (zero duplicated stats!) + segmented gradient Signal Quality bar
  const lkcSt = window.LK_CHARTS;
  const rtArr = (devRtBuf.get(d.mac) || []).slice(-24);
  const gPts = rtArr.length >= 1 ? rtArr : [{ rx: d.down_bps || 0, tx: d.up_bps || 0 }];
  const fmtTp = lkcSt ? lkcSt.fmtRate : (bps => bps >= 1e6 ? (bps / 1e6).toFixed(1) + ' Mbps' : bps >= 1e3 ? Math.round(bps / 1e3) + ' Kbps' : Math.round(bps) + ' bps');
  const rxVals = gPts.map(x => Math.max(0, +(x.rx || 0)));
  const txVals = gPts.map(x => Math.max(0, +(x.tx || 0)));
  const avgOf = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;
  const rxAvg = d.offline || bare ? '—' : fmtTp(avgOf(rxVals));
  const rxPeak = d.offline || bare ? '—' : fmtTp(Math.max(0, ...rxVals));
  const txAvg = d.offline || bare ? '—' : fmtTp(avgOf(txVals));
  const txPeak = d.offline || bare ? '—' : fmtTp(Math.max(0, ...txVals));

  const linkCapMbps = wifi && d.tx_bps && !d.held ? Math.max(1, d.tx_bps / 1e6) : wired && d.speed_mbps ? Math.max(1, d.speed_mbps) : null;
  const linkUtilPct = (!d.offline && linkCapMbps && num(d.down_bps)) ? Math.min(100, Math.round(((d.down_bps + (d.up_bps || 0)) / 1e6) / linkCapMbps * 100)) : 0;
  const sigPct = wifi && num(d.sig) ? Math.max(3, Math.min(97, Math.round(((d.sig + 92) / 57) * 100))) : null;
  const sigWord = wifi && num(d.sig) ? (d.sig >= -58 ? 'Excellent' : d.sig >= -68 ? 'Good' : d.sig >= -76 ? 'Fair' : 'Weak') : '';
  const linkVal = up ? (onMain(d) ? 'Main Router' : 'Unknown') : wifi ? (d.held ? 'Unknown' : d.tx_bps ? `${Math.round(d.tx_bps / 1e6)} Mbps` : '—') : wired ? (d.speed_mbps ? `${d.speed_mbps} Mbps` : '—') : '—';
  const sessLbl = d.offline ? 'Last seen' : d.connected_s ? 'Session time' : d.first_seen ? 'First seen' : 'Status';
  const sessVal = d.offline ? (d.last_seen ? ago(d.last_seen) : 'Offline') : d.connected_s ? dur(d.connected_s) : d.first_seen ? ago(d.first_seen) : 'Active';

  const spMax = lkcSt && lkcSt.niceMax ? lkcSt.niceMax(Math.max(1000, ...rxVals, ...txVals) * 1.12, 1000) : Math.max(1000, ...rxVals, ...txVals) * 1.15;
  const spH = 54, spTop = 4, spBot = 50, spSpan = spBot - spTop;
  const spCoords = a => a.length > 1 ? a.map((v, i) => [(i / (a.length - 1)) * 200, spBot - (v / spMax) * spSpan]) : [[0, spBot], [200, spBot - ((a[0] || 0) / spMax) * spSpan]];
  const spRx = spCoords(rxVals), spTx = spCoords(txVals);
  const sgid = `lkSt_${(++__lkCid) % 999}`;
  const dlCol = 'var(--lk-dl-color,#10b981)', ulCol = 'var(--lk-ul-color,var(--v2-accent,#3b82f6))';
  const firstTs = gPts[0] && gPts[0].ts ? gPts[0].ts : 0;
  const lastTs = gPts[gPts.length - 1] && gPts[gPts.length - 1].ts ? gPts[gPts.length - 1].ts : 0;
  const winSec = (firstTs && lastTs && lastTs > firstTs) ? (lastTs - firstTs) : 0;
  const winLbl = winSec >= 90 ? `last ~${Math.round(winSec / 60)}m` : winSec > 0 ? `last ${winSec}s` : 'live sample';
  const spTipPts = esc(JSON.stringify(gPts.map(p => ({
    l: p.ts ? fmtClock(p.ts) : 'Now',
    s: [{ n: 'Download', v: fmtTp(Math.max(0, +(p.rx || 0))), c: dlCol }, { n: 'Upload', v: fmtTp(Math.max(0, +(p.tx || 0))), c: ulCol }]
  }))));
  const lastRxPctY = ((spRx[spRx.length - 1][1] / spH) * 100).toFixed(1);
  const lastTxPctY = ((spTx[spTx.length - 1][1] / spH) * 100).toFixed(1);
  // HTML overlay dots stay 100% circular at every viewport width (no stretched oval inside preserveAspectRatio="none"!)
  const miniSpark = `<div class="lk-st-wrap">` +
    `<div class="lk-st-cap"><span>Recent throughput · ${esc(winLbl)}</span><span class="lk-tabnum">Peak ${fmtTp(Math.max(...rxVals, ...txVals))}</span></div>` +
    `<div class="lk-st-grid">` +
      `<div class="lk-st-y" aria-hidden="true"><span>${fmtTp(spMax)}</span><span>${fmtTp(spMax / 2)}</span><span>0</span></div>` +
      `<div class="lk-dchart-plot lk-st-plot" data-lk-pts="${spTipPts}">` +
        `<svg class="lk-st-spark" viewBox="0 0 200 ${spH}" preserveAspectRatio="none" aria-hidden="true">` +
          `<defs>${lkcSt ? lkcSt.gradDef(sgid + 'd', dlCol, 0.28, 0) + lkcSt.gradDef(sgid + 'u', ulCol, 0.16, 0) : ''}</defs>` +
          `<line x1="0" y1="${spTop}" x2="200" y2="${spTop}" stroke="currentColor" stroke-opacity="0.1" stroke-dasharray="2 4" stroke-width="1" vector-effect="non-scaling-stroke"/>` +
          `<line x1="0" y1="${((spTop + spBot) / 2).toFixed(1)}" x2="200" y2="${((spTop + spBot) / 2).toFixed(1)}" stroke="currentColor" stroke-opacity="0.1" stroke-dasharray="2 4" stroke-width="1" vector-effect="non-scaling-stroke"/>` +
          `<line x1="0" y1="${spBot}" x2="200" y2="${spBot}" stroke="currentColor" stroke-opacity="0.16" stroke-width="1" vector-effect="non-scaling-stroke"/>` +
          `${lkcSt ? `<path d="${lkcSt.areaPath(spTx, spBot, { minY: spTop, maxY: spBot })}" fill="url(#${sgid}u)"/><path d="${lkcSt.areaPath(spRx, spBot, { minY: spTop, maxY: spBot })}" fill="url(#${sgid}d)"/>` +
            `<path d="${lkcSt.monotonePath(spTx, { minY: spTop, maxY: spBot })}" fill="none" style="stroke:${ulCol}" stroke-width="1.8" vector-effect="non-scaling-stroke" stroke-linecap="round"/>` +
            `<path d="${lkcSt.monotonePath(spRx, { minY: spTop, maxY: spBot })}" fill="none" style="stroke:${dlCol}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linecap="round"/>` : ''}` +
        `</svg>` +
        `<span class="lk-st-dot" style="left:calc(100% - 4px);top:${lastTxPctY}%;--dc:${ulCol}" aria-hidden="true"></span>` +
        `<span class="lk-st-dot" style="left:calc(100% - 4px);top:${lastRxPctY}%;--dc:${dlCol}" aria-hidden="true"></span>` +
      `</div>` +
      `<div class="lk-st-x" aria-hidden="true"><span>${firstTs ? esc(fmtClock(firstTs)) : 'Start'}</span><span>${lastTs ? esc(fmtClock(lastTs)) : 'Now'}</span></div>` +
    `</div>` +
  `</div>`;
  const sigSegHtml = sigPct != null
    ? `<div class="lk-viz-bar"><div class="lk-viz-hd"><span class="dim small">Signal Quality</span><b class="small lk-tabnum">${d.sig} dBm · ${sigWord}</b></div><div class="lk-sig-seg"><span class="lk-sig-pin" style="left:${sigPct}%"></span></div></div>`
    : `<div class="lk-viz-bar"><div class="lk-viz-hd"><span class="dim small">Link Utilization</span><b class="small lk-tabnum">${linkCapMbps ? linkUtilPct + '% of ' + Math.round(linkCapMbps) + 'M' : '—'}</b></div><div class="lk-bar-trk"><i class="lk-bar-fill" style="width:${Math.max(linkUtilPct, !d.offline && linkCapMbps ? 4 : 0)}%"></i></div></div>`;
  const statsCardHtml = `<div class="card pad lk-stats-card" data-widget-key="dev_stats">` +
    `<div class="lk-sec-hd"><span class="lk-sec-ico"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 20V10M12 20V4M6 20v-6"/></svg></span><b>Device Statistics</b><span class="grow"></span><span class="lk-dc-leg"><span><i style="background:${dlCol}"></i>DL</span><span><i style="background:${ulCol}"></i>UL</span></span></div>` +
    `<div class="lk-stat-tp">${miniSpark}` +
      `<div class="lk-stats-2x2">` +
        `<div class="lk-skpi"><small><i style="background:${dlCol}"></i>Download</small><b>${rxAvg}</b><span>Peak ${rxPeak}</span></div>` +
        `<div class="lk-skpi"><small><i style="background:${ulCol}"></i>Upload</small><b>${txAvg}</b><span>Peak ${txPeak}</span></div>` +
        `<div class="lk-skpi"><small>${up ? 'Connected To' : 'Link Rate'}</small><b>${esc(linkVal)}</b><span>${wired && d.port ? 'Port ' + esc(d.port) : wifi && d.band ? esc(d.band) + ' GHz' : d.offline ? 'Offline' : 'Active'}</span></div>` +
        `<div class="lk-skpi"><small>${esc(sessLbl)}</small><b>${esc(sessVal)}</b><span>${d.ip ? esc(d.ip) : 'LAN'}</span></div>` +
      `</div>` +
      sigSegHtml +
    `</div>` +
  `</div>`;

  // Stash exact active app list for device-scoped portable blk_active widget on Device Detail -> Overview
  if (window.V2 && d && devAna && Array.isArray(devAna.appList)) {
    window.V2.activeDevApps = { mac: String(d.mac || '').toLowerCase(), apps: devAna.appList.map(x => x.name).filter(Boolean) };
  }
  const tabView = devAna ? renderDevView(d, devAna, S.devTab || 'overview', liveHtml, actHtml, '', statsCardHtml) : '';
  const heroSub = [esc(d._c.kind) + (d._c.guess ? ' (guessed from its traffic)' : ''), d.ip ? `<span class="sen">${esc(d.ip)}</span>` : '', d.mac ? `<span class="sen mono">${esc(d.mac)}</span>` : '', netOf(d).replace(/^ · /, ''), (d.node && !d.offline) ? 'on ' + esc(apName(d)) : ''].filter(Boolean).join(' · ');
  const heroStatusPill = `<span class="lk-live-pill${d.offline ? ' off' : ''}">● ${d.offline ? 'Offline' : 'Live'}</span>`;
  const heroSpeeds = d.offline || bare ? '' : `<span class="lk-hero-rates"><span>↓ <b>${rate(d.down_bps)}</b></span><span>↑ <b>${rate(d.up_bps)}</b></span></span>`;

  const heroLeftBlock = `<div class="lk-hero-left${isMob ? ' card pad' : ''}">
    <div class="lk-hero-top">
      <span class="bigico" style="border-radius:12px;">${devIcon(d, 28) || svgI(d._c && d._c.ic, 28)}</span>
      <div class="lk-hero-titles">
        <h1>${esc(d._c.label)}</h1>
        <p class="lk-hero-sub">${heroSub}</p>
      </div>
    </div>
    <div class="lk-hero-meta">
      ${heroStatusPill}
      ${heroSpeeds}
      ${d.me ? '<span class="tag blu">This device</span>' : ''}${d.blocked ? '<span class="tag red">Blocked</span>' : ''}${(!d.offline && vpnDv(d)) ? `<span class="tag${vpnDv(d).tag.cls ? ' ' + vpnDv(d).tag.cls : ''}">${esc(vpnDv(d).tag.t)}</span>` : ''}
    </div>
    ${up ? `<p class="dim small mdl">${onMain(d) ? 'On the main router, not on this access point.' : 'On a cable here or on the main router. This access point can only tell for Wi-Fi.'}</p>` : ''}${mdLine(d.mdns)}
  </div>`;

  const heroTopoBlock = `<div class="lk-hero-topo${isMob ? ' card pad' : ''}">${heroTopoHtml}</div>`;

  const devCtlBlock = isOv ? renderDevDiagCard(d) + `<div class="card pad devprivacy" data-widget-key="dev_ctl">
    <div class="lk-sec-hd"><span class="lk-sec-ico"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></span><b>Device Controls</b></div>
    <div class="v2-dc3">
      <div class="v2-dc-sub">
        <h4>Privacy &amp; Mode</h4>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;"><span id="devPrivacyTitle" class="small" style="font-weight:600;">Privacy Mode</span><label class="sw" style="margin:0;"><input type="checkbox" role="switch" id="devPrivacy" aria-labelledby="devPrivacyTitle"${d.private ? ' checked' : ''}${privacyPending.has(d.mac) ? ' disabled' : ''}><i aria-hidden="true"></i></label></div>
        <div class="v2-dc-btns" style="grid-template-columns:1fr !important;">
          <button class="btn dng" data-act="erase_history"${privacyPending.has(d.mac) ? ' disabled' : ''}>Erase History</button>
        </div>
      </div>
      <div class="v2-dc-sub">
        <h4>VPN Routing</h4>
        <div style="flex:1;">${vpnCtl(d) || '<span class="dim small">No tunnel configured.</span>'}</div>
        <button class="btn" type="button" data-v2tool="vpn">Manage Tunnels</button>
      </div>
      <div class="v2-dc-sub">
        <h4>Device Actions</h4>
        <div class="v2-dc-btns">
          <button class="btn" data-act="rename">Rename</button>
          <button class="btn" data-act="rename">Set Type</button>
          <button class="btn" data-act="apmark" title="Mark As Access Point" aria-label="Mark As Access Point"${d.me ? ' disabled data-tip="Cannot mark the current browser device as an AP"' : d.blocked ? ` aria-disabled="true" data-tip="${esc(AP_BLOCKED)}"` : ''}>Mark as AP</button>
          ${window.V2 && window.V2.extraDeviceControlsHtml ? window.V2.extraDeviceControlsHtml(d) : ''}
          ${canBlock || d.blocked ? `<button class="btn ${d.blocked ? '' : 'dng'}" data-act="${d.blocked ? 'unblock' : 'block'}">${d.blocked ? 'Unblock' : 'Block'}</button>` : `<button class="btn" aria-disabled="true">Block</button>`}
        </div>
      </div>
    </div>
  </div>
  <div class="card pad" data-widget-key="dev_cap">
    <div class="lk-sec-hd"><span class="lk-sec-ico"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg></span><b>Live Flow &amp; DNS Capture</b><span class="dim small" style="margin-left:6px;">No tcpdump required</span></div>
    <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
      <button type="button" class="btn pri" data-v2-livecap="${esc(d.mac)}" data-v2-ip="${esc(d.ip || '')}">Start 30s Live Capture</button>
      ${canCap && !d.offline && !up ? `<button class="btn" data-act="capture"${left > 0 ? ' aria-disabled="true"' : ''}>${left > 0 ? `pcap… ${left}s` : 'Raw .pcap (30s)'}</button>` : '<span class="dim small">Optional: install <code>tcpdump-mini</code> for raw .pcap</span>'}
      ${cap && left <= 0 ? `<a class="btn" data-dl href="api/x?op=pcap&mac=${encodeURIComponent(d.mac)}" download="${d.mac.replace(/:/g, '')}.pcap">Download .pcap</a>` : ''}
    </div>
    <div id="v2LiveCapOut"></div>
  </div>` : '';

  // Snapshot App Blocker UI state (scroll positions, open category drawers, Custom Domain input/focus) before redraw!
  let abSnap = null;
  try { abSnap = (window.V2 && window.V2.snapshotAbUiState) ? window.V2.snapshotAbUiState(box) : null; } catch (e) {}
  if (!force && box.querySelector('#v2CustomDomIn') && document.activeElement === box.querySelector('#v2CustomDomIn')) return;
  const rawDevTab = S.devTab || 'overview';
  const devTabKey = (rawDevTab === 'live_activity' || rawDevTab === 'flows') ? 'live' : rawDevTab === 'doms' ? 'domains' : rawDevTab === 'dests' ? 'destinations' : rawDevTab;
  box.style.visibility = 'hidden';
  try {
    box.innerHTML = `
    <style>
      .lk-dev-hero{display:grid;grid-template-columns:minmax(250px,.95fr) minmax(0,1.45fr);gap:16px 20px;align-items:center;padding:18px 20px;}
      .lk-hero-left{display:flex;flex-direction:column;gap:8px;min-width:0;}
      .lk-hero-top{display:flex;align-items:center;gap:12px;min-width:0;}
      .lk-hero-top .bigico svg,.lk-hero-top .bigico img{display:block;flex-shrink:0;object-fit:contain;}
      .lk-hero-titles{min-width:0;flex:1;}
      .lk-hero-titles h1{margin:0;font-size:20px;line-height:1.2;font-weight:700;letter-spacing:-.02em;color:var(--t1);overflow-wrap:anywhere;}
      .lk-hero-sub{margin:3px 0 0;font-size:12.5px;color:var(--t3);overflow-wrap:anywhere;}
      .lk-hero-meta{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin-top:2px;}
      .lk-live-pill{display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;font-weight:600;font-size:12px;background:rgba(22,163,74,.14);color:#16a34a;flex-shrink:0;}
      .lk-live-pill.off{background:rgba(128,128,128,.14);color:var(--t3);}
      .lk-hero-rates{display:inline-flex;align-items:center;gap:10px;font-size:12.5px;color:var(--t2);font-variant-numeric:tabular-nums;}
      .lk-hero-rates b{color:var(--t1);font-weight:600;}
      .lk-hero-topo{min-width:0;}
      .lk-htopo{display:flex;align-items:flex-start;gap:2px;width:100%;}
      .lk-htopo.wrap{flex-wrap:wrap;row-gap:12px;justify-content:center;}
      .lk-hn{flex:0 1 auto;min-width:64px;max-width:116px;padding:2px 3px;display:flex;flex-direction:column;align-items:center;text-align:center;gap:4px;background:transparent;border:0;overflow:hidden;}
      .lk-hn-ic{width:36px;height:36px;border-radius:10px;display:inline-flex;align-items:center;justify-content:center;background:var(--card,#fff);border:1px solid var(--line-2,rgba(128,128,128,.22));color:var(--t1);flex-shrink:0;box-shadow:0 1px 2px rgba(0,0,0,.04);}
      .lk-hn.on .lk-hn-ic{border-color:rgba(37,99,235,.45);box-shadow:0 0 0 3px rgba(37,99,235,.08);}
      .lk-hn-ic svg,.lk-hn-ic img{width:18px;height:18px;display:block;flex-shrink:0;object-fit:contain;}
      .lk-hn-t{font-size:11px;font-weight:600;line-height:1.2;color:var(--t1);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
      .lk-hn-s{font-size:10px;line-height:1.2;color:var(--t3);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
      .lk-hw{position:relative;flex:1 1 26px;min-width:26px;height:20px;margin-top:8px;display:flex;align-items:center;justify-content:center;overflow:visible;}
      .lk-hw-ln{position:absolute;left:0;right:0;top:50%;transform:translateY(-50%);height:0;border-top:2px dashed rgba(128,128,128,.45);}
      .lk-hw.flow .lk-hw-ln{border-top-color:rgba(37,99,235,.55);}
      @keyframes lkDotH{0%{left:4%;opacity:0;}15%{opacity:1;}85%{opacity:1;}100%{left:96%;opacity:0;}}
      @keyframes lkDotHRev{0%{left:96%;opacity:0;}15%{opacity:1;}85%{opacity:1;}100%{left:4%;opacity:0;}}
      .lk-hw-dot{position:absolute;top:50%;transform:translate(-50%,-50%);width:6px;height:6px;border-radius:50%;background:#2563eb;box-shadow:0 0 6px rgba(37,99,235,.7);z-index:1;animation:lkDotH 1.5s linear infinite;pointer-events:none;}
      .lk-hw.rev .lk-hw-dot{animation-name:lkDotHRev;}
      .lk-hw-ms{position:relative;z-index:2;font-style:normal;font-size:9.5px;font-weight:600;line-height:1.15;color:var(--t1);background:var(--card,#fff);border:1px solid var(--line,rgba(128,128,128,.25));padding:2px 6px;border-radius:999px;white-space:nowrap;font-variant-numeric:tabular-nums;box-shadow:0 1px 2px rgba(0,0,0,.05);}
      .lk-mtopo{display:grid;grid-template-columns:minmax(0,1fr) clamp(78px,24vw,104px) minmax(0,1fr);align-items:start;row-gap:6px;width:100%;}
      .lk-mtopo > .lk-hn{flex:none;width:100%;max-width:none;min-width:0;padding:2px 2px;}
      .lk-mtopo > .lk-hw{margin-top:8px;min-width:0;width:100%;}
      .lk-mw-brow{grid-column:1 / -1;display:grid;grid-template-columns:inherit;align-items:center;}
      .lk-mw-v{position:relative;height:36px;display:flex;align-items:center;justify-content:center;}
      .lk-mw-vln{position:absolute;top:0;bottom:0;left:50%;transform:translateX(-50%);width:0;border-left:2px dashed rgba(128,128,128,.45);}
      .lk-mw-v.flow .lk-mw-vln{border-left-color:rgba(37,99,235,.55);}
      @keyframes lkDotV{0%{top:6%;opacity:0;}15%{opacity:1;}85%{opacity:1;}100%{top:94%;opacity:0;}}
      .lk-mw-vdot{position:absolute;left:50%;transform:translate(-50%,-50%);width:6px;height:6px;border-radius:50%;background:#2563eb;box-shadow:0 0 6px rgba(37,99,235,.7);z-index:1;animation:lkDotV 1.3s linear infinite;pointer-events:none;}
      .lk-ov-2x2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-bottom:12px;align-items:stretch;}
      .lk-ov-row{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-bottom:12px;align-items:stretch;}
      @media(max-width:900px){.lk-ov-2x2,.lk-ov-row{grid-template-columns:1fr;}}
      .lk-ov-2x2>.card,.lk-ov-row>.card{margin:0!important;}
      .lk-sec-hd{display:flex;align-items:center;gap:8px;padding-bottom:8px;margin-bottom:10px;border-bottom:1px solid var(--line,rgba(128,128,128,.15));font-size:14px;}
      .lk-sec-ico{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:7px;background:rgba(37,99,235,.12);color:var(--blue,#2563eb);flex-shrink:0;}
      .lk-ctl-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:4px;align-items:stretch;}
      @media(max-width:960px){.lk-ctl-grid{grid-template-columns:1fr;}}
      .lk-ctl-box{border:1px solid var(--line,rgba(128,128,128,.22));border-radius:10px;padding:12px;display:flex;flex-direction:column;justify-content:flex-start;gap:10px;background:rgba(128,128,128,.03);min-width:0;}
      .lk-ctl-box > .btn{margin-top:auto;}
      .lk-ctl-box .btn{width:100%;justify-content:center;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:6px 8px;font-size:12px;}
      .lk-dm-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:auto;}
      #detail .tblwrap{max-height:460px;overflow-y:auto;overflow-x:auto;}
      #detail .tblwrap thead th{position:sticky;top:0;z-index:2;background:var(--card,#fff);box-shadow:0 1px 0 var(--line,rgba(128,128,128,.18));}
      .lk-stat-graph{display:grid;gap:10px;}
      .lk-sg-wrap{height:92px;width:100%;overflow:hidden;}
      .lk-sg-wrap svg{display:block;width:100%;height:100%;}
      .lk-viz-bar{display:grid;gap:4px;}
      .lk-viz-hd{display:flex;justify-content:space-between;align-items:center;}
      .lk-viz-tr{height:6px;border-radius:99px;background:rgba(128,128,128,.18);overflow:hidden;}
      .lk-viz-tr i{display:block;height:100%;border-radius:99px;transition:width .25s;}
      .lk-stat-bar{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;padding-top:10px;border-top:1px solid var(--line,rgba(128,128,128,.14));}
      .lk-sb-item{display:flex;flex-direction:column;gap:2px;min-width:0;}
      .lk-sb-item b{font-size:13.5px;font-weight:700;line-height:1.25;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
      .card.unow .upad,.card.unow .ulook,.card.unow .unote{padding-left:16px!important;padding-right:16px!important;}
      .card.unow .upad:last-child,.card.unow .ulook:last-child,.card.unow .unote:last-child{padding-bottom:14px!important;}
      @media(max-width:480px){
        .lk-stat-bar{grid-template-columns:repeat(2,minmax(0,1fr));}
      }
    </style>
    <button class="btn dback" data-back><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>Back to Client Devices</button>
    ${isMob ? `${heroLeftBlock}${topBar}${isOv ? heroTopoBlock : ''}` : `<div class="card lk-dev-hero">${heroLeftBlock}${heroTopoBlock}</div>${topBar}`}
    <div class="v2-bento-zone v2-dev-tab-zone" data-bento-page="device" data-owner-key="device:${esc(normMac)}:${esc(devTabKey)}" data-dev-subtab="${esc(devTabKey)}">${tabView}${devCtlBlock}${d.roams.length ? roamCard(d) : ''}</div>`;
    if (window.V2 && window.V2.applyPageLayout) {
      try { window.V2.applyPageLayout('device', normMac, devTabKey); } catch (e) { console.warn('[v2.applyPageLayout device]', e); }
    }
  } finally {
    box.style.visibility = '';
  }
  const twAfter = box.querySelector('.tblwrap');
  if (twAfter) {
    if (sx) twAfter.scrollLeft = sx;
    if (prevTblTop) twAfter.scrollTop = prevTblTop;
  }
  if (abSnap && window.V2 && window.V2.restoreAbUiState) {
    try { window.V2.restoreAbUiState(box, abSnap); } catch (e) {}
  }
  if (!force) {
    window.scrollTo(prevWinX, prevWinY);
    if (scrollEl && prevElTop) scrollEl.scrollTop = prevElTop;
    requestAnimationFrame(() => {
      window.scrollTo(prevWinX, prevWinY);
      if (scrollEl && prevElTop) scrollEl.scrollTop = prevElTop;
      box.style.minHeight = '';
    });
  } else {
    box.style.minHeight = '';
  }
}

/* ---------- topology: fixed-size nodes on a tree, laid out to fit the width ---------- */
/* text that fits a width in the page font, ending in "…" when it doesn't (SVG text can't ellipsis itself) */
const fitCache = new Map();
const fitTxt = (t, max, f) => {
  t = String(t);
  const key = `${f}|${max}|${t}`, hit = fitCache.get(key);
  if (hit !== undefined) return hit;
  let res;
  if (fitTxt.w(t, f) <= max) res = t;
  else {
    let lo = 1, hi = t.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (fitTxt.w(t.slice(0, mid) + '…', f) <= max) lo = mid; else hi = mid - 1; }
    res = t.slice(0, lo).trimEnd() + '…';
  }
  if (fitCache.size > 600) fitCache.clear();
  fitCache.set(key, res);
  return res;
};
fitTxt.w = (t, f) => {
  const c = fitTxt.c || (fitTxt.c = document.createElement('canvas').getContext('2d'));
  const ff = fitTxt.ff || getComputedStyle(document.body).fontFamily;
  c.font = `${f} ${ff}`;
  return c.measureText(t).width;
};
// 112px seamless loop (4 x 28px dash period): unmistakable px/sec scaling
const topoFlowTier = bps => {
  const b = Number(bps) || 0;
  if (b < 5e3) return { tier: 'idle', dur: 0, width: 2.5, dash: '', op: 0.42, hot: false, pxs: 0 };
  if (b < 200e3) return { tier: 'slow', dur: 6.2, width: 2.8, dash: '5 23', op: 0.88, hot: false, pxs: 18 };
  if (b < 2e6) return { tier: 'med', dur: 2.5, width: 3.4, dash: '8 20', op: 0.94, hot: false, pxs: 45 };
  if (b < 20e6) return { tier: 'fast', dur: 1.18, width: 4.1, dash: '10 18', op: 1, hot: false, pxs: 95 };
  return { tier: 'heavy', dur: 0.58, width: 5.0, dash: '12 16', op: 1, hot: true, pxs: 193 };
};
window.LK_FLOW_TIER = topoFlowTier;
function drawTopo() {
  const box = $('topoBox'); if (!box || !D) return;
  const cw = Math.max(320, Math.floor((box.clientWidth || 640) - 44));
  const ff = getComputedStyle(document.body).fontFamily;
  if (fitTxt.ff !== ff) { fitTxt.ff = ff; fitCache.clear(); }
  const s = snap();
  const NH = 56, G = 26, RG = 16, BUS = 30, R = 10, RW = 224;
  let NW = 196;
  const linksArr = [], linkSigArr = [], outArr = [];
  const now = performance.now() / 1000;
  const byName = (a, b) => a._c.label.localeCompare(b._c.label) || a.mac.localeCompare(b.mac);
  const byConn = Object.create(null), upl = [];
  let meDev = null;
  for (let i = 0; i < D.devices.length; i++) {
    const d = D.devices[i];
    if (d.me) meDev = d;
    if (!d.node) {
      const k = connOf(d);
      (byConn[k] || (byConn[k] = [])).push(d);
    }
    if (D.ap && away(d)) upl.push(d);
  }
  const groups = [['5', 'f5'], ['2.4', 'f24'], ['6', 'f5'], ['wired', 'fw'], ['unknown', 'fw']].map(([b, cls]) => {
    const r = s.radioByBand.get(b), list = byConn[b] ? byConn[b].sort(byName) : [];
    return { b, label: b === 'wired' ? 'Wired LAN' : b === 'unknown' ? 'Other devices' : b + ' GHz', cls, r, glyph: r || BANDS.includes(b) ? ICON.radio : b === 'wired' ? ICON.eth : ICON.unknown, list };
  }).filter(g => g.r || g.list.length);
  const live = s.liveAps;
  const apl = D.aps.map(n => {
    const on = s.liveApSet.has(n), ds = on ? (s.byNode.get(PM.nodeKey(n)) || []).slice().sort(byName) : [];
    let t = 0; for (let i = 0; i < ds.length; i++) t += ds[i]._t;
    return { _c: { label: n.name }, _ap: n, _t: t, mac: '', _devs: ds,
      _sub: on && n.state === 'ok' ? plural(ds.length, 'device') : n.state === 'ok' ? [n.ip, apLat(n)].filter(Boolean).join(', ') : PM.apState(n).t };
  });
  if (apl.length) groups.unshift({ b: 'aps', label: 'Access points', cls: live.length ? 'f5' : '', glyph: ICON.ap, list: apl, aps: true });
  const ap = D.ap, U = D.uplink || {};
  if (upl.length > 1) upl.sort(byName);
  const up = upl.length ? { b: 'up', label: AWAY(), cls: '', glyph: ICON.gw, n: upl.length, list: upl } : null, all = up ? [...groups, up] : groups;
  const upAct = up ? `data-upf tabindex="0" role="button" aria-label="${esc(`${up.label}, ${plural(up.n, 'device')}. Open in Devices`)}"` : '';
  const gsvg = inner => `<svg width="18" height="18" viewBox="0 0 24 24" class="li">${inner}</svg>`;
  const glyphFor = d => devIcon(d, 18, true);
  // Modern elevated rounded-14 card node with soft tinted icon tile
  const node = (x, y, w, label, sub, glyph, mac, tail = '', act = '', opts = {}) => {
    const kindCls = opts.kind ? ` ${opts.kind}` : '';
    const extraCls = opts.cls ? ` ${opts.cls}` : '';
    const line2 = opts.line2 || '';
    const icoCls = opts.icoCls || '';
    const innerW = w - 58;
    const isMe = !!opts.me;
    const badgeW = isMe ? 32 : 0;
    const nameTxt = fitTxt(label, Math.max(40, innerW - badgeW - (tail && !isMe ? fitTxt.w(tail, '600 12px') + 4 : 0)), '600 12.5px') + (isMe ? '' : tail);
    const mePill = isMe ? `<g transform="translate(${w - 40} 11)"><rect width="30" height="16" rx="8" class="me-pill"/><text x="15" y="11.5" text-anchor="middle" class="me-pill-t">You</text></g>` : '';
    const subY = line2 ? 32 : 38;
    return `<g class="node${kindCls}${extraCls}${isMe ? ' me' : ''}" ${mac ? `data-dev="${esc(mac)}" tabindex="0" role="button" aria-label="${esc(label + tail + ', ' + sub)}"` : act} transform="translate(${x} ${y})"><title>${esc(label + (tail || '') + (sub ? ' · ' + sub : ''))}</title>
      <rect class="ncard" x=".5" y=".5" width="${w - 1}" height="${NH - 1}" rx="14" filter="url(#v2TopoSh)"/>
      <rect class="nico${icoCls ? ' ' + icoCls : ''}" x="10" y="10" width="36" height="36" rx="10"/>
      <g transform="translate(19 19)">${glyph}</g>
      <svg x="52" width="${innerW}" height="${NH}"><text y="21" class="nt">${esc(nameTxt)}</text><text y="${subY}" class="ns">${esc(fitTxt(sub, innerW, '400 10.5px'))}</text>${line2 ? `<text y="46" class="nspd">${esc(fitTxt(line2, innerW, '600 10.5px'))}</text>` : ''}</svg>${mePill}</g>`;
  };
  const rp = pts => { let d = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length - 1; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], [x2, y2] = pts[i + 1], a = Math.hypot(x1 - x0, y1 - y0), b = Math.hypot(x2 - x1, y2 - y1), q = Math.min(R, a / 2, b / 2);
      if (q > 0) d += ` L${x1 - (x1 - x0) / a * q} ${y1 - (y1 - y0) / a * q} Q${x1} ${y1} ${x1 + (x2 - x1) / b * q} ${y1 + (y2 - y1) / b * q}`; }
    const l = pts[pts.length - 1]; return d + ` L${l[0]} ${l[1]}`; };
  const isLiveItem = d => (d._t || 0) >= 5e3 && (d._ap ? d._ap.state !== 'down' : !(d.offline || d.held));
  const link = (p, bps, cls, active) => {
    const bandCls = cls || 'fwan';
    const ft = active === false ? topoFlowTier(0) : topoFlowTier(bps || 0);
    const sig = ft.dur > 0 ? `${p}|${ft.tier}|${ft.dur}|${bandCls}` : `${p}|idle|${bandCls}`;
    linkSigArr.push(sig);
    const baseOp = ft.dur > 0 ? '0.28' : String(ft.op);
    const baseW = ft.dur > 0 ? Math.max(2.6, ft.width - 0.5) : 2.4;
    const flowCls = ft.hot ? `flow ${bandCls} fhot tier-${ft.tier}` : `flow ${bandCls} tier-${ft.tier}`;
    linksArr.push(
      `<path class="link ${bandCls}" d="${p}" style="stroke-width:${baseW}px;opacity:${baseOp}"/>` +
      (ft.dur > 0 ? `<path class="${flowCls}" d="${p}" style="stroke-width:${ft.width}px;stroke-dasharray:${ft.dash};opacity:${ft.op};animation-duration:${ft.dur}s;animation-delay:-${(now % ft.dur).toFixed(3)}s"/>` : '')
    );
  };
  const block = (g, bx, top, cols, dropX, topCenter = false) => {
    const unit = NW + G, n = g.list.length, busY = top + BUS / 2, tx = c => bx + G / 2 + c * unit, used = Math.min(cols, n);
    if (!n) return top + RG;
    const vGap = topCenter ? 18 : RG, y0 = top + BUS, cxOf = c => Math.round(bx + G + c * unit + NW / 2);
    if (topCenter) {
      const colBps = new Array(used).fill(0);
      for (let i = 0; i < n; i++) { const c = i % cols; if ((g.list[i]._t || 0) > colBps[c]) colBps[c] = g.list[i]._t || 0; }
      for (let c = 0; c < used; c++) {
        const targetX = cxOf(c);
        const topPath = targetX === dropX ? `M${dropX} ${top} V${y0}` : rp([[dropX, top], [dropX, busY], [targetX, busY], [targetX, y0]]);
        link(topPath, colBps[c], g.cls);
      }
    } else {
      const gLive = g.list.some(isLiveItem), gFt = topoFlowTier(g.bps || 0);
      if (dropX === tx(0)) link(`M${dropX} ${top} V${busY}`, g.bps, g.cls, gLive);
      else link(rp([[dropX, top], [dropX, busY], [tx(0), busY]]), g.bps, g.cls, gLive);
      if (used > 1) {
        const bp = `M${tx(0)} ${busY} H${Math.max(dropX, tx(used - 1))}`;
        linkSigArr.push(`${bp}|${g.cls}`);
        linksArr.push(`<path class="link ${g.cls}" d="${bp}" style="stroke-width:2.4px;opacity:0.35"/>`);
        if (gLive && g.cls && gFt.dur > 0) {
          let minAx = Infinity, maxAx = -Infinity;
          for (let c = 0; c < used; c++) {
            for (let i = c; i < n; i += cols) {
              if (isLiveItem(g.list[i])) { const x = tx(c); if (x < minAx) minAx = x; if (x > maxAx) maxAx = x; break; }
            }
          }
          if (minAx < dropX) {
            const fp = `M${dropX} ${busY} H${minAx}`;
            linkSigArr.push(`${fp}|${gFt.dur}|${g.cls}`);
            linksArr.push(`<path class="flow ${g.cls}${gFt.hot ? ' fhot' : ''}" d="${fp}" style="stroke-width:${gFt.width}px;stroke-dasharray:${gFt.dash};opacity:${gFt.op};animation-duration:${gFt.dur}s;animation-delay:-${(now % gFt.dur).toFixed(3)}s"/>`);
          }
          if (maxAx > dropX) {
            const fp = `M${dropX} ${busY} H${maxAx}`;
            linkSigArr.push(`${fp}|${gFt.dur}|${g.cls}`);
            linksArr.push(`<path class="flow ${g.cls}${gFt.hot ? ' fhot' : ''}" d="${fp}" style="stroke-width:${gFt.width}px;stroke-dasharray:${gFt.dash};opacity:${gFt.op};animation-duration:${gFt.dur}s;animation-delay:-${(now % gFt.dur).toFixed(3)}s"/>`);
          }
        }
      }
    }
    g.list.forEach((d, i) => {
      const row = Math.floor(i / cols), c = i % cols, y = y0 + row * (NH + vGap), yc = y + NH / 2;
      if (topCenter) { if (row > 0) link(`M${cxOf(c)} ${y - vGap} V${y}`, d._t, g.cls); }
      else link(rp([[tx(c), row ? yc - NH - RG - R : busY], [tx(c), yc], [tx(c) + G / 2, yc]]), d._t, g.cls);
      if (d._ap) {
        outArr.push(node(tx(c) + G / 2, y, NW, d._c.label, d._sub, gsvg(ICON.ap), null, '', `data-apgo="${esc(d._ap.id)}" tabindex="0" role="button" aria-label="${esc(`${d._c.label}, access point, ${d._sub}. Open its page`)}"`, { kind: 'is-hub', cls: d._ap.state === 'down' ? 'apdown' : '' }));
        return;
      }
      const sigTxt = away(d) ? (d.ip || '') : d.held ? 'link unknown' : d.sig ? `${d.sig > 0 ? '−' : ''}${Math.abs(d.sig)} dBm` : d.port ? (/^phy\d+-ap/i.test(d.port) ? fmtPortLabel(d.port) : `Port ${d.port}`) : (d.link === 'wired' ? 'Wired' : '');
      const latency = deviceLatency(d.latency_ms);
      const metaLine = [sigTxt, latency].filter(Boolean).join(' · ') || 'Connected';
      const spdLine = d.down_bps == null ? '—' : `↓ ${mbps(d.down_bps)} / ↑ ${mbpsOr(d.up_bps)} Mbps`;
      outArr.push(node(tx(c) + G / 2, y, NW, d._c.label, metaLine, glyphFor(d), d.mac, '', '', { kind: 'is-client', me: !!d.me, line2: spdLine, icoCls: g.cls }));
    });
    return topCenter ? y0 + Math.ceil(n / cols) * (NH + vGap) - vGap + RG : y0 + Math.ceil(n / cols) * (NH + RG);
  };
  all.forEach(g => { let s0 = 0; for (let i = 0; i < g.list.length; i++) s0 += g.list[i]._t || 0; g.bps = s0; });
  const wanDown = D.wan.down_bps || 0, wanUp = D.wan.up_bps || 0, wanBps = wanDown + wanUp;
  const v2m = (window.V2 && window.V2.metrics) || null;
  const cpuStr = v2m && num(v2m.cpu_pct) ? `CPU ${Math.round(v2m.cpu_pct)}%` : '';
  const ramStr = v2m && num(v2m.mem_used_pct) ? `RAM ${Math.round(v2m.mem_used_pct)}%` : '';
  const rtrMeta = [cpuStr, ramStr].filter(Boolean).join(' · ') || 'Router';
  const headSub = ap && !D.bridge
    ? [U.gateway_ip4, num(U.latency_ms) ? Math.round(U.latency_ms) + ' ms' : ''].filter(Boolean).join(' · ')
    : [D.wan.ip4, !D.bridge && num(D.wan.latency_ms.isp) ? Math.round(D.wan.latency_ms.isp) + ' ms' : ''].filter(Boolean).join(' · ');
  const head = ap && !D.bridge
    ? ['Main router', headSub, gsvg(ICON.gw), 'Uplink']
    : [ispName(), headSub, ispGlyph(18, true), 'Internet'];
  const selfSub = (ap && U.ip4) || D.router.lan_ip || '';
  const self = [D.router.model || Box(), selfSub, gsvg(ap ? ICON.radio : ICON.gw), rtrMeta];
  const metaEl = $('topoMeta');
  if (metaEl) {
    const c5 = (byConn['5'] || []).length, c24 = (byConn['2.4'] || []).length, cwCnt = (byConn.wired || []).length;
    metaEl.innerHTML = `<span class="v2-pill gray v2-tabnum">WAN ↓ ${mbps(wanDown)} / ↑ ${mbps(wanUp)} Mbps</span>` +
      `<span class="v2-pill green v2-tabnum">${s.local.length} online</span>` +
      `<span class="v2-pill gray v2-tabnum">5G: ${c5} · 2.4G: ${c24}${cwCnt ? ` · Wired: ${cwCnt}` : ''}</span>`;
  }
  const rsub = g => g.r ? `Ch ${g.r.channel} · ${g.r.width_mhz} MHz` : g === up ? plural(g.n, 'device')
    : g.aps ? `${g.list.filter(d => !['down', 'unknown'].includes(d._ap.state)).length} of ${g.list.length} answering` : g.label;
  const rline2 = g => g.bps > 0 ? `${mbps(g.bps)} Mbps` : '';
  const GAP = 30, unit = NW + G, maxCols = Math.floor((cw - G / 2 - GAP * (all.length - 1)) / unit);
  let hgt;
  const apTree = (g, top, gw) => {
    const keep = NW, key = a => PM.nodeKey(a._ap), byKey = new Map(), kidsOf = new Map();
    for (let i = 0; i < g.list.length; i++) byKey.set(key(g.list[i]), g.list[i]);
    const par = a => { const p = a._ap.parent; return p && p.node !== key(a) && byKey.has(p.node) ? p.node : null; };
    for (let i = 0; i < g.list.length; i++) {
      const a = g.list[i], pk = par(a);
      let arr = kidsOf.get(pk); if (!arr) kidsOf.set(pk, arr = []); arr.push(a);
    }
    let yy = top + NH + RG;
    const done = new Set();
    const level = (pk, lvl, from) => {
      const x = 2 * G + (Math.min(lvl, 3) - 1) * G, tx = x - G / 2, w = Math.min(gw, cw - x), cols2 = Math.max(1, Math.floor((cw - x) / unit));
      const kids = (kidsOf.get(pk) || []).filter(a => !done.has(a));
      kids.forEach(a => done.add(a));
      const pLabel = pk ? (byKey.get(pk) || {})._c?.label : '';
      let prev = from;
      kids.forEach((a, i) => {
        const yc = yy + NH / 2, n = a._ap, ak = key(a);
        link(rp([[tx, i ? prev - R : prev], [tx, yc], [x, yc]]), a._t, 'f5'); prev = yc;
        NW = cols2 === 1 ? Math.max(168, Math.min(300, cw - x - G)) : keep;
        outArr.push(node(x, yy, w, a._c.label, a._sub, gsvg(ICON.ap), null, '', `data-apgo="${esc(a._ap.id)}" tabindex="0" role="button" aria-label="${esc(`${a._c.label}, access point, ${a._sub}${a._ap.parent && pk ? `, plugged into ${pLabel}` : ''}. Open its page`)}"`, { kind: 'is-hub', cls: n.state === 'down' ? 'apdown' : '' }));
        const below = yy + NH;
        yy = a._devs.length ? block({ list: a._devs, bps: a._t, cls: 'f5' }, x, below, cols2, x + G / 2) : below + RG;
        const nextKids = kidsOf.get(ak);
        if (nextKids && nextKids.some(b => !done.has(b))) level(ak, lvl + 1, lvl >= 3 ? yc : below);
      });
    };
    level(null, 1, top + NH);
    if (done.size < g.list.length) {
      const rest = g.list.filter(a => !done.has(a));
      rest.forEach(a => { a._ap = { ...a._ap, parent: null }; });
      kidsOf.set(null, rest);
      level(null, 1, yy - RG);
    }
    NW = keep;
    return yy;
  };
  let svgW = cw + 2;
  if (groups.length && maxCols >= all.length && cw >= 620 && !live.length) {
    if (up && up.n > 6) up.list = [];
    all.forEach(g => g.cols = 1);
    for (let left = maxCols - all.length; left > 0; left--) {
      const g = all.filter(g => g.cols < g.list.length).sort((a, b) => Math.ceil(b.list.length / b.cols) - Math.ceil(a.list.length / a.cols))[0];
      if (!g) break; g.cols++;
    }
    const span = gs => gs.reduce((acc, g) => acc + g.cols * unit, 0) + GAP * (gs.length - 1), total = span(all);
    svgW = Math.max(cw + 2, total + G + 24);
    const TW = Math.min(300, Math.max(228, Math.ceil(Math.max(fitTxt.w(head[0], '600 12.5px'), fitTxt.w(self[0], '600 12.5px')) + 72)));
    let bx = Math.max(12, Math.round((svgW - total - G / 2) / 2));
    const cx = up ? Math.round(bx + G + (span(groups) - G) / 2) : Math.round(svgW / 2);
    outArr.push(
      node(cx - TW / 2, 12, TW, head[0], head[1], head[2], null, '', '', { kind: 'is-isp', line2: head[3], icoCls: 'fwan' }),
      node(cx - TW / 2, NH + 44, TW, self[0], self[1], self[2], null, '', '', { kind: 'is-router', line2: self[3], icoCls: 'fwan' })
    );
    link(`M${cx} ${NH + 12} V${NH + 44}`, wanBps, 'fwan');
    const gy = 2 * NH + 44, ry = gy + 58; hgt = ry + NH;
    all.forEach(g => {
      const rcx = Math.round(bx + G + (g.cols * unit - G) / 2), my = (gy + ry) / 2;
      if (g === up) link(rp([[cx + TW / 2, 12 + NH / 2], [rcx, 12 + NH / 2], [rcx, ry]]), 0, 'fw');
      else link(`M${cx} ${gy} C${cx} ${my + 10}, ${rcx} ${my - 10}, ${rcx} ${ry}`, g.bps, g.cls);
      outArr.push(node(rcx - RW / 2, ry, RW, g.label, rsub(g), gsvg(g.glyph), null, '', g.act || (g === up && !g.list.length ? upAct : ''), { kind: 'is-hub', line2: rline2(g), icoCls: g.cls }));
      hgt = Math.max(hgt, block(g, bx, ry + NH, g.cols, rcx, true));
      bx += g.cols * unit + GAP;
    });
  } else {
    const cols = Math.max(1, Math.floor((cw - G) / unit));
    if (cols === 1) NW = Math.max(200, Math.min(320, cw - 2 * G));
    const gw = Math.min(Math.max(cw - G, 220), Math.max(NW, RW));
    let at = NH + RG + 22;
    if (up) {
      const t = NH + 12 + RG, yc = t + NH / 2;
      link(rp([[G / 2, NH + 12], [G / 2, yc], [G, yc]]), 0, 'fw');
      outArr.push(node(G, t, gw, up.label, rsub(up), gsvg(up.glyph), null, '', upAct, { kind: 'is-hub' }));
      at = t + NH + RG + 10;
    }
    outArr.push(
      node(6, 12, Math.max(NW, 228), head[0], head[1], head[2], null, '', '', { kind: 'is-isp', line2: head[3], icoCls: 'fwan' }),
      node(6, at, Math.max(NW, 228), self[0], self[1], self[2], null, '', '', { kind: 'is-router', line2: self[3], icoCls: 'fwan' })
    );
    link(`M${up ? G / 2 : G} ${NH + 12} V${at}`, wanBps, 'fwan');
    const y = at + NH; let prev = y; hgt = y + RG;
    groups.forEach((g, i) => {
      const top = (i ? hgt : y + RG), yc = top + NH / 2;
      link(rp([[G / 2, i ? prev - R : y], [G / 2, yc], [G, yc]]), g.bps, g.cls); prev = yc;
      outArr.push(node(G, top, gw, g.label, rsub(g), gsvg(g.glyph), null, '', g.act || '', { kind: 'is-hub', line2: rline2(g), icoCls: g.cls }));
      hgt = Math.max(top + NH + RG, g.aps && live.length ? apTree(g, top, gw) : block(g, G, top + NH, cols, G + G / 2));
    });
    svgW = Math.max(cw + 2, gw + G + 24);
  }
  hgt = Math.ceil(hgt + 12);
  const svg = $('topo'), dimKey = `${svgW}x${hgt}`;
  if (svg.__dim !== dimKey) { svg.__dim = dimKey; svg.setAttribute('viewBox', `0 0 ${svgW} ${hgt}`); svg.setAttribute('width', svgW); svg.setAttribute('height', hgt); }
  const topoL = $('topoL'), lsig = linkSigArr.join(';');
  if (topoL.__sig !== lsig) { topoL.__sig = lsig; topoL.innerHTML = linksArr.join(''); }
  const topoN = $('topoN'), out = outArr.join('');
  if (put(topoN, out) && meDev) topoN.querySelector(`g[data-dev="${meDev.mac}"]`)?.classList.add('me');
  const legW = $('legW'); if (legW) legW.hidden = !groups.some(g => g.cls === 'fw');
}

/* ---------- radios, flows, logs, settings ---------- */
/* Radios: a card per band, the coverage entry beside them, every Wi-Fi device underneath */
const dbm = d => `−${Math.abs(Math.round(d))}`, sigPos = d => Math.max(0, Math.min(1, (d + 90) / 60)), SIG_GOOD = -67;
const sigSt = d => d >= -55 ? ['ok', 'Excellent'] : d >= -67 ? ['ok', 'Good'] : d >= -75 ? ['slow', 'Weak'] : ['drop', 'Poor'];   // the same zones wifi.js uses
const rid = b => b === '5' ? 5 : b === '6' ? 6 : 2;
// channel map: which channels of the band a radio sits on, worked out from its channel and width
const CH5 = [[36, 40, 44, 48, 52, 56, 60, 64], [100, 104, 108, 112, 116, 120, 124, 128, 132, 136, 140, 144], [149, 153, 157, 161, 165]];
const CH24 = Array.from({ length: 13 }, (_, i) => i + 1);
const CH6 = [[1, 93], [97, 113], [117, 185], [189, 233]].map(([a, b]) => Array.from({ length: (b - a) / 4 + 1 }, (_, i) => a + 4 * i));
const chMhz = (b, c) => b === '5' ? 5000 + 5 * c : b === '6' ? (c === 2 ? 5935 : 5950 + 5 * c) : 2407 + 5 * c;
function chOn(r) {
  const ch = +r.channel, w = +r.width_mhz || 20;
  if (r.band === '6') { const g = CH6.find(x => x.includes(ch)); if (!g) return [ch]; const n = Math.min(g.length, w / 20), i = Math.floor(g.indexOf(ch) / n) * n; return g.slice(i, i + n); }
  if (r.band !== '5') { const lo = w >= 40 && ch > 7 ? ch - 6 : ch - 2, hi = w >= 40 && ch <= 7 ? ch + 6 : ch + 2; return CH24.filter(c => c >= lo && c <= hi); }
  const g = CH5.find(x => x.includes(ch)); if (!g) return [ch];
  const n = w / 20, i = Math.floor(g.indexOf(ch) / n) * n; return g.slice(i, i + n);
}
function chMap(r, on = chOn(r)) {
  const five = r.band === '5', ch = +r.channel, onSet = new Set(on), groups = five ? CH5 : r.band === '6' ? (ch === 2 ? [[2], ...CH6] : CH6) : [CH24], mhz = c => chMhz(r.band, c);
  const cells = groups.map(g => `<div class="g" style="--n:${g.length}">${g.map(c => { const o = onSet.has(c);
    return `<i class="c${o ? ' on' : ''}${o && c === on[0] ? ' f' : ''}${o && c === on[on.length - 1] ? ' l' : ''}${c === ch ? ' pri' : ''}" tabindex="0" data-tip="${esc(`<b>Channel ${c}</b> · ${mhz(c)} MHz<br>${c === ch ? 'Primary channel of this radio' : o ? `In use: part of the ${esc(r.width_mhz)} MHz channel` : 'Not used by this radio'}${five && c >= 52 && c <= 144 ? '<br>Shared with weather radar (DFS)' : ''}`)}"></i>`; }).join('')}</div>`).join('');
  const labs = groups.map(g => `<div class="g" style="--n:${g.length}">${g.map(c => `<span class="${c === ch ? 'pri' : ''}">${c === ch || (five ? [36, 52, 100, 116, 132, 149, 165].includes(c) && Math.abs(c - ch) > 4 : r.band === '6' ? c === g[0] && Math.abs(c - ch) > 8 : true) ? c : ''}</span>`).join('')}</div>`).join('');
  return `<div class="spec" role="img" aria-label="Channels ${on[0]} to ${on[on.length - 1]} in use, primary channel ${esc(r.channel)}">${cells}</div><div class="specl" aria-hidden="true">${labs}</div>`;
}
function drawRadioBands() {
  const LB = ['0%', '5%', '10%', '15%', '20%', '25%', '35%+'], devs = ownWifi(), none = !D.radios.length;
  $('rCov').hidden = none; $('rDevs').closest('.card2').hidden = none && !D.apRadios.length;
  if (none && D.apRadios.length) return put('rBands', `<div class="card2" style="grid-column:1 / -1"><div class="th"><h2>Wi-Fi radios</h2></div><p class="note" style="margin:0">This ${BOX()} has no Wi-Fi of its own; showing your access points.</p></div>`);
  if (none) return put('rBands', `<div class="card2" style="grid-column:1 / 3"><div class="th"><h2>Wi-Fi radios</h2></div><div class="wait"><div class="xbig">${D.has('wifi') ? 'No radios reported' : 'Not available'}</div><div class="sub">${D.has('wifi') ? `The ${BOX()} did not list any Wi-Fi radios.` : esc(D.why('wifi'))}</div></div></div>`);
  const byBand = new Map();
  for (let i = 0; i < devs.length; i++) {
    const d = devs[i];
    let a = byBand.get(d.band);
    if (!a) byBand.set(d.band, a = []);
    a.push(d);
  }
  const retHead = LB.map(l => `<span class="h">${l}</span>`).join('');
  put('rBands', D.radios.map(r => {
    const b = r.band, ds = byBand.get(b) || [];
    let wsLen = 0, sigSum = 0, far = 0, dn = 0, up = 0;
    const bad = [], buckets = [[], [], [], [], [], [], []];
    for (let i = 0; i < ds.length; i++) {
      const d = ds[i], rt = d.retry || 0;
      dn += d.down_bps || 0; up += d.up_bps || 0;
      if (d.sig) { wsLen++; sigSum += d.sig; if (d.sig <= -70) far++; }
      if (rt >= 10) bad.push(d);
      buckets[rt >= 35 ? 6 : rt >= 25 ? 5 : rt >= 20 ? 4 : rt >= 15 ? 3 : rt >= 10 ? 2 : rt >= 5 ? 1 : 0].push(d);
    }
    const avg = wsLen ? Math.round(sigSum / wsLen) : null;
    bad.sort((x, y) => y.retry - x.retry);
    const on = chOn(r), opts = widths(b, r), mhz = r.freq_mhz || chMhz(b, r.channel);
    const ret = retHead + buckets.map((a, i) => { const cls = i >= 5 ? ' d' : i >= 2 ? ' s' : '', show = a.slice(0, a.length > 8 ? 7 : 8);
      return `<span class="c${a.length ? ' on' : ''}${cls}" role="img" aria-label="${LB[i]} retries: ${plural(a.length, 'device')}">${show.map(d => `<i tabindex="0" data-tip="${esc(`<b>${esc(d._c.label)}</b><br>${(d.retry || 0).toFixed(1)}% of packets resent`)}"></i>`).join('')}${a.length > show.length ? `<span style="font-size:8px">+${a.length - show.length}</span>` : ''}</span>`; }).join('');
    return `<div class="card2 bandc${b === '5' ? '' : ' b24'}" data-widget-key="${b === '5' ? 'wifi_5' : 'wifi_24'}" style="--v2-span:6" role="group" aria-label="${b} GHz radio">
      <div class="th"><span class="bsq" aria-hidden="true">${svgI('radio', 16)}</span><h2>${b} GHz</h2><span class="note sen"${r.bss.length > 1 ? ` tabindex="0" data-tip="${esc(r.bss.map(x => esc(x.ssid || 'hidden')).join(', '))}"` : ''}>${esc(r.ssid)}${r.bss.length > 1 ? ` +${r.bss.length - 1}` : ''}</span>
        <div class="r"><span class="wsel" role="img" aria-label="Channel width ${esc(r.width_mhz)} MHz" tabindex="0" data-tip="Channel width in use: ${esc(r.width_mhz)} MHz. Wider is faster up close; narrower reaches further and dodges neighbours.">${opts.map(v => `<span class="${v === +r.width_mhz ? 'on' : ''}">${v}</span>`).join('')}<span style="padding-left:2px">MHz</span></span></div></div>
      <div class="st6">
        <div tabindex="0" data-tip="Primary channel ${esc(r.channel)}, centred on ${mhz} MHz"><span class="k">Channel</span><span class="v">${esc(r.channel)}</span></div>
        <div><span class="k">Width</span><span class="v">${esc(r.width_mhz)}<small>MHz</small></span></div>
        <div tabindex="0" data-tip="Transmit power the radio is set to${r.txpower_dbm != null ? `: ${esc(r.txpower_dbm)} dBm, about ${Math.round(Math.pow(10, r.txpower_dbm / 10))} mW` : ''}"><span class="k">Power</span><span class="v">${r.txpower_dbm != null ? `${esc(r.txpower_dbm)}<small>dBm</small>` : '—'}</span></div>
        <div><span class="k">Devices</span><span class="v">${ds.length}</span></div>
        <div tabindex="0" data-tip="${avg == null ? 'No device is connected on this band' : `Average of ${plural(wsLen, 'device')}: ${sigSt(avg)[1]}${far ? `. ${far} ${far > 1 ? 'are' : 'is'} far from the ${BOX()} (−70 dBm or weaker)` : ''}`}"><span class="k">Avg signal</span><span class="v">${avg == null ? '—' : `${dbm(avg)}<small>dBm</small>${SI(sigSt(avg)[0])}<span class="sr">${sigSt(avg)[1]}</span>`}</span></div>
        <div tabindex="0" data-tip="↓ ${mbps(dn)} Mbps to devices, ↑ ${mbps(up)} Mbps from them"><span class="k">Traffic now</span><span class="v">${mbps(dn + up)}<small>Mbps</small></span></div>
      </div>
      <div class="sec"><div class="k"><span>Channel map</span><span class="legend"><span class="lg"><i class="sq2" style="background:color-mix(in srgb, var(--bc) 32%, var(--tile))"></i>In use, ${on[0]}–${on[on.length - 1]}</span><span class="lg"><i class="sq2" style="background:var(--bc)"></i>Primary</span></span></div>
        ${chMap(r, on)}<button class="linkbtn blue chlink" data-go="channels" data-band="${b}">See the channels nearby</button></div>
      <div class="sec grow"><div class="k"><span>Signal by device</span><span class="legend">${far ? `<span class="lg"><i class="weak"></i>${far} far from the ${BOX()}</span>` : wsLen ? `<span class="lg">${SI('ok')}all in range</span>` : ''}</span></div>
        <div class="swarm" id="rSw${rid(b)}"><div class="far"><span>Far, below −70</span></div><div class="ax"></div></div>
        <div class="sticks" id="rSt${rid(b)}" aria-hidden="true"></div></div>
      <div class="sec"><div class="k"><span>Retries by device</span><span class="note" tabindex="0" data-tip="Share of packets the radio had to send again. One dot per device. High retries with a good signal point to interference, not distance.">${!D.has('wifi_retries') ? 'not measured here' : !ds.length ? 'Nothing connected.' : bad.length ? `${esc(bad[0]._c.label)} resends ${Math.round(bad[0].retry)}%` : 'all under 10%'}</span></div>
        <div class="rgrid">${ret}</div></div>
    </div>`; }).join(''));
  drawRadioSwarms();
}
function drawRadioSwarms() {
  // one marker per device on a dBm axis; markers that would collide stack upwards. Both cards get the taller card's height.
  const own = ownWifi(), byBand = new Map();
  for (let i = 0; i < own.length; i++) {
    const d = own[i];
    if (!d.sig) continue;
    let a = byBand.get(d.band);
    if (!a) byBand.set(d.band, a = []);
    a.push(d);
  }
  const plans = D.radios.map(r => { const b = r.band, tr = $('rSw' + rid(b)), TW = tr && tr.clientWidth; if (!TW) return null;
    const dia = innerWidth <= 760 ? 24 : 28, PAD = dia / 2 + 2, GAP = dia + 4, px = s => PAD + sigPos(s) * (TW - 2 * PAD), end = [];
    const pts = (byBand.get(b) || []).sort((x, y) => x.sig - y.sig || x.mac.localeCompare(y.mac)).map(d => { const x = px(d.sig); let l = 0; while (end[l] != null && x - end[l] < GAP) l++; end[l] = x; return { d, x, l }; });
    return { b, tr, TW, GAP, px, pts, lanes: Math.max(1, end.length) }; }).filter(Boolean);
  const stack = innerWidth > 760, lanesAll = Math.max(1, ...plans.map(p => p.lanes));
  plans.forEach(({ b, tr, TW, GAP, px, pts, lanes }) => {
    const ph = `${TW}|${lanesAll}|` + pts.map(({ d, x, l }) => { const far = d.sig <= -70, lb = esc(d._c.label);
      return `<button class="pt${far ? ' weak' : ''}${d.me ? ' me' : ''}" style="left:${x.toFixed(1)}px;bottom:${8 + l * GAP}px" data-dev="${esc(d.mac)}" data-tip="${esc(`<b>${lb}</b>${d.me ? ' (you)' : ''}<br>${d.sig} dBm, ${sigSt(d.sig)[1].toLowerCase()}${far ? `<br>Far from the ${BOX()}` : ''}`)}" aria-label="${lb}, ${d.sig} dBm${far ? `, far from the ${BOX()}` : ''}">${devIcon(d, 14)}</button>`; }).join('');
    if (tr.__h === ph && tr.querySelector('.far')) return;
    const act = document.activeElement, fm = act && act.parentNode === tr ? act.dataset.dev : null;
    tr.__h = ph; tr.querySelectorAll('.pt').forEach(x => x.remove()); tr.insertAdjacentHTML('beforeend', ph.slice(ph.lastIndexOf('|') + 1));
    if (fm) [...tr.querySelectorAll('.pt')].find(x => x.dataset.dev === fm)?.focus({ preventScroll: true });
    tr.style.minHeight = ((stack ? lanesAll : lanes) * GAP + 28) + 'px'; tr.querySelector('.far').style.width = px(-70) + 'px';
    $('rSt' + rid(b)).innerHTML = [-90, -80, -70, -60, -50, -40, -30].map(s => `<span class="${s === -70 ? 'cur' : ''}" style="left:${px(s)}px">${s === -90 ? 'Weaker' : s === -30 ? 'Stronger' : String(s).replace('-', '−')}</span>`).join(''); });
}
// coverage entry: the saved room readings, the same numbers and rule as the coverage page (wifi.js keeps them)
let covAt = 0;
function drawRadioCov() {
  const el = $('rCov');
  if (!el || el.hidden) return;
  const WF = window.LK_WIFI, wd = WF && WF.data(), ins = window.LOOKOUT_KIT;
  if (WF && Date.now() - covAt > 30000) { covAt = Date.now(); WF.load().then(() => { if (D && (S.view === 'radios' || S.view === 'wifimgmt')) keep(drawRadioCov); }); }
  const rd = (r, k) => r.r && r.r[k] && r.r[k].sig ? r.r[k] : null;
  const R = (wd && Array.isArray(wd.rooms) ? wd.rooms : []).filter(r => r && r.n).map(r => ({ n: r.n, c: rd(r, '6'), a: rd(r, '5'), b: rd(r, '2.4') }));
  const has6 = D.radios.some(r => String(r.band) === '6') || R.some(r => r.c);
  const done = R.filter(r => r.c || r.a || r.b), nFast = R.filter(r => r.c || r.a).length;
  const goodFast = R.filter(r => (r.c && r.c.sig >= SIG_GOOD) || (r.a && r.a.sig >= SIG_GOOD)).length, todo = R.length - done.length;
  const best = r => Math.max(r.c ? r.c.sig : -99, r.a ? r.a.sig : -99, r.b ? r.b.sig : -99);
  const bestFast = r => r.c && (!r.a || r.c.sig >= r.a.sig) ? { r: r.c, nm: '6 GHz' } : r.a ? { r: r.a, nm: '5 GHz' } : null;
  const worst = done.filter(r => !((r.c && r.c.sig >= SIG_GOOD) || (r.a && r.a.sig >= SIG_GOOD))).sort((x, y) => best(x) - best(y))[0];
  const wf = worst && bestFast(worst);
  const key = JSON.stringify([!!wd, has6, R]);
  if (el.__k === key && el.querySelector(':scope > .v2-rcov-inner')) return;
  el.__k = key;
  let inner = el.querySelector(':scope > .v2-rcov-inner');
  if (!inner) {
    // Preserve any existing Edit Mode bar / resize grip attached directly to #rCov!
    const editBar = el.querySelector(':scope > .v2-edit-bar');
    const grip = el.querySelector(':scope > .v2-resize-grip');
    el.innerHTML = '';
    if (editBar) el.appendChild(editBar);
    inner = document.createElement('div');
    inner.className = 'v2-rcov-inner';
    inner.style.cssText = 'display:flex;flex-direction:column;gap:10px;flex:1 1 auto;min-height:0;';
    el.appendChild(inner);
    if (grip) el.appendChild(grip);
  }
  inner.innerHTML = `<div class="th"><h2>Coverage by room</h2>${done.length ? `<span class="note" tabindex="0" data-tip="${has6 ? 'Green is 6 GHz, blue is 5 GHz (faster), orange is 2.4 GHz (reaches further).' : 'Blue is 5 GHz (faster), orange is 2.4 GHz (reaches further).'} The dashed line is ${dbm(SIG_GOOD)} dBm: above it is good for video calls.">${plural(done.length, 'room')} measured${todo ? `, ${todo} to go` : ''}</span>` : ''}</div>
    ${done.length && ins ? `<div class="xstat"><div class="xbig">${nFast ? `${goodFast} of ${nFast}` : done.length}</div><div class="sub">${nFast ? `${nFast === 1 ? 'room gets' : 'rooms get'} a good ${has6 ? '5 or 6 GHz' : '5 GHz'} signal` : `${done.length === 1 ? 'room measured' : 'rooms measured'} on 2.4 GHz only`}</div></div>
      <div class="pcols rooms fill" id="rRooms"></div>
      ${worst ? `<div class="inset xr">${ins.si((wf && wf.r.sig < -75) && !(worst.b && worst.b.sig >= SIG_GOOD) ? 'drop' : 'slow', 18)}<div><b>${esc(worst.n)}</b><small>${wf ? `${wf.nm} is weak here, ${dbm(wf.r.sig)} dBm` : `Only measured on 2.4 GHz, ${dbm(worst.b.sig)} dBm`}${worst.b && worst.b.sig >= SIG_GOOD ? `. 2.4 GHz is steadier at ${dbm(worst.b.sig)} dBm.` : '.'}</small></div></div>` : ''}`
    : `<div class="wait" style="flex:1; align-content:center">${wd ? `<div class="xbig">${R.length ? 'Nothing measured yet' : 'No rooms yet'}</div>` : ''}<div class="sub">Walk to each room with your phone and the ${BOX()} records how strongly it hears it. You get a bar per room and advice for the weak ones.</div></div>`}
    <button class="btn2 end" data-go="wifi" style="margin-top:auto;">Measure coverage by room</button>`;
  if (done.length) ins.pcols($('rRooms'), R.map(r => {
    const fastOk = (r.c && r.c.sig >= SIG_GOOD) || (r.a && r.a.sig >= SIG_GOOD);
    const k2 = fastOk ? 'ok' : best(r) >= SIG_GOOD ? 'slow' : (r.c || r.a || r.b) ? sigSt(best(r))[0] : 'off';
    const pair = has6
      ? [{ v: r.c ? sigPos(r.c.sig) : null, c: 'var(--cat-3)' }, { v: r.a ? sigPos(r.a.sig) : null, c: 'var(--cat-1)' }, { v: r.b ? sigPos(r.b.sig) : null, c: 'var(--cat-2)' }]
      : [{ v: r.a ? sigPos(r.a.sig) : null, c: 'var(--cat-1)' }, { v: r.b ? sigPos(r.b.sig) : null, c: 'var(--cat-2)' }];
    const line = (lbl, x) => `${lbl} ${x ? `${dbm(x.sig)} dBm, ${sigSt(x.sig)[1]}${x.link ? `, ${esc(x.link)} Mbps` : ''}${x.rt != null ? `, ${esc(x.rt)}% resent` : ''}` : 'not measured'}`;
    return { pair, ico: ins.si(k2, 14), lb: esc(r.n),
      tip: `<b>${esc(r.n)}</b>${has6 ? `<br>${line('6 GHz', r.c)}` : ''}<br>${line('5 GHz', r.a)}<br>${line('2.4 GHz', r.b)}` };
  }), { thr: sigPos(SIG_GOOD), thrLb: dbm(SIG_GOOD) });
}
/* the access points that share their devices: each one's radios (channel, width, how busy the channel is, how many
   devices); one whose list failed says why in one line. The devices themselves are in the table below, by access point. */
function drawRadioAps() {
  const s = snap(), l = s.liveAps.concat(s.feedAps.filter(n => !s.liveApSet.has(n) && n.state !== 'unknown')), el = $('rAps');
  el.hidden = !l.length; if (!l.length) return put(el, '');
  let nodeDevTotal = 0;
  for (const arr of s.byNode.values()) nodeDevTotal += arr.length;
  put(el, `<div class="th"><h2>Access points</h2><span class="note">${plural(nodeDevTotal, 'device')} on ${plural(s.liveAps.length, 'access point')}</span><div class="r"><button class="btn2 ghost" data-apgo="" aria-label="Open Access points">Open</button></div></div>`
    + `<div class="apgrid">${l.map(n => {
      const nk = PM.nodeKey(n), rs = (s.apRadiosByNode.get(nk) || []).slice().sort((a, b) => BANDS.indexOf(a.band) - BANDS.indexOf(b.band));
      const ds = s.byNode.get(nk) || [], f = PM.apFeed(n) || PM.apState(n);
      let held = 0;
      for (let i = 0; i < ds.length; i++) if (ds[i].held) held++;
      const known = new Set(), bandCnt = Object.create(null);
      for (let i = 0; i < rs.length; i++) { known.add(rs[i].id); bandCnt[rs[i].band] = (bandCnt[rs[i].band] || 0) + 1; }
      return `<div class="apb" role="group" aria-label="${esc(n.name)}"><div class="aph"><span class="sq">${svgI('ap', 16)}</span><span class="apn"><b><a class="apl" href="#" data-apgo="${esc(n.id)}">${esc(n.name)}</a></b><small class="itx">${gl(f.k)}<span>${esc(f.t)}</span></small></span></div>`
        + rs.map(r => { const oneBand = bandCnt[r.band] === 1;
          let on = 0;
          for (let i = 0; i < ds.length; i++) { const d = ds[i]; if (d.radio === r.id || (oneBand && (!d.radio || !known.has(d.radio)) && d.link === 'wifi' && d.band === r.band)) on++; }
          const bp = r.busy_pct, bk = bp != null && bp >= 70 ? 'slow' : 'viz';   // (as on the Access points page: amber only when devices wait to talk)
          return `<div class="apr"><div class="k"><span><b>${r.band} GHz</b> · channel ${esc(r.channel)}${r.width_mhz ? ` · ${esc(r.width_mhz)} MHz` : ''}</span><span class="note">${plural(on, 'device')}</span></div>`
            + (bp == null ? '' : `<div class="busy" tabindex="0" data-tip="${esc(`Channel busy ${bp}% of the time: this access point's own traffic, its neighbours' and interference. Above 70% devices wait to talk.`)}"><span class="bar" role="img" aria-label="Channel busy ${bp}%"><b style="width:${Math.max(1, bp)}%;background:var(--${bk})"></b></span><span class="bk">Channel busy ${bp}%</span></div>`)
            + '</div>'; }).join('')
        + (held ? `<p class="note">${plural(held, 'device')} offline since it stopped answering</p>` : '') + '</div>'; }).join('')}</div>`);
}
// a group heading's counts on the Wi-Fi page: weak devices and today's moves, the same numbers as the access point's own page
const grpNote = (id, stats) => {
  const st = stats?.get(id), cnt = st ? st.n : 0, w = st ? st.w : 0, r = snap().roamNodeById.get(id);
  const p = [plural(cnt, 'device'), w ? `${w} weak` : '', r && (r.moves_in || r.moves_out) ? `${r.moves_in} in, ${r.moves_out} out today` : ''].filter(Boolean);
  return `<span class="gn">${p.join(' · ')}</span>`;
};
function drawRadioDevs() {
  const rDevsEl = $('rDevs'), card = rDevsEl && rDevsEl.closest('.card2');
  if (!rDevsEl || (card && card.hidden)) return;
  const UP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V5M5.5 11 12 4.5l6.5 6.5"/></svg>', DN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v15M5.5 13l6.5 6.5 6.5-6.5"/></svg>';
  const s = snap(), all = s.wifi, bands = D.radios.map(x => x.band);
  if (S.rband !== 'all' && !bands.includes(S.rband)) S.rband = 'all';
  const bandCnt = Object.create(null), grpStats = new Map();
  let grouped = false;
  for (let i = 0; i < all.length; i++) {
    const d = all[i], id = d.node || 'self';
    if (d.node) grouped = true;
    bandCnt[d.band] = (bandCnt[d.band] || 0) + 1;
    let st = grpStats.get(id);
    if (!st) grpStats.set(id, st = { n: 0, w: 0 });
    st.n++;
    if (d.sig && d.sig < SIG_GOOD) st.w++;
  }
  put('rChips', [['all', 'All', all.length], ...bands.map(b => [b, b + ' GHz', bandCnt[b] || 0])].map(([k, l, n]) => `<button class="chip${S.rband === k ? ' on' : ''}" data-rb="${k}" aria-pressed="${S.rband === k}">${l} <span style="opacity:.6; font-weight:400">${n}</span></button>`).join(''));
  // with access points that share their devices: this box's first, then each one's, under its name
  const where = d => d.node ? (s.apOrder.get(d.node) || 1) : 0;
  const list = (S.rband === 'all' ? all.slice() : all.filter(d => d.band === S.rband)).sort((a, b) => where(a) - where(b) || (a.band === b.band ? 0 : a.band === '5' ? -1 : 1) || b._t - a._t || (b.sig || -99) - (a.sig || -99) || a.mac.localeCompare(b.mac));
  const rate = v => v == null ? '<span class="idle">—</span>' : v < 8e4 ? `<span class="idle">${v > 0 ? '<0.1' : '0'}</span>` : mbps(v);
  put('rDevs', `<div class="hd"><span>Device</span><span>Band</span><span>Signal</span><span>Link speed</span><span>Retries</span><span class="rt">Traffic now, Mbps</span></div>` + (list.map((d, i) => { const [k, w] = d.sig ? sigSt(d.sig) : ['off', d.held ? 'Offline' : 'No reading'], rt = d.retry || 0, rk = rt >= 25 ? 'drop' : rt >= 10 ? 'slow' : 'ok', lb = esc(d._c.label);
    const tag = `<span class="btag${d.band === '5' ? '' : ' b24'}"><i></i>${d.band} GHz</span>`;
    const head = grouped && (!i || where(list[i - 1]) !== where(d)) ? `<div class="grp"><a class="apl" href="#" data-apgo="${esc(d.node || (D.ap ? '' : 'self'))}">${d.node ? esc(apName(d)) : 'This ' + BOX()}</a>${grpNote(d.node || 'self', grpStats)}</div>` : '';
    return `${head}<button class="dr" data-dev="${esc(d.mac)}" aria-label="${lb}, ${d.band} GHz, ${d.sig ? d.sig + ' dBm, ' : ''}${w}. Open in Devices.">
      <span class="nm"><span class="ic">${devIcon(d, 16)}</span><span class="nmt"><b>${lb}</b>${d.me ? '<i class="you">You</i>' : ''}${tag}</span></span>
      ${tag}
      <span class="sg"><span class="bar"><b style="width:${d.sig ? sigPos(d.sig) * 100 : 0}%;background:var(--${k === 'ok' ? 'viz' : k});${d.sig ? '' : 'min-width:0'}"></b></span><span class="n">${d.sig ? `${dbm(d.sig)} <span class="u">dBm</span>` : '—'}</span><span class="w">${d.sig && k !== 'ok' ? SI(k).replace('class="si"', 'class="si" style="width:12px;height:12px"') : ''}${k === 'ok' ? '' : w}</span></span>
      <span class="lk" data-tip="The rate the ${BOX()} is sending to this device at">${d.tx_bps ? `${Math.round(d.tx_bps / 1e6)} <span class="u">Mbps</span>` : '—'}</span>
      <span class="rtc"><span class="bar"><b style="width:${Math.min(100, rt / 35 * 100)}%;background:var(--${rk});${rt ? '' : 'min-width:0'}"></b></span><span class="n${rt ? '' : ' idle'}">${rt ? rt.toFixed(1) + '%' : '0%'}</span></span>
      <span class="rt"><span class="dn">${DN}${rate(d.down_bps)}</span><span class="up">${UP}${rate(d.up_bps)}</span></span>
      <span class="ex">${d.tx_bps ? `${Math.round(d.tx_bps / 1e6)} Mbps link · ` : ''}${rt ? rt.toFixed(1) + '% resent' : 'no retries'}</span></button>`; }).join('') || `<span class="note" style="padding:var(--s3) 0">Nothing is connected on ${S.rband === 'all' ? 'Wi-Fi' : S.rband + ' GHz'}.</span>`));
}
/* today's moves between this box and the access points that share their devices: in and out of each, and the devices
   that move most (the ones that hear two access points about as well may keep switching between them) */
function drawRadioRoam() {
  const R = D.roaming, el = $('rRoam');
  el.hidden = !R; if (!R) return put(el, '');
  const nodes = R.nodes.filter(n => n.id === 'self' || D.nodeById[n.id]);
  const who = e => { const d = D.byMac[e.mac]; return d ? `<span class="ic">${devIcon(d, 16)}</span><b>${esc(d._c.label)}</b>` : `<span class="ic">${svgI('unknown', 16)}</span><b class="mono sen">${esc(e.mac)}</b>`; };
  const body = !R.moves ? `<p class="note rmnone">No device moved between access points today. Moves show up here when a phone or laptop switches to another access point.</p>`
    : `<div class="rmgrid"><div class="rmcol"><h3>By access point</h3>${nodes.map(n => `<div class="rmrow"><b>${esc(nodeNm(n.id, true))}</b><span class="note">${n.moves_in} in · ${n.moves_out} out</span></div>`).join('')}</div>
      <div class="rmcol"><h3>Most moves</h3>${R.top.map(e => `<button class="rmdev" data-dev="${esc(e.mac)}" aria-label="${esc((D.byMac[e.mac] || {})._c?.label || e.mac)}: ${plural(e.moves, 'move')} today. Open in Devices."><span class="rmn">${who(e)}<span class="note">${plural(e.moves, 'move')}</span></span><small>Between ${esc(andList(e.between.map(id => nodeNm(id))))}${e.similar ? '. It hears both about equally well, so it may keep switching.' : ''}</small></button>`).join('')
        || '<p class="note">No device moved more than twice.</p>'}</div></div>`;
  put(el, `<div class="th"><h2>Moves between access points</h2><span class="note">${R.moves ? plural(R.moves, 'move') + ' today' : 'Today'}</span></div>${body}`);
}
function drawRadios() { drawRadioBands(); drawRadioCov(); drawRadioAps(); drawRadioRoam(); drawRadioDevs(); }
let seenFlows = null, lastFlowFeed = null, lastFlowKey = '';
function drawFlows() {
  if (!D) return;
  const supported = D.has('flows'), table = $('log').closest('table');
  setHid('flowFilters', !supported);
  if (!supported) { lastFlowKey = ''; put('log', `<tr><td colspan="6" class="dim">${esc(D.why('flows'))}</td></tr>`); return; }
  const feedChanged = D.feed !== lastFlowFeed;
  const select = $('flowProto'), protocol = select.value, query = $('flowQ').value, fb = D.has('flow_bytes');
  const flowKey = `${+fb}|${protocol}|${query}|${D.devices.length}|${+root.classList.contains('redact')}`;
  if (!feedChanged && flowKey === lastFlowKey) return;
  lastFlowKey = flowKey;
  const feed = D.feed.slice().reverse(), ip2 = snap().byIp;
  if (document.activeElement !== select) {
    const pset = new Set();
    for (let i = 0; i < feed.length; i++) { const p = String(feed[i][3] ?? '').toLowerCase(); if (p) pset.add(p); }
    if (protocol) pset.add(protocol);
    const protocols = [...pset].sort();
    if (put(select, '<option value="">All protocols</option>' + protocols.map(p => `<option value="${esc(p)}">${esc(p.toUpperCase())}</option>`).join(''))) select.value = protocol;
  }
  const f = PM.filterFlows(feed, query, protocol, source => ip2.get(source)?._c.label);
  const fd = $('flowData'), ftip = fb ? '' : D.why('flow_bytes');
  if (fd.dataset.tip !== ftip) fd.dataset.tip = ftip;
  if (fb) fd.removeAttribute('tabindex'); else if (fd.tabIndex !== 0) fd.tabIndex = 0;
  const fCap = f.slice(0, 150);
  const rows = new Array(fCap.length);
  for (let i = 0; i < fCap.length; i++) {
    const r = fCap[i], d = ip2.get(r[1]), k = r.join('|');
    rows[i] = `<tr class="${seenFlows && !seenFlows.has(k) ? 'new' : ''}"><td class="dim nowrap">${clock(r[0])}</td><td class="nowrap">${d ? `<button class="linkbtn" data-dev="${esc(d.mac)}"><span class="inl">${devIcon(d, 14)}${esc(d._c.label)}</span></button>` : esc(r[1])}</td><td class="brk">${domLnk(r[2])}</td><td><span class="tag">${esc(r[3]).toUpperCase()}</span></td><td class="r muted">${esc(r[4])}</td><td class="r nowrap">${fb && num(r[5]) ? bytes(r[5]) : '<span class="dim">—</span>'}</td></tr>`;
  }
  put('log', rows.join('')
    || (query.trim() || protocol
      ? '<tr><td colspan="6"><div class="flowempty"><b role="status">No matching connections</b><span>Try a different search or protocol.</span><button type="button" class="btn" id="flowClear">Clear filters</button></div></td></tr>'
      : '<tr><td colspan="6" class="dim">New connections show up here as devices open them.</td></tr>'));
  table.classList.toggle('nodata', !(fb && feed.some(r => num(r[5]))));
  if (feedChanged) {
    lastFlowFeed = D.feed;
    seenFlows = new Set();
    for (let i = 0; i < feed.length; i++) seenFlows.add(feed[i].join('|'));
  }
}
/* ---------- Logs: Events (newest 200, MACs in the text shown as device names) as a filtered list ---------- */
const LG = { f: 'all', q: '', pane: 'day', key: '' };
const isCrash = e => e.who === 'router' && e.kind === 'crash';
const FILTERS = [['all', 'All', () => true], ['crash', 'Crashes', e => e.kind === 'crash'], ['warn', 'Warnings', e => e.kind === 'warn'],
  ['router', () => Box(), e => e.who === 'router' && e.kind !== 'crash'], ['conn', 'Joins and leaves', e => e.kind === 'join' || e.kind === 'leave' || e.kind === 'ip' || e.kind === 'roam']];
const KIND = { crash: ['drop', 'Crash', 'red'], warn: ['slow', 'Warning', 'yel'], reboot: ['off', 'Restart', ''], ssh: ['slow', 'SSH', 'red'], fw: ['slow', 'Firmware', 'red'], wan: ['drop', '', ''] };
const KSR = { join: 'Joined', leave: 'Left', ip: 'Address', wan: 'Outage', ap: 'Access point', lookout: 'Other lookout', roam: 'Moved' };
// a MAC in an event's text or as its who: the device's name, else the access point's (it left the device list)
const macName = m => D.byMac[m]?._c?.label || D.nodeByMac?.[m]?.name || null;
const names = t => String(t).replace(/\b([0-9a-f]{2}:){5}[0-9a-f]{2}\b/gi, m => macName(m.toLowerCase()) || m);
const whoName = e => e.who === 'router' ? (D.router.model || Box()) : macName(e.who) || e.who;
/* a crash entry reads "<what happened>. Kernel crash in <where>[, function <fn>]. [Just before: <what the Wi-Fi was doing>.]" (collector.lua);
   each part gets its own line, and anything that does not parse is shown as written */
function crashParts(text) {
  const m = /^(.*?\.)\s+(.*)$/.exec(text), head = m ? m[1] : text; let rest = m ? m[2] : '';
  const c = /(?:Kernel )?crash in (?:the )?(.+?)(?:, function ([\w.]+))?\.(?:\s|$)/i.exec(rest), jb = /Just before: (.+?)\.?$/i.exec(rest);
  if (jb) rest = rest.replace(jb[0], ''); if (c) rest = rest.replace(c[0], '');
  return { head, where: c && c[1], fn: c && c[2], before: jb && jb[1], rest: rest.trim() };
}
const evList = () => D.events.slice().reverse().slice(0, 200);
const evShown = (all = evList()) => { const f = FILTERS.find(x => x[0] === LG.f)[2], s = LG.q.trim().toLowerCase();
  return all.filter(e => f(e) && (!s || (whoName(e) + ' ' + names(e.text) + ' ' + ((KIND[e.kind] || [])[1] || '')).toLowerCase().includes(s))); };
function setPane(p) { LG.pane = p; $('lg2').dataset.pane = p; document.querySelectorAll('#v-logs .ptabs button').forEach(b => { const on = b.dataset.pane === p; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); }); }
let lastEvDrawKey = '';
function drawEvents() {
  const lf = window.LK && window.LK.logsFilter;   // set by Home's crash links: open on that filter, once
  if (lf) { window.LK.logsFilter = null; if (FILTERS.some(f => f[0] === lf)) { LG.f = lf; LG.q = $('eQ').value = ''; setPane('ev'); } }
  const evs = D.events, evLen = evs.length;
  const evHead = evLen ? `${evs[0].ts}:${evs[0].who}:${evs[0].kind}` : '';
  const evTail = evLen ? `${evs[evLen - 1].ts}:${evs[evLen - 1].who}:${evs[evLen - 1].kind}` : '';
  let nameSig = '';
  for (let i = 0; i < D.devices.length; i++) nameSig += D.devices[i]._c.label + ',';
  for (let i = 0; i < D.offline.length; i++) nameSig += D.offline[i]._c.label + ',';
  const evDrawKey = `${lastEvRev ?? ''}|${evLen}|${evHead}|${evTail}|${LG.f}|${LG.q}|${Math.floor(Date.now() / 60000)}|${D.router.model || ''}|${+!!D.ap}|${+root.classList.contains('redact')}|${nameSig}`;
  if (evDrawKey === lastEvDrawKey) return;
  lastEvDrawKey = evDrawKey;
  const all = evList(), ev = evShown(all), c24 = crashList().length;   // the Crashes chip counts the last 24 h, the same number Home shows
  const counts = Object.create(null);
  let anyCrash = false;
  for (let i = 0; i < all.length; i++) {
    const e = all[i];
    counts.all = (counts.all || 0) + 1;
    if (e.kind === 'crash') anyCrash = true;
    if (e.kind === 'warn') counts.warn = (counts.warn || 0) + 1;
    if (e.who === 'router' && e.kind !== 'crash') counts.router = (counts.router || 0) + 1;
    if (e.kind === 'join' || e.kind === 'leave' || e.kind === 'ip' || e.kind === 'roam') counts.conn = (counts.conn || 0) + 1;
  }
  put('eChips', FILTERS.map(([k, l]) => { if (typeof l === 'function') l = l(); const n = k === 'crash' ? c24 : (counts[k] || 0), has = n || (k === 'crash' && anyCrash);
    return `<button class="chip${LG.f === k ? ' on' : ''}${has ? '' : ' z'}" data-f="${k}" aria-pressed="${LG.f === k}"${k === 'crash' ? ' data-tip="The number is crashes in the last 24 h. The list shows every crash still in the log."' : ''}>${k === 'crash' && n ? SI('drop') : ''}${l}<span class="n">${n}</span></button>`; }).join(''));
  put('eNote', ev.length === all.length ? 'newest first' : `${ev.length} of ${all.length}`);
  put('tabN', c24 ? `<span class="n">${SI('drop')}${c24}</span>` : '');
  const dts = new Array(ev.length), keys = new Array(ev.length), dayCounts = new Map();
  for (let i = 0; i < ev.length; i++) {
    const dt = new Date(ev[i].ts * 1000), k = dkey(dt);
    dts[i] = dt; keys[i] = k;
    dayCounts.set(k, (dayCounts.get(k) || 0) + 1);
  }
  const parts = [];
  let day = '';
  for (let i = 0; i < ev.length; i++) {
    const e = ev[i], dt = dts[i], k = keys[i], K = KIND[e.kind] || [], d = D.byMac[e.who];
    if (k !== day) { day = k; parts.push(`<div class="evd" role="heading" aria-level="3"><b>${esc(dayName(k))}</b><span>${plural(dayCounts.get(k), 'event')}</span></div>`); }
    const g = K[0] ? SI(K[0]) : `<span class="kd ${esc(e.kind)}"><i></i></span>`, sr = `<span class="sr">${esc(K[1] || KSR[e.kind] || 'Event')}: </span>`;
    const who = e.who === 'router' ? `${svgI('gw', 14)}<span>${esc(D.router.model || Box())}</span>` : d ? `${devIcon(d, 14)}<button class="sen" data-dev="${esc(e.who)}">${esc(d._c.label)}</button>` : `<span class="mono sen" style="font-weight:400">${esc(e.who)}</span>`;
    const tag = K[1] ? `<span class="tagx ${K[2]}" aria-hidden="true">${K[1]}</span>` : '';
    let body;
    if (e.kind === 'crash') { const p = crashParts(names(normalizeEventText(e.text)));
      body = `<div class="msg">${sr}${tag}${esc(p.head)}${p.rest ? ' ' + esc(p.rest) : ''}</div><dl class="why"><dt>Cause</dt><dd>${p.where ? esc(p.where[0].toUpperCase() + p.where.slice(1)) : '<span class="dim">Not recorded</span>'}</dd>${p.fn ? `<dt>Function</dt><dd class="mono">${esc(p.fn)}</dd>` : ''}${p.before ? `<dt>Just before</dt><dd class="sen">${esc(p.before)}</dd>` : ''}</dl>
        <button class="btn2 ghost" data-copy="${e.ts}">Copy details</button>`;
    } else body = `<div class="msg">${sr}${tag}${unitNb(esc(names(normalizeEventText(e.text))))}</div>`;
    parts.push(`<div class="ev${e.kind === 'crash' ? ' crash' : ''}">${g}<time datetime="${dt.toISOString()}" tabindex="0" data-tip="${esc(dt.toLocaleString())}, ${ago(e.ts)}">${clk(e.ts)}</time><div class="bd"><div class="who">${who}</div>${body}</div></div>`);
  }
  const fl = (l => typeof l === 'function' ? l() : l)(FILTERS.find(x => x[0] === LG.f)[1]).toLowerCase();
  const none = !all.length ? 'Events appear as devices join, leave, or have trouble.' : LG.q.trim() ? `Nothing matches "${LG.q.trim()}"${LG.f === 'all' ? '' : ' in ' + fl}.` : `No ${fl} in the last ${plural(all.length, 'event')}.`;
  put('eList', parts.join('') || `<div class="nod"><span class="note">${esc(none)}</span></div>`);
  const key = LG.f + '|' + LG.q; if (key !== LG.key) { LG.key = key; $('eList').scrollTop = 0; }   // a new filter starts at the top; a refresh keeps your place
}
const evText = e => `${new Date(e.ts * 1000).toLocaleString()}  ${whoName(e)}  ${names(normalizeEventText(e.text))}`;
function evDownload() {
  downloadCSV(`lookout-events-${dkey(new Date())}.csv`, ['time', 'device', 'mac', 'kind', 'text'],
    evShown().map(e => [new Date(e.ts * 1000).toISOString(), whoName(e), e.who, e.kind, names(normalizeEventText(e.text))]));
}
/* ---------- Logs: daily usage (the day files on the router) ---------- */
const DAYC = {};
let dayPick = null, dayBusy = false;
let usageMac = null;
const dayReady = () => !usageMac && dayPick && DAYC[dayPick] && !DAYC[dayPick]._err;
function dayDownload() {
  if (!dayReady()) return;
  downloadCSV(`lookout-usage-${dayPick}.csv`, ['date', 'download_bytes', 'upload_bytes', 'dns_lookups'],
    [PM.dayTotals(dayPick, DAYC[dayPick], !apOff('dns'))]);
}
let _dnMin = 0, _dnT = '', _dnY = '';
const dayName = d => {
  const m = Math.floor(Date.now() / 60000);
  if (m !== _dnMin) { _dnMin = m; const t = new Date(), y = new Date(t); y.setDate(t.getDate() - 1); _dnT = dkey(t); _dnY = dkey(y); }
  return d === _dnT ? 'Today' : d === _dnY ? 'Yesterday' : shortDate(d, 'short');
};
function trimDayCache() {
  const ks = Object.keys(DAYC);
  if (ks.length <= 60) return;
  ks.sort((a, b) => (DAYC[a]._at || 0) - (DAYC[b]._at || 0));
  for (let i = 0; i < ks.length - 60; i++) if (ks[i] !== dayPick) delete DAYC[ks[i]];
}
const ARW = { dn: '<svg viewBox="0 0 24 24" aria-hidden="true" style="stroke:var(--cat-1)"><path d="M12 4v15M5.5 13l6.5 6.5 6.5-6.5"/></svg>', up: '<svg viewBox="0 0 24 24" aria-hidden="true" style="stroke:var(--cat-2)"><path d="M12 20V5M5.5 11 12 4.5l6.5 6.5"/></svg>' };
const setDay = d => { dayPick = d; record(false); $('dTbl').scrollTop = 0; drawDays(); };
async function drawDays() {
  const days = D.days.slice().reverse();
  if (!dayPick || !days.includes(dayPick)) dayPick = days[0] || null;
  const i = days.indexOf(dayPick); $('dPrev').disabled = i < 0 || i >= days.length - 1; $('dNext').disabled = i <= 0;
  $('dMore').hidden = !!usageMac;
  $('dMore').disabled = !dayReady();
  put('dPickT', esc(dayPick ? dayName(dayPick) : 'No days yet'));
  $('dFilter').hidden = !usageMac;
  put('dDevice', usageMac ? esc(macName(usageMac) || usageMac) : '');
  const show = (note, tip, sum, rows) => { const n = $('dNote'); put(n, esc(note)); if (tip) { n.dataset.tip = tip; n.tabIndex = 0; } else { delete n.dataset.tip; n.removeAttribute('tabindex'); } put('dSum', sum); $('dSum').hidden = !sum; put('dTbl', rows); };
  const empty = t => `<div class="full"><div class="nod"><span class="note">${esc(t)}</span></div></div>`;
  if (!dayPick) return show('', '', '', empty('No history yet. The first day shows up after lookout has run for a while.'));
  let j = DAYC[dayPick];
  if (!j || ((j._err || dayPick === days[0]) && Date.now() - j._at > 6e4)) {
    if (!j) show('', '', '', empty('Loading daily usage…'));
    if (dayBusy) return;
    dayBusy = true;
    const want = dayPick, epoch = historyEpoch;
    try {
      const r = await Promise.race([fetchDay(want), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000))]);
      if (epoch === historyEpoch) { DAYC[want] = { ...r, _at: Date.now() }; trimDayCache(); }
    }
    catch (f) {
      if (epoch === historyEpoch && f.kind !== 'auth' && (!DAYC[want] || DAYC[want]._err)) {
        const missing = want === days[0] ? `Nothing saved for today yet. The ${BOX()} writes it every 30 minutes.` : 'No usage was saved for this day.';
        DAYC[want] = { _at: Date.now(), _err: f.code === 'no data for that day' ? missing : f.code === 'storage_read' ? say(f) : 'Could not load this day. Try again in a moment.' };
      }
    } finally { dayBusy = false; }
    if (epoch !== historyEpoch || S.view !== 'logs') return;
    if (want !== dayPick) return drawDays();
    j = DAYC[want]; if (!j) return;
  }
  if (j._err) return show('', '', '', empty(j._err));
  $('dMore').disabled = !dayReady();
  const devs = Object.entries(j.dev || {}).filter(([, x]) => x && (x.b > 0 || x.q > 0)).sort((a, b) => (b[1].b || 0) - (a[1].b || 0));
  const shownAll = usageMac ? devs.filter(([mac]) => mac === usageMac) : devs;
  const shown = shownAll.slice(0, window._usageCap || 50);
  const top = (o, n) => Object.entries(o && !Array.isArray(o) ? o : {}).filter(([k]) => k !== '(other)').sort((a, b) => b[1] - a[1]).slice(0, n);
  const sum = `<div class="xstat"><div class="k">${ARW.dn}Downloaded</div><div class="xbig">${bytes(j.rx || 0)}</div></div>
    <div class="xstat"><div class="k">${ARW.up}Uploaded</div><div class="xbig">${bytes(j.tx || 0)}</div></div>
    ${apOff('dns') ? '' : `<div class="xstat"><div class="k">DNS lookups</div><div class="xbig">${(j.dns || 0).toLocaleString()}</div></div>`}`;
  const max = Math.max(1, devs[0]?.[1]?.b || 0);
  let all = 0;
  for (let i = 0; i < devs.length; i++) all += devs[i][1].b || 0;
  if (!all) all = 1;
  let hasSites = false;
  let rows = `<div class="hd" role="row"><span role="columnheader">Device</span><span class="dv" role="columnheader">Data</span><span role="columnheader" tabindex="0" data-tip="The apps each device looked up most, by DNS lookups.">Apps</span><span role="columnheader" tabindex="0" data-tip="${D.sites ? 'The sites each device looked up most.' : 'Per-device site lists are off, so sites are not kept per device.'}">Top sites</span></div>`
    + (shown.map(([mac, x]) => { const d = D.byMac[mac], b = x.b || 0, pc = Math.round(b / all * 100);
      const label = esc(macName(mac) || mac), icon = d ? devIcon(d, 16) : svgI('unknown', 16);
      const who = `<span class="dvt" aria-hidden="true">${icon}</span>` + (usageMac ? `<span class="nm sen">${label}</span>`
        : `<button class="nm sen" data-dev="${esc(mac)}" style="cursor:pointer;">${label}</button>`);
      const apps = top(x.app, 4).map(([n, c]) => `<span tabindex="0" data-tip="<b>${esc(esc(n))}</b>: ${c.toLocaleString()} lookups">${appTile(n, 12, 'mini')}<span class="an">${esc(n)}</span></span>`).join('');
      const st = top(x.dom, 4), sites = st.map(([k]) => esc(k)).join(', ');
      if (st.length) hasSites = true;
      return `<div role="row">${who}<span class="bar" role="img" aria-label="${pc}% of the day's device data" data-tip="${pc}% of the data devices used that day"><b style="width:${(b / max * 100).toFixed(1)}%"></b></span><span class="v">${bytes(b)}</span>
        <div class="dapps">${apps || '<span class="dim dash">—</span>'}</div>${sites ? `<span class="dsites sen" tabindex="0" data-tip="${st.map(([k, c]) => `${esc(esc(k))}: ${c.toLocaleString()} lookups`).join('<br>')}">${sites}</span>` : '<span class="dsites dim dash">—</span>'}</div>`; }).join('')
      || empty(usageMac ? 'No traffic recorded for this device on this day.' : 'No device traffic recorded for this day.'));
  if (shownAll.length > shown.length) rows += `<div class="full" style="text-align:center;padding:10px;"><button type="button" class="btn" id="usageLoadMore">Load more (${shownAll.length - shown.length} remaining)</button></div>`;
  const noSites = shown.length && !hasSites;   // site lists off (or none that day): no column of dashes
  $('dTbl').classList.toggle('nosites', !!noSites); $('dTbl').classList.toggle('noapps', apOff('dns'));   // an access point sees no lookups: device and data only
  if (noSites && !sitesOn() && !apOff('dns')) rows += '<div class="full"><div class="nod"><span class="note">Top sites show here when per-device site lists are on in <button class="linkbtn blue" data-go="settings" data-section="history">Settings</button>.</span></div></div>';
  show(usageMac ? '' : plural(devs.length, 'device'), usageMac ? '' : dayPick === days[0] ? `Today updates every 30 minutes. ${plural(days.length, 'day')} available.` : `${plural(days.length, 'day')} available.`, usageMac ? '' : sum, rows);
}
const sshTxt = g => !g ? 'Not checked yet' : g.ok === false
  ? (g.iface && g.iface !== 'LAN' ? `Switched off (${g.iface}). lookout is switching it back on.` : 'Not answering on port 22. lookout restarts it after 2 minutes.')
  : `On for the LAN, port ${g.port || 22}${g.listening ? ', answering' : ''}. Checked ${ago(g.checked)}.`;
const thBtns = [...document.querySelectorAll('#thSeg button')];
let lastTheme = '';
function drawTheme() {
  const th = root.dataset.theme;
  if (th === lastTheme) return;
  lastTheme = th;
  const dark = th === 'dark';
  for (let i = 0; i < thBtns.length; i++) thBtns[i].setAttribute('aria-pressed', (thBtns[i].dataset.th === 'dark') === dark);
}
const sitesPend = { on: null, at: 0 };   // the switch shows the new state until the router reports it
const sitesOn = () => { if (sitesPend.on != null && (D.sites === sitesPend.on || Date.now() - sitesPend.at > 20000)) sitesPend.on = null; return sitesPend.on ?? D.sites; };
const dnsPend = { val: null, at: 0, busy: false };
const dnsProvider = () => { const cur = D && D.dns && D.dns.upstream && D.dns.upstream.provider; if (dnsPend.val && !dnsPend.busy && (cur === dnsPend.val || Date.now() - dnsPend.at > 20000)) dnsPend.val = null; return dnsPend.val || cur || null; };
const dnsName = p => p === 'google' ? 'Google' : p === 'cloudflare' ? 'Cloudflare' : p === 'isp' ? `${ispShort()} (automatic)` : 'Custom';
async function setDnsProvider(provider) {
  if (!['google', 'cloudflare', 'isp'].includes(provider)) return;
  const focused = document.activeElement && document.activeElement.id === 'dnsProv';
  dnsPend.val = provider; dnsPend.at = Date.now(); dnsPend.busy = true;
  $('sDns').__h = '';
  drawSettings(true); drawHero();
  try {
    await call('x', 'dns_provider', { provider });
    toast(`DNS provider set to ${dnsName(provider)}`);
  } catch (f) { dnsPend.val = null; failed(f, "Couldn't change the DNS provider."); }
  dnsPend.busy = false;
  $('sDns').__h = '';
  drawSettings(true); drawHero();
  if (focused && $('dnsProv')) $('dnsProv').focus({ preventScroll: true });
}
// Both switches follow the collector's state. Keep the choice visible while a
// queued write and the next state snapshot make their way back to the page.
const perfChange = { on: null, saving: false, until: 0 };
function syncPerformance() {
  const p = perfChange;
  if (!D) return false;
  if (!p.saving && (D.performance === p.on || Date.now() > p.until)) p.on = null;
  const on = p.on ?? D.performance;
  for (const input of [$('pfOn'), $('sPerfOn')]) {
    if (!input) continue;
    input.checked = !!on;
    input.disabled = !!p.saving;
  }
  const active = !!(on && D.performance);
  const pfHelp = $('pfHelp'), pfStarting = $('pfStarting'), pfBody = $('pfBody');
  if (pfHelp) pfHelp.hidden = !!on;
  if (pfStarting) pfStarting.hidden = !on || active;
  if (pfBody) pfBody.hidden = !active;
  if (!active) window.LK_PERF?.clear();
  return active;
}
async function setPerformance(on) {
  perfChange.on = on;
  perfChange.saving = true;
  render();
  try {
    await call('x', 'features', { performance: on });
    perfChange.until = Date.now() + Math.max(30000, 2000 * (D.interval_s || 0));
    toast(on ? 'Performance monitoring turned on' : 'Performance monitoring turned off');
  } catch (f) {
    perfChange.on = null;
    failed(f, "Couldn't change performance monitoring.");
  }
  perfChange.saving = false;
  render();
}
async function setSites(on) {
  sitesPend.on = on; sitesPend.at = Date.now(); drawSettings();
  try { await call('x', 'features', { per_device_domains: on }); toast(on ? 'Per-device site lists turned on' : 'Per-device site lists turned off. App totals are still kept.'); }
  catch (f) { sitesPend.on = null; const t = say(f, { op: "This router can't change that from the dashboard yet. Set features.per_device_domains in /etc/config/lookout." }); if (t) toast(f.code === 'op' ? t : `Couldn't change it. ${t}`, 'bad'); }
  drawSettings();
}
/* The other lookouts on this network (D.lookouts; model.js checked every field, and lists the
   main router first and the ones not answering last). Each links to its own dashboard, which
   has its own sign-in: nothing of theirs is shown here. Every entry shows its address: two
   boxes may share a name, and a device may repeat another's identity (same_id; twins names the
   other address). Nothing proves who answered, so a box goes in the header menu only once the
   owner added it here (Add to menu: its id at that address, kept on the router as confirmed,
   op=peer_confirm). Yours come first (in the menu, then gone), the others below their own line. An
   entry whose id is confirmed at another address offers "Use this address" (its aria-label and
   the row's yellow line name the old address; the router moves a confirmation only then). When
   more answered than the list holds, the latest of those turned away (D.lookouts_unlisted) are
   listed under it, so a real one can be added to it. Links only on a page opened by a home
   network address (S10): from anywhere else they would not open, and would hand the network's
   layout to the page that asked; the line above the rows then names this box's address.
   Boxes the owner confirmed that are no longer found (D.lookouts_missing) follow, muted, with
   Remove, so one that is gone for good can be taken off.
   While Settings is open the rows keep the order and the group they were first drawn in (a
   newcomer goes below, one that left stays, one added to the menu stays under "Not in the
   menu"): a row must not move under a click or a tap, and a touch screen has no hover to tell
   when one is coming. They take their order again when Settings is left (render) or on Show
   all. Each button carries the id, address and link of its row as drawn, and the router
   refuses a box it no longer lists with that port and path ("gone"). */
const peerRole = p => p.main ? 'Main router' : p.mode === 'ap' ? 'Access point' : p.mode === 'router' ? 'Router' : '';
const ownName = () => D.router.hostname || D.router.model || Box();   // the one name of this box: the header, the menu, Settings › Router
const peerLinks = () => window.LOOKOUT_MODEL.peerHome(location.hostname);
const peerSub = (role, model, name) => [role, model !== name && model].filter(Boolean).join(' · ');
const peerIc = mode => svgI(mode === 'ap' ? 'ap' : 'gw', 16);   // the access point icon of Settings › Access points
// role · model · address, the address kept whole on one line (a phone breaks the line before it, not inside it)
const subHtml = (txt, addr) => esc(txt) + (addr ? `${txt ? ' · ' : ''}<span class="nw">${esc(addr)}</span>` : '');
// the state lines, each with its glyph as Access points has them (k: the glyph; none on the plain "Also answering at")
const peerNotes = p => {
  const tw = p.same_id && p.twins.length && (p.twins.length > 1 ? `${p.twins[0]} and ${p.twins.length - 1} more` : p.twins[0]);
  return [p.missing ? { t: `Gone from your network${p.last_seen ? ` · Last seen ${ago(p.last_seen)}` : ''}`, k: 'off' }
    : p.quiet && { t: `Not answering${p.last_seen ? ` · Last answered ${ago(p.last_seen)}` : ''}`, k: 'drop' },
    tw && (peerConf(p) ? { t: `Also answering at ${tw}`, k: '' }
      : { t: `${tw} ${p.twins.length > 1 ? 'answer' : 'answers'} as this same box. Check which address is yours before you sign in.`, k: 'slow' })].filter(Boolean);
};
const peerNote = n => `<small class="pst${n.k ? ` itx ${n.k}` : ''}">${n.k ? gl(n.k) : ''}<span>${esc(n.t)}</span></small>`;
// Add and Remove show at once; the router's list catches up within a refresh or two
const peerPend = new Map();
const PM = window.LOOKOUT_MODEL, peerKey = p => p.id + '@' + p.addr;
const peerConf = p => { const x = peerPend.get(peerKey(p)); if (x && (x.on === p.confirmed || Date.now() - x.at > 20000)) { peerPend.delete(peerKey(p)); return p.confirmed; } return x ? x.on : p.confirmed; };
const peerAll = () => (D.lookouts || []).concat(D.lookouts_unlisted || []);
// the router takes a confirmation with the link the row showed (its port and path), never what it lists by then
async function confirmPeer(id, addr, on, url, replace) {
  const p = peerAll().concat(D.lookouts_missing || [], peerDrawn.list, peerDrawn.un, peerDrawn.away, peerDrawn.miss).find(x => x.id === id && x.addr === addr); if (!p) return;
  const away = !(D.lookouts || []).some(x => x.id === id && x.addr === addr);
  peerPend.set(peerKey(p), { on, at: Date.now() }); drawPeers(); drawBrand();
  try {
    await call('x', 'peer_confirm', Object.assign({ id, addr, on }, on && { url }, replace && { replace }));
    toast(PM.peerToast(p, { on, replace, away }));
  } catch (f) {
    peerPend.delete(peerKey(p));
    failed(f, on ? "Couldn't add it to the menu." : "Couldn't remove it.", { gone: `${p.name} at ${addr} is no longer on the list.`, moved: 'Its identity is confirmed at another address now. Check the list again.' });
  }
  drawPeers(); drawBrand();
  const b = document.querySelector(`#sPeers [data-pconf="${on ? 0 : 1}"][data-pid="${id}"][data-paddr="${addr}"]`); if (b) b.focus();   // the focus stays on the row: its other button now
}
let peersAll = false;   // Settings: every lookout, not the first PEER_ROWS
const PEER_ROWS = 6;
// the rows as drawn since Settings was opened (in the menu, not in it, turned away, missing) and the group each was
// first drawn in: new rows keep that order (render clears it when Settings is left)
const peerDrawn = { list: [], un: [], away: [], miss: [], grp: new Map() };
const peerReset = () => { peerDrawn.list = []; peerDrawn.un = []; peerDrawn.away = []; peerDrawn.miss = []; peerDrawn.grp.clear(); };
const peerKeep = PM.peerKeep;
const peerRow = (p, links) => {
  const who = `${esc(p.name)} at ${esc(p.addr)}`, a = PM.peerAction(p, peerConf(p));
  const act = `<button class="btn2 ghost" data-pconf="${a.on ? 1 : 0}" data-pid="${esc(p.id)}" data-paddr="${esc(p.addr)}" data-purl="${esc(p.url)}"${a.replace ? ` data-preplace="${esc(a.replace)}"` : ''} aria-label="${esc(a.aria)}">${esc(a.label)}</button>`;
  return `<li${p.quiet ? ' class="quiet"' : ''}><span class="who"><span class="sq">${peerIc(p.mode)}</span><span><span class="dm">${esc(p.name)}</span><small>${subHtml(peerSub(peerRole(p), p.model, p.name), p.addr)}</small>`
    + peerNotes(p).map(peerNote).join('') + '</span></span><span class="pact">' + act
    + (!links ? '' : p.missing ? '<span class="btn2 ghost pgap" aria-hidden="true">Open ↗</span>' : `<a class="btn2 ghost" href="${esc(p.url)}" target="_blank" rel="noopener" aria-label="Open ${who} in a new tab">Open ↗</a>`) + '</span></li>';
};
function drawPeers() {
  const l = D.lookouts || [], links = peerLinks();
  // in the list now (a box confirmed from below, or one found again, leaves the rows below)
  const listed = new Set(l.map(peerKey)), missing = (D.lookouts_missing || []).filter(p => !listed.has(peerKey(p)));
  const show = l.length > 0 || missing.length > 0;
  $('sPeers').hidden = !show;
  if (!show) return peerReset();
  put('pNote', [l.length && `${l.length} on your network`, missing.length && `${missing.length} gone`].filter(Boolean).join(' · '));
  // one line above the rows: what to do while some are not in the menu, else where the menu is
  const away = D.lookouts_unlisted || [], unsure = peerAll().some(p => !peerConf(p)), mine = l.some(peerConf);
  const at = `when you open this dashboard at ${D.router.lan_ip ? esc(D.router.lan_ip) : 'its address on your home network'}`;
  put('pIntro', unsure ? "Found on your network. lookout can't check who they are, so compare each address with the box's own before you sign in. "
      + (links ? 'Add the ones that are yours to the menu under the name at the top.' : `Add the ones that are yours to the menu; you can switch to them ${at}.`)
    : !mine ? '' : links ? 'The boxes you added are in the menu under the name at the top.' : `The boxes you added are in the menu under the name at the top ${at}.`);
  $('pIntro').hidden = !unsure && !mine;
  // in the menu first, then the others under their own line; a row keeps the group it was first drawn in
  const grp = p => { const k = peerKey(p); if (!peerDrawn.grp.has(k)) peerDrawn.grp.set(k, !peerConf(p)); return peerDrawn.grp.get(k); };
  const ord = l.filter(p => !grp(p)).concat(l.filter(grp)), shown = peersAll ? ord : ord.slice(0, PEER_ROWS);
  const rows = peerKeep(shown.filter(p => !grp(p)), peerDrawn.list), un = peerKeep(shown.filter(grp), peerDrawn.un);
  peerDrawn.list = rows; peerDrawn.un = un;
  const pListCh = put('pList', rows.map(p => peerRow(p, links)).join('')); $('pList').hidden = !rows.length;
  const pUnCh = put('pUn', un.map(p => peerRow(p, links)).join('')); $('pUn').hidden = !un.length;
  if (pListCh) clampTitles($('pList'), '.dm');
  if (pUnCh) clampTitles($('pUn'), '.dm');
  put('pMore', l.length > PEER_ROWS ? `<button class="btn2 ghost" id="pAll" aria-expanded="${peersAll}">${peersAll ? 'Show fewer' : `Show all ${l.length}`}</button>` : '');
  $('pMore').hidden = l.length <= PEER_ROWS;
  const n = D.lookouts_more, more = !n ? '' : `The list holds ${l.length}. ` + (n === 1 ? 'One more was found' : `${n} more were found`)
    + (!away.length ? '. A box you add to the menu keeps its place.' : away.length < n ? `; the latest ${away.length} are below. Add yours to the menu to give them a place.`
      : n === 1 ? '; it is below. If it is yours, add it to the menu to give it a place.' : '; they are below. Add yours to the menu to give them a place.');
  put('pFull', more); $('pFull').hidden = !more;
  const arows = !n ? [] : peerKeep(away, peerDrawn.away).filter(p => !listed.has(peerKey(p)));
  peerDrawn.away = arows;
  const pAwayCh = put('pAway', arows.map(p => peerRow(p, links)).join('')); $('pAway').hidden = !arows.length;
  if (pAwayCh) clampTitles($('pAway'), '.dm');
  // a missing box keeps its place too, but leaves at once when it is removed (or found again)
  const mnow = new Set(missing.map(peerKey)), mrows = peerKeep(missing, peerDrawn.miss).filter(p => mnow.has(peerKey(p)) && peerConf(p));
  peerDrawn.miss = mrows;
  const pMissCh = put('pMiss', mrows.map(p => peerRow(p, links)).join('')); $('pMiss').hidden = !mrows.length;
  if (pMissCh) clampTitles($('pMiss'), '.dm');
  // yours (in the menu, then gone) above the line "Not in the menu"; with none of yours, the line above the rows says it
  $('pUnH').hidden = !un.length || (!rows.length && !mrows.length);
}
const AP_BLOCKED = 'Unblock it first. An access point leaves the device list, and its Unblock button with it.';
/* Access points live on their own page (aps.js). Settings keeps one row that opens it; on an access point, its
   pairing with the main router (op=feed_pair). Every link that went to Settings › Access points opens the page:
   data-apgo="<node id>" opens that access point's page ('' the list); data-apsec="sPeers" is Settings › Other lookouts. */
function drawApSettings() {
  const l = D.aps.filter(n => n.ap_id), down = l.filter(n => n.state === 'down').length;
  put('aNote', D.ap ? '' : !l.length ? '' : down ? `${down} of ${l.length} not answering` : plural(l.length, 'access point'));
  $('sAps').querySelector('h2').textContent = D.ap ? 'Main router' : 'Access points';
  put('aRows', D.ap ? apPairRow() : sRow('Manage access points', '<button class="btn2 ghost" data-apgo="" id="apOpen">Open</button>', 'Add, rename and connect them, and see the devices on each, on the Access points page.', 'aps'));
}
/* an access point's own lookout: share its devices with the main router. The main router's Access points page gives the code. */
function apPairRow() {
  const f = D.feeding;
  if (f && f.paired) return sRow('Pair with a router', '<button class="btn2 ghost" id="feedOff">Stop sharing</button>', esc(PM.feedingLine(f)), 'feed');
  return sRow('Pair with a router', '<form class="feedf" id="feedF" novalidate><input class="field" id="feedCode" autocomplete="off" spellcheck="false" aria-label="Pairing code" placeholder="Pairing code"><button class="btn2 ghost" type="submit">Pair</button></form>',
    'Paste the code from the main router’s Access points page, so its devices, wired ports and exact join and leave times show there.', 'feed');
}
document.addEventListener('submit', async e => {
  if (e.target.id !== 'feedF') return; e.preventDefault();
  const c = $('feedCode').value.replace(/[\s-]/g, '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(c)) { toast('That is not a pairing code. Copy it again from the main router.', 'bad'); return $('feedCode').focus(); }
  try { await call('x', 'feed_pair', { code: c }); toast('Paired. Its devices show on the main router within a minute.'); poll(); }
  catch (f) { failed(f, "Couldn't pair it."); }
});
document.addEventListener('click', async e => {
  if (!e.target.closest) return;
  if (e.target.closest('#feedOff')) { try { await call('x', 'feed_unpair', {}); toast('It no longer shares its devices with the main router.'); poll(); } catch (f) { failed(f, "Couldn't stop it."); } return; }
  const g = e.target.closest('[data-apgo]'); if (g) { e.preventDefault(); return go('aps', g.dataset.apgo || null); }
  const sec = e.target.closest('[data-apsec]');
  if (sec) { if (sec.dataset.apsec !== 'sPeers') return go('aps');
    go('settings', 'network'); if ($('sPeers').hidden) return go('aps');   // (Settings draws Other lookouts as it opens)
    const c = $('sPeers'); c.scrollIntoView({ block: 'start' }); (c.querySelector('h2') || c).setAttribute('tabindex', '-1'); (c.querySelector('h2') || c).focus({ preventScroll: true }); }
});
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('g[data-apsec], g[data-apgo], li[data-apgo]')) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); } });
// a name cut to its lines gets its whole self as a tooltip; one shown whole gets none (a screen reader would read it twice)
function clampTitles(root, sel) {
  const els = root.querySelectorAll(sel), n = els.length;
  if (!n) return;
  const cut = new Array(n);
  for (let i = 0; i < n; i++) {
    const el = els[i];
    cut[i] = el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;
  }
  for (let i = 0; i < n; i++) {
    const el = els[i];
    if (cut[i]) { const t = el.textContent; if (el.title !== t) el.title = t; }
    else if (el.hasAttribute('title')) el.removeAttribute('title');
  }
}
document.addEventListener('click', e => {
  if (!e.target.closest) return;
  if (e.target.closest('#pAll')) { peersAll = !peersAll; peerDrawn.list = []; peerDrawn.un = []; peerDrawn.grp.clear(); drawPeers(); const b = $('pAll'); if (b) b.focus(); return; }
  const c = e.target.closest('#sPeers [data-pconf]'); if (c) confirmPeer(c.dataset.pid, c.dataset.paddr, c.dataset.pconf === '1', c.dataset.purl, c.dataset.preplace);
});
/* Header: the name of this box, always the same one. With other lookouts the owner confirmed
   (and a page they can be opened from) it is also the way to switch to one (the menu itself is
   insights.js's). The button is kept across refreshes so an open menu and the focus stay put.
   On a phone the wordmark gives up its room to it (design.css .top.hasw). */
const CHEV = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const peersMine = () => (D.lookouts || []).filter(peerConf);
function drawBrand() {
  const b = $('brandTitle'), sw = peersMine().length > 0 && peerLinks(), t = ownName(), bk = (sw ? '1:' : '0:') + t;
  if (b.__bk === bk) return;
  b.__bk = bk;
  b.classList.toggle('nodesw', sw); b.parentElement.classList.toggle('hasw', sw);
  const logo = b.parentElement.querySelector('.logo:not(.mark)');
  if (logo && t) logo.title = `Router: ${t}`;
  if (!sw) { b.textContent = ''; b.hidden = true; return; }
  b.hidden = false;
  let btn = b.firstElementChild;
  if (!btn) { b.innerHTML = `<button class="bsw" data-menu="nodes" aria-haspopup="menu" aria-expanded="false" title="Switch dashboard"><span></span>${CHEV}</button>`; btn = b.firstElementChild; }
  if (btn.firstElementChild.textContent !== t) btn.firstElementChild.textContent = t;
  btn.setAttribute('aria-label', `${t}. Switch dashboard`);
}
// each state line as Settings draws it: its glyph (g, markup made here) and its text
const nodeMenu = () => [{ t: ownName(), sub: peerSub(Box(), D.router.model, ownName()), addr: D.router.lan_ip, ic: peerIc(D.ap ? 'ap' : 'router'), on: true, href: location.pathname + location.search },
  ...peersMine().map(p => ({ t: p.name, sub: peerSub(peerRole(p), p.model, p.name), addr: p.addr, notes: peerNotes(p).map(n => ({ ...n, g: n.k ? gl(n.k) : '' })), quiet: p.quiet,
    ic: peerIc(p.mode), on: false, href: p.url }))];
// Ask setup for the same per-drive estimates it will check again before applying.
const historyDlg = $('historyDlg');
let retentionRequest = 0;
$('sStorage').addEventListener('click', async e => {
  if (!e.target.closest('#sPeriod') || !historyDlg.showModal || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  const request = ++retentionRequest, info = $('historyInfo'), choices = $('historyChoices');
  const d = D.router.storage.find(x => x.role === 'data');
  info.textContent = 'Checking available space…';
  choices.replaceChildren(); $('historyNext').disabled = true;
  historyDlg.returnValue = ''; historyDlg.showModal();
  try {
    const { proposal } = await call('setup', 'detect');
    if (!proposal || d?.fallback) throw new Error();
    const estimate = await call('setup', 'estimate', proposal);
    if (!historyDlg.open || request !== retentionRequest) return;
    const options = estimate.candidates.find(c => c.path === proposal.storage.data_dir)?.presets;
    if (!options) throw new Error();
    info.textContent = 'Review your choice in setup before applying it.';
    choices.innerHTML = Object.entries({ short: 7, standard: 31, long: 90, year: 365 }).map(([key, days]) => {
      const p = options[key], current = days === d?.history_days;
      if (!p) return '';
      const note = current ? 'Current setting' : p.ok ? `About ${Math.ceil(p.space_mb)} MB` : p.why;
      return `<label><input type="radio" name="lengthChoice" value="${key}"${current ? ' checked' : ''}${p.ok ? '' : ' disabled'}><span>${days === 365 ? '12 months' : days + ' days'}</span><small>${esc(note)}</small></label>`;
    }).join('');
    choices.onchange = () => { $('historyNext').disabled = choices.querySelector(':checked').defaultChecked; };
  } catch {
    if (!historyDlg.open || request !== retentionRequest) return;
    info.textContent = 'Open Storage in setup to check the drive and choose a history length.';
    $('historyNext').disabled = false;
  }
});
historyDlg.addEventListener('close', () => {
  if (historyDlg.returnValue !== 'next') return;
  const key = $('historyChoices').querySelector(':checked')?.value;
  location.href = 'setup.html#step=storage' + (key ? '&retention=' + key : '');
});
function drawStorage(r) {
  const d = r.storage.find(x => x.role === 'data') || {};
  const mode = d.mode || d.tier, days = d.history_days;
  if (window.V2 && Number(days) > 0 && !window.V2._retOverride) window.V2.retentionDays = Number(days);
  const name = { usb: 'USB drive', flash: 'Router storage', ram: 'Memory' }[mode] || 'Local storage';
  // ALWAYS use exact binary df -k KiB values (1024-byte blocks) matching SSH `df -h /srv/lookout`!
  const lk = window.V2 && window.V2.storage && window.V2.storage.partitions && window.V2.storage.partitions.lookout;
  const useDf = mode === 'usb' && lk && lk.total_kb > 0;
  const usedKb = useDf ? Number(lk.used_kb) : Math.round(((d.total_bytes || 0) - (d.free_bytes || 0)) / 1024);
  const availKb = useDf ? Number(lk.avail_kb) : Math.round((d.free_bytes || 0) / 1024);
  const totKb = useDf ? Number(lk.total_kb) : Math.round((d.total_bytes || 0) / 1024);
  const capacity = totKb > 0 && availKb >= 0 && availKb <= totKb && !d.fallback;
  const effDays = (window.V2 && Number(window.V2.retentionDays)) || days || 31;
  const period = effDays === 365 ? '12 months' : plural(effDays, 'day');
  const info = d.fallback ? 'Disconnected. New activity is in memory.'
    : mode === 'ram' ? 'Recent activity may be lost on restart.' : d.path;
  put('sStorage', `<div class="sDrive">
    <div class="sDriveLine"><span class="itx"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 14.5 5.4 5Q5.9 4 7 4h10q1.1 0 1.6 1L22 14.5M4 13h16a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2ZM6 16.5h.01M9.5 16.5h.01"/></svg><span>${name}${info ? '<small class="' + (d.fallback || mode === 'ram' ? '' : 'sen') + '">' + esc(info) + '</small>' : ''}</span></span><span class="v2-pill teal">${esc(period)}</span></div>
    ${capacity ? `<div class="sSpace"><span>${fmtBinKb(usedKb)} used</span><span>${fmtBinKb(availKb)} free · ${fmtBinKb(totKb)} total</span></div><div class="sMeter"><i style="width:${Math.min(100, totKb > 0 ? 100 * usedKb / totKb : 0)}%"></i></div>` : ''}
  </div><div class="kv">${sRow('History retention', `<span>${esc(period)}</span>`)}
    ${d.fallback ? '' : sRow('History available', D.days.length ? plural(D.days.length, 'day') : 'No history yet')}</div>
  <div class="v2-stor-edit" id="v2StorEdit">
    <div class="v2-stor-radios">
      <label class="${mode !== 'ram' ? 'on' : ''}"><input type="radio" name="v2StorMode" value="usb"${mode !== 'ram' ? ' checked' : ''}><span><b>USB stick</b><br><small class="dim">/srv/lookout/lookout</small></span></label>
      <label class="${mode === 'ram' ? 'on' : ''}"><input type="radio" name="v2StorMode" value="ram"${mode === 'ram' ? ' checked' : ''}><span><b>Memory only</b><br><small class="dim">/tmp/lookout (volatile)</small></span></label>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
      <select id="v2StorDays" class="field" style="flex:1;min-width:160px;height:34px;" aria-label="History retention">
        <option value="7"${effDays === 7 ? ' selected' : ''}>7 days (~25 MB est.)</option>
        <option value="31"${effDays === 31 ? ' selected' : ''}>31 days (~110 MB est.)</option>
        <option value="90"${effDays === 90 ? ' selected' : ''}>90 days (~320 MB est.)</option>
        <option value="365"${effDays === 365 ? ' selected' : ''}>12 months (~1.3 GB est.)</option>
      </select>
      <button type="button" class="btn pri" id="v2StorSaveBtn">Save &amp; Apply</button>
    </div>
  </div>`);
}
function drawSettings(force) {
  drawAdSettings(); drawTheme(); if (window.LK_REMOTE) window.LK_REMOTE.summary(); if (window.LK_UPD) window.LK_UPD.settings();
  const r = D.router, g = ssh(), down = g && g.ok === false, s = D.sync, bad = s && s.on && s.err, log = D.has('dns'), son = sitesOn();
  const sh = !g ? ['off', 'Not checked yet', ''] : down ? ['drop', g.iface && g.iface !== 'LAN' ? 'Switched off' : 'Not answering', '']
    : ['ok', `On for the LAN, port ${g.port || 22}${g.listening ? ', answering' : ''}`, `Checked ${ago(g.checked)}.`];
  const up = !D.ap && !D.bridge ? D.dns.upstream : null, dp = dnsProvider();
  const dnsRow = !up ? '' : up.editable
    ? sRow('DNS provider', `<select class="ssel" id="dnsProv" aria-label="DNS provider"${dnsPend.busy ? ' disabled' : ''}>`
      + (dp === 'custom' ? '<option value="custom" selected disabled>Custom</option>' : '')
      + `<option value="google"${dp === 'google' ? ' selected' : ''}>Google (8.8.8.8)</option>`
      + `<option value="cloudflare"${dp === 'cloudflare' ? ' selected' : ''}>Cloudflare (1.1.1.1)</option>`
      + `<option value="isp"${dp === 'isp' ? ' selected' : ''}>${esc(ispShort())} (automatic)</option></select>`,
      'Server that looks up site names for your network.', 'dnsprov')
    : sRow('DNS provider', `<span>${esc(dnsName(dp))}</span>`, 'Set outside lookout. Change it in AdGuard Home or on the router.', 'dnsprov');
  if (force || document.activeElement !== $('dnsProv')) put('sDns', dnsRow);
  if (!window.V2) { $('sShell').hidden = !g; put('sSsh', g ? sRow('SSH', sSt(sh[0], esc(sh[1])), esc(sh[2]), 'ssh') : ''); }
  put('sKv', (r.hostname ? sRow('Name', `<span>${esc(r.hostname)}</span>`) : '') + sRow('Model', `<span>${esc(r.model || '—')}</span>`) + sRow('Chip', `<span>${esc(r.soc || '—')}</span>`) + sRow('Firmware', `<span>${esc(r.firmware || '—')}</span>`)
    + sRow('Uptime', `<span>${durH(r.uptime_s || 0)}</span>`)
    + (D.bridge ? sRow('Works as', '<span>Bridge mode</span>', `The internet line passes through this modem to the router behind it${D.uplink && D.uplink.gateway_ip4 ? ' at ' + esc(D.uplink.gateway_ip4) : ''}, which connects and hands out addresses. Connections, apps, the map, the ad blocker and device blocking live there. Install lookout on it to get them.`, 'mode')
      : D.ap ? sRow('Works as', '<span>Access point</span>', `The main router${D.uplink && D.uplink.gateway_ip4 ? ' at ' + esc(D.uplink.gateway_ip4) : ''} connects to the internet, so connections, apps, the map, the ad blocker and device blocking live there. Install lookout on it to get them.`, 'mode') : ''));
  put('sWarn', down ? `<div class="inset xr" role="status">${SI('drop')}<div><b><span class="sr">Problem: </span>SSH is down</b><small class="q">${esc(sshTxt(g))}</small></div></div>` : '');
  $('sWarn').hidden = !down;
  const hr = healthRows(r);
  put('sBars', [hr.cpu, hr.mem, ...hr.store, ...(apOff('flows') ? [] : [hr.conn])].map(({ sk: k, v, p, tip }, i) => { const val = esc(v) + (i || v === '—' ? '' : ' busy' + (num(r.load1) ? ', load ' + r.load1.toFixed(2) : ''));
    return `<div${tip ? ` tabindex="0" data-k="r${i}" data-tip="${tip}"` : ''}><span class="k">${k}</span><span class="v">${val}</span><span class="bar" role="img" aria-label="${k} ${p == null ? 'unknown' : Math.round(p) + '%'}"><b style="width:${p == null ? 0 : Math.max(1, p)}%" class="${p >= 90 ? 'r' : p >= 75 ? 'y' : ''}"></b></span></div>`; }).join(''));
  const sitesTip = 'Show site lookups and destination addresses in device activity. Anyone with dashboard access can read them.';
  drawStorage(r);
  $('sData').hidden = false;
  const capPill = (ok, yes, no) => sSt(ok ? 'ok' : 'off', ok ? yes : no);
  const hasGeo = D.has && D.has('geo'), hasFlows = D.has && D.has('flows'), hasCap = D.has && D.has('capture');
  const hasMdns = (D.devices || []).some(x => x && x.mdns && (x.mdns.name || (x.mdns.services && x.mdns.services.length)));
  const dgNow = D.diagnostics || {};
  put('sData', (apOff('dns') ? '' : sRow('DNS logging', sSt(log ? 'ok' : 'off', log ? 'On' : 'Off'), log ? 'Record app and site lookups for usage statistics.' : esc(D.why('dns')), 'dns')
    + `<div><span class="k" tabindex="0" data-k="sites" data-tip="${sitesTip}">Per-device site lists</span><span class="v"><span class="${log ? 'swst' : ''}${son && log ? '' : ' dimv'}">${!log ? 'Needs DNS logging' : son ? 'On' : 'Off'}</span><label class="sw"><input type="checkbox" id="sitesOn" role="switch" aria-label="Per-device site lists"${son ? ' checked' : ''}${log ? '' : ' disabled'}><i aria-hidden="true"></i></label></span></div>`)
    + sRow('Geo Map', capPill(hasGeo, 'Active', 'Unavailable'), 'IP-to-country mapping for Activity → Map.', 'geo')
    + sRow('Insights', capPill(hasFlows || (D.days && D.days.length > 0), 'Active', 'Limited'), 'ISP uptime, evening ping & activity matrix.', 'ins')
    + sRow('Blackbox / Diagnostics', capPill(!!dgNow.status, 'Active', 'Standby'), 'Continuous latency & Wi-Fi link incident tracker.', 'bbx')
    + sRow('mDNS Discovery', capPill(hasMdns, 'Active', 'Listening'), 'Local hostname & service discovery on LAN.', 'mdns')
    + sRow('Packet Capture', capPill(hasCap, 'tcpdump ready', 'Live Flow/DNS'), hasCap ? 'Raw .pcap + 30s Live Flow & DNS capture available.' : '30s Live Flow & DNS capture active without tcpdump-mini.', 'cap'));
  const syncHint = bad ? 'Uploads failed. Open Destinations to see why.' : 'Save a copy of your history outside this ' + BOX() + '.';
  put('sCloud', `<span>Destinations<small>${syncHint}</small></span><span>${s.on ? esc(syncTxt(s)) : 'None'}${CHEV}</span>`);
  put('sFoot', sRow('Dashboard footprint', `<span>${ndTxt(r)}</span>`, `Memory and storage lookout uses on the ${BOX()}.` + (num(r.self.written_today_bytes) ? ` Written to storage today: ${mb(r.self.written_today_bytes)}.` : ''), 'nd')
    + sRow('Data last updated', `<span>${clk(D.ts)}</span>`, 'Refreshes automatically, slowing down on remote links.', 'ts'));
  $('sMask').checked = root.classList.contains('redact');
  drawApSettings(); drawPeers();
  const l = D.devices.concat(D.offline).filter(d => d.blocked);
  put('bNote', l.length ? plural(l.length, 'device') : '');
  put('bList', l.map(d => { const nm = d.name || d.host || d._c.label; return `<li><span class="who"><span class="sq">${devIcon(d, 16)}</span><span><span class="dm">${esc(nm)}</span><small class="sen">${esc(d.mac)}</small></span></span><button class="btn2 ghost" data-dev="${esc(d.mac)}" aria-label="Open ${esc(nm)} in Devices">Open</button></li>`; }).join(''));
  $('bList').hidden = !l.length; $('bNone').hidden = !!l.length;
  $('sBlk').hidden = apOff('block'); $('sRouterH').textContent = Box();
  const blocking = $('sBlk').hidden && $('sAd').hidden && $('sAllow').hidden && $('sDeny').hidden;
  $('sIdx').querySelector('[href="#blocking"]').hidden = blocking;
  drawSection();
}

/* ---------- redact (hide IPs, MACs, names, domains for screenshots; kit.js does the hiding) ---------- */
const redaction = window.LOOKOUT_KIT.redaction();
// the names to hide besides addresses: device names and hostnames, and the Wi-Fi names (SSIDs)
function redactNames() {
  const n = new Set();
  D.devices.concat(D.offline).forEach(d => { if (d.name || d.host || /^Device /.test(d._c.label)) n.add(d._c.label); if (d.name) n.add(d.name); if (d.host) n.add(d.host); if (d.mdns && d.mdns.name) n.add(d.mdns.name); });
  D.radios.forEach(r => (r.bss || []).concat(r).forEach(x => x.ssid && n.add(String(x.ssid))));
  (D.lookouts || []).forEach(p => p.name !== 'OpenWrt' && n.add(p.name)); if (D.router.hostname && D.router.hostname !== 'OpenWrt') n.add(D.router.hostname);   // the other lookouts' host names, and this one's (the header shows it)
  const GENERIC = /^(i?phone|ipad|ipod|mac|imac|mac ?mini|macbook( pro| air)?|apple tv|android( phone| tv)?|tv|smart tv|laptop|desktop|pc|tablet|watch|printer|camera|speaker)$/i;
  redaction.names([...n].filter(x => x && !GENERIC.test(x.trim())));
}
const setRedact = on => { if (on && D) redactNames(); redaction.set(on); $('sMask').checked = on; };
$('sMask').addEventListener('change', e => setRedact(e.target.checked));

/* ---------- render + wiring ---------- */
// re-rendering replaces nodes, so remember which control had focus and give it back
function fkey(el) {
  if (!el || el === document.body || el.id) return null;
  const host = el.parentElement && el.parentElement.closest('[id]'); if (!host) return null;
  const a = [...el.attributes].filter(x => /^data-/.test(x.name) && x.name !== 'data-tip').map(x => `[${x.name}="${x.value.replace(/["\\]/g, '\\$&')}"]`).join('');
  return a ? `#${host.id} ${el.tagName.toLowerCase()}${a}` : null;
}
const keep = fn => { const k = fkey(document.activeElement); fn(); if (k && (!document.activeElement || document.activeElement === document.body)) document.querySelector(k)?.focus({ preventScroll: true }); };
const lazyDone = new Set(), lazyPend = {}, lazyErr = new Set();
let bgUpdate = false, bgIcons = false;
function loadScript(src, async = false) {
  if (lazyDone.has(src)) return Promise.resolve();
  if (lazyPend[src]) return lazyPend[src];
  return (lazyPend[src] = new Promise((ok, bad) => {
    const s = document.createElement('script');
    s.src = src; s.async = async;
    s.onload = () => { lazyDone.add(src); delete lazyPend[src]; ok(); };
    s.onerror = () => { s.remove(); delete lazyPend[src]; bad(new Error('load ' + src)); };
    document.body.appendChild(s);
  }));
}
function loadStyle(href) {
  if (lazyDone.has(href)) return Promise.resolve();
  if (lazyPend[href]) return lazyPend[href];
  return (lazyPend[href] = new Promise(ok => {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = href;
    l.onload = l.onerror = () => { lazyDone.add(href); delete lazyPend[href]; ok(); };
    document.head.appendChild(l);
  }));
}
function loadBg(waitIcons) {
  const t = $('lkLazy'); if (!t || !t.content) return;
  if (!bgUpdate) {
    bgUpdate = true;
    const up = t.content.querySelector('script[data-bg="update"]');
    if (up) loadScript(up.getAttribute('src'), true).then(() => { if (D) drawBanner(); }).catch(() => {});
  }
  if (!bgIcons && !waitIcons) {
    bgIcons = true;
    const ic = t.content.querySelector('script[data-bg="icons"]');
    if (ic) loadScript(ic.getAttribute('src'), true).then(() => {
      if (window.LOOKOUT_APPS) Object.assign(APPS, window.LOOKOUT_APPS);
      if (window.LOOKOUT_BRAND) Object.assign(BRAND, window.LOOKOUT_BRAND);
      _icoC.clear();
      lastEvDrawKey = ''; lastFlowKey = '';
      if (D) render();
    }).catch(() => {});
  }
}
function needScripts(view) {
  const t = $('lkLazy'); if (!t || !t.content) return null;
  const tasks = [];
  t.content.querySelectorAll('link[href]').forEach(l => {
    const vs = (l.dataset.for || '').split(/\s+/);
    const href = l.getAttribute('href');
    if (vs.includes(view) && href && !lazyDone.has(href)) tasks.push(loadStyle(href));
  });
  t.content.querySelectorAll('script[src][data-for]').forEach(s => {
    const vs = (s.dataset.for || '').split(/\s+/);
    const src = s.getAttribute('src');
    if (vs.includes(view) && src && !lazyDone.has(src)) tasks.push(loadScript(src));
  });
  if (view === 'map' && window.LOOKOUT_MODEL && window.LOOKOUT_MODEL.ins) window.LOOKOUT_MODEL.ins.load({ map: 1, maxAge: 60000 });
  return tasks.length ? Promise.all(tasks) : null;
}
const railBtns = [...document.querySelectorAll('.rail button[data-view]')];
const viewEls = [...document.querySelectorAll('.view')];
const navMore = $('navMore'), navMoreSpan = navMore.querySelector('span');
const MORE_VIEWS = new Set(['map', 'topo', 'aps', 'vpn', 'flows', 'perf', 'logs', 'settings', 'sync', 'remote']);
const SUB_VIEW = { wifi: 'radios', channels: 'radios', sync: 'settings', remote: 'settings' };
let lastRenderView = null, lastNavCapKey = '';
function render() {
  const wantId = S.view === 'wifimgmt' ? 'v-radios' : 'v-' + S.view;
  if (S.view !== lastRenderView) {
    lastRenderView = S.view;
    const navTarget = SUB_VIEW[S.view] || S.view;
    let onSpan = null;
    for (let i = 0; i < railBtns.length; i++) {
      const b = railBtns[i], on = b.dataset.view === navTarget;
      b.classList.toggle('on', on);
      b.removeAttribute('aria-pressed');
      if (on) { b.setAttribute('aria-current', 'page'); onSpan = b.querySelector('span'); }
      else b.removeAttribute('aria-current');
    }
    const inMore = MORE_VIEWS.has(S.view), on = inMore && onSpan;
    navMore.classList.toggle('on', inMore); navMore.classList.toggle('inSettings', !!on && on.parentElement.dataset.view === 'settings'); navMoreSpan.textContent = on ? on.textContent : 'More';   // New design, phone: More names the page you're on
  }
  // Always ensure the active view section stays visible (protects against any interrupted redraw)
  for (let i = 0; i < viewEls.length; i++) viewEls[i].classList.toggle('on', viewEls[i].id === wantId);
  if (S.view === 'clients') {
    const dt = $('detail'); if (dt && dt.style.visibility === 'hidden') dt.style.visibility = '';
    $('v-clients')?.classList.toggle('showd', !!S.md);
  }
  if (!D) return;
  drawBrand();
  // a section this router can't fill stays reachable (it says why) but its button is greyed
  const NEED = { radios: 'wifi', wifi: 'wifi', channels: 'wifi', flows: 'flows', map: 'geo', vpn: 'vpn' };   // (vpn: greyed where caps.vpn is not ok; not in an access point's menu)
  // (a router with no Wi-Fi of its own whose access points share theirs keeps its Wi-Fi pages: they say so)
  const can = f => f === 'wifi' ? wifiAny() : D.has(f);
  // …except on an access point: the pages only the main router can fill are not in its menu at all
  if ((NEED[S.view] && apOff(NEED[S.view])) || (['aps', 'vpn'].includes(S.view) && D.ap)) { S.view = 'dash'; S.ap = null; return render(); }
  const capKey = `${+!!D.ap}|${+can('wifi')}${+can('flows')}${+can('geo')}${+can('vpn')}|${+apOff('wifi')}${+apOff('flows')}${+apOff('geo')}${+apOff('vpn')}`;
  if (capKey !== lastNavCapKey) {
    lastNavCapKey = capKey;
    for (let i = 0; i < railBtns.length; i++) {
      const b = railBtns[i], f = NEED[b.dataset.view], off = !!f && !can(f);
      b.classList.toggle('off', off); b.hidden = (!!f && apOff(f)) || (['aps', 'vpn'].includes(b.dataset.view) && D.ap);
      b.dataset.tip = b.getAttribute('aria-label') + (off ? ' (not available here)' : '');
    }
  }
  drawBanner();
  if (S.view !== 'settings') {
    peerReset();   // Other lookouts takes its order again
    if (linkAG.busy) resetAgLink();
    else if (linkAG.visited) { closeAgForm(); linkAG.visited = false; }
  }
  const performanceOn = syncPerformance();
  if (S.view === 'perf' && !performanceOn) return;
  const viewAt = S.view, wait = needScripts(viewAt);
  if (wait) wait.then(() => { lazyErr.delete(viewAt); if (D) render(); }).catch(() => {
    if (!lazyErr.has(viewAt)) { lazyErr.add(viewAt); toast('Could not load this page. Trying again.', 'bad'); }
  });
  const VT = { dash: 'Dashboard', ins: 'Insights', map: 'Map', wifi: 'Wi-Fi', channels: 'Wi-Fi', topo: 'Topology', radios: 'Wi-Fi', wifimgmt: 'Wi-Fi & Repeater', lan: 'LAN', firewall: 'Firewall', storage: 'Storage & Swap', backup: 'Backup & Reboot', tools: 'Tools', clients: 'Client Devices', vpn: 'Virtual Private Network', flows: 'Live Connections', perf: 'Performance', logs: 'Usage', settings: 'Settings', sync: 'Cloud Sync', remote: 'Remote Access' };
  if (VT[S.view] !== undefined) document.title = `${VT[S.view]} · Lookout Mxv`;
  const drawClients = () => {
    drawFilters();
    const clVis = $('clist').offsetParent !== null, dtVis = $('detail').offsetParent !== null;
    // on phones, only one of #clist or #detail is visible at a time: skip building the hidden pane
    if (!(!clVis && dtVis)) drawList();
    if (!(!dtVis && clVis)) drawDetail();
  };
  if (window.V2 && window.V2.syncDockAndSubnav) {
    try { window.V2.syncDockAndSubnav(S.view, S.md ? S.sel : null); } catch (err) { console.error('[v2.syncDockAndSubnav]', err); }
  }
  // Freeze DOM-replacing background poll redraws while Edit Mode is active!
  if (document.body.classList.contains('v2-editing')) return;
  const viewDraw = { dash: drawDash, clients: drawClients, topo: drawTopo, radios: () => { drawRadios(); window.V2 && window.V2.renderWifiMgmt(); }, flows: drawFlows, logs: () => { drawEvents(); drawDays(); }, settings: drawSettings, aps: () => { if (window.LK_APS) window.LK_APS.draw(); else if (window.V2 && window.V2.ensureApsPlaceholder) window.V2.ensureApsPlaceholder(); }, vpn: () => { window.LK_VPN && window.LK_VPN.draw(); window.V2 && window.V2.ensureToolBackBtn && window.V2.ensureToolBackBtn('v-vpn', 'VPN Tunnels'); }, ins: () => window.LK_INS && window.LK_INS.draw(), map: () => window.LK_MAP && window.LK_MAP.draw(), wifi: () => window.LK_WIFI && window.LK_WIFI.draw(), channels: () => window.LK_CHAN && window.LK_CHAN.draw(), perf: () => window.LK_PERF && window.LK_PERF.draw(), sync: () => window.LK_SYNC && window.LK_SYNC.draw(), remote: () => window.LK_REMOTE && window.LK_REMOTE.draw(), wifimgmt: () => { drawRadios(); window.V2 && window.V2.renderWifiMgmt(); }, lan: () => window.V2 && window.V2.renderLan(), firewall: () => window.V2 && window.V2.renderFirewall(), storage: () => window.V2 && window.V2.renderStorage(), backup: () => window.V2 && window.V2.renderBackup(), tools: () => window.V2 && window.V2.renderToolsIfIdle && window.V2.renderToolsIfIdle() }[S.view];
  try { keep(viewDraw); } catch (err) { console.error('[render]', S.view, err); }
  if (window.V2 && window.V2.reapplyLayoutIfIdle) {
    try { window.V2.reapplyLayoutIfIdle(); } catch (err) {}
  }
}
/* ---------- health banner: state.health[] (regressions since setup, plan 16.8). Dismissed items stay hidden until they clear and come back. ---------- */
const HB = (() => { try { return JSON.parse(localStorage.getItem('lookout_health') || '{}'); } catch (e) { return {}; } })();
// Fix opens the setup step that owns the problem (setup.html#step=...); h.action 'setup:<step>' from the router wins over this table
const HSTEP = { storage_missing: 'storage', storage_perms: 'storage', storage_full: 'storage', iface_missing: 'interfaces', iface_new: 'interfaces', dns_silent: 'features', offload_hides: 'router', firmware_changed: 'router', low_memory: 'features', clock_unset: 'router' };
const hstep = h => typeof h.action === 'string' && /^setup:[a-z]+$/.test(h.action) ? h.action.slice(6) : HSTEP[h.id];
const hview = h => typeof h.action === 'string' && /^view:[a-z]+$/.test(h.action) && VIEWS.includes(h.action.slice(5)) ? h.action.slice(5) : '';   // 'view:remote': Fix opens that page
/* Home, once in this browser: other lookouts answer here and none was ever added to the menu (or this line dismissed).
   A count only: what a box says about itself shows in Settings, under the line about checking addresses. Review opens
   Settings › Other lookouts; Review or Dismiss ends it, as does a box in the menu or gone (it was added once). */
let peerHinted = (() => { try { return localStorage.getItem('lookout_peerhint') === '1'; } catch (e) { return false; } })();
const peerHintDone = () => { peerHinted = true; try { localStorage.setItem('lookout_peerhint', '1'); } catch (e) {} };
function peerHint() {
  const l = D.lookouts || [], n = l.filter(p => !p.confirmed).length;
  if (!peerHinted && (l.some(p => p.confirmed) || (D.lookouts_missing || []).length)) peerHintDone();
  if (peerHinted || !n || S.view !== 'dash') return '';
  return `<div class="inset xr act hb lv-info phint" role="status">${SI('off')}<div><span class="sr">Note: </span>${n === 1 ? 'Another box on your network answers as lookout.' : `${n} other boxes on your network answer as lookout.`} Add the ones that are yours to the menu to switch between their dashboards.</div>
    <span class="hbb"><button class="btn2 ghost" data-apsec="sPeers" data-phint aria-label="Review other lookouts">Review</button><button class="icbtn" data-phint aria-label="Dismiss"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></span></div>`;
}
document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-phint]')) { peerHintDone(); drawBanner(); } });
/* ap_down and ap_feed: Fix opens the Access points page, on the one access point when only one is in trouble */
const AP_BANNER = ['ap_down', 'ap_feed'], AP_FEED_BAD = ['auth', 'unsupported', 'https_only', 'old', 'wrong_key', 'no_ssh'];
const apFixId = id => { const l = D.aps.filter(n => n.ap_id && (id === 'ap_down' ? n.state === 'down' : PM.apShares(n) && AP_FEED_BAD.includes(n.state))); return l.length === 1 ? l[0].id : ''; };
// the "lookout was updated" line (update.js) goes once it is read or dismissed (update.js acts first)
document.addEventListener('click', e => { if (D && e.target.closest && e.target.closest('[data-upd="seen"],[data-upd="was"]')) setTimeout(drawBanner); });
function drawBanner() {
  const live = D.health, ids = new Set(live.map(h => h.id));
  Object.keys(HB).forEach(k => { if (!ids.has(k)) delete HB[k]; });
  // (the Access points page says the same in its own header and rows: no banner there for them)
  const show = live.filter(h => HB[h.id] !== (h.since || 0) && !(S.view === 'aps' && AP_BANNER.includes(h.id))), el = $('hBanner'), ph = (window.LK_UPD ? window.LK_UPD.banner() : '') + peerHint();
  el.hidden = !show.length && !ph;
  put(el, ph + show.map(h => `<div class="inset xr act hb lv-${h.level === 'error' ? 'err' : h.level === 'info' ? 'info' : 'warn'}" role="status">${SI(h.level === 'error' ? 'drop' : h.level === 'info' ? 'ok' : 'slow')}<div><b><span class="sr">${h.level === 'error' ? 'Problem' : 'Note'}: </span>${esc(h.text)}</b></div>
    <span class="hbb">${AP_BANNER.includes(h.id) ? (h.id === 'ap_down' && PM.apFix(D.nodes) === 'sPeers' ? `<button class="btn2 ghost" data-apsec="sPeers" data-tip="${esc(h.fix || '')}">Fix</button>` : `<button class="btn2 ghost" data-apgo="${esc(apFixId(h.id))}" data-tip="${esc(h.fix || '')}">Fix</button>`) : hview(h) ? `<button class="btn2 ghost" data-go="${hview(h)}" data-tip="${esc(h.fix || '')}">Fix</button>` : hstep(h) ? `<a class="btn2 ghost" href="setup.html#step=${hstep(h)}" data-tip="${esc(h.fix || 'Open the setup step for this')}">Fix</a>` : h.fix ? `<button class="btn2 ghost" data-go="settings" data-tip="${esc(h.fix)}">Fix</button>` : ''}<button class="icbtn" data-hdis="${esc(h.id)}" aria-label="Dismiss"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></span></div>`).join(''));
}
/* ---------- routes: Home is the bare address (/), every other page has its own (/devices, /settings, ...), so the browser's back and
   forward, the mouse back button and back gestures move between pages. The open device rides in
   history.state, not the address, so a MAC address never shows in the address bar. Each entry remembers
   where the page was scrolled (#main scrolls, not the window) and which page it came from (from: view,
   '+' when a device was open), so the in-page back buttons step back through history instead of piling
   up new entries. The web server answers a page address with index.html (uhttpd -E, packaging/values.conf;
   router/httpd.lua; dev/mock.py), and index.html sends /devices/ and deeper addresses back to /devices. ---------- */
const SLUG = { dash: '', ins: 'insights', map: 'map', wifi: 'wifi', channels: 'channels', topo: 'topology', radios: 'radios', wifimgmt: 'wifi-settings', lan: 'lan', firewall: 'firewall', storage: 'storage', backup: 'backup', tools: 'tools', aps: 'access-points', clients: 'devices', vpn: 'vpn', flows: 'live', perf: 'performance', logs: 'logs', settings: 'settings', sync: 'sync', remote: 'remote' };
const BYSLUG = { ...Object.fromEntries(Object.entries(SLUG).map(([v, s]) => [s, v])), home: 'dash', 'index.html': 'dash' };   // /home and /index.html are Home too
// the page is the address's last part; what comes before it is where the dashboard lives (/ on a router)
const BASE = location.pathname.replace(/[^/]*$/, '');
const routeView = () => location.pathname.startsWith(BASE) ? BYSLUG[location.pathname.slice(BASE.length)] : undefined;
const routeURL = view => view === 'vpn' ? BASE + location.search : BASE + SLUG[view] + location.search;
const here = () => S.view + ((S.view === 'clients' && S.md) || (S.view === 'aps' && S.ap) ? '+' : '');
// (an access point's page rides in history.state like a device's: ap, its node id)
const entry = (from, top) => ({ lk: 1, view: S.view, sel: S.view === 'clients' ? S.sel : null, md: S.view === 'clients' && S.md, ap: S.view === 'aps' ? S.ap : null, usage: S.view === 'logs' ? usageMac : null, day: S.view === 'logs' ? dayPick : null, from, top });
// leaving a page: write its scroll position into its entry, then add the new page's entry
function record(push, from) {
  const hashPart = S.view === 'settings' ? (S.section ? '#' + S.section : '') : S.view === 'vpn' ? '#tools/vpn' : (push ? '' : location.hash);
  const url = routeURL(S.view) + hashPart, st = history.state && history.state.lk ? history.state : null;
  if (push) history.pushState(entry(from, 0), '', url);
  else history.replaceState(entry(st ? st.from : null, $('main').scrollTop), '', url);
}
const remember = () => { if (history.state && history.state.lk) history.replaceState({ ...history.state, day: S.view === 'logs' ? dayPick : null, top: $('main').scrollTop }, ''); };
let listTop = 0;
const go = (view, mac) => {
  if (S.view === 'vpn' && view !== 'vpn' && window.LK_VPN && window.LK_VPN.close) window.LK_VPN.close();
  xtip?.classList.remove('on');
  const section = view === 'settings' ? mac || '' : '';
  if (view === 'settings') mac = undefined;
  const ap = view === 'aps' ? mac || null : null; if (view === 'aps') mac = undefined;   // go('aps', id): an access point's page
  const usage = view === 'logs' ? mac || null : null; if (view === 'logs') mac = undefined;
  const from = here(), push = view !== S.view || section !== S.section || !!mac !== S.md || (!!mac && mac !== S.sel) || ap !== (S.view === 'aps' ? S.ap : null) || usage !== usageMac;
  if (push) remember();
  S.section = section; usageMac = usage; if (usageMac) setPane('day');
  if (view === 'clients' && mac) S.devTab = 'overview';
  S.view = view; S.ap = ap; S.fopen = false; S.md = !!mac; if (mac) S.sel = mac; render(); $('main').scrollTop = 0; $('detail').scrollTop = 0;
  record(push, section && from === 'settings' && !location.hash ? 'settings-index' : from);
  if (view === 'clients' && mac) document.querySelector('#clist li.sel')?.scrollIntoView({ block: 'nearest' });
  if (!LIVE_VIEWS.has(view)) pushStop();   // a page that changes slowly asks now and then instead
  if (LIVE_VIEWS.has(view) && Date.now() - lastPollAt >= 2000 && !busy && !sessionExpired && !feederStopped && $('keybox').hidden) poll();
  else { schedulePoll(); pushStart(); }
};
// in-page back buttons: step back when the page before this one is where they lead, else go there
const back = (view, md = false) => { const st = history.state; if (st && st.lk && st.from === view + (md ? '+' : '')) history.back(); else if (view === 'settings') go(view, S.view === 'remote' ? 'access' : ''); else go(view); };
// a device: on a phone it covers the list, so it gets its own entry (back returns to the list); side by side
// with the list, picking another device only updates the current entry
const pick = mac => { const cover = !S.md && !$('detail').offsetParent; if (cover) remember();
  S.sel = mac; S.devTab = 'overview'; S.md = true; $('v-clients').classList.add('showd'); listTop = $('main').scrollTop; drawFilters(); drawList(); drawDetail(); $('detail').scrollTop = 0; if ($('detail').offsetParent && !$('clist').offsetParent) $('main').scrollTop = 0;
  record(cover, 'clients'); };
addEventListener('popstate', e => {
  const st = e.state && e.state.lk ? e.state : null, view = st ? st.view : routeView();
  if (!view || !VIEWS.includes(view)) return record(false);   // an address no page owns: show it as the page on screen
  if (dlg.open) fin(null); if (historyDlg.open) historyDlg.close('cancel'); setMore(false);
  window.LK_APS && window.LK_APS.close();   // the Access points dialogs belong to the page being left
  window.LK_VPN && window.LK_VPN.close();   // and so do the VPN page's
  const closing = S.view === 'clients' && S.md && !(st && st.md);
  usageMac = view === 'logs' && st ? st.usage || null : null; if (usageMac) setPane('day');
  if (view === 'logs') dayPick = st?.day || null;
  S.section = view === 'settings' ? sectionFromURL() : '';
  S.view = view; S.ap = view === 'aps' && st && st.ap || null; S.fopen = false; S.md = !!(st && st.md); if (S.md && st.sel) S.sel = st.sel; render();   // back to the list keeps the last device marked
  if (!st) record(false);   // a fragment typed after the address: give the entry the page's state
  $('main').scrollTop = st ? st.top || 0 : 0; $('detail').scrollTop = 0;
  if (closing) (document.querySelector('#clist li.sel') || $('q')).focus({ preventScroll: true });
});
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

const privacyPending = new Set();
async function devicePrivacy(d, enabled) {
  const mac = d.mac, erase = enabled === undefined;
  if (privacyPending.has(mac)) return;
  if (erase && !await ask({ title: `Erase history for ${d._c.label}?`, body: 'This permanently removes the saved history for this device from this router and from uploads still waiting to send. Copies already sent are not deleted.', ok: 'Erase history', danger: true })) {
    return document.querySelector('#detail [data-act="erase_history"]')?.focus();
  }
  privacyPending.add(mac); drawDetail(true);
  try {
    let incomplete;
    if (erase) {
      try { await call('x', 'erase_history', { mac }); }
      catch (f) {
        if (f.code !== 'erase_days_incomplete' && f.code !== 'erase_incomplete') throw f;
        incomplete = f;
      }
      // Even a partial erase changes the live state and any readable daily files.
      invalidateDays();
      S.devSnap = {};
    } else await call('x', 'device_privacy', { mac, enabled });
    if (erase || enabled) { identity.forget(mac); deviceRates.delete(mac); resetRecords(); if (S.devSnap) S.devSnap = {}; }
    if (incomplete) failed(incomplete, 'Erasure incomplete.');
    await poll(true);
    if (!incomplete) toast(erase ? 'Device history erased' : enabled ? 'Privacy mode on' : 'Privacy mode off');
  } catch (f) { failed(f); }
  finally {
    privacyPending.delete(mac);
    if (S.sel === mac && S.view === 'clients') {
      drawDetail(true);
      document.querySelector(erase ? '#detail [data-act="erase_history"]' : '#devPrivacy')?.focus();
    }
  }
}

async function act(kind) {
  const d = D.byMac[S.sel]; if (!d) return;
  const mac = d.mac, back = k => document.querySelector(`#detail [data-act="${k}"]`)?.focus();
  if (kind === 'erase_history') return devicePrivacy(d);
  if (kind === 'apmark') { if (d.me) return; if (d.blocked) return toast(AP_BLOCKED, 'bad');
    const w = needScripts('aps'); if (w) await w;
    return window.LK_APS && window.LK_APS.add({ mac, name: d.name || d._c.label, back: () => back(kind) }); }
  try {
    if (kind === 'rename') {
      loadDeviceIcons(true);
      const result = await ask({ title: 'Name and type', body: `${mac}${d.ip ? ' · ' + d.ip : ''}. Leave the name blank to use the automatic name.`, input: true, label: 'Device name', hint: d.host || d._c.label, value: d.name || '', device: d, ok: 'Save' });
      if (result === null) return back(kind);
      const { name, icon, device_type } = typeof result === 'string' ? { name: result } : result;
      const n = name.replace(/[\x00-\x1f<>"]/g, '').trim().slice(0, 40);
      await call('x', 'rename', { mac, name: n, icon, device_type });
      if (icon !== undefined) deviceIcons.set(mac, icon);
      const current = D.byMac[mac] || d;
      current.name = n || null;
      if (device_type && !current.private) current.device_type = device_type === 'auto' ? null : device_type;
      toast('Device updated');
    } else if ((kind === 'block' && !D.has('block')) || (kind === 'capture' && !D.has('capture'))) {
      return toast(D.why(kind), 'bad');
    } else if (kind === 'block' || kind === 'unblock') {
      if (kind === 'block' && !await ask({ title: `Block internet for ${d._c.label}?`, body: d.node ? `It stays on ${apName(d)}${d.link === 'wifi' ? '’s Wi-Fi' : ''}, and nothing new it opens reaches the internet until you unblock it. What it has open now may carry on for a while.` : 'It gets kicked off Wi-Fi and can reconnect, but nothing reaches the internet until you unblock it.', ok: 'Block', danger: true })) return back(kind);
      await call('x', kind, { mac }); (D.byMac[mac] || d).blocked = kind === 'block'; toast(`${d._c.label} ${kind}ed`);
    } else if (kind === 'capture') {
      // no IPv4 address: a router that reads every network captures by MAC; an access point and
      // the vendor firmware need the address
      if (!d.ip && !everyNet()) return toast('This device has no IP address yet.', 'bad');
      if (S.caps[mac] > Date.now()) return;
      await call('x', 'capture', d.ip ? { mac, ip: d.ip } : { mac });
      const until = S.caps[mac] = Date.now() + 31000; toast('Capturing 30 seconds of traffic');
      const t = setInterval(() => {
        const done = Date.now() > until, here = S.view === 'clients' && S.sel === mac && !dlg.open;
        if (here) keep(drawDetail);
        if (done) { clearInterval(t); toast(`Capture of ${D.byMac[mac]?._c.label || mac} is ready to download`); }
      }, 1000);
    }
    prep(); render(); back(kind === 'block' ? 'unblock' : kind === 'unblock' ? 'block' : kind);
  } catch (f) { failed(f); }
}

document.addEventListener('click', e => {
  const t = e.target; if (!t.closest) return;
  if (t.closest('#navMore')) return setMore(!$('navMore').closest('.rail').classList.contains('open'));
  const v = t.closest('.rail button[data-view]'); if (v) { setMore(false); return go(v.dataset.view); }
  const g = t.closest('[data-go]'); if (g) { if (g.dataset.lf) window.LK.logsFilter = g.dataset.lf; if (g.dataset.band) window.LK.chanBand = g.dataset.band; return g.classList.contains('bk') ? back(g.dataset.go) : go(g.dataset.go, g.dataset.section); }   // data-lf: which filter Logs should open with; data-band: the Channels page's band
  const lp = t.closest('#v-logs .ptabs button'); if (lp) return setPane(lp.dataset.pane);
  const du = t.closest('[data-usage]'); if (du) { go('logs', du.dataset.usage); return $('dPick').focus(); }
  if (t.closest('#dClear')) { usageMac = null; record(false); drawDays(); return $('dPick').focus(); }
  const lc = t.closest('#eChips .chip'); if (lc) { LG.f = lc.dataset.f; drawEvents(); return $('eChips').querySelector('.on')?.focus(); }
  const ls = t.closest('#dPrev,#dNext'); if (ls) { const days = D.days.slice().reverse(), n = days[days.indexOf(dayPick) + (ls.id === 'dPrev' ? 1 : -1)]; if (n) setDay(n); return; }
  const hd = t.closest('[data-hdis]'); if (hd) { const h = D.health.find(x => x.id === hd.dataset.hdis); if (h) { HB[h.id] = h.since || 0; try { localStorage.setItem('lookout_health', JSON.stringify(HB)); } catch (e) {} } return drawBanner(); }
  const cp = t.closest('#eList [data-copy]'); if (cp) { const ev = D.events.find(x => String(x.ts) === cp.dataset.copy && x.kind === 'crash'); return ev && copyText(evText(ev), 'Crash details copied'); }
  const rb = t.closest('#rChips .chip'); if (rb) { S.rband = rb.dataset.rb; drawRadioDevs(); return $('rChips').querySelector('.on')?.focus(); }
  const c = t.closest('#cTab .chip'); if (c) { S.series = c.dataset.s; S.hi = null; drawChartHead(); return drawChart(); }
  const lg = t.closest('#cLeg .lgt'); if (lg) { const k = lg.dataset.k; S.show[k] = !S.show[k]; drawChartHead(); drawChart(); return $('cLeg').querySelector(`[data-k="${k}"]`)?.focus(); }
  if (t.closest('[data-record-pause]')) {
    recordsView.paused = !recordsView.paused;
    drawDetail(true);
    return $('detail').querySelector('[data-record-pause]')?.focus({ preventScroll: true });
  }
  if (t.closest('[data-clear-records]')) {
    recordsView.query = $('recordSearch').value = '';
    refreshRecordRows();
    return $('recordSearch').focus();
  }
  if (t.closest('[data-record-more]')) { S.recordLimit += 50; return drawDetail(true); }
  const tb = t.closest('[data-tab]'); if (tb) { if (S.tab !== tb.dataset.tab) resetRecords(); S.tab = tb.dataset.tab; drawDetail(true); return document.querySelector(`#detail [data-tab="${S.tab}"]`)?.focus(); }
  const a = t.closest('[data-act]'); if (a) return act(a.dataset.act);
  if (t.closest('[data-back]')) { const st = history.state; if (st && st.lk && st.md && st.from === 'clients') return history.back();
    S.md = false; drawFilters(); $('main').scrollTop = listTop; record(false); return (document.querySelector('#clist li.sel') || $('q')).focus({ preventScroll: true }); }
  if (t.closest('#fToggle')) {
    S.fopen = !S.fopen;
    drawFilters();
    return (S.fopen ? $('fDone') : $('fToggle')).focus({ preventScroll: true });
  }
  if (t.closest('#usageLoadMore')) { window._usageCap = (window._usageCap || 50) + 50; drawDays(); return; }
  if (t.closest('#fDone')) { S.fopen = false; drawFilters(); return $('fToggle').focus({ preventScroll: true }); }
  if (S.fopen && !t.closest('#fpane, #fToggle')) { S.fopen = false; drawFilters(); }
  if (t.closest('#fReset, #cClear')) {
    const clear = t.closest('#cClear');
    if (clear) S.q = $('q').value = '';
    S.status = { on: true, off: false }; S.bands = {}; S.types = {}; S.nets = {}; S.aps = {};
    drawFilters.h = drawFilters.c = drawFilters.n = drawFilters.a = ''; drawFilters(); drawList();
    if (clear) $('q').focus();
    return;
  }
  if (t.closest('[data-netall]')) { S.nets = {}; drawFilters.n = ''; drawFilters(); drawList(); return $('q').focus(); }
  const al = t.closest('[data-allow]'); if (al) return allowDomain(al.dataset.allow, true);
  if (t.closest('#resetAll')) return resetAll();
  const removeDomain = t.closest('[data-undeny]');
  if (removeDomain) return denyDomain(removeDomain.dataset.undeny, false);
  const un = t.closest('[data-unallow]'); if (un) return allowDomain(un.dataset.unallow, false);
  const th = t.closest('#thSeg button'); if (th) return setTheme(th.dataset.th);
  if (t.closest('#agInstall')) return agInstall();
  if (t.closest('#agRemove')) return agRemove();
  if (t.closest('#agDrop')) return agDrop();
  if (t.closest('#agPass')) return agPass();
  if (t.closest('#adUpdate')) { adUpd.at = Date.now(); adUpd.focus = document.activeElement === t.closest('#adUpdate'); drawAdSettings();
    return call('x', 'adblock_update', {}).then(() => toast('Updating the block list'), f => { adUpd.at = 0; drawAdSettings(); failed(f); }); }
  const ap = t.closest('[data-app]'); if (ap) { S.q = $('q').value = ap.dataset.app; go('clients'); const f = visible()[0]; if (f) { S.sel = f.mac; drawList(); drawDetail(); } return toast(`Showing devices that use ${ap.dataset.app}`); }
  if (t.closest('[data-upf]')) { S.status = { on: true, off: false }; S.bands = { 5: false, 2.4: false, 6: false, wired: false, unknown: false }; S.types = {}; S.nets = {}; S.aps = {}; drawFilters.h = drawFilters.c = drawFilters.n = drawFilters.a = ''; return go('clients'); }
  const ra = t.closest('[data-roamall]'); if (ra) { S.roamAll = S.roamAll === ra.dataset.roamall ? null : ra.dataset.roamall; drawDetail(); return; }
  // handled in capture-phase listener below
  const d = t.closest('[data-dev]'); if (d && !t.closest('[data-quickblk], input') && !(t.closest('button, a') && t.closest('button, a') !== d)) { if (S.view === 'clients') pick(d.dataset.dev); else go('clients', d.dataset.dev); }
});
/* New design, phone: the More sheet. A tap outside closes it and does nothing else; Escape closes it too */
function setMore(open) { const r = $('navMore').closest('.rail'), was = r.classList.contains('open'); r.classList.toggle('open', open); $('navMore').setAttribute('aria-expanded', open);
  if (open && !was) r.querySelector('button[data-view="map"]').focus(); }
document.addEventListener('click', e => { const r = $('navMore').closest('.rail'); if (r.classList.contains('open') && !r.contains(e.target)) { e.stopPropagation(); e.preventDefault(); setMore(false); } }, true);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && S.fopen) { S.fopen = false; drawFilters(); $('fToggle').focus({ preventScroll: true }); return; }
  if (e.key === 'Escape' && $('navMore').closest('.rail').classList.contains('open')) { setMore(false); $('navMore').focus(); }
});
document.addEventListener('keydown', e => {
  const t = e.target; if (t.matches && t.matches('g[data-upf]') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); return t.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
  if (!t.matches || !t.matches('li[data-dev], g[data-dev]')) return;
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); t.dispatchEvent(new MouseEvent('click', { bubbles: true })); document.querySelector(`#clist li[data-dev="${t.dataset.dev}"]`)?.focus(); }
  else if (t.tagName === 'LI' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); (e.key === 'ArrowDown' ? t.nextElementSibling : t.previousElementSibling)?.focus(); }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'adOn' || t.id === 'adOn2') return toggleAd(t.checked);
  if (t.id === 'pfOn' || t.id === 'sPerfOn') return setPerformance(t.checked);
  if (t.id === 'sitesOn') return setSites(t.checked);
  if (t.id === 'dnsProv') return setDnsProvider(t.value);
  if (t.id === 'devPrivacy' && D.byMac[S.sel]) return devicePrivacy(D.byMac[S.sel], t.checked);
  if (t.dataset.band) S.bands[t.dataset.band] = t.checked;
  else if (t.dataset.type) S.types[t.dataset.type] = t.checked;
  else if (t.dataset.net != null) S.nets[t.dataset.net] = t.checked;
  else if (t.dataset.apf) S.aps[t.dataset.apf] = t.checked;
  else if (t.dataset.status) S.status[t.dataset.status] = t.checked;
  else return;
  drawFilters(); drawList();
});
$('q').addEventListener('input', e => { S.q = e.target.value.trim(); if (D) drawList(); });
$('cSort').addEventListener('change', e => { S.deviceSort = e.target.value; saveUI(); if (D) drawList(); });
$('flowQ').addEventListener('input', drawFlows);
$('flowProto').addEventListener('change', drawFlows);
$('log').addEventListener('click', e => { if (e.target.id === 'flowClear') { $('flowQ').value = $('flowProto').value = ''; drawFlows(); $('flowQ').focus(); } });
$('eQ').addEventListener('input', e => { LG.q = e.target.value; drawEvents(); });
$('eQ').addEventListener('keydown', e => { if (e.key === 'Escape' && LG.q) { e.target.value = LG.q = ''; drawEvents(); } });
['dTbl', 'eList'].forEach(id => $(id).addEventListener('scroll', () => $('main').dispatchEvent(new Event('scroll')), { passive: true }));   // the lists scroll inside their cards: close the tooltip and menu as the page scroll does
$('redact').addEventListener('click', () => setRedact(!root.classList.contains('redact')));
const setTheme = t => { kitTheme(t); drawTheme(); if (S.view === 'dash' && D) drawChart(); };   // the topbar button and the Settings control both come here
$('theme').addEventListener('click', () => setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark'));
// A section gets its own history entry so Back returns to the same panel or phone menu.
const smallSettings = matchMedia('(max-width:760px)');
smallSettings.addEventListener('change', () => { if (S.view === 'settings') drawSection(); });
const sectionLinks = [...$('sIdx').querySelectorAll('a')];
const sectionPanels = [...$('sDetail').querySelectorAll('.scol')];
const sectionFromURL = () => sectionLinks.find(a => a.hash === location.hash)?.hash.slice(1) || '';
function drawSection() {
  const current = sectionLinks.find(a => !a.hidden && a.hash === '#' + S.section) || sectionLinks.find(a => !a.hidden);
  $('v-settings').classList.toggle('indexOnly', !S.section);
  for (const a of sectionLinks) {
    a.classList.toggle('on', a === current);
    if (a === current && (S.section || !smallSettings.matches)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  const title = current.querySelector('span').firstChild.textContent;
  if ($('sTitle').textContent !== title) $('sTitle').textContent = title;
  const curId = current.hash.slice(1);
  if (window.V2 && window.V2.filterSettingsSections) {
    window.V2.filterSettingsSections(window.V2.sysSub || 'general');
    return;
  }
  for (let i = 0; i < sectionPanels.length; i++) sectionPanels[i].hidden = sectionPanels[i].dataset.section !== curId;
}
$('sMenu').addEventListener('click', e => {
  const a = e.target.closest('a');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault(); go('settings', a.hash.slice(1)); $('sTitle').focus({ preventScroll: true });
});
$('sBack').addEventListener('click', e => {
  e.preventDefault();
  const focus = () => $('sMenu').querySelector('h1').focus({ preventScroll: true });
  if (history.state?.from === 'settings-index') {
    addEventListener('popstate', focus, { once: true }); history.back();
  } else { go('settings'); focus(); }
});
async function resetAll() {
  if (!await ask({ title: 'Erase all local history?', body: 'This permanently removes recorded activity, queued uploads and saved names and icons for offline devices. Your settings and copies already sent to the cloud stay in place. Recording starts again after a brief restart.', ok: 'Erase all history', danger: true })) return;
  try {
    await call('x', 'reset_all', {});
    clearHistoryCache();
    identity.clear();
    location.reload();
  } catch (error) { failed(error); }
}
async function denyDomain(domain, block) {
  const a = D.adblock;
  if (block && a.allow.includes(domain)) return toast('Remove this domain from Allowed domains first.', 'bad');
  try {
    await call('x', 'adblock_deny', { domain, block });
    a.deny = a.deny.filter(v => v !== domain).concat(block ? [domain] : []);
    if (block) $('denyIn').value = '';
    drawAdSettings();
    toast(block ? `${domain} is blocked` : `Removed ${domain} from blocked domains`);
  } catch (error) { failed(error); }
}
$('denyForm').addEventListener('submit', e => {
  e.preventDefault();
  const field = $('denyIn'), domain = field.value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, '');
  if (!DOMAIN.test(domain) || domain.length > 253) {
    $('denyErr').textContent = 'Enter a domain like example.com.';
    field.setAttribute('aria-invalid', 'true');
    return field.focus();
  }
  denyDomain(domain, true);
});
$('denyIn').addEventListener('input', () => { $('denyErr').textContent = ''; $('denyIn').removeAttribute('aria-invalid'); });
$('allowForm').addEventListener('submit', e => {
  e.preventDefault(); const d = $('allowIn').value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, '');
  if (!DOMAIN.test(d) || d.length > 253) { $('allowErr').textContent = 'Enter a domain like example.com.'; $('allowIn').setAttribute('aria-invalid', 'true'); return $('allowIn').focus(); }
  $('allowErr').textContent = ''; $('allowIn').removeAttribute('aria-invalid'); $('allowIn').value = ''; allowDomain(d, true);
});
$('allowIn').addEventListener('input', () => { $('allowErr').textContent = ''; $('allowIn').removeAttribute('aria-invalid'); });
$('signout').addEventListener('click', async () => {
  try { await call('x', 'logout', {}); } catch (f) { if (f.kind === 'network') return toast('The router is not answering, so you are still signed in', 'bad'); }
  document.cookie = 'nd_key=; path=/; max-age=0; SameSite=Strict'; /* rename-shim: old script-set cookie, one release */
  lastStateRev = null; lastEvRev = null; lastRawEvents = null; rawDoc = null; pushStop(); lastEvDrawKey = ''; lastFlowKey = ''; clearTimeout(pollTimer);
  $('keyin').value = ''; showKey('Signed out. Enter the key to sign back in.');
});
// charts and the map are drawn in real pixels, so redraw them when their box changes width
const watch = (el, fn, view) => { let w = 0; const f = () => { if (view && S.view !== view) return; const n = el.clientWidth; if (n && n !== w) { w = n; if (D) fn(); } };
  if (window.ResizeObserver) new ResizeObserver(f).observe(el); else addEventListener('resize', f); };
watch($('topoBox'), drawTopo, 'topo');
// Home: the chart fills the height the left column leaves it, so any size change redraws it; tile counts follow the width
if (window.ResizeObserver) {
  let cW = 0, cH = 0;
  new ResizeObserver(() => {
    if (S.view !== 'dash') return;
    const el = $('cPlot'), w = el.clientWidth, h = el.clientHeight;
    if (!w || (w === cW && h === cH)) return;
    cW = w; cH = h;
    if (D) { drawChart(); drawWifi(); drawWho(); }
  }).observe($('cPlot'));
  let rW = 0, rH = 0;
  const rParent = $('rCov').parentNode;
  new ResizeObserver(() => {
    if (S.view !== 'radios' && S.view !== 'wifimgmt') return;
    const w = rParent.clientWidth, h = rParent.clientHeight;
    if (!w || (w === rW && h === rH)) return;
    rW = w; rH = h;
    if (D) { drawRadioSwarms(); drawRadioCov(); }
  }).observe(rParent);
  let clW = 0;
  new ResizeObserver(() => {
    if (S.view !== 'clients') return;
    const w = $('v-clients').clientWidth;
    if (!w || w === clW) return;
    clW = w;
    if (D) { drawList(); drawDetail(); }
  }).observe($('v-clients'));
}
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { cv.__ck = ''; fitCache.clear(); fitTxt.ff = ''; if (D && S.view === 'dash') { drawChart(); drawWifi(); } if (D && (S.view === 'radios' || S.view === 'wifimgmt')) { drawRadioSwarms(); drawRadioCov(); } });
// what the newer pages (insights.js) use from here
// menus: other pages add theirs (see insights.js). logsFilter: set by a Home crash link, read and cleared by Logs.
/* Our own sentences kept in tables (level and option descriptions, error texts) say "this
   router"; on an access point they say what it is. For that copy only: never for a rendered
   page, which also holds names people typed, Wi-Fi names nearby and rows of data. Sentences
   built where they are shown use BOX() / LK.box() instead. */
const boxed = t => !(D && D.ap) ? t : String(t)
  .replace(/\b(this|the|your|This|The|Your) router\b/g, '$1 ' + BOX())
  .replace(/\bRouter (?=load\b|events\b)/g, Box() + ' ').replace(/\bdashboard and router\b/g, 'dashboard and ' + BOX());
// the Access points page (aps.js): its place in the history (go('aps', id), back), and the shared helpers it draws with
// leave a box's page for the list (it was removed): back when the list is the page before it, else the list in its place
const apLeave = () => new Promise(res => { const st = history.state;
  if (S.view === 'aps' && st && st.lk && st.from === 'aps') { addEventListener('popstate', () => setTimeout(res), { once: true }); history.back(); }
  else { S.ap = null; record(false); render(); res(); } });
const apKit = { go, back, leave: apLeave, toList: () => { S.ap = null; record(false); }, cur: () => S.view === 'aps' ? S.ap : null, view: () => S.view, refresh: () => poll(), gl, clk, durH, dayName, dbm, sigSt, sigPos, mbps, mbpsOr, nodeNm, andList, failed,
  brandSvg, BRAND, SIG_GOOD, clampTitles, nowS, Box: () => Box(), BOX: () => BOX(), AP_BLOCKED, ownName: () => ownName() };
// the VPN page (vpn.js): its place in the history and the helpers it draws with
const vpnKit = { go, refresh: () => poll(), failed, gl, bytes, mbps, isRandom, clampTitles, nowS, view: () => S.view, SHIELD: VPN_SHIELD };
window.LK = { ask, appTile, svgI, devIcon, drawBanner, D: () => D, ap: apKit, vpn: vpnKit, box: () => D ? BOX() : 'router', Box: () => D ? Box() : 'Router', boxed, isp: () => D && D.isp, homeCC: () => D && D.wan && D.wan.home_cc, logsFilter: null, chanBand: null,
  menus: { nodes: nodeMenu, day: () => D.days.slice().reverse().map(d => ({ t: dayName(d), on: d === dayPick, go: () => setDay(d) })),
    daymore: () => [{ t: 'Download usage totals (CSV)', go: dayDownload }],
    clientsmore: () => [{ t: 'Download shown devices (CSV)', go: deviceDownload }],
    evmore: () => [{ t: LG.f === 'all' && !LG.q.trim() ? 'Download events (CSV)' : `Download these ${evShown().length} (CSV)`, go: evDownload },
      { t: 'Copy as text', go: () => copyText(evShown().map(evText).join('\n'), `${plural(evShown().length, 'event')} copied`) }],
    hrange: () => Object.keys(HR).map(k => ({ t: HR[k][2], on: S.range === k, go: () => { S.range = k; S.hi = null; saveUI(); drawChartHead(); drawChart(); } })) } };
// lookout on an access point paired with its main router (the feeder role) has no dashboard: one line says where
// its devices show (its main router's address and dashboard port, when the access point knows them: PM.feederLine)
function feederPage(main, port) {
  const l = PM.feederLine(main, port);
  document.title = 'Lookout Mxv';
  document.body.innerHTML = `<main class="feeder"><p>${esc(l.t)}${l.href ? ` <a href="${esc(l.href)}">${esc(l.a)}</a>.` : ''}</p></main>`;
  return 'feeder';
}
// the address picks the page (an address no page owns shows Home and becomes /); on a reload history.state
// still holds the open device. A fragment (#setup=<code> for the wizard) stays for the code below.
{ const v = routeView() || 'dash', st = history.state && history.state.lk && history.state.view === v ? history.state : null;
  S.section = v === 'settings' ? sectionFromURL() : '';
  S.view = v; if (st) { if (st.sel) S.sel = st.sel; S.md = !!st.md; if (v === 'aps') S.ap = st.ap || null; if (v === 'logs') { usageMac = st.usage || null; dayPick = st.day || null; } } record(false); }
window.V2_GO = go;
window.V2_IN_DEVICE_DETAIL = () => S.view === 'clients' && !!S.md && !!S.sel;
window.V2_REDRAW_DETAIL = () => {
  if (S.view === 'clients' && D) {
    try { drawDetail(true); }
    catch (err) {
      console.warn('[V2_REDRAW_DETAIL]', err);
      const dt = $('detail'); if (dt) dt.style.visibility = '';
    }
  }
};
window.V2_REFRESH_RETENTION = days => {
  if (window.V2) { window.V2.retentionDays = Number(days) || 31; window.V2._retOverride = true; }
  if (D) { drawSettings(true); if (S.view === 'clients' && S.md) drawDetail(true); if (S.view === 'ins' && window.LK_INS) window.LK_INS.draw(); }
};
window.V2_APPLY_DEVFILTER = df => {
  if (df === 'all' || df === 'blocked') { S.status.on = true; S.status.off = true; }
  else if (df === 'online') { S.status.on = true; S.status.off = false; }
  else if (df === 'offline') { S.status.on = false; S.status.off = true; }
  if (S.view === 'clients' && D) { drawFilters(); drawList(); }
};
document.addEventListener('click', e => {
  const qb = e.target && e.target.closest && e.target.closest('[data-quickblk]');
  if (!qb) return;
  e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
  const mac = qb.dataset.quickblk, op = qb.dataset.qact, dev = D && D.byMac[mac];
  if (!dev) return;
  if (op === 'block' && !D.has('block')) return toast(D.why('block'), 'bad');
  call('x', op, { mac }).then(() => {
    dev.blocked = op === 'block';
    toast(`${dev._c.label} ${op}ed`);
    prep(); drawFilters(); drawList();
    if (S.sel === mac && $('detail').offsetParent) drawDetail(true);
  }, f => failed(f));
}, true);
if (window.V2 && window.V2.parseHash) {
  const hr = window.V2.parseHash();
  if (hr) {
    S.view = hr.view;
    if (hr.sysSub) window.V2.sysSub = hr.sysSub;
    if (hr.mac) { S.sel = hr.mac; S.md = true; S.devTab = 'overview'; }
  }
}
if (window.V2 && window.V2.init) window.V2.init();
kitTheme(root.dataset.theme, false); setRedact(root.classList.contains('redact')); apFirstPaint(); render();
// first run (plan 16.2): op=state answers 403 { error: "setup" } until setup is complete and
// 403 { error: "feeder" } in feeder mode, so boot goes straight to poll() without an extra RTT.
try { const u = new URL(location.href); if (u.searchParams.has('_v')) { u.searchParams.delete('_v'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); } } catch (e) {}
if (!luciCode) poll();
})();
