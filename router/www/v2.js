/* Lookout-Mxv 2.0.0 Portal Module — Modern OS Dashboard, Bento Grid, Charts, Apple/Tailscale VPN, Multi-Device Blocking & OpenWrt 24.10/25.12 Support */
(() => {
'use strict';

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = id => document.getElementById(id);
const toast = (m, k) => (window.LOOKOUT_KIT && window.LOOKOUT_KIT.toast ? window.LOOKOUT_KIT.toast(m, k) : console.log('[v2]', m));
const call = (ns, op, body, q) => window.LOOKOUT_CALL.call(ns, op, body, q);

/* ---------- Brand Logo ---------- */
const LOGO_SVG = '<svg width="24" height="24" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#1B4ED8"/><circle cx="16" cy="16" r="8" fill="none" stroke="#fff" stroke-width="2.2" opacity=".92"/><circle cx="16" cy="16" r="3" fill="#fff"/><path d="M16 16l6.2-6.2" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg>';
window.LOOKOUT_MXV_LOGO = `<span class="lk-mxv-logo">${LOGO_SVG}<span class="l-nm">Lookout-Mxv</span></span>`;

/* ---------- Squircle SVG Icons ---------- */
const IC = {
  router: '<rect x="2" y="12" width="20" height="8" rx="2"/><path d="M6 16h.01M10 16h.01M16 12V6M12 6a4 4 0 0 1 8 0"/>',
  speed: '<path d="M12 14l4-4M3.34 19a10 10 0 1 1 17.32 0"/>',
  cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M1 9h3M1 15h3M20 9h3M20 15h3"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  wifi: '<path d="M2 8.8a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16.2a5 5 0 0 1 7 0M12 20h.01"/>',
  shield: '<path d="M12 2l8 4v6c0 5-3.5 9.5-8 10-4.5-.5-8-5-8-10V6l8-4z"/>',
  hdd: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0"/>',
  term: '<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>',
  activity: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
  route: '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H13a3 3 0 0 0 0-6h-2a3 3 0 0 1 0-6h4.5"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  pkg: '<path d="M12 2l9 5v10l-9 5-9-5V7l9-5zM12 22V12M21 7l-9 5-9-5"/>',
  bolt: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  lan: '<rect x="9" y="2" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="5" rx="1"/><rect x="16" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M5 16v-4h14v4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  devices: '<rect x="2" y="4" width="14" height="10" rx="1.5"/><path d="M6 18h6M9 14v4"/><rect x="17" y="9" width="5" height="11" rx="1"/>',
  qr: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM18 18h3v3h-3zM14 20h3M20 14v3"/>',
  ban: '<circle cx="12" cy="12" r="9"/><line x1="5.6" y1="5.6" x2="18.4" y2="18.4"/>',
  sliders: '<line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/>',
  palette: '<circle cx="12" cy="12" r="9"/><circle cx="9" cy="10" r="1.2"/><circle cx="15" cy="10" r="1.2"/><circle cx="12" cy="15" r="1.2"/>',
  sparkles: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z"/>',
  gamepad: '<rect x="2" y="7" width="20" height="10" rx="4"/><path d="M6 12h4M8 10v4M15.5 11h.01M18 13h.01"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 19a6.5 6.5 0 0 1 13 0M16 11a3 3 0 1 0 0-6M18 19a5 5 0 0 0-3-4.6"/>',
  msg: '<path d="M21 12a8 8 0 0 1-11.5 7.2L4 20l1-4.8A8 8 0 1 1 21 12z"/>',
  play: '<polygon points="6 4 20 12 6 20 6 4"/>',
  save: '<path d="M5 4h11l3 3v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
};
const sq = (c, ic) => `<span class="v2-sq ${c}"><svg viewBox="0 0 24 24" aria-hidden="true">${IC[ic] || IC.globe}</svg></span>`;

/* ---------- Clickable Domains & App Icons ---------- */
const EXT_ICON = '<svg class="ext-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M10 14 20 4M18 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"/></svg>';
const isDomainName = s => {
  if (!s || typeof s !== 'string') return false;
  const d = s.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  if (!d || d.length > 253 || !d.includes('.') || /^\d+\.\d+\.\d+\.\d+$/.test(d) || d.includes(':')) return false;
  if (/\.(local|lan|arpa|internal|localhost|home)$/i.test(d)) return false;
  return /^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(d);
};
const domLink = (raw, label) => {
  const s = String(raw || '').trim(), clean = s.toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  if (!isDomainName(clean)) return esc(label || s);
  return `<a class="dom-lnk" href="https://${esc(clean)}" target="_blank" rel="noopener noreferrer" title="Open https://${esc(clean)}">${esc(label || s)}${EXT_ICON}</a>`;
};
const monogramBg = n => { const s = String(n || 'x').toLowerCase().replace(/^www\./, ''); let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return `hsl(${(h >>> 0) % 360} 58% 42%)`; };
const monogramLetter = n => (String(n || '?').replace(/^www\./i, '').trim()[0] || '?').toUpperCase();
const appIconBadge = name => (window.LK && window.LK.appTile)
  ? `<span class="v2-chip-ic">${window.LK.appTile(name, 16, 'mini')}</span>`
  : `<span class="v2-chip-ic" style="background:${monogramBg(name)};color:#fff;font-size:11px;font-weight:700;">${esc(monogramLetter(name))}</span>`;

/* ---------- Formatters ---------- */
const PSEUDO_SHORT = { NR: ['Nearby', 'Nearby (unconfirmed)'], AB: ['Abroad', 'Abroad (unknown)'], CD: ['CDN', 'CDN (pending)'], OT: ['Other', 'Other / Unknown'] };
const ccBadge = c => {
  const code = String(c.cc || '').toUpperCase();
  if (PSEUDO_SHORT[code]) return `<span title="${esc(PSEUDO_SHORT[code][1])}">🌐 ${esc(PSEUDO_SHORT[code][0])}</span>`;
  if (!c.is_pseudo && /^[A-Z]{2}$/.test(code)) return `<span>${String.fromCodePoint(127397 + code.charCodeAt(0), 127397 + code.charCodeAt(1))} ${esc(code)}</span>`;
  return `<span title="Other / Unknown">🌐 Other</span>`;
};
const fmtBytes = b => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : b >= 1e3 ? Math.round(b / 1e3) + ' KB' : (b || 0) + ' B';
const fmtKb = kb => kb >= 1048576 ? `${(kb / 1048576).toFixed(2)} GB` : kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb || 0} KB`;
const fmtDecKb = kb => !kb ? '0M' : kb >= 1048576 ? `${(kb / 1048576).toFixed(1)}G` : kb >= 1024 ? `${(kb / 1024).toFixed(1)}M` : `${kb}K`;
const fmtUptime = s => { s = Math.max(0, Math.floor(s || 0)); const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`; };
const fmtTimer = s => { if (!s || s <= 0) return ''; const m = Math.ceil(s / 60); return m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? m % 60 + 'm' : ''}` : `${m}m`; };
const fmtAgoTime = ts => ts ? new Date(ts * 1000).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Never run';
// ALWAYS preserve negative sign on Wi-Fi dBm! (fixes 37 dBm -> -37 dBm!)
const fmtSig = v => (v == null || v === 0 || Number.isNaN(Number(v))) ? '—' : `-${Math.abs(Math.round(Number(v)))} dBm`;
const fmtPkgSize = b => !b ? '—' : b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : b >= 1024 ? Math.round(b / 1024) + ' KB' : b + ' B';
const fmtVsz = v => {
  const s = String(v || '').trim();
  const m = s.match(/^([\d.]+)([kmgKMG]?)$/);
  if (!m) return s || '—';
  const n = Number(m[1]), u = m[2].toLowerCase();
  const kb = u === 'g' ? n * 1048576 : u === 'm' ? n * 1024 : n;
  return kb >= 1048576 ? `${(kb / 1048576).toFixed(1)} GB` : kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.round(kb)} KB`;
};
const APP_LABELS = { 'safebrowsing.apple': 'Apple SafeBrowsing', 'safebrowsing.apple.com': 'Apple SafeBrowsing' };
const appDispName = n => APP_LABELS[String(n || '').toLowerCase()] || String(n || '');
const fmtFix = f => {
  if (!f) return '';
  if (typeof f === 'string') return f;
  if (typeof f === 'object') return [f.text || f.label || '', f.cmd || ''].filter(Boolean).join(' — ');
  return '';
};

/* ---------- Domain Rules & 3-Grid App/Category Blocker Catalog ---------- */
const DOM_RULES_V2 = [
  [/(?:^|\.)(?:googlevideo|youtube|ytimg|youtu|youtubei|ggpht|youtube-nocookie)\.(?:com|be)$|(?:^|\.)youtube\.googleapis\.com$|(?:^|\.)youtubei\.googleapis\.com$/, 'YouTube'],
  [/(?:^|\.)(?:netflix|nflxvideo|nflximg|nflxso|nflxext)\.(?:com|net)$/, 'Netflix'],
  [/(?:^|\.)(?:amazonvideo|primevideo|aiv-cdn|aiv-delivery|pv-cdn)\.(?:com|net)$/, 'Prime Video'],
  [/(?:^|\.)(?:hotstar|jiocinema|hstar)\.(?:com|in|net)$/, 'JioHotstar'],
  [/(?:^|\.)(?:disneyplus|bamgrid|dssott)\.(?:com|net)$/, 'Disney+'],
  [/(?:^|\.)sonyliv\.com$/, 'SonyLIV'], [/(?:^|\.)zee5\.com$/, 'ZEE5'],
  [/(?:^|\.)(?:twitch|ttvnw|jtvnw)\.(?:tv|net)$/, 'Twitch'], [/(?:^|\.)(?:spotify|scdn|spotifycdn)\.(?:com|co)$/, 'Spotify'],
  [/(?:^|\.)(?:fbcdn|facebook|fbsbx|fb)\.(?:com|net|watch)$/, 'Facebook'],
  [/(?:^|\.)(?:cdninstagram|instagram|ig)\.(?:com|me)$/, 'Instagram'],
  [/(?:^|\.)(?:whatsapp|wa)\.(?:net|com|me)$/, 'WhatsApp'],
  [/(?:^|\.)(?:tiktok|tiktokcdn|tiktokv|byteoversea|musical)\.(?:com|ly)$/, 'TikTok'],
  [/(?:^|\.)(?:x\.com|twitter\.com|twimg\.com|t\.co)$/, 'X'],
  [/(?:^|\.)(?:snapchat|sc-cdn)\.(?:com|net)$/, 'Snapchat'],
  [/(?:^|\.)(?:telegram|t)\.(?:org|me)$/, 'Telegram'],
  [/(?:^|\.)(?:discord|discordapp)\.(?:com|gg|net)$/, 'Discord'],
  [/(?:^|\.)(?:reddit|redd|redditmedia|redditstatic)\.(?:com|it)$/, 'Reddit'],
  [/(?:^|\.)pinterest\.com$/, 'Pinterest'], [/(?:^|\.)linkedin\.com$/, 'LinkedIn'],
  [/(?:^|\.)(?:flipkart|flixcart)\.com$/, 'Flipkart'], [/(?:^|\.)swiggy\.(?:com|in)$/, 'Swiggy'],
  [/(?:^|\.)(?:zomato|zmtcdn)\.com$/, 'Zomato'], [/(?:^|\.)phonepe\.com$/, 'PhonePe'],
  [/(?:^|\.)paytm\.(?:com|in)$/, 'Paytm'], [/(?:^|\.)(?:jio|ril)\.(?:com|in)$/, 'Jio'],
  [/(?:^|\.)(?:airtel|bharti)\.(?:in|com)$/, 'Airtel'],
  [/(?:^|\.)(?:openai|chatgpt|oaiusercontent)\.com$/, 'ChatGPT'],
  [/(?:^|\.)(?:anthropic\.com|claude\.ai)$/, 'Claude'],
  [/(?:^|\.)(?:github|githubusercontent|githubassets)\.(?:com|io)$/, 'GitHub'],
  [/(?:^|\.)(?:steamstatic|steampowered|steamcommunity|steamserver)\.(?:com|net)$/, 'Steam'],
  [/(?:^|\.)(?:amazonaws|awsstatic|media-amazon|amazon)\.(?:com|in|co\.[a-z]{2}|[a-z]{2})$/, 'Amazon'],
  [/(?:^|\.)(?:googleapis|gstatic|googleusercontent|google)\.(?:com|net|org|co\.[a-z]{2}|[a-z]{2})$/, 'Google'],
  [/(?:^|\.)(?:apple|mzstatic|aaplimg|cdn-apple)\.(?:com|net)$/, 'Apple'],
  [/(?:^|\.)(?:cloudflare|cloudflare-dns)\.(?:com|net)$/, 'Cloudflare'],
  [/(?:^|\.)(?:microsoft|msn|live|office|windowsupdate|azureedge)\.(?:com|net)$/, 'Microsoft'],
];
const POPULAR_APPS = ['YouTube', 'Instagram', 'Facebook', 'TikTok', 'Reddit', 'Netflix', 'WhatsApp', 'Telegram', 'Discord', 'Spotify', 'X', 'Snapchat', 'Twitch', 'Roblox', 'Steam', 'ChatGPT', 'Gemini', 'Claude'];
const CAT_META = [
  { id: 'ai',        label: 'AI',        color: 'purple', ic: 'sparkles', domains: ['openai.com', 'chatgpt.com', 'oaiusercontent.com', 'anthropic.com', 'claude.ai', 'gemini.google.com', 'perplexity.ai', 'copilot.microsoft.com'] },
  { id: 'gaming',    label: 'Gaming',    color: 'amber',  ic: 'gamepad',  domains: ['steampowered.com', 'steamstatic.com', 'steamcommunity.com', 'epicgames.com', 'fortnite.com', 'roblox.com', 'rbxcdn.com', 'riotgames.com', 'playstation.net', 'xboxlive.com', 'battle.net', 'ea.com'] },
  { id: 'social',    label: 'Social',    color: 'blue',   ic: 'users',    domains: ['facebook.com', 'fbcdn.net', 'instagram.com', 'cdninstagram.com', 'tiktok.com', 'tiktokcdn.com', 'x.com', 'twitter.com', 'twimg.com', 'snapchat.com', 'reddit.com', 'redd.it', 'i.redd.it', 'v.redd.it', 'pinterest.com', 'threads.net'] },
  { id: 'messenger', label: 'Messenger', color: 'green',  ic: 'msg',      domains: ['whatsapp.com', 'whatsapp.net', 'wa.me', 'telegram.org', 't.me', 'messenger.com', 'signal.org', 'discord.com', 'discordapp.com', 'discord.gg'] },
  { id: 'streaming', label: 'Streaming', color: 'rose',   ic: 'play',     domains: ['youtube.com', 'googlevideo.com', 'ytimg.com', 'netflix.com', 'nflxvideo.net', 'primevideo.com', 'hotstar.com', 'jiocinema.com', 'disneyplus.com', 'sonyliv.com', 'zee5.com', 'twitch.tv', 'crunchyroll.com'] },
].map(c => ({ ...c, domains: [...new Set(c.domains)] }));
const APP_DOMAIN_PRIMARY = {
  YouTube: 'youtube.com', Facebook: 'facebook.com', Instagram: 'instagram.com', TikTok: 'tiktok.com',
  WhatsApp: 'whatsapp.com', Netflix: 'netflix.com', Snapchat: 'snapchat.com', Telegram: 'telegram.org',
  Discord: 'discord.com', Reddit: 'reddit.com', X: 'x.com', Spotify: 'spotify.com',
  'Prime Video': 'primevideo.com', JioHotstar: 'hotstar.com', 'Disney+': 'disneyplus.com',
  SonyLIV: 'sonyliv.com', ZEE5: 'zee5.com', Twitch: 'twitch.tv', ChatGPT: 'chatgpt.com',
  Claude: 'claude.ai', Gemini: 'gemini.google.com', Perplexity: 'perplexity.ai',
  Steam: 'steampowered.com', 'Epic Games': 'epicgames.com', Roblox: 'roblox.com',
  'Riot Games': 'riotgames.com', Signal: 'signal.org', Messenger: 'messenger.com',
  Pinterest: 'pinterest.com', LinkedIn: 'linkedin.com', Zomato: 'zomato.com', Swiggy: 'swiggy.com',
  Flipkart: 'flipkart.com', Amazon: 'amazon.in', Google: 'google.com', Apple: 'apple.com', GitHub: 'github.com',
};
// Canonical exact/longest-suffix domain -> app map (mirrors v2.lua M.APP_DOMAINS so YouTube's 8 domains NEVER leak into Google!)
const CANON_APP_DOMAINS = {
  YouTube: ['youtube.com', 'googlevideo.com', 'ytimg.com', 'youtu.be', 'youtubei.googleapis.com', 'ggpht.com', 'youtube.googleapis.com', 'youtube-nocookie.com'],
  Facebook: ['facebook.com', 'fbcdn.net', 'fbsbx.com', 'fb.com', 'fb.watch'],
  Instagram: ['instagram.com', 'cdninstagram.com', 'ig.me'],
  TikTok: ['tiktok.com', 'tiktokcdn.com', 'tiktokv.com', 'byteoversea.com', 'musical.ly'],
  WhatsApp: ['whatsapp.com', 'whatsapp.net', 'wa.me', 'g.whatsapp.net', 'mmg.whatsapp.net', 'dit.whatsapp.net', 'e1.whatsapp.net', 'static.whatsapp.net', 'v.whatsapp.net'],
  Netflix: ['netflix.com', 'nflxvideo.net', 'nflximg.net', 'nflxso.net', 'nflxext.com'],
  Snapchat: ['snapchat.com', 'sc-cdn.net', 'snap-dev.net'],
  Telegram: ['telegram.org', 't.me', 'telegram.me'],
  Discord: ['discord.com', 'discordapp.com', 'discord.gg', 'discordapp.net'],
  Reddit: ['reddit.com', 'redd.it', 'i.redd.it', 'v.redd.it', 'preview.redd.it', 'redditmedia.com', 'redditstatic.com', 'gateway.reddit.com', 'gql-realtime.reddit.com', 'oauth.reddit.com'],
  X: ['x.com', 'twitter.com', 'twimg.com', 't.co'],
  Spotify: ['spotify.com', 'scdn.co', 'spotifycdn.com'],
  'Prime Video': ['primevideo.com', 'amazonvideo.com', 'aiv-cdn.net', 'aiv-delivery.net'],
  JioHotstar: ['hotstar.com', 'jiocinema.com', 'hstar.in'],
  'Disney+': ['disneyplus.com', 'bamgrid.com', 'dssott.com'],
  SonyLIV: ['sonyliv.com'], ZEE5: ['zee5.com'],
  Twitch: ['twitch.tv', 'ttvnw.net', 'jtvnw.net'],
  ChatGPT: ['openai.com', 'chatgpt.com', 'oaiusercontent.com'],
  Claude: ['anthropic.com', 'claude.ai'],
  Gemini: ['gemini.google.com'],
  Perplexity: ['perplexity.ai'],
  Steam: ['steampowered.com', 'steamstatic.com', 'steamcommunity.com', 'steamserver.net'],
  'Epic Games': ['epicgames.com', 'unrealengine.com', 'fortnite.com'],
  Roblox: ['roblox.com', 'rbxcdn.com'],
  'Riot Games': ['riotgames.com', 'leagueoflegends.com', 'valorant.com'],
  Signal: ['signal.org'],
  Messenger: ['messenger.com'],
  Pinterest: ['pinterest.com'],
  LinkedIn: ['linkedin.com'],
};
const _CANON_REV_LIST = [];
Object.entries(CANON_APP_DOMAINS).forEach(([app, doms]) => doms.forEach(d => _CANON_REV_LIST.push([String(d).toLowerCase(), app])));
Object.entries(APP_DOMAIN_PRIMARY).forEach(([app, d]) => {
  const dl = String(d || '').toLowerCase();
  if (dl && !_CANON_REV_LIST.some(([x]) => x === dl)) _CANON_REV_LIST.push([dl, app]);
});
_CANON_REV_LIST.sort((a, b) => b[0].length - a[0].length); // longest domain suffix wins!

const INFRA_WARN_RE = /(?:^|\.)(?:ts\.net|tailscale\.com|local|lan|arpa|openwrt\.org|localhost)$/i;
const CONN_CHECK_RE = /^(?:captive\.apple\.com|connectivitycheck\.gstatic\.com|clients3\.google\.com|connectivitycheck\.android\.com|www\.msftconnecttest\.com)$/i;

const TZ_CHOICES = [
  ['Asia/Kolkata', 'India (IST) — Asia/Kolkata'],
  ['UTC', 'UTC — Universal Time'],
  ['Asia/Dubai', 'UAE (GST) — Asia/Dubai'],
  ['Asia/Singapore', 'Singapore (SGT) — Asia/Singapore'],
  ['Asia/Tokyo', 'Japan (JST) — Asia/Tokyo'],
  ['Europe/London', 'UK (GMT/BST) — Europe/London'],
  ['Europe/Berlin', 'Central Europe (CET) — Europe/Berlin'],
  ['America/New_York', 'US Eastern (EST/EDT) — America/New_York'],
  ['America/Chicago', 'US Central (CST/CDT) — America/Chicago'],
  ['America/Los_Angeles', 'US Pacific (PST/PDT) — America/Los_Angeles'],
  ['Australia/Sydney', 'Australia (AEST/AEDT) — Australia/Sydney'],
];

/* ---------- Multi-Color Theme Studio ---------- */
const PRESETS = [
  { id: 'aurora',   label: 'Aurora',        c1: '#2563eb', c2: '#10b981', c3: '#7c3aed', hv: '#1d4ed8', ink: '#ffffff' },
  { id: 'sunset',   label: 'Sunset',        c1: '#ea580c', c2: '#f59e0b', c3: '#e11d48', hv: '#c2410c', ink: '#ffffff' },
  { id: 'forest',   label: 'Forest',        c1: '#059669', c2: '#0d9488', c3: '#65a30d', hv: '#047857', ink: '#ffffff' },
  { id: 'midnight', label: 'Midnight Neon', c1: '#6366f1', c2: '#06b6d4', c3: '#a855f7', hv: '#4f46e5', ink: '#ffffff' },
  { id: 'berry',    label: 'Berry',         c1: '#7c3aed', c2: '#db2777', c3: '#2563eb', hv: '#6d28d9', ink: '#ffffff' },
  { id: 'ocean',    label: 'Ocean',         c1: '#2563eb', c2: '#06b6d4', c3: '#0d9488', hv: '#1d4ed8', ink: '#ffffff' },
];
const PRESET_MAP = new Map(PRESETS.map(p => [p.id, p]));
const PRESET_ALLOW = new Set(PRESETS.map(p => p.id));
const hexToRgb = h => { const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(h || ''); return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [37, 99, 235]; };
const applyThemeColors = p => {
  const doc = document.documentElement;
  const preset = PRESET_ALLOW.has(p?.themePreset) ? p.themePreset : 'ocean';
  const def = PRESET_MAP.get(preset) || PRESET_MAP.get('ocean');
  const c1 = (p?.primaryColor && /^#[0-9a-f]{6}$/i.test(p.primaryColor)) ? p.primaryColor : def.c1;
  const c2 = (p?.secondaryColor && /^#[0-9a-f]{6}$/i.test(p.secondaryColor)) ? p.secondaryColor : def.c2;
  const [r, g, b] = hexToRgb(c1);
  doc.dataset.preset = preset; doc.dataset.accent = preset;
  doc.style.setProperty('--v2-accent', c1);
  doc.style.setProperty('--v2-accent-2', c2);
  doc.style.setProperty('--v2-accent-hover', p?.primaryColor ? c1 : def.hv);
  doc.style.setProperty('--v2-accent-soft', `rgba(${r}, ${g}, ${b}, 0.14)`);
  doc.style.setProperty('--v2-accent-ring', `rgba(${r}, ${g}, ${b}, 0.34)`);
  doc.style.setProperty('--v2-accent-grad', `linear-gradient(135deg, ${c1} 0%, ${c2} 100%)`);
  doc.style.setProperty('--v2-accent-ink', def.ink || '#ffffff');
  // Ensure Download (emerald) vs Upload (--lk-ul-color) stay visually distinct on green presets (Forest / green custom colors)
  const rgbMax = Math.max(r, g, b), rgbMin = Math.min(r, g, b), rgbD = rgbMax - rgbMin;
  let hue = 0;
  if (rgbD > 0) {
    if (rgbMax === r) hue = ((g - b) / rgbD + (g < b ? 6 : 0)) * 60;
    else if (rgbMax === g) hue = ((b - r) / rgbD + 2) * 60;
    else hue = ((r - g) / rgbD + 4) * 60;
  }
  const isGreen = preset === 'forest' || (rgbD > 30 && hue >= 88 && hue <= 178);
  const isDark = doc.dataset.theme === 'dark';
  doc.style.setProperty('--lk-dl-color', '#10b981');
  doc.style.setProperty('--lk-ul-color', isGreen ? (isDark ? '#818cf8' : '#6366f1') : c1);
  doc.style.setProperty('--accent', c1);
  doc.style.setProperty('--accent-2', c2);
  doc.style.setProperty('--accent-soft', `rgba(${r}, ${g}, ${b}, 0.14)`);
  doc.style.setProperty('--blue', c1);
  doc.style.setProperty('--cat-1', c1);
  doc.style.setProperty('--cat-3', c2);
  doc.style.setProperty('--pin', c1);
  if (window.LK_MAP && typeof window.LK_MAP.redrawGlobe === 'function') {
    try { window.LK_MAP.redrawGlobe(); } catch (_) {}
  }
};

/* ---------- Navigation: 6-Item Dock + 17 Dedicated Tools + 6 Even Settings ---------- */
const DOCK_GROUPS = {
  overview: { label: 'Dashboard', defaultView: 'dash', tabs: [] },
  activity: {
    label: 'Activity', defaultView: 'ins',
    tabs: [
      { id: 'ins', label: 'Insights' }, { id: 'flows', label: 'Live Activity' },
      { id: 'map', label: 'Map' }, { id: 'logs', label: 'Usage' },
    ]
  },
  devices: { label: 'Devices', defaultView: 'clients', tabs: [] },
  network: {
    label: 'Network', defaultView: 'wifimgmt',
    tabs: [
      { id: 'wifimgmt', label: 'Wi-Fi & Repeater' }, { id: 'lan', label: 'LAN & Interfaces' },
      { id: 'topo', label: 'Topology' }, { id: 'aps', label: 'Access Points' },
    ]
  },
  tools: { label: 'Tools', defaultView: 'tools', tabs: [] },
  system: { label: 'System', defaultView: 'settings', tabs: [] },
};
const VIEW_TO_DOCK = {
  dash: 'overview',
  ins: 'activity', flows: 'activity', map: 'activity', logs: 'activity',
  clients: 'devices',
  wifimgmt: 'network', lan: 'network', radios: 'network', wifi: 'network', channels: 'network', aps: 'network', topo: 'network',
  tools: 'tools', perf: 'tools', vpn: 'tools', firewall: 'tools', storage: 'tools',
  settings: 'system', backup: 'system', sync: 'system', remote: 'system',
};
const SET_CATS = [
  { id: 'general',    label: 'General',            desc: 'Device info, updates, theme & timezone', color: 'blue',   ic: 'router' },
  { id: 'interfaces', label: 'Interfaces & DNS',   desc: 'Interface roles, topology & DNS',        color: 'teal',   ic: 'lan' },
  { id: 'storage',    label: 'Storage & Features', desc: 'History location, retention & toggles',  color: 'green',  ic: 'hdd' },
  { id: 'privacy',    label: 'Access & Privacy',   desc: 'Password, SSH, allowlist & sync',        color: 'amber',  ic: 'lock' },
  { id: 'backup',     label: 'Backup & Reset',     desc: 'Archive, restarts, reboot & reset',      color: 'rose',   ic: 'save' },
];
const formatSwapSubtitle = st => {
  const kb = st && Number(st.swap_total_kb) || 0;
  if (!st || !st.swapfile_active || kb <= 0) return 'Partitions & USB mounts';
  const mb = kb / 1024;
  return mb >= 1000 ? `Partitions, mounts & ${(mb / 1024).toFixed(1)} GB swap` : `Partitions, mounts & ${Math.round(mb)} MB swap`;
};
const TOOLS_CATALOG = [
  { slug: 'processes',   color: 'purple', ic: 'cpu',      title: 'Processes & Performance', desc: 'CPU/RAM history & live top table' },
  { slug: 'diagnostics', color: 'amber',  ic: 'activity', title: 'Diagnostics & Doctor',    desc: 'Network diag, probes & doctor' },
  { slug: 'appblock',    color: 'rose',   ic: 'ban',      title: 'Block Applications',      desc: 'Router-level app & category block' },
  { slug: 'adblock',     color: 'rose',   ic: 'shield',   title: 'Ad Blocking',             desc: 'StevenBlack unified DNS filter' },
  { slug: 'speedtest',   color: 'green',  ic: 'speed',    title: 'Internet Speedtest',      desc: 'Cloudflare 25 MB download test' },
  { slug: 'lanspeed',    color: 'teal',   ic: 'bolt',     title: 'LAN Speed Test',          desc: 'Router-to-browser throughput' },
  { slug: 'routes',      color: 'blue',   ic: 'route',    title: 'Route Table',             desc: 'IPv4/IPv6 routes w/ purpose badges' },
  { slug: 'channels',    color: 'green',  ic: 'wifi',     title: 'Channel Analysis',        desc: 'Scan & 1-click best channel' },
  { slug: 'logs',        color: 'amber',  ic: 'term',     title: 'System Log',              desc: 'logread with severity filters' },
  { slug: 'vpn',         color: 'purple', ic: 'lock',     title: 'VPN Tunnels',             desc: 'WireGuard & per-device routing' },
  { slug: 'firewall',    color: 'rose',   ic: 'shield',   title: 'Firewall & Offload',      desc: 'Flow offloading, DNAT & zones' },
  { slug: 'antileech',   color: 'rose',   ic: 'devices',  title: 'Anti-Leech Guard',        desc: 'Quarantine & stranger blocking' },
  { slug: 'storage',     color: 'teal',   ic: 'hdd',      title: 'Router Storage & USB',    desc: 'Partitions & USB mounts' },
  { slug: 'opkg',        color: 'purple', ic: 'pkg',      title: 'Software Packages',       desc: 'Safe opkg manager & core locks' },
  { slug: 'services',    color: 'blue',   ic: 'sliders',  title: 'Startup Services',        desc: 'Boot symlinks & runtime state' },
  { slug: 'cron',        color: 'amber',  ic: 'clock',    title: 'Scheduled Tasks',         desc: '7 automated jobs & custom cron' },
  { slug: 'qr',          color: 'teal',   ic: 'qr',       title: 'Wi-Fi QR Poster',         desc: 'Printable share cards for SSIDs' },
];
const ALL_STATIC_SLUGS = new Set(TOOLS_CATALOG.map(t => t.slug));

let activeDrag = null, layoutDirty = false, curView = 'dash', curToolSlug = '', opkgReqSeq = 0;

const V2 = {
  bentoActive: true, sysSub: 'general', setIndexMobile: true, devFilter: 'all', editingLayout: false,
  prefs: null, speedtest: null, speedTimer: null, metrics: null, mapPreview: null,
  storage: null, wifi: null, lan: null, firewall: null, sysInfo: null, interfaces: null, ifacesErr: false,
  ssh: null, led: null, cron: null, showLowLevelSvcs: false, logSev: 'all', logLines: [], procTab: 'cpu', diagTab: 'net',
  opkgMode: 'installed', opkgQ: '', opkgCache: {}, repScanNets: [], repScanOpen: false, chanScanNets: [], scanningRep: false, scanningChan: false,
  diagOut: '', diagTitle: '', lanTestRes: null, lanTesting: false, diagProbe: null,
  blocks: { global: {}, devices: {}, block_mode: 'nftset', rule_counts: {} },
  staticMacs: {}, internetPaused: false, retentionDays: null, _retOverride: false,
};

/* ---------- Universal Per-Page Widget Registries (Schema v10 — 12 Customizable Pages) ---------- */
const CUSTOMIZABLE_VIEWS = new Set([
  'overview', 'insights', 'live', 'map', 'usage', 'devices', 'device',
  'wifi', 'lan', 'processes', 'diagnostics', 'settings',
]);
const PAGE_TITLES = {
  overview: 'Dashboard', insights: 'Insights', live: 'Live Activity', map: 'Map',
  usage: 'Usage', devices: 'Client Devices', device: 'Device Detail',
  wifi: 'Wi-Fi & Repeater', lan: 'LAN & Interfaces',
  processes: 'Processes & Performance', diagnostics: 'Diagnostics & Doctor',
  appblock: 'Block Applications', settings: 'Settings',
};
const PAGE_WIDGETS = {
  overview: [
    { id: 'router_live',   cat: 'Dashboard', label: 'Router Live Hero',       on: true,  colSpan: 4,  height: 'short' },
    { id: 'traffic',       cat: 'Dashboard', label: 'Live Traffic',           on: true,  colSpan: 8,  height: 'med' },
    { id: 'diag_card',     cat: 'Dashboard', label: 'Link & Latency Health',  on: true,  colSpan: 4,  height: 'med' },
    { id: 'speedtest',     cat: 'Dashboard', label: 'Speedtest',              on: true,  colSpan: 4,  height: 'med' },
    { id: 'router_health', cat: 'Dashboard', label: 'Router Health',          on: true,  colSpan: 4,  height: 'med' },
    { id: 'adblock_sum',   cat: 'Dashboard', label: 'Ad Blocker',             on: true,  colSpan: 4,  height: 'med' },
    { id: 'radios',        cat: 'Dashboard', label: 'Radios (20/40/80/160)',  on: true,  colSpan: 4,  height: 'med' },
    { id: 'top_dev',       cat: 'Dashboard', label: 'Top Devices',            on: true,  colSpan: 4,  height: 'med' },
    { id: 'top_app',       cat: 'Dashboard', label: 'Top Apps',               on: true,  colSpan: 4,  height: 'med' },
    { id: 'wifi',          cat: 'Dashboard', label: 'Wi-Fi Health & Signal',  on: true,  colSpan: 12, height: 'med' },
    { id: 'map',           cat: 'Dashboard', label: 'Top Countries',          on: true,  colSpan: 4,  height: 'short' },
    { id: 'metrics',       cat: 'Dashboard', label: 'System Metrics',         on: false, colSpan: 4,  height: 'short' },
    { id: 'quick',         cat: 'Dashboard', label: 'Quick Actions',          on: true,  colSpan: 4,  height: 'short' },
    { id: 'aps_card',      cat: 'Network',  label: 'Access Points',          on: false, colSpan: 6,  height: 'short' },
    { id: 'uplink',        cat: 'Network',  label: 'Active Uplink & SSIDs',  on: false, colSpan: 6,  height: 'short' },
    { id: 'lan_if',        cat: 'Network',  label: 'LAN Interfaces',         on: false, colSpan: 4,  height: 'short' },
    { id: 'vpn_sum',       cat: 'Network',  label: 'VPN Status',             on: false, colSpan: 4,  height: 'short' },
    { id: 'fw_sum',        cat: 'Network',  label: 'Firewall & Offload',     on: false, colSpan: 4,  height: 'short' },
    { id: 'storage_sum',   cat: 'System',   label: 'Storage & Swap',         on: false, colSpan: 6,  height: 'short' },
    { id: 'blk_active',    cat: 'Tools',    label: 'Active Blocked Apps',    on: false, colSpan: 4,  height: 'short' },
    { id: 'blk_popular',   cat: 'Tools',    label: 'Popular App Blocker',    on: false, colSpan: 4,  height: 'short' },
    { id: 'blk_cats',      cat: 'Tools',    label: 'App Categories Blocker', on: false, colSpan: 4,  height: 'short' },
  ],
  insights: [
    { id: 'ins_up',     cat: 'Insights', label: 'ISP Uptime & Score',        on: true, colSpan: 4,  height: 'short' },
    { id: 'ins_daily',  cat: 'Insights', label: 'Daily Uptime & Ping',       on: true, colSpan: 8,  height: 'med' },
    { id: 'ins_eve',    cat: 'Insights', label: 'Evenings ping',             on: true, colSpan: 6,  height: 'med' },
    { id: 'ins_out',    cat: 'Insights', label: 'Outages & Incidents',       on: true, colSpan: 6,  height: 'med' },
    { id: 'ins_online', cat: 'Insights', label: 'When Devices Are Online',   on: true, colSpan: 4,  height: 'med' },
    { id: 'ins_act',    cat: 'Insights', label: 'Active time',               on: true, colSpan: 4,  height: 'med' },
    { id: 'ins_apps',   cat: 'Insights', label: 'Time in apps',              on: true, colSpan: 4,  height: 'med' },
    { id: 'ins_data',   cat: 'Insights', label: 'Data used',                 on: true, colSpan: 12, height: 'med' },
  ],
  live: [
    { id: 'live_feed',   cat: 'Live Activity', label: 'Live Connection Stream', on: true, colSpan: 12, height: 'tall' },
    { id: 'live_proto',  cat: 'Live Activity', label: 'Protocol Breakdown',     on: true, colSpan: 6,  height: 'short' },
  ],
  map: [
    { id: 'map_hero',    cat: 'Map', label: 'Home Country KPI Summary', on: true, colSpan: 4,  height: 'short' },
    { id: 'map_world',   cat: 'Map', label: 'World Connections Map',    on: true, colSpan: 8,  height: 'tall' },
    { id: 'map_who',     cat: 'Map', label: 'Who Carries It',           on: true, colSpan: 6,  height: 'med' },
    { id: 'map_top',     cat: 'Map', label: 'Top Countries Table',      on: true, colSpan: 6,  height: 'med' },
    { id: 'map_own',     cat: 'Map', label: 'Who Runs the Servers',     on: true, colSpan: 12, height: 'med' },
    { id: 'map_place',   cat: 'Map', label: 'Check the Placements',     on: true, colSpan: 12, height: 'med' },
  ],
  usage: [
    { id: 'usage_sum',   cat: 'Usage', label: 'Daily Usage', on: true, colSpan: 6, height: 'med' },
    { id: 'usage_devs',  cat: 'Usage', label: 'Events',      on: true, colSpan: 6, height: 'med' },
  ],
  devices: [
    { id: 'dev_kpi',     cat: 'Client Devices', label: 'KPI Strip (Online/Blocked/Offline)', on: true, colSpan: 12, height: 'short' },
    { id: 'dev_toolbar', cat: 'Client Devices', label: 'Search & Sort Toolbar',              on: true, colSpan: 12, height: 'short' },
    { id: 'dev_list',    cat: 'Client Devices', label: 'Device List',                        on: true, colSpan: 12, height: 'tall' },
  ],
  lan: [
    { id: 'lan_ifaces',  cat: 'LAN & Interfaces', label: 'Interface Status',              on: true, colSpan: 12, height: 'short' },
    { id: 'lan_dhcp',    cat: 'LAN & Interfaces', label: 'LAN IP & DHCP Pool',            on: true, colSpan: 6,  height: 'med' },
    { id: 'lan_dns',     cat: 'LAN & Interfaces', label: 'DNS & Forwarders',              on: true, colSpan: 6,  height: 'med' },
    { id: 'lan_ipv6',    cat: 'LAN & Interfaces', label: 'IPv6 & Router Advertisements',  on: true, colSpan: 12, height: 'short' },
    { id: 'lan_active',  cat: 'LAN & Interfaces', label: 'Active DHCP Leases',            on: true, colSpan: 12, height: 'med' },
    { id: 'lan_static',  cat: 'LAN & Interfaces', label: 'Static DHCP Leases',            on: true, colSpan: 12, height: 'med' },
  ],
  processes: [
    { id: 'proc_cpu_ov',    cat: 'Processes', label: 'Processor Overview',       on: true, colSpan: 6,  height: 'short' },
    { id: 'proc_mem_ov',    cat: 'Processes', label: 'Memory Overview',          on: true, colSpan: 6,  height: 'short' },
    { id: 'proc_cores',     cat: 'Processes', label: 'Per-Core Load',            on: true, colSpan: 4,  height: 'short' },
    { id: 'proc_split',     cat: 'Processes', label: 'CPU Time Split',           on: true, colSpan: 4,  height: 'short' },
    { id: 'proc_intr',      cat: 'Processes', label: 'Interrupts & Thermal',     on: true, colSpan: 4,  height: 'short' },
    { id: 'proc_mem_avail', cat: 'Processes', label: 'Available Memory',         on: true, colSpan: 4,  height: 'short' },
    { id: 'proc_slab',      cat: 'Processes', label: 'Kernel Slab & Conntrack',  on: true, colSpan: 4,  height: 'short' },
    { id: 'proc_usb',       cat: 'Processes', label: 'USB Storage & Overlay',    on: true, colSpan: 4,  height: 'short' },
    { id: 'proc_hist',      cat: 'Processes', label: 'CPU / Memory History',     on: true, colSpan: 8,  height: 'med' },
    { id: 'proc_peaks',     cat: 'Processes', label: 'Busiest Moments',          on: true, colSpan: 4,  height: 'med' },
    { id: 'proc_svcs',      cat: 'Processes', label: 'Services Breakdown',       on: true, colSpan: 8,  height: 'med' },
    { id: 'proc_mem_map',   cat: 'Processes', label: 'Where memory goes',        on: true, colSpan: 4,  height: 'med' },
    { id: 'proc_table',     cat: 'Processes', label: 'Running Processes Table',  on: true, colSpan: 12, height: 'tall' },
  ],
  diagnostics: [
    { id: 'diag_net_ov',      cat: 'Diagnostics', label: 'Network Diagnostics Overview',       on: true, colSpan: 12, height: 'short' },
    { id: 'diag_health_ov',   cat: 'Diagnostics', label: 'Network Health & Latency Diagnostics',on: true, colSpan: 12, height: 'short' },
    { id: 'diag_lat_alerts',  cat: 'Diagnostics', label: 'Active Latency & Bufferbloat Alerts',on: true, colSpan: 6,  height: 'med' },
    { id: 'diag_link_alerts', cat: 'Diagnostics', label: 'Active Wi-Fi Link & Retry Alerts',   on: true, colSpan: 6,  height: 'med' },
    { id: 'diag_lat_inc',     cat: 'Diagnostics', label: 'Recent Latency Incidents',           on: true, colSpan: 6,  height: 'med' },
    { id: 'diag_link_inc',    cat: 'Diagnostics', label: 'Recent Link & Retry Incidents',      on: true, colSpan: 6,  height: 'med' },
    { id: 'diag_doctor',      cat: 'Diagnostics', label: 'Lookout Mxv Doctor & Probes',        on: true, colSpan: 12, height: 'med' },
  ],
  wifi: [
    { id: 'wifi_links',    cat: 'Wi-Fi & Repeater', label: 'Uplink & AP Cards',            on: true, colSpan: 12, height: 'short' },
    { id: 'wifi_repeater', cat: 'Wi-Fi & Repeater', label: 'Repeater Mode & Nearby Scan',  on: true, colSpan: 12, height: 'short' },
    { id: 'wifi_5',        cat: 'Wi-Fi & Repeater', label: '5 GHz Radio Card',             on: true, colSpan: 6,  height: 'tall' },
    { id: 'wifi_24',       cat: 'Wi-Fi & Repeater', label: '2.4 GHz Radio Card',           on: true, colSpan: 6,  height: 'tall' },
    { id: 'wifi_cov',      cat: 'Wi-Fi & Repeater', label: 'Coverage by Room',             on: true, colSpan: 12, height: 'short' },
    { id: 'wifi_devs',     cat: 'Wi-Fi & Repeater', label: 'Devices on Wi-Fi',             on: true, colSpan: 12, height: 'med' },
  ],
  device: [
    { id: 'dev_rt',         cat: 'Device Detail', label: 'Realtime Traffic',                  on: true, colSpan: 6,  height: 'med',   tabs: ['overview'] },
    { id: 'dev_hist',       cat: 'Device Detail', label: 'Traffic History',                   on: true, colSpan: 6,  height: 'med',   tabs: ['overview'] },
    { id: 'dev_24h',        cat: 'Device Detail', label: 'Last 24 Hours',                     on: true, colSpan: 6,  height: 'short', tabs: ['overview'] },
    { id: 'dev_stats',      cat: 'Device Detail', label: 'Device Statistics',                 on: true, colSpan: 6,  height: 'med',   tabs: ['overview'] },
    { id: 'dev_now',        cat: 'Device Detail', label: 'Using now',                         on: true, colSpan: 6,  height: 'med',   tabs: ['overview'] },
    { id: 'dev_apps',       cat: 'Device Detail', label: 'Top Applications',                  on: true, colSpan: 6,  height: 'med',   tabs: ['overview'] },
    { id: 'dev_top_apps',   cat: 'Device Detail', label: 'Top Applications (Summary)',        on: true, colSpan: 6,  height: 'med',   tabs: ['apps'] },
    { id: 'dev_live_apps',  cat: 'Device Detail', label: 'Live Applications (Now)',           on: true, colSpan: 6,  height: 'med',   tabs: ['apps'] },
    { id: 'dev_apps_tbl',   cat: 'Device Detail', label: 'Applications Table',                on: true, colSpan: 12, height: 'med',   tabs: ['apps'] },
    { id: 'dev_doms_top',   cat: 'Device Detail', label: 'Top Root Domains',                  on: true, colSpan: 6,  height: 'med',   tabs: ['domains'] },
    { id: 'dev_doms_live',  cat: 'Device Detail', label: 'Live Domains (Now)',                on: true, colSpan: 6,  height: 'med',   tabs: ['domains'] },
    { id: 'dev_doms_tbl',   cat: 'Device Detail', label: 'Root Domains Table',                on: true, colSpan: 12, height: 'med',   tabs: ['domains'] },
    { id: 'dev_dests_top',  cat: 'Device Detail', label: 'Top Destinations',                  on: true, colSpan: 6,  height: 'med',   tabs: ['destinations'] },
    { id: 'dev_dests_live', cat: 'Device Detail', label: 'Live Destinations (Now)',           on: true, colSpan: 6,  height: 'med',   tabs: ['destinations'] },
    { id: 'dev_dests_tbl',  cat: 'Device Detail', label: 'Destinations Table',                on: true, colSpan: 12, height: 'med',   tabs: ['destinations'] },
    { id: 'dev_top_flows',  cat: 'Device Detail', label: 'Top Flows',                         on: true, colSpan: 6,  height: 'med',   tabs: ['live'] },
    { id: 'dev_live_flows', cat: 'Device Detail', label: 'Live Flows (Now)',                  on: true, colSpan: 6,  height: 'med',   tabs: ['live'] },
    { id: 'dev_flows_tbl',  cat: 'Device Detail', label: 'Flows Table',                       on: true, colSpan: 12, height: 'med',   tabs: ['live'] },
    { id: 'dev_live_act',   cat: 'Device Detail', label: 'Live Activity',                     on: true, colSpan: 12, height: 'tall',  tabs: ['live'] },
    { id: 'dev_diag',       cat: 'Device Detail', label: 'Device Link & Latency Diagnostics', on: true, colSpan: 12, height: 'short', tabs: ['overview'] },
    { id: 'dev_blk',        cat: 'Device Detail', label: 'Block Apps Used by This Device',    on: true, colSpan: 12, height: 'med',   tabs: ['apps'] },
    { id: 'dev_ctl',        cat: 'Device Detail', label: 'Device Controls',                   on: true, colSpan: 8,  height: 'med',   tabs: ['overview'] },
    { id: 'dev_cap',        cat: 'Device Detail', label: 'Live Flow & DNS Capture',           on: true, colSpan: 4,  height: 'short', tabs: ['overview', 'live'] },
  ],
  appblock: [
    { id: 'blk_active',  cat: 'Block Applications', label: 'Active Apps',            on: true, colSpan: 4, height: 'med' },
    { id: 'blk_popular', cat: 'Block Applications', label: 'Popular / General Apps', on: true, colSpan: 4, height: 'med' },
    { id: 'blk_cats',    cat: 'Block Applications', label: 'App Categories',         on: true, colSpan: 4, height: 'med' },
  ],
  settings: [
    { id: 'set_info',     cat: 'Settings', label: 'Device Info',                on: true, colSpan: 12, height: 'short' },
    { id: 'set_upd',      cat: 'Settings', label: 'Updates',                    on: true, colSpan: 12, height: 'short' },
    { id: 'set_theme',    cat: 'Settings', label: 'Appearance & Theme',         on: true, colSpan: 12, height: 'med' },
    { id: 'set_host',     cat: 'Settings', label: 'Hostname, Timezone & LEDs',  on: true, colSpan: 12, height: 'med' },
    { id: 'set_browser',  cat: 'Settings', label: 'This Browser',               on: true, colSpan: 12, height: 'short' },
    { id: 'set_ifroles',  cat: 'Settings', label: 'Interface Roles',            on: true, colSpan: 12, height: 'med' },
    { id: 'set_dns',      cat: 'Settings', label: 'DNS & Network Links',        on: true, colSpan: 12, height: 'short' },
    { id: 'set_storage',  cat: 'Settings', label: 'Storage',                    on: true, colSpan: 12, height: 'short' },
    { id: 'set_rec',      cat: 'Settings', label: 'Recording',                  on: true, colSpan: 12, height: 'short' },
    { id: 'set_dashauth', cat: 'Settings', label: 'Dashboard Access',           on: true, colSpan: 12, height: 'short' },
    { id: 'set_ssh',      cat: 'Settings', label: 'Router SSH',                 on: true, colSpan: 12, height: 'short' },
    { id: 'set_allow',    cat: 'Settings', label: 'Allowed Domains',            on: true, colSpan: 12, height: 'short' },
    { id: 'set_blk',      cat: 'Settings', label: 'Blocked Devices',            on: true, colSpan: 12, height: 'short' },
    { id: 'set_appblk',   cat: 'Settings', label: 'App Blocking',               on: true, colSpan: 12, height: 'short' },
    { id: 'set_remote',   cat: 'Settings', label: 'Remote Access',              on: true, colSpan: 12, height: 'short' },
    { id: 'set_cloud',    cat: 'Settings', label: 'Cloud Sync',                 on: true, colSpan: 12, height: 'short' },
    { id: 'set_backup',   cat: 'Settings', label: 'Backup & Restore',           on: true, colSpan: 12, height: 'short' },
    { id: 'set_svcrst',   cat: 'Settings', label: 'Service Restarts',           on: true, colSpan: 12, height: 'short' },
    { id: 'set_danger',   cat: 'Settings', label: 'Danger Zone',                on: true, colSpan: 12, height: 'short' },
    { id: 'set_setup',    cat: 'Settings', label: 'Setup & Reset',              on: true, colSpan: 12, height: 'short' },
  ],
};
const _BUILTIN_IDS = new Set();
Object.values(PAGE_WIDGETS).forEach(arr => (arr || []).forEach(w => { if (w && w.id) _BUILTIN_IDS.add(w.id); }));
const _INS_VALID = new Set((PAGE_WIDGETS.insights || []).map(w => w.id));
const _MAP_VALID = new Set((PAGE_WIDGETS.map || []).map(w => w.id));
const _DYN_SUFFIX_RE = /^device_.*_(?:all_\d+d(?:_\d+_d)?|\d+_[dh]|\d+d_\d+_d.*)$/i;
const normWidgetId = id => {
  const s = String(id || '');
  if (!s || _BUILTIN_IDS.has(s) || (typeof PORTABLE_IDS !== 'undefined' && PORTABLE_IDS.has(s))) return s;
  if (_DYN_SUFFIX_RE.test(s)) return s.replace(/_(?:all_\d+d(?:_\d+_d)?|\d+_[dh]|\d+d_\d+_d.*)$/i, '');
  return s;
};
const _DEV_TAB_MAP = new Map((PAGE_WIDGETS.device || []).map(w => [w.id, new Set(w.tabs || [])]));
const _DEVICES_ALLOWED = new Set((PAGE_WIDGETS.devices || []).map(w => w.id));
const _DUP_INS_SLUGS = new Set(['insights_active_blocked_apps', 'insights_popular_general_apps', 'insights_app_categories', 'insights_active_apps', 'insights_isp_uptime_score', 'insights_daily_uptime_ping', 'insights_evenings_ping', 'insights_outages_incidents', 'insights_when_devices_are_online', 'insights_active_time', 'insights_time_in_apps']);
const _DUP_MAP_SLUGS = new Set(['map_app_categories', 'map_popular_general_apps', 'map_active_apps', 'map_active_blocked_apps', 'map_time_in_apps']);
const _LEGACY_DEV_SLUG_MAP = {
  device_top_root_domains: 'dev_doms_top',
  device_live_domains_now: 'dev_doms_live',
  device_root_domains_dns_lookups: 'dev_doms_tbl',
  device_top_destinations: 'dev_dests_top',
  device_live_destinations_now: 'dev_dests_live',
  device_destinations: 'dev_dests_tbl',
  device_live_activity: 'dev_live_act',
  settings_v2SetupResetCard: 'set_setup',
  settings_this_browser: 'set_browser',
};
const sanitizeLayouts = layouts => {
  if (!layouts || Array.isArray(layouts) || typeof layouts !== 'object') {
    return { cleaned: {}, changed: Array.isArray(layouts) };
  }
  const out = {};
  let changed = false;
  for (const [k, v] of Object.entries(layouts)) {
    // Drop legacy unscoped device / device:<subtab> keys (strict device:<mac>:<subtab> only!)
    if (k === 'device' || (k.startsWith('device:') && !/^device:[0-9a-f:]{17}:[a-z_]+$/i.test(k))) { changed = true; continue; }
    if (!Array.isArray(v)) continue;
    // Strip empty device:<mac>:flows keys (redirected alias for :live)
    const isFlowsKey = /^device:[0-9a-f:]{17}:flows$/i.test(k);
    if (isFlowsKey && !v.length) { changed = true; continue; }
    const outKey = isFlowsKey ? k.replace(/:flows$/i, ':live') : k;
    if (outKey !== k) changed = true;
    const isDevSub = outKey.startsWith('device:');
    const rawSub = isDevSub ? (outKey.slice(outKey.lastIndexOf(':') + 1) || 'overview').toLowerCase() : '';
    const devSub = (rawSub === 'live_activity' || rawSub === 'flows') ? 'live' : rawSub === 'doms' ? 'domains' : rawSub === 'dests' ? 'destinations' : rawSub;
    const seen = new Set();
    const cleaned = Array.isArray(out[outKey]) ? out[outKey].slice() : [];
    cleaned.forEach(x => seen.add(x.id));
    for (const w of v) {
      if (!w || !w.id) { changed = true; continue; }
      let id = _LEGACY_DEV_SLUG_MAP[w.id] || String(w.id);
      if (id !== w.id) changed = true;
      // Migrate alpha26 dev_24h -> "dev" truncation bug
      if (id === 'dev') {
        if (isDevSub && devSub === 'overview') { id = 'dev_24h'; changed = true; }
        else { changed = true; continue; }
      }
      // Strip duplicate title-slugged insights_* / map_* entries
      if (_DUP_INS_SLUGS.has(id) || _DUP_MAP_SLUGS.has(id)) { changed = true; continue; }
      if (outKey === 'insights' && id.startsWith('insights_') && !_INS_VALID.has(id)) { changed = true; continue; }
      if (outKey === 'map' && id.startsWith('map_') && !_MAP_VALID.has(id) && !(typeof PORTABLE_IDS !== 'undefined' && PORTABLE_IDS.has(id))) { changed = true; continue; }
      const norm = normWidgetId(id);
      if (norm && norm !== id) { id = norm; changed = true; }
      if (_LEGACY_DEV_SLUG_MAP[id]) { id = _LEGACY_DEV_SLUG_MAP[id]; changed = true; }
      // Drop leaked settings_v2SetupResetCard or duplicate slugged settings_*
      if (outKey === 'settings' && id === 'settings_v2SetupResetCard') { id = 'set_setup'; changed = true; }
      // Strip foreign dev_*/device_* IDs and auto-leaked blk_* IDs from Client Devices list layout
      if (outKey === 'devices' && (id.startsWith('dev_') || id.startsWith('device_')) && !_DEVICES_ALLOWED.has(id)) {
        changed = true; continue;
      }
      if (outKey === 'devices' && id.startsWith('blk_') && w.xPage !== true) {
        changed = true; continue;
      }
      // Strictly scope device:<mac>:<subtab> entries to their own sub-tab
      if (isDevSub) {
        if (devSub === 'overview' && (/^device_(?:destinations|root_domains|domains|dests|doms|live_activity)/i.test(id) || id.startsWith('dev_dests_') || id.startsWith('dev_doms_') || id === 'dev_live_act')) {
          changed = true; continue;
        }
        if (_DEV_TAB_MAP.has(id) && !_DEV_TAB_MAP.get(id).has(devSub)) { changed = true; continue; }
        if (devSub === 'apps' && id.startsWith('blk_')) { changed = true; continue; }
        if (id.startsWith('blk_') && typeof DEVICE_PORTABLE_IDS !== 'undefined' && !DEVICE_PORTABLE_IDS.has(id)) { changed = true; continue; }
      }
      // Deduplicate legacy blocked_ev into blk_active so only ONE Active Blocked Apps card renders!
      if (id === 'blocked_ev') { id = 'blk_active'; changed = true; }
      if (seen.has(id)) { changed = true; continue; }
      seen.add(id);
      cleaned.push({ ...w, id });
    }
    // Migrate untouched default Wi-Fi pairings (6+6 or 4+6 -> 12+12 full-width 3-up Uplink/5G/2.4G + Repeater below)
    if (outKey === 'wifi') {
      const wr = cleaned.find(x => x.id === 'wifi_repeater');
      const wl = cleaned.find(x => x.id === 'wifi_links');
      if (wr && wl && !wr.sSet && !wl.sSet && Number(wr.colSpan) === 6 && (Number(wl.colSpan) === 4 || Number(wl.colSpan) === 6)) {
        wl.colSpan = 12;
        wr.colSpan = 12;
        changed = true;
      }
    }
    if (cleaned.length > 0) out[outKey] = cleaned;
    else changed = true;
  }
  return { cleaned: out, changed };
};
let _builtinLabels = null;
const getBuiltinLabelMap = () => {
  if (_builtinLabels) return _builtinLabels;
  _builtinLabels = new Map();
  Object.values(PAGE_WIDGETS).forEach(arr => (arr || []).forEach(w => { if (w && w.id && w.label) _builtinLabels.set(w.id, w.label); }));
  (typeof PORTABLE_WIDGET_DEFS !== 'undefined' ? PORTABLE_WIDGET_DEFS : []).forEach(w => { if (w && w.id && w.label && !_builtinLabels.has(w.id)) _builtinLabels.set(w.id, w.label); });
  return _builtinLabels;
};
const resolveWidgetLabel = (id, fallback) => getBuiltinLabelMap().get(id) || fallback || id;
const compactWidgetList = arr => {
  if (!Array.isArray(arr)) return arr;
  const bl = getBuiltinLabelMap();
  return arr.map(w => {
    if (!w || !w.id) return w;
    const item = { id: w.id, on: w.on !== false, colSpan: Number(w.colSpan) || 12, height: w.height || 'med' };
    if (w.hSet) item.hSet = true;
    if (w.sSet) item.sSet = true;
    if (w.xPage) item.xPage = true;
    if (w.label && w.label !== w.id && !bl.has(w.id) && !/All \d+d/i.test(w.label)) item.label = w.label;
    return item;
  });
};
const pruneOffCrossPage = (key, arr) => {
  if (!Array.isArray(arr)) return arr;
  const baseVid = key === 'overview' ? 'overview'
    : key.startsWith('device:') ? 'device'
    : key.startsWith('processes:') ? 'processes'
    : key;
  const nativeIds = new Set(((PAGE_WIDGETS && PAGE_WIDGETS[baseVid]) || []).map(w => w.id));
  return arr.filter(w => {
    if (!w || !w.id) return false;
    // Prune any non-native cross-page widget left toggled OFF (no ghost { id, on: false } rows!)
    if (!nativeIds.has(w.id) && w.on === false) return false;
    return true;
  });
};
const compactPrefsForSave = p => {
  const cp = { ...p, version: 14, updatedAt: Number(p.updatedAt) || Date.now() };
  cp.widgets = compactWidgetList(pruneOffCrossPage('overview', p.widgets || []));
  const san = sanitizeLayouts(p.layouts).cleaned;
  const outL = {};
  for (const [k, v] of Object.entries(san)) {
    const pruned = pruneOffCrossPage(k, v);
    if (pruned.length) outL[k] = compactWidgetList(pruned);
  }
  cp.layouts = outL;
  return cp;
};
const DEFAULT_PREFS = {
  version: 14, updatedAt: 0, autoRefresh: true, refreshInterval: 5, accent: 'blue', themePreset: 'ocean',
  primaryColor: null, secondaryColor: null, layouts: {},
  widgets: PAGE_WIDGETS.overview.map(({ id, label, on, colSpan, height }) => ({ id, label, on, colSpan, height })),
};
const loadLocalPrefs = () => {
  try {
    const p = JSON.parse(localStorage.getItem('lookout_ui_prefs_v14') || 'null');
    if (p && p.version >= 14 && Array.isArray(p.widgets) && p.widgets.length) {
      p.layouts = sanitizeLayouts(p.layouts).cleaned;
      p.updatedAt = Number(p.updatedAt) || 0;
      return p;
    }
    const old = JSON.parse(localStorage.getItem('lookout_ui_prefs_v13') || localStorage.getItem('lookout_ui_prefs_v12') || localStorage.getItem('lookout_ui_prefs_v11') || 'null');
    if (old && typeof old === 'object') {
      const m = JSON.parse(JSON.stringify(DEFAULT_PREFS));
      if (old.autoRefresh != null) m.autoRefresh = old.autoRefresh;
      if (old.refreshInterval) m.refreshInterval = old.refreshInterval;
      if (old.themePreset) m.themePreset = old.themePreset;
      if (old.primaryColor) m.primaryColor = old.primaryColor;
      if (old.secondaryColor) m.secondaryColor = old.secondaryColor;
      return m;
    }
  } catch (e) {}
  return JSON.parse(JSON.stringify(DEFAULT_PREFS));
};
const saveLocalPrefs = p => { try { localStorage.setItem('lookout_ui_prefs_v14', JSON.stringify(p)); } catch (e) {} };
let _prefsSyncing = false;
let _prefsSaving = false;
async function loadPrefs(fromForeground) {
  if (!fromForeground) { V2.prefs = loadLocalPrefs(); applyThemeColors(V2.prefs); }
  if (_prefsSyncing || _prefsSaving) return;
  _prefsSyncing = true;
  try {
    const r = await call('x', 'ui_prefs');
    if (_prefsSaving) return;
    const local = V2.prefs || loadLocalPrefs();
    const sVer = Number(r && r.version) || 0;
    const sTs = Number(r && r.updatedAt) || 0;
    const lVer = Number(local && local.version) || 0;
    const lTs = Number(local && local.updatedAt) || 0;
    if (r && sVer >= 14 && Array.isArray(r.widgets) && r.widgets.length) {
      const san = sanitizeLayouts(r.layouts);
      r.layouts = san.cleaned;
      r.updatedAt = sTs;
      const adoptServer = !fromForeground || !lTs || sTs > lTs || sVer > lVer;
      if (adoptServer) {
        V2.prefs = r; saveLocalPrefs(r); applyThemeColors(r);
        if (san.changed && !_prefsSaving) { try { await call('x', 'v2_ui_prefs_save', r); } catch (_) {} }
      }
    } else if (r && typeof r === 'object' && !fromForeground) {
      const m = loadLocalPrefs();
      if (r.themePreset && !m.themePreset) m.themePreset = r.themePreset;
      if (r.primaryColor && !m.primaryColor) m.primaryColor = r.primaryColor;
      if (r.secondaryColor && !m.secondaryColor) m.secondaryColor = r.secondaryColor;
      m.layouts = {};
      V2.prefs = m; saveLocalPrefs(m);
    }
  } catch (e) { console.warn('[v2] ui_prefs load failed:', e && e.message || e); }
  finally { _prefsSyncing = false; }
  applyPageLayout(activeLayoutView());
}
function withLayoutLock(containerEl, renderFn) {
  if (!containerEl) { if (renderFn) renderFn(); return; }
  const prevVis = containerEl.style.visibility;
  containerEl.style.visibility = 'hidden';
  try { if (renderFn) renderFn(); }
  finally { containerEl.style.visibility = prevVis || ''; }
}
function clearDragGhosts() {
  activeDrag = null;
  document.querySelectorAll('.dragging, .drag-over, .v2-drag-over').forEach(x => x.classList.remove('dragging', 'drag-over', 'v2-drag-over'));
}
async function savePrefs(p, opt = {}) {
  clearDragGhosts();
  p.version = 14;
  p.updatedAt = Date.now();
  p.layouts = sanitizeLayouts(p.layouts).cleaned;
  const compacted = compactPrefsForSave(p);
  V2.prefs = p; saveLocalPrefs(compacted); applyThemeColors(p);
  if (opt.rerender !== false) applyPageLayout(activeLayoutView());
  _prefsSaving = true;
  try {
    const bytes = (() => { try { return JSON.stringify(compacted).length; } catch (_) { return 0; } })();
    const res = await call('x', 'v2_ui_prefs_save', compacted);
    if (!res || res.ok === false) throw new Error((res && res.error) || 'save_failed');
    if (opt.toast) toast(opt.toast);
  } catch (e) {
    const status = e && e.status ? `HTTP ${e.status} ` : '';
    const why = (e && (e.code || e.message)) || 'error';
    const bytes = (() => { try { return JSON.stringify(compacted).length; } catch (_) { return 0; } })();
    console.warn(`[v2] server ui_prefs save failed (${bytes} B):`, status + why, e);
    toast(`Saved locally (sync failed: ${status}${why})`, 'bad');
  } finally {
    _prefsSaving = false;
  }
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !V2.editingLayout) loadPrefs(true);
});
async function resetAllLayouts() {
  if (!confirm('Reset dashboard and all page layouts back to defaults? Theme and privacy preferences will be kept.')) return;
  const cur = V2.prefs || DEFAULT_PREFS;
  const fresh = JSON.parse(JSON.stringify(DEFAULT_PREFS));
  fresh.autoRefresh = cur.autoRefresh !== false;
  fresh.refreshInterval = cur.refreshInterval || 5;
  fresh.themePreset = cur.themePreset || 'ocean';
  fresh.primaryColor = cur.primaryColor || null;
  fresh.secondaryColor = cur.secondaryColor || null;
  fresh.accent = cur.accent || 'blue';
  fresh.layouts = {};
  fresh.updatedAt = Date.now();
  // Purge ALL Lookout/v2 layout & widget localStorage keys while preserving theme, privacy, and session keys
  try {
    const rmKeys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && /^(?:lookout_ui_prefs|lookout_layout|lookout_v2_layout|v2_layout|v2_prefs)/i.test(k)) rmKeys.push(k);
    }
    rmKeys.forEach(k => localStorage.removeItem(k));
  } catch (e) {}
  // Unmount every portable/injected widget DOM node across ALL pages (keeping native dev_blk inner columns)
  document.querySelectorAll('.v2-bento-zone[data-bento-portable], .v2-portable-slot, .v2-portable-card, [data-portable-id], [data-owner-key]').forEach(el => {
    if (el.closest && el.closest('.v2-ab-cols[data-native-ab="1"]')) return;
    el.remove();
  });
  document.querySelectorAll('[data-layout-synced], [data-portable-sig], [data-v2-dnd-page]').forEach(el => {
    delete el.dataset.layoutSynced;
    delete el.dataset.portableSig;
    delete el.dataset.v2DndPage;
  });
  V2._portableSig = {}; V2._subnavSig = '';
  V2.editingLayout = false; layoutDirty = false; document.body.classList.remove('v2-editing');
  V2.prefs = fresh;
  await savePrefs(fresh, { toast: 'All layouts reset to defaults', rerender: false });
  const curVid = activeLayoutView();
  if (curVid === 'overview') renderOverviewTop();
  else if (curVid === 'processes' || curVid === 'diagnostics' || curVid === 'appblock') openToolPage(curVid, true, true);
  else applyPageLayout(curVid);
  syncHeaderLayoutIcons();
}
const activeLayoutView = () => {
  // Always normalize from location.hash (never location.pathname like /map!)
  const rh = parseHash();
  if (rh) {
    if (rh.view === 'dash') return 'overview';
    if (rh.view === 'ins') return 'insights';
    if (rh.view === 'flows') return 'live';
    if (rh.view === 'map') return 'map';
    if (rh.view === 'logs') return 'usage';
    if (rh.view === 'wifimgmt' || rh.view === 'radios' || rh.view === 'wifi' || rh.view === 'channels') return 'wifi';
    if (rh.view === 'lan') return 'lan';
    if (rh.view === 'clients') return rh.mac ? 'device' : 'devices';
    if (rh.view === 'tools' && rh.toolSlug === 'processes') return 'processes';
    if (rh.view === 'tools' && rh.toolSlug === 'diagnostics') return 'diagnostics';
    if (rh.view === 'tools' && rh.toolSlug === 'appblock') return 'appblock';
    if (rh.view === 'settings') return 'settings';
  }
  if (curView === 'ins') return 'insights';
  if (curView === 'flows') return 'live';
  if (curView === 'map') return 'map';
  if (curView === 'logs') return 'usage';
  if (curView === 'wifimgmt' || curView === 'radios') return 'wifi';
  if (curView === 'lan') return 'lan';
  if (curView === 'clients') {
    return ((window.V2_IN_DEVICE_DETAIL && window.V2_IN_DEVICE_DETAIL()) || /^#devices\/[0-9a-f:]{17}/i.test(location.hash)) ? 'device' : 'devices';
  }
  if (curView === 'tools' && curToolSlug === 'processes') return 'processes';
  if (curView === 'tools' && curToolSlug === 'diagnostics') return 'diagnostics';
  if (curView === 'tools' && curToolSlug === 'appblock') return 'appblock';
  if (['settings', 'backup', 'sync', 'remote'].includes(curView)) return 'settings';
  if (curView === 'dash') return 'overview';
  return 'none';
};
const SKIP_CHROME_SEL = '.lk-pghd, .v2-tools-back, .v2-proc-subtabs, .dirbar, .devtabs, .v2-dev-topbar, .v2-set-back, #v2BackTools, #sBack, #sTitle, .pfwarn, [data-pf-banner="1"], .pfhist-hd, .pf-mxv-bar, [data-wid="diag_cap_bar"], .v2-diag-cmdbar, [data-diag-cmdbar="1"], nav, header';
const SEMANTIC_RULES = {
  insights: [
    ['ins_up', /isp uptime|uptime.*score/i],
    ['ins_daily', /daily.*uptime|uptime.*ping/i],
    ['ins_eve', /evening/i],
    ['ins_out', /outage|incident/i],
    ['ins_online', /when devices are online/i],
    ['ins_act', /active time/i],
    ['ins_apps', /time in apps/i],
    ['ins_data', /data used/i],
  ],
  device: [
    ['dev_rt', /realtime traffic|real-time traffic/i],
    ['dev_hist', /traffic history/i],
    ['dev_24h', /last 24 hours/i],
    ['dev_stats', /device statistics|overview/i],
    ['dev_now', /^using now$/i],
    ['dev_apps', /top applications|applications \(|live applications/i],
    ['dev_diag', /link.*latency|diagnostics/i],
    ['dev_blk', /block apps used by this device/i],
    ['dev_ctl', /device controls|privacy & mode/i],
    ['dev_cap', /live flow|packet capture/i],
  ],
  wifi: [
    ['wifi_5', /\b5\s*ghz\b/i],
    ['wifi_24', /\b2\.4\s*ghz\b/i],
    ['wifi_cov', /coverage by room/i],
    ['wifi_devs', /devices on wi-fi/i],
  ],
  map: [
    ['map_hero', /home country|from home/i],
    ['map_world', /world|connections map/i],
    ['map_who', /who carries/i],
    ['map_top', /top countries/i],
    ['map_own', /who runs/i],
    ['map_place', /placement/i],
  ],
  usage: [
    ['usage_sum', /daily usage|daily totals|summary|download/i],
    ['usage_devs', /^events$|device usage|devices/i],
  ],
};
const PORTABLE_WIDGET_DEFS = [
  // Overview
  { id: 'speedtest',        cat: 'Dashboard',    label: 'Speedtest',                           colSpan: 4,  height: 'med' },
  { id: 'metrics',          cat: 'Dashboard',    label: 'System Metrics',                      colSpan: 4,  height: 'short' },
  { id: 'map',              cat: 'Dashboard',    label: 'Top Countries',                       colSpan: 4,  height: 'short' },
  { id: 'quick',            cat: 'Dashboard',    label: 'Quick Actions',                       colSpan: 4,  height: 'short' },
  // Insights
  { id: 'ins_up',           cat: 'Insights',     label: 'ISP Uptime & Score',                  colSpan: 4,  height: 'short' },
  { id: 'ins_daily',        cat: 'Insights',     label: 'Daily Uptime & Ping',                 colSpan: 8,  height: 'med' },
  { id: 'ins_eve',          cat: 'Insights',     label: 'Evenings ping',                       colSpan: 6,  height: 'med' },
  { id: 'ins_out',          cat: 'Insights',     label: 'Outages & Incidents',                 colSpan: 6,  height: 'med' },
  { id: 'ins_online',       cat: 'Insights',     label: 'When Devices Are Online',             colSpan: 12, height: 'med' },
  { id: 'ins_act',          cat: 'Insights',     label: 'Active time',                         colSpan: 6,  height: 'med' },
  { id: 'ins_apps',         cat: 'Insights',     label: 'Time in apps',                        colSpan: 6,  height: 'med' },
  // Map (real data-only cards — full 3D globe canvas & placements table stay on #map where they render faithfully)
  { id: 'map_hero',         cat: 'Map',          label: 'Home Country KPI Summary',            colSpan: 4,  height: 'short' },
  { id: 'map_who',          cat: 'Map',          label: 'Who Carries It',                      colSpan: 4,  height: 'med' },
  { id: 'map_top',          cat: 'Map',          label: 'Top Countries Table',                 colSpan: 4,  height: 'med' },
  { id: 'map_own',          cat: 'Map',          label: 'Who Runs the Servers',                colSpan: 4,  height: 'med' },
  // Diagnostics
  { id: 'diag_lat_alerts',  cat: 'Diagnostics',  label: 'Active Latency & Bufferbloat Alerts', colSpan: 6,  height: 'med' },
  { id: 'diag_link_alerts', cat: 'Diagnostics',  label: 'Active Wi-Fi Link & Retry Alerts',    colSpan: 6,  height: 'med' },
  { id: 'diag_lat_inc',     cat: 'Diagnostics',  label: 'Recent Latency Incidents',            colSpan: 6,  height: 'med' },
  { id: 'diag_link_inc',    cat: 'Diagnostics',  label: 'Recent Link & Retry Incidents',       colSpan: 6,  height: 'med' },
  // Processes
  { id: 'proc_cpu_ov',      cat: 'Processes',    label: 'Processor Overview',                  colSpan: 6,  height: 'short' },
  { id: 'proc_mem_ov',      cat: 'Processes',    label: 'Memory Overview',                     colSpan: 6,  height: 'short' },
  { id: 'proc_cores',       cat: 'Processes',    label: 'Per-Core Load',                       colSpan: 4,  height: 'short' },
  { id: 'proc_split',       cat: 'Processes',    label: 'CPU Time Split',                      colSpan: 4,  height: 'short' },
  { id: 'proc_mem_avail',   cat: 'Processes',    label: 'Available Memory',                    colSpan: 4,  height: 'short' },
  { id: 'proc_slab',        cat: 'Processes',    label: 'Kernel Slab & Conntrack',             colSpan: 4,  height: 'short' },
  { id: 'proc_usb',         cat: 'Processes',    label: 'USB Storage & Overlay',               colSpan: 4,  height: 'short' },
  // Network & System
  { id: 'uplink',           cat: 'Network',      label: 'Active Uplink & SSIDs',               colSpan: 6,  height: 'short' },
  { id: 'lan_if',           cat: 'Network',      label: 'LAN Interfaces',                      colSpan: 4,  height: 'short' },
  { id: 'vpn_sum',          cat: 'Network',      label: 'VPN Status',                          colSpan: 4,  height: 'short' },
  { id: 'fw_sum',           cat: 'Network',      label: 'Firewall & Offload',                  colSpan: 4,  height: 'short' },
  { id: 'storage_sum',      cat: 'System',       label: 'Storage & Swap',                      colSpan: 6,  height: 'short' },
  // App Blocking
  { id: 'blocked_ev',       cat: 'App Blocking', label: 'Active Block Rules',                  colSpan: 4,  height: 'short' },
  { id: 'blk_active',       cat: 'App Blocking', label: 'Active Apps',                         colSpan: 4,  height: 'med' },
  { id: 'blk_popular',      cat: 'App Blocking', label: 'Popular / General Apps',              colSpan: 4,  height: 'med' },
  { id: 'blk_cats',         cat: 'App Blocking', label: 'App Categories',                      colSpan: 4,  height: 'med' },
];
const PORTABLE_IDS = new Set(PORTABLE_WIDGET_DEFS.map(w => w.id));
function getInsData() {
  return (window.LK_INS && window.LK_INS.data && window.LK_INS.data())
    || (window.LK_MAP && window.LK_MAP.data && window.LK_MAP.data())
    || (window.LOOKOUT_MODEL && window.LOOKOUT_MODEL.ins && window.LOOKOUT_MODEL.ins.data)
    || V2.insData || null;
}
let insFetchBusy = null;
async function ensureInsData() {
  const cur = getInsData();
  if (cur && Date.now() - (V2._insAt || 0) < 60000) return cur;
  if (insFetchBusy) return insFetchBusy;
  const loader = window.LOOKOUT_MODEL && window.LOOKOUT_MODEL.ins && window.LOOKOUT_MODEL.ins.load;
  if (!loader) return cur;
  insFetchBusy = loader({ map: true, maxAge: 60000 }).then(st => {
    if (st && st.data) { V2.insData = st.data; V2._insAt = Date.now(); }
    return getInsData();
  }).catch(() => getInsData()).finally(() => { insFetchBusy = null; });
  return insFetchBusy;
}
function computeInsSummary(raw) {
  const daysObj = (raw && raw.days) || {};
  const keys = Object.keys(daysObj).sort().slice(-30);
  const out = [];
  let sumP = 0, sumN = 0, sumL = 0, eveP = 0, eveN = 0, okDays = 0, slowDays = 0, activeMin = 0;
  const appAgg = {};
  for (const k of keys) {
    const x = daysObj[k] || {};
    const p = Array.isArray(x.p) ? x.p : [];
    const pn = Array.isArray(x.pn) ? x.pn : [];
    const pl = Array.isArray(x.pl) ? x.pl : [];
    let dp = 0, dn = 0, dl = 0, peak = null;
    for (let h = 0; h < 24; h++) {
      const a = Number(p[h]) || 0, n = Number(pn[h]) || 0, l = Number(pl[h]) || 0;
      dp += a; dn += n; dl += l; sumP += a; sumN += n; sumL += l;
      if (h >= 18 && h <= 23) { eveP += a; eveN += n; }
      if (n > 0) { const avg = a / n; if (peak == null || avg > peak) peak = avg; }
    }
    const avgDay = dn > 0 ? dp / dn : null;
    if (dn > 0) { if (peak != null && peak > 80) slowDays++; else okDays++; }
    out.push({ k, avg: avgDay, peak, has: (dn + dl) > 0, slow: peak != null && peak > 80 });
    if (x.am && typeof x.am === 'object') {
      Object.values(x.am).forEach(v => { activeMin += Number(v) || 0; });
    }
    if (x.aa && typeof x.aa === 'object') {
      Object.entries(x.aa).forEach(([name, mins]) => { appAgg[name] = (appAgg[name] || 0) + (Number(mins) || 0); });
    }
  }
  const outages = Array.isArray(raw && raw.out) ? raw.out : [];
  const recOut = outages.slice(-30);
  // Extract real per-device active app seconds from ins.json: days[k].dev[mac].s = { appName: seconds }
  const appSecs = {};
  for (const k of keys) {
    const x = daysObj[k] || {};
    if (x.dev && typeof x.dev === 'object') {
      Object.values(x.dev).forEach(dv => {
        const sm = dv && dv.s;
        if (sm && typeof sm === 'object') {
          Object.entries(sm).forEach(([name, sec]) => {
            if (!name || name[0] === '~') return;
            appSecs[name] = (appSecs[name] || 0) + (Number(sec) || 0);
          });
        }
      });
    }
    if (x.aa && typeof x.aa === 'object') {
      Object.entries(x.aa).forEach(([name, mins]) => {
        if (!name || name[0] === '~') return;
        appSecs[name] = (appSecs[name] || 0) + (Number(mins) || 0) * 60;
      });
    }
  }
  // Exact insights.js active-time calculation: days[k].dev[mac].s (skip ~bulk), scaled to 7d when >= 7 days
  const activeDs = keys.map(k => daysObj[k] || {}).filter(x => Object.keys(x.dev || {}).length || (Array.isArray(x.pn) && x.pn.some(v => v > 0)));
  const scaleK = activeDs.length >= 7 ? 7 / activeDs.length : 1;
  const perMacSec = {};
  activeDs.forEach(x => {
    const devObj = (x && x.dev && typeof x.dev === 'object') ? x.dev : {};
    Object.entries(devObj).forEach(([mac, dv]) => {
      const sm = dv && dv.s;
      if (!sm || typeof sm !== 'object') return;
      Object.entries(sm).forEach(([a, sec]) => {
        if (a === '~bulk') return;
        perMacSec[mac] = (perMacSec[mac] || 0) + (Number(sec) || 0) * scaleK;
      });
    });
  });
  const activeRows = Object.values(perMacSec).filter(v => v >= 60);
  const activeSec = activeRows.reduce((s, v) => s + v, 0);
  const activeDevCount = activeRows.length;
  const fmtHm = sec => { const m = Math.round(sec / 60); return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 >= 6 ? ' ' + (m % 60) + ' m' : ''}` : `${m} min`; };
  const activeLabel = activeSec >= 60 ? fmtHm(activeSec) : (activeMin >= 60 ? fmtHm(activeMin * 60) : '0 h');
  const activeHrsCalc = Math.round(((activeSec >= 60 ? activeSec / 3600 : activeMin / 60)) * 10) / 10;
  const topApps = Object.entries(appSecs).filter(([, v]) => v >= 60).sort((a, b) => b[1] - a[1]).slice(0, 6);
  return {
    days: out, avgMs: sumN ? Math.round(sumP / sumN) : null,
    eveMs: eveN ? Math.round(eveP / eveN) : null,
    lossPct: (sumN + sumL) ? ((sumL / (sumN + sumL)) * 100).toFixed(1) : '0.0',
    okDays, slowDays, withData: out.filter(d => d.has).length,
    outCount: recOut.length, outages: recOut.slice(-4).reverse(),
    activeHrs: activeHrsCalc, activeSec, activeLabel, activeDevCount, topApps,
  };
}
function computeMapSummary(raw) {
  const now = (raw && raw.now) || {};
  const homeCc = String((raw && raw.home_cc) || 'IN').toUpperCase();
  const cMap = { ...((now.cc && typeof now.cc === 'object') ? now.cc : ((now.c && typeof now.c === 'object') ? now.c : {})) };
  const oMap = { ...((now.org && typeof now.org === 'object') ? now.org : ((now.o && typeof now.o === 'object') ? now.o : {})) };
  // Merge aggregated days[k].geo.{c,o} when live now.* maps are empty
  const hasC = Object.values(cMap).some(v => Number(v) > 0);
  const hasO = Object.values(oMap).some(v => Number(v) > 0);
  if ((!hasC || !hasO) && raw && raw.days && typeof raw.days === 'object') {
    Object.values(raw.days).slice(-30).forEach(dy => {
      const g = dy && dy.geo;
      if (!g) return;
      if (!hasC && g.c && typeof g.c === 'object') Object.entries(g.c).forEach(([k, v]) => { cMap[k] = (cMap[k] || 0) + (Number(v) || 0); });
      if (!hasO && g.o && typeof g.o === 'object') Object.entries(g.o).forEach(([k, v]) => { oMap[k] = (oMap[k] || 0) + (Number(v) || 0); });
    });
  }
  const tot = Object.values(cMap).reduce((s, v) => s + (Number(v) || 0), 0);
  const realCtry = Object.entries(cMap).filter(([cc, v]) => /^[A-Z]{2}$/.test(cc) && v > 0).sort((a, b) => b[1] - a[1]);
  const homeV = Number(cMap[homeCc]) || 0;
  const abroadV = realCtry.filter(([cc]) => cc !== homeCc).reduce((s, [, v]) => s + v, 0) + (Number(cMap['?A']) || 0);
  const unV = (Number(cMap['?N']) || 0) + (Number(cMap['?U']) || 0) + (Number(cMap['--']) || 0) + (Number(cMap['?M']) || 0);
  const ispV = Math.min(Number(now.ai) || 0, homeV);
  const restV = Math.max(0, homeV - ispV);
  const oTot = Object.values(oMap).reduce((s, v) => s + (Number(v) || 0), 0) || tot || 1;
  const own = Object.entries(oMap).filter(([k, v]) => v > 0 && k !== '~').sort((a, b) => b[1] - a[1]).slice(0, 5);
  return { homeCc, homeOrg: (raw && raw.home_org) || '', tot, oTot, homeV, ispV, restV, abroadV, unV, realCtry, own };
}
function renderPortableWidget(id) {
  const realId = id === 'map_kpi' ? 'map_hero' : id;
  if (!PORTABLE_IDS.has(realId)) return '';
  const base = buildWidgetHtml(realId);
  if (base) return base;
  const def = PORTABLE_WIDGET_DEFS.find(w => w.id === realId);
  const title = def ? def.label : realId;
  const D = (window.LK && window.LK.D && window.LK.D()) || null;
  const pf = (window.LK_PERF && window.LK_PERF.data && window.LK_PERF.data()) || null;
  const linkBtn = (nav, tool, lbl) => tool
    ? `<button type="button" class="btn" data-v2tool="${esc(tool)}">${esc(lbl)}</button>`
    : `<button type="button" class="btn" data-v2nav="${esc(nav)}">${esc(lbl)}</button>`;
  if (realId.startsWith('ins_')) {
    const raw = getInsData();
    const s = computeInsSummary(raw);
    const r = D && D.wan ? D.wan : {};
    const liveMs = r.latency_ms && r.latency_ms.wan != null ? `${Math.round(r.latency_ms.wan)} ms` : (s.avgMs != null ? `${s.avgMs} ms` : '—');
    if (realId === 'ins_up') {
      const upPct = s.withData ? Math.max(0, Math.round(((s.withData - Math.min(s.outCount, s.withData)) / s.withData) * 100)) : (r.up === false ? 0 : 100);
      return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('purple', 'chart')}ISP Uptime &amp; Score</h3>${linkBtn('ins', '', 'Insights')}</div><div class="v2-met-grid v2-met-2x2"><div class="v2-met-item"><span>Uptime</span><b>${upPct}%</b></div><div class="v2-met-item"><span>Avg Ping</span><b>${esc(liveMs)}</b></div><div class="v2-met-item"><span>Clean Days</span><b>${s.okDays}/${s.withData || 0}</b></div><div class="v2-met-item"><span>Outages</span><b>${s.outCount}</b></div></div></div>`;
    }
    if (realId === 'ins_daily') {
      const maxAvg = Math.max(25, ...s.days.slice(-14).map(d => d.avg || 0)) * 1.15;
      const bars = s.days.slice(-14).map(d => {
        const h = d.avg != null ? Math.min(100, Math.max(12, Math.round((d.avg / maxAvg) * 100))) : 7;
        const col = !d.has ? 'var(--line)' : d.slow ? 'var(--v2-amber)' : 'var(--v2-green)';
        const bg = !d.has ? col : `linear-gradient(to top, color-mix(in srgb, ${col} 62%, transparent), ${col})`;
        return `<span title="${esc(d.k)}: ${d.avg != null ? Math.round(d.avg) + ' ms' : 'no data'}" style="flex:1;height:${h}%;min-height:4px;background:${bg};border-radius:999px;transition:height 180ms ease;"></span>`;
      }).join('');
      return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('purple', 'chart')}Daily Uptime &amp; Ping</h3>${linkBtn('ins', '', 'Insights')}</div>${bars ? `<div class="lk-mini-bars">${bars}</div><div class="small muted lk-tabnum">${s.okDays} clean · ${s.slowDays} slow · avg ${s.avgMs != null ? s.avgMs + ' ms' : liveMs}</div>` : `<div class="small muted">Avg ping: <b class="lk-tabnum">${esc(liveMs)}</b> · Collecting daily bars.</div>`}</div>`;
    }
    if (realId === 'ins_eve') {
      const eveDays = s.days.slice(-10).filter(d => d.avg != null);
      const lkc = window.LK_CHARTS;
      let spark = '';
      if (eveDays.length >= 2 && lkc) {
        const mx = Math.max(20, ...eveDays.map(d => d.avg)) * 1.15;
        const pts = eveDays.map((d, i) => [(i / (eveDays.length - 1)) * 180, 34 - (d.avg / mx) * 28]);
        const c = 'var(--v2-accent,#6366f1)';
        spark = `<svg class="lk-eve-spark" viewBox="0 0 180 38" preserveAspectRatio="none" aria-hidden="true"><defs>${lkc.gradDef('v2EveG', c, 0.25, 0)}</defs><path d="${lkc.areaPath(pts, 36, { minY: 2, maxY: 36 })}" fill="url(#v2EveG)"/><path d="${lkc.monotonePath(pts, { minY: 2, maxY: 36 })}" fill="none" style="stroke:${c}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linecap="round"/>${lkc.liveDot(pts[pts.length - 1][0], pts[pts.length - 1][1], c, 2.8)}</svg>`;
      }
      return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('purple', 'pulse')}Evenings ping</h3>${linkBtn('ins', '', 'Insights')}</div>${spark}<div class="v2-met-grid"><div class="v2-met-item"><span>Evening Avg</span><b class="lk-tabnum">${s.eveMs != null ? s.eveMs + ' ms' : liveMs}</b></div><div class="v2-met-item"><span>Now</span><b class="lk-tabnum">${esc(liveMs)}</b></div><div class="v2-met-item"><span>Packet Loss</span><b class="lk-tabnum">${esc(s.lossPct)}%</b></div></div></div>`;
    }
    if (realId === 'ins_out') {
      const rows = s.outages.map(o => `<div class="v2-kv-row"><span class="k">${esc(o[2] || 'Drop')}</span><span class="v small">${o[1] && o[0] ? Math.max(1, Math.round((o[1] - o[0]) / 60)) + ' min' : '—'}</span></div>`).join('');
      return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('amber', 'pulse')}Outages &amp; Incidents</h3>${linkBtn('ins', '', 'Insights')}</div>${rows ? `<div class="v2-kv-list">${rows}</div>` : `<div class="small muted"><b>0 outages</b> recorded in the last 30 days.</div>`}</div>`;
    }
    if (realId === 'ins_online') {
      const devs = (D && Array.isArray(D.devices)) ? D.devices : [];
      const onCnt = devs.filter(d => !d.offline).length;
      const totCnt = devs.length + ((D && Array.isArray(D.offline)) ? D.offline.length : 0);
      const hrLoads = Array(24).fill(0);
      Object.values((raw && raw.days) || {}).slice(-7).forEach(dy => {
        if (dy && dy.ah && Array.isArray(dy.ah)) dy.ah.forEach((v, h) => { if (h < 24) hrLoads[h] += Number(v) || 0; });
      });
      let bestH = -1, bestV = 0;
      hrLoads.forEach((v, h) => { if (v > bestV) { bestV = v; bestH = h; } });
      const peakLbl = bestH >= 0 ? `${String(bestH).padStart(2, '0')}:00` : '—';
      return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('blue', 'devices')}When Devices Are Online</h3>${linkBtn('ins', '', 'Insights')}</div><div class="v2-met-grid"><div class="v2-met-item"><span>Online Now</span><b>${onCnt}</b></div><div class="v2-met-item"><span>Total Devices</span><b>${totCnt || devs.length}</b></div><div class="v2-met-item"><span>Active 24h</span><b>${s.activeHrs || 0}h</b></div><div class="v2-met-item"><span>Busiest Hr</span><b>${peakLbl}</b></div></div></div>`;
    }
    if (realId === 'ins_act') {
      return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('teal', 'clock')}Active time</h3>${linkBtn('ins', '', 'Insights')}</div><div class="v2-met-grid"><div class="v2-met-item"><span>Total Devs</span><b>${s.activeDevCount || 0}</b></div><div class="v2-met-item"><span>Active Time</span><b>${esc(s.activeLabel || '0 h')}</b></div></div></div>`;
    }
    if (realId === 'ins_apps') {
      const fmtDurHM = sec => { const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60); return h ? `${h} h ${m} m` : `${Math.max(1, m)} m`; };
      const rows = s.topApps.map(([n, sec]) => `<div class="v2-kv-row"><span class="k" style="display:inline-flex;align-items:center;gap:6px;">${appIconBadge(n)}${esc(n)}</span><span class="v nowrap">${fmtDurHM(sec)}</span></div>`).join('');
      const fallback = (D?.dns?.apps || []).slice(0, 5).map(a => {
        const nm = Array.isArray(a) ? a[0] : (a && (a.name || a.app));
        const cnt = Array.isArray(a) ? a[1] : (a && (a.devices || a.clients || 1));
        if (!nm) return '';
        return `<div class="v2-kv-row"><span class="k" style="display:inline-flex;align-items:center;gap:6px;">${appIconBadge(nm)}${esc(nm)}</span><span class="v nowrap">${cnt} dev${cnt === 1 ? '' : 's'}</span></div>`;
      }).filter(Boolean).join('');
      return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('purple', 'chart')}Time in apps</h3>${linkBtn('ins', '', 'Insights')}</div>${(rows || fallback) ? `<div class="v2-kv-list">${rows || fallback}</div>` : '<div class="small muted">No app duration data recorded yet.</div>'}</div>`;
    }
    return '';
  }
  if (realId.startsWith('map_')) {
    const raw = getInsData();
    const ms = computeMapSummary(raw);
    const mp = V2.mapPreview || { countries: [] };
    if (realId === 'map_hero') {
      const pctH = ms.tot ? Math.round((ms.homeV / ms.tot) * 100) : null;
      const pctA = ms.tot ? Math.round((ms.abroadV / ms.tot) * 100) : null;
      const pctU = ms.tot ? Math.round((ms.unV / ms.tot) * 100) : null;
      if (ms.tot > 0) {
        return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('teal', 'globe')}Home Country (${esc(ms.homeCc)})</h3>${linkBtn('map', '', 'Map')}</div><div class="v2-met-grid"><div class="v2-met-item"><span>Stays Home</span><b>${pctH}%</b></div><div class="v2-met-item"><span>Abroad</span><b>${pctA}%</b></div><div class="v2-met-item"><span>Countries</span><b>${ms.realCtry.length}</b></div><div class="v2-met-item"><span>Unplaced</span><b>${pctU}%</b></div></div></div>`;
      }
      const ccs = mp.countries || [];
      return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('teal', 'globe')}Home Country</h3>${linkBtn('map', '', 'Map')}</div>${ccs.length ? `<div class="v2-kv-list">${ccs.slice(0, 4).map(c => `<div class="v2-kv-row"><span class="k">${esc(c.label || c.cc)}</span><span class="v">${c.pct != null ? c.pct + '%' : (c.count || 0)}</span></div>`).join('')}</div>` : '<div class="small muted">No geo samples yet today.</div>'}</div>`;
    }
    if (realId === 'map_who') {
      const tot = ms.tot || 1;
      const rows = ms.tot > 0 ? [
        [ms.homeOrg ? `Inside ${ms.homeOrg}` : 'Inside ISP', Math.round((ms.ispV / tot) * 100), 'var(--accent)'],
        [`Rest of ${ms.homeCc}`, Math.round((ms.restV / tot) * 100), 'var(--v2-teal)'],
        ['Abroad', Math.round((ms.abroadV / tot) * 100), 'var(--v2-amber)'],
        ['Unplaced', Math.round((ms.unV / tot) * 100), 'var(--line)'],
      ].map(([k, pc, col]) => `<div style="display:grid;grid-template-columns:1fr auto;gap:4px;font-size:12px;"><span>${esc(k)}</span><b>${pc}%</b><div style="grid-column:1/-1;height:5px;border-radius:99px;background:var(--track);overflow:hidden;"><i style="display:block;height:100%;width:${Math.max(pc, 1)}%;background:${col};"></i></div></div>`).join('') : '';
      return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('teal', 'globe')}Who Carries It</h3>${linkBtn('map', '', 'Map')}</div>${rows ? `<div style="display:grid;gap:8px;">${rows}</div>` : '<div class="small muted">Waiting for carrier breakdown samples.</div>'}</div>`;
    }
    if (realId === 'map_top') {
      const ccs = (mp.countries || []);
      const list = ms.realCtry.length
        ? ms.realCtry.slice(0, 5).map(([cc, v]) => `<div class="v2-kv-row"><span class="k">${ccBadge({ cc })}</span><span class="v">${Math.round((v / ms.tot) * 100)}%</span></div>`).join('')
        : ccs.slice(0, 5).map(c => `<div class="v2-kv-row"><span class="k">${ccBadge(c)}</span><span class="v">${c.pct != null ? c.pct + '%' : (c.count || 0)}</span></div>`).join('');
      return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('teal', 'globe')}Top Countries</h3>${linkBtn('map', '', 'Map')}</div>${list ? `<div class="v2-kv-list">${list}</div>` : '<div class="small muted">No country traffic measured yet.</div>'}</div>`;
    }
    if (realId === 'map_own') {
      if (window.LK_MAP && typeof window.LK_MAP.renderOperatorsCard === 'function') {
        const shared = window.LK_MAP.renderOperatorsCard({ actionHtml: linkBtn('map', '', 'Map') });
        if (shared) return shared;
      }
      const list = ms.own.map(([k, v]) => `<div class="v2-kv-row"><span class="k">${esc(k)}</span><span class="v">${Math.round((v / (ms.oTot || ms.tot || 1)) * 100)}%</span></div>`).join('');
      return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('teal', 'globe')}Who Runs the Servers</h3>${linkBtn('map', '', 'Map')}</div>${list ? `<div class="v2-kv-list">${list}</div>` : '<div class="small muted">No server operator samples yet.</div>'}</div>`;
    }
    return '';
  }
  if (realId.startsWith('diag_')) {
    const dg = (D && D.diagnostics) || {};
    const isLatCode = c => /wan|ping|lat|bloat|loss|jitter|dns/i.test(String(c || ''));
    const isInc = realId.includes('_inc');
    const isLink = realId.includes('link');
    const activeAll = [
      ...(Array.isArray(dg.active) ? dg.active : []),
      ...(Array.isArray(dg.alerts) ? dg.alerts : []),
      ...(D && Array.isArray(D.alerts) ? D.alerts : []),
      ...((D && Array.isArray(D.devices) ? D.devices : []).flatMap(d => (d.diag && Array.isArray(d.diag.issues) ? d.diag.issues : []).map(iss => ({ code: iss.code, title: `${d._c ? d._c.label : (d.name || d.mac)}: ${iss.title || iss.detail || iss.code}`, detail: iss.detail || '' })))),
    ];
    const evsAll = Array.isArray(dg.events) ? dg.events : (Array.isArray(dg.incidents) ? dg.incidents : (D && Array.isArray(D.events) ? D.events.filter(e => /warn|lat|ping|retry|link|rate|drop|slow/i.test(String(e.kind || e.code || e.msg || ''))) : []));
    const items = (isInc ? evsAll : activeAll).filter(x => {
      const key = String(x.code || x.kind || x.title || x.text || '');
      const lat = isLatCode(key);
      return isLink ? !lat : lat;
    });
    const inDiagPage = curView === 'tools' && curToolSlug === 'diagnostics';
    const rightEl = inDiagPage
      ? `<span class="dim small">${items.length} ${isInc ? 'logged' : 'active'}</span>`
      : linkBtn('', 'diagnostics', 'Diagnostics');
    const emptyTxt = isInc
      ? (isLink ? 'No recent Wi-Fi rate drops or retry bursts logged.' : 'No recent latency incidents logged.')
      : (isLink ? 'No active Wi-Fi link or retry alerts.' : 'No active latency alerts.');
    const rows = items.slice(0, 5).map(a => `<div class="v2-kv-row"><span class="k">${esc(a.title || a.text || a.msg || a.code || 'Event')}</span><span class="v2-pill ${isInc ? 'gray' : 'amber'}">${esc(a.level || (isInc ? 'logged' : 'warn'))}</span></div>`).join('');
    return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('amber', 'pulse')}${esc(title)}</h3>${rightEl}</div>${rows ? `<div class="v2-kv-list">${rows}</div>` : `<div class="small muted">${emptyTxt}</div>`}</div>`;
  }
  if (realId.startsWith('proc_')) {
    const m = V2.metrics || {};
    const cpu = pf?.cpu?.total != null ? `${Math.round(pf.cpu.total)}%` : (m.cpu_pct != null ? `${m.cpu_pct}%` : '—');
    const mem = m.mem_total_kb ? `${Math.round((m.mem_used_kb || 0) / 1024)} / ${Math.round(m.mem_total_kb / 1024)} MB` : (pf?.mem?.total ? `${Math.round(((pf.mem.total - (pf.mem.avail || 0)) / 1048576))} / ${Math.round(pf.mem.total / 1048576)} MB` : '—');
    const avail = m.mem_avail_kb ? `${Math.round(m.mem_avail_kb / 1024)} MB` : (pf?.mem?.avail ? `${Math.round(pf.mem.avail / 1048576)} MB` : '—');
    const temp = m.temp_c != null ? `${Math.round(m.temp_c)} °C` : (pf?.temp_c != null ? `${Math.round(pf.temp_c)} °C` : '—');
    if (realId === 'proc_cores') {
      const cores = (pf && Array.isArray(pf.cpu_cores) && pf.cpu_cores.length)
        ? pf.cpu_cores
        : (Array.isArray(m.cpu_cores) && m.cpu_cores.length ? m.cpu_cores : null);
      if (cores) {
        const bars = cores.slice(0, 8).map((v, i) => {
          const pc = Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
          return `<div style="display:grid;grid-template-columns:52px 1fr 36px;align-items:center;gap:8px;font-size:12px;"><span>Core ${i}</span><div style="height:6px;border-radius:99px;background:var(--track);overflow:hidden;"><i style="display:block;height:100%;width:${Math.max(pc, 2)}%;background:var(--accent);"></i></div><b style="text-align:right;">${pc}%</b></div>`;
        }).join('');
        return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('blue', 'cpu')}Per-Core Load</h3>${linkBtn('', 'processes', 'Processes')}</div><div style="display:grid;gap:7px;">${bars}</div></div>`;
      }
      return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('blue', 'cpu')}Per-Core Load</h3>${linkBtn('', 'processes', 'Processes')}</div><div class="small muted">Per-core samples unavailable (${esc(cpu)} total).</div></div>`;
    }
    if (realId === 'proc_split') {
      const sp = (pf && pf.cpu_split) || {};
      const u = sp.user != null ? Math.round(sp.user) : null;
      const sy = sp.sys != null ? Math.round(sp.sys) : null;
      const iq = sp.irq != null ? Math.round(sp.irq) : null;
      const idl = sp.idle != null ? Math.round(sp.idle) : (u != null ? Math.max(0, 100 - (u || 0) - (sy || 0) - (iq || 0)) : null);
      const hasSplit = u != null || sy != null || iq != null;
      return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('blue', 'cpu')}CPU Time Split</h3>${linkBtn('', 'processes', 'Processes')}</div>${hasSplit
        ? `<div class="pfsplitbar" style="display:flex;height:8px;border-radius:99px;overflow:hidden;margin:6px 0 8px;background:var(--track);"><i style="flex:${Math.max(u || 0, 0.5)};background:#3B82F6"></i><i style="flex:${Math.max(sy || 0, 0.5)};background:#F59E0B"></i><i style="flex:${Math.max(iq || 0, 0.5)};background:#EC4899"></i><i style="flex:${Math.max(idl || 0, 1)};background:var(--track)"></i></div><div class="v2-met-grid"><div class="v2-met-item"><span>User</span><b>${u != null ? u + '%' : '—'}</b></div><div class="v2-met-item"><span>Sys</span><b>${sy != null ? sy + '%' : '—'}</b></div><div class="v2-met-item"><span>IRQ</span><b>${iq != null ? iq + '%' : '—'}</b></div><div class="v2-met-item"><span>Idle</span><b>${idl != null ? idl + '%' : '—'}</b></div></div>`
        : `<div class="small muted">Sampling CPU breakdown… (${esc(cpu)} total)</div>`}</div>`;
    }
    const val = realId === 'proc_mem_ov'
      ? `<div class="v2-met-grid"><div class="v2-met-item"><span>Used</span><b>${esc(mem)}</b></div><div class="v2-met-item"><span>Available</span><b>${esc(avail)}</b></div></div>`
      : realId === 'proc_mem_avail'
        ? `<div class="v2-met-grid"><div class="v2-met-item"><span>Available</span><b>${esc(avail)}</b></div><div class="v2-met-item"><span>Cache</span><b>${m.mem_cached_kb != null ? Math.round(m.mem_cached_kb / 1024) + ' MB' : '—'}</b></div></div>`
        : realId === 'proc_slab'
          ? `<div class="v2-met-grid"><div class="v2-met-item"><span>Slab</span><b>${pf?.mem?.slab ? Math.round(pf.mem.slab / 1048576) + ' MB' : '—'}</b></div><div class="v2-met-item"><span>Conntrack</span><b>${pf?.conntrack?.count != null ? pf.conntrack.count : (m.conns != null ? m.conns : '—')}</b></div></div>`
          : realId === 'proc_usb'
            ? (() => {
                const st = V2.storage, mnts = (st && Array.isArray(st.mounts)) ? st.mounts : [];
                const ovSt = st && ((st.partitions && st.partitions.overlay) || mnts.find(x => x && (x.mount === '/overlay' || x.mount === '/rom/overlay')));
                const lkSt = st && ((st.partitions && st.partitions.lookout) || mnts.find(x => x && (x.mount === '/srv/lookout' || x.mount === '/mnt/sda1')));
                const ovFree = pf?.storage?.overlay?.free != null ? `${Math.round(pf.storage.overlay.free / 1048576)} MB` : (ovSt && ovSt.avail_kb != null ? fmtDecKb(ovSt.avail_kb) : '—');
                const usbFree = pf?.storage?.data?.free != null ? `${(pf.storage.data.free / 1073741824).toFixed(1)} GB` : (lkSt && lkSt.avail_kb != null ? fmtDecKb(lkSt.avail_kb) : '—');
                return `<div class="v2-met-grid"><div class="v2-met-item"><span>Overlay Free</span><b>${esc(ovFree)}</b></div><div class="v2-met-item"><span>USB Free</span><b>${esc(usbFree)}</b></div></div>`;
              })()
            : `<div class="v2-met-grid"><div class="v2-met-item"><span>CPU</span><b>${esc(cpu)}</b></div><div class="v2-met-item"><span>Temp</span><b>${esc(temp)}</b></div><div class="v2-met-item"><span>RAM</span><b>${esc(mem)}</b></div></div>`;
    return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('blue', 'cpu')}${esc(title)}</h3>${linkBtn('', 'processes', 'Processes')}</div>${val}</div>`;
  }
  return '';
}
function isChromeEl(el) {
  if (!el || el.nodeType !== 1) return true;
  if (el.matches && el.matches(SKIP_CHROME_SEL)) return true;
  if (el.querySelector && el.querySelector(':scope > .lk-pghd, :scope > .v2-tools-back, :scope > .v2-proc-subtabs')) return true;
  return false;
}
const _NO_FALLBACK_SLUG_PAGES = new Set(['overview', 'insights', 'map', 'usage', 'live', 'wifi', 'lan', 'processes', 'diagnostics', 'settings', 'devices']);
function semanticKeyFor(pageId, el, defs, usedKeys) {
  if (el.dataset.widgetKey) return el.dataset.widgetKey;
  if (el.dataset.wid) return el.dataset.wid;
  // Exact class-based Insights mapping (catches "100% online" .a-hero which has no <h2>!)
  if (pageId === 'insights' && el.classList) {
    const clsMap = [
      ['a-hero', 'ins_up'], ['a-days', 'ins_daily'], ['a-eve', 'ins_eve'],
      ['a-out', 'ins_out'], ['a-heat', 'ins_online'], ['a-act', 'ins_act'],
      ['a-apps', 'ins_apps'], ['a-data', 'ins_data'],
    ];
    for (const [cls, key] of clsMap) {
      if (el.classList.contains(cls) && !usedKeys.has(key)) return key;
    }
  }
  if (pageId === 'map' && el.classList) {
    const clsMap = [
      ['a-hero', 'map_hero'], ['a-globe', 'map_world'], ['a-who', 'map_who'],
      ['a-ctry', 'map_top'], ['a-own', 'map_own'], ['a-top', 'map_place'],
    ];
    for (const [cls, key] of clsMap) {
      if (el.classList.contains(cls) && !usedKeys.has(key)) return key;
    }
  }
  if (el.id === 'v2SysInfoCard') return 'set_info';
  if (el.id === 'sUpd') return 'set_upd';
  if (el.id === 'v2GeneralPrefs') return 'set_theme';
  if (el.id === 'v2SysHostCard') return 'set_host';
  if (el.id === 'sBrowser' || (pageId === 'settings' && el.querySelector && el.querySelector('#signout'))) return 'set_browser';
  if (el.id === 'v2NetProfCard') return 'set_ifroles';
  if (el.id === 'sDnsCard') return 'set_dns';
  if (pageId === 'settings') {
    if (el.querySelector && el.querySelector('#sStorage')) return 'set_storage';
    if (el.id === 'sRec') return 'set_rec';
    if (el.id === 'sDashAuth') return 'set_dashauth';
    if (el.id === 'sShell') return 'set_ssh';
    if (el.id === 'sAllow') return 'set_allow';
    if (el.id === 'sBlk') return 'set_blk';
    if (el.id === 'v2AppBlkLinkCard') return 'set_appblk';
    if (el.id === 'sRemoteC') return 'set_remote';
    if (el.querySelector && el.querySelector('#sCloud')) return 'set_cloud';
    if (el.id === 'v2BackupCard') return 'set_backup';
    if (el.id === 'v2SvcRstCard') return 'set_svcrst';
    if (el.id === 'v2DangerCard') return 'set_danger';
    if (el.id === 'v2SetupResetCard') return 'set_setup';
  }
  const hd = (el.querySelector('h2, h3, .lk-sec-hd b, .th b, .hhead b')?.textContent || '').trim();
  const rules = SEMANTIC_RULES[pageId] || [];
  for (const [k, rx] of rules) {
    if (!usedKeys.has(k) && rx.test(hd)) return k;
  }
  // Never generate <page>_<slugified_title> duplicate entries on pages with explicit schemas
  if (_NO_FALLBACK_SLUG_PAGES.has(pageId)) return '';
  const safeId = normWidgetId((el.id || hd.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24)));
  if (safeId && !usedKeys.has(`${pageId}_${safeId}`)) return `${pageId}_${safeId}`;
  return '';
}
function ensurePageWidgets(pageId, root) {
  const defs = PAGE_WIDGETS[pageId] || [];
  if (!defs.length || !root) return [];
  const usedKeys = new Set();
  // Clean up any accidentally-applied bento grid class on chrome parents from earlier alpha builds
  root.querySelectorAll('.v2-page-bento').forEach(p => {
    if ([...p.children].some(ch => isChromeEl(ch))) p.classList.remove('v2-page-bento', 'editing');
  });
  let cards = [...root.querySelectorAll('[data-widget-key], [data-wid]')].filter(el => {
    if (el.hidden || el.closest('[hidden]') || el.classList.contains('v2-sys-hidden')) return false;
    if (isChromeEl(el) || el.classList.contains('v2-portable-slot')) return false;
    // Never capture inner App Blocker columns (.v2-ab-cols) inside native dev_blk as top-level Device Detail widgets!
    if (pageId === 'device' && el.closest('.v2-ab-cols')) return false;
    // Never capture ANY #detail (Device Detail) or .v2-ab-cols descendant as a Client Devices list widget!
    if (pageId === 'devices' && (el.closest('#detail') || el.closest('.v2-ab-cols'))) return false;
    return true;
  });
  if (!cards.length) {
    cards = [...root.querySelectorAll('.card2, .card, .v2-wcard')].filter(el => {
      if (el.hidden || el.closest('[hidden]') || el.classList.contains('v2-sys-hidden')) return false;
      if (isChromeEl(el) || el.classList.contains('v2-portable-slot')) return false;
      if (pageId === 'devices' && (el.closest('#detail') || el.closest('.v2-ab-cols'))) return false;
      if (el.parentElement && el.parentElement.closest('.card2, .card, .v2-wcard')) return false;
      // Exclude device header & top navigation bar inside #detail
      if (el.classList.contains('lk-hero') || el.closest('.v2-dev-topbar, .lk-pghd, .dirbar, .devtabs')) return false;
      return true;
    });
  }
  const matched = [];
  cards.forEach(el => {
    const key = semanticKeyFor(pageId, el, defs, usedKeys);
    if (!key) return;
    usedKeys.add(key);
    el.dataset.wid = key;
    el.dataset.widgetKey = key;
    const def = defs.find(d => d.id === key);
    const hd = (el.querySelector('h2, h3, .lk-sec-hd b, .th b, .hhead b')?.textContent || '').trim();
    if (!el.dataset.wlbl) el.dataset.wlbl = def ? def.label : (hd || key);
    matched.push(el);
  });
  return matched;
}
function editBarHtml(pageId, wid, label, span, ht) {
  const nextH = ht === 'short' ? 'med' : ht === 'med' ? 'tall' : 'short';
  const hLbl = ht === 'short' ? 'Short' : ht === 'med' ? 'Med' : 'Tall';
  return `<span class="v2-drag-hdl v2-drag-handle w-drag" draggable="${V2.editingLayout ? 'true' : 'false'}" data-wdrag="${esc(wid)}" data-wpage="${esc(pageId)}" title="Drag to reorder">⋮⋮ ${esc(label)}</span>
    <span class="v2-sz-pills">
      ${[[3, '1/4'], [4, '1/3'], [6, '1/2'], [8, '2/3'], [12, 'Full']].map(([s, l]) => `<button type="button" class="${span === s ? 'on' : ''}" data-wsz="${esc(wid)}" data-wpage="${esc(pageId)}" data-span="${s}">${l}</button>`).join('')}
      <button type="button" data-wht="${esc(wid)}" data-wpage="${esc(pageId)}" data-ht="${nextH}" title="Cycle height">${hLbl}</button>
      <button type="button" class="v2-w-hide" data-whide="${esc(wid)}" data-wpage="${esc(pageId)}" title="Hide widget">×</button>
    </span>`;
}
function persistLayoutSoon(p) {
  layoutDirty = true;
  clearTimeout(V2._laySaveT);
  V2._laySaveT = setTimeout(() => {
    savePrefs(p || V2.prefs || DEFAULT_PREFS, { rerender: false });
    layoutDirty = false;
  }, 220);
}
function bindPageBentoDnD(container, pageId) {
  if (!container || container.dataset.v2DndPage === pageId) return;
  container.dataset.v2DndPage = pageId;
  let dragId = null;
  const doReorder = (srcId, targetId, targetCell) => {
    if (!srcId || !targetId || srcId === targetId) return;
    const p = V2.prefs || DEFAULT_PREFS;
    const list = getPageLayout(p, pageId);
    const from = list.findIndex(x => x.id === srcId);
    const to = list.findIndex(x => x.id === targetId);
    if (from >= 0 && to >= 0) {
      const [moved] = list.splice(from, 1);
      list.splice(to, 0, moved);
      const srcEl = container.querySelector(`[data-wid="${srcId}"], [data-widget-key="${srcId}"]`);
      if (srcEl && targetCell && srcEl.parentElement === targetCell.parentElement) {
        if (from < to) targetCell.parentElement.insertBefore(srcEl, targetCell.nextSibling);
        else targetCell.parentElement.insertBefore(srcEl, targetCell);
      }
      clearDragGhosts();
      applyPageLayout(pageId);
      persistLayoutSoon(p);
    }
  };
  container.addEventListener('dragstart', e => {
    if (!V2.editingLayout) return;
    if (e.target.closest && e.target.closest('button, a, input, select, textarea, .v2-sz-pills, .v2-resize-grip')) { e.preventDefault(); return; }
    const hdl = e.target.closest && e.target.closest('.w-drag, .v2-drag-handle');
    const cell = e.target.closest && e.target.closest('[data-wid], [data-widget-key]');
    if (!hdl && !cell) return;
    dragId = (hdl && hdl.dataset.wdrag) || (cell && (cell.dataset.wid || cell.dataset.widgetKey));
    if (!dragId) return;
    if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', dragId); } catch (_) {} }
    (cell || hdl?.closest('[data-wid], [data-widget-key]'))?.classList.add('dragging');
  });
  container.addEventListener('dragend', () => {
    clearDragGhosts();
    dragId = null;
  });
  container.addEventListener('dragover', e => {
    const cell = e.target.closest && e.target.closest('[data-wid], [data-widget-key]');
    const cid = cell && (cell.dataset.wid || cell.dataset.widgetKey);
    if (!V2.editingLayout || !dragId || !cell || cid === dragId) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    container.querySelectorAll('.drag-over,.v2-drag-over').forEach(x => { if (x !== cell) x.classList.remove('drag-over', 'v2-drag-over'); });
    cell.classList.add('drag-over', 'v2-drag-over');
  });
  container.addEventListener('drop', e => {
    const cell = e.target.closest && e.target.closest('[data-wid], [data-widget-key]');
    const targetId = cell && (cell.dataset.wid || cell.dataset.widgetKey);
    const srcId = dragId || (e.dataTransfer && e.dataTransfer.getData ? e.dataTransfer.getData('text/plain') : null);
    if (!V2.editingLayout || !srcId || !cell || targetId === srcId) return;
    e.preventDefault();
    cell.classList.remove('drag-over', 'v2-drag-over');
    doReorder(srcId, targetId, cell);
    dragId = null;
  });
  // Pointer-based drag fallback on .w-drag handle (touch & browsers where HTML5 DnD cancels!)
  container.addEventListener('pointerdown', e => {
    const hdl = e.target.closest && e.target.closest('.w-drag');
    if (V2.editingLayout && hdl && (e.pointerType === 'touch' || e.pointerType === 'pen')) {
      const srcCell = hdl.closest('[data-wid], [data-widget-key]');
      const srcId = hdl.dataset.wdrag || (srcCell && (srcCell.dataset.wid || srcCell.dataset.widgetKey));
      if (!srcId || !srcCell) return;
      e.preventDefault();
      srcCell.classList.add('dragging');
      let lastOver = null;
      const onMove = ev => {
        const el = document.elementFromPoint(ev.clientX, ev.clientY);
        const over = el && el.closest && el.closest('[data-wid], [data-widget-key]');
        if (lastOver && lastOver !== over) lastOver.classList.remove('drag-over', 'v2-drag-over');
        if (over && container.contains(over) && over !== srcCell) { over.classList.add('drag-over', 'v2-drag-over'); lastOver = over; }
        else lastOver = null;
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        const tid = lastOver && (lastOver.dataset.wid || lastOver.dataset.widgetKey);
        if (tid && tid !== srcId) doReorder(srcId, tid, lastOver);
        else clearDragGhosts();
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      return;
    }
    const grip = e.target.closest && e.target.closest('.w-resize');
    if (!V2.editingLayout || !grip) return;
    e.preventDefault(); e.stopPropagation();
    const wid = grip.dataset.wgrip, p = V2.prefs || DEFAULT_PREFS, list = getPageLayout(p, pageId);
    const w = list.find(x => x.id === wid), cell = grip.closest('[data-wid], [data-widget-key]');
    if (!w || !cell) return;
    const startX = e.clientX, startSpan = Number(w.colSpan) || 6;
    const colW = Math.max(40, (container.getBoundingClientRect().width || 1200) / 12), stops = [3, 4, 6, 8, 12];
    let curSpan = startSpan, resized = false;
    const onMove = ev => {
      const raw = startSpan + Math.round((ev.clientX - startX) / colW);
      const snap = stops.reduce((b, s) => Math.abs(s - raw) < Math.abs(b - raw) ? s : b, stops[0]);
      if (snap !== curSpan) {
        curSpan = snap; w.colSpan = snap; w.sSet = true; layoutDirty = true; resized = true;
        stops.forEach(s => cell.classList.toggle(`span-${s}`, s === snap));
        cell.style.setProperty('--v2-span', String(snap));
        cell.setAttribute('data-col-span', String(snap));
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (resized) { applyPageLayout(pageId); persistLayoutSoon(p); }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  });
}
function getOrCreatePortableZone(pageId, root) {
  let pz = root.querySelector(`.v2-bento-zone[data-bento-portable="${pageId}"]`);
  if (!pz) {
    pz = document.createElement('div');
    pz.className = 'v2-bento-zone';
    pz.dataset.bentoPage = pageId;
    pz.dataset.bentoPortable = pageId;
    pz.style.marginTop = '14px';
    root.appendChild(pz);
  }
  return pz;
}
const PAGE_ROOT_SELS = {
  insights: '#v-ins', live: '#v-flows', map: '#v-map', usage: '#v-logs',
  devices: '#v-clients', device: '#detail', wifi: '#v-radios', lan: '#v2LanBody',
  processes: '#v2ToolsBody', diagnostics: '#v2ToolsBody', appblock: '#v2ToolsBody', settings: '#sDetail',
};
let _portableFetchTs = {};
function ensurePortableData(list, pageId) {
  if (!Array.isArray(list) || !list.length || V2.editingLayout) return;
  const now = Date.now();
  const once = (key, ttl, fn) => {
    if (now - (_portableFetchTs[key] || 0) < ttl) return;
    _portableFetchTs[key] = now;
    Promise.resolve(fn()).then(() => {
      if (!V2.editingLayout && activeLayoutView() === pageId) applyPageLayout(pageId);
    }).catch(() => {});
  };
  const ids = list.filter(w => w.on !== false).map(w => String(w.id));
  if (ids.some(id => id === 'metrics' || id.startsWith('proc_')) && (!V2.metrics || !V2.metrics.mem_total_kb)) once('metrics', 10000, loadMetrics);
  if (ids.some(id => id === 'storage_sum' || id === 'proc_usb') && !V2.storage) once('storage', 12000, () => loadStorage(true));
  if (ids.some(id => id === 'lan_if') && (!V2.interfaces || !Array.isArray(V2.interfaces.interfaces) || !V2.interfaces.interfaces.length)) once('ifaces', 10000, () => loadInterfaces(true));
  if (ids.some(id => id.startsWith('ins_') || id.startsWith('map_')) && !getInsData()) once('ins', 30000, ensureInsData);
  if (ids.some(id => id.startsWith('blk_') || id === 'blocked_ev') && !V2.blocksLoaded) once('blocks', 10000, () => loadDeviceBlocks(true).then(() => { V2.blocksLoaded = true; }));
  if (ids.some(id => id.startsWith('proc_')) && window.LK_PERF && window.LK_PERF.poll) {
    const pfd = window.LK_PERF.data && window.LK_PERF.data();
    if (!pfd || !Array.isArray(pfd.cpu_cores) || !pfd.cpu_cores.length) once('perf', 10000, () => window.LK_PERF.poll());
  }
}
function clearForeignPortableZones(activeKey) {
  document.querySelectorAll('.v2-bento-zone[data-bento-portable]').forEach(pz => {
    if (pz.dataset.bentoPortable !== activeKey) pz.remove();
  });
}
function applyPageLayout(pageId, targetMac, targetSubtab) {
  const storeKey = layoutStorageKey(pageId, targetMac, targetSubtab);
  clearForeignPortableZones(storeKey);
  if (pageId === 'overview') {
    const p = V2.prefs || DEFAULT_PREFS;
    ensurePortableData(p.widgets || [], 'overview');
    return renderOverviewTop();
  }
  const rootSel = PAGE_ROOT_SELS[pageId];
  const root = rootSel ? document.querySelector(rootSel) : null;
  if (!root) return;
  if (pageId === 'settings') {
    root.classList.remove('v2-bento-host');
    root.classList.add('v2-bento-zone');
    root.dataset.bentoPage = 'settings';
  }
  syncHeaderLayoutIcons();
  const matched = ensurePageWidgets(pageId, root);
  const p = V2.prefs || DEFAULT_PREFS;
  const list = getPageLayout(p, pageId, targetMac, targetSubtab);
  ensurePortableData(list, pageId);
  const byId = new Map(list.map((w, idx) => [w.id, { ...w, idx }]));
  const normH = h => h === 'compact' ? 'short' : h === 'standard' ? 'med' : (['short', 'med', 'tall'].includes(h) ? h : 'med');
  const zones = new Set();
  const presentKeys = new Set();

  // Flatten legacy layout wrappers (.g2 on Insights/Map, .pfoverview/.pfkpis/.pfhist-grid/.pfrow/.pfside on Processes)
  // Note: on Wi-Fi keep #rBands intact so drawRadioBands() keeps updating it, just flatten .col.fw via v2-bento-zone!
  const unwrapCls = pageId === 'insights' || pageId === 'map'
    ? ['g2']
    : pageId === 'processes'
      ? ['pfoverview', 'pfkpis', 'pfhist-grid', 'pfrow', 'pfside']
      : [];
  if (unwrapCls.length) {
    matched.forEach(el => {
      let guard = 0;
      while (el.parentElement && guard++ < 3 && unwrapCls.some(c => el.parentElement.classList.contains(c)) && el.parentElement.parentElement) {
        const w = el.parentElement;
        w.parentElement.insertBefore(el, w);
      }
    });
    unwrapCls.forEach(c => {
      root.querySelectorAll('.' + c).forEach(w => { if (!w.children.length) w.remove(); });
    });
  }
  matched.forEach(el => {
    const wid = el.dataset.widgetKey || el.dataset.wid;
    // Belt-and-suspenders: never record Device Detail / App Blocker nodes inside Client Devices list layout
    if (pageId === 'devices' && !_DEVICES_ALLOWED.has(wid) && (el.closest('#detail') || el.closest('.v2-ab-cols') || wid.startsWith('blk_'))) return;
    presentKeys.add(wid);
    let cfg = byId.get(wid);
    if (!cfg) {
      if (pageId === 'devices' && !_DEVICES_ALLOWED.has(wid)) return;
      const lbl = el.dataset.wlbl || wid;
      const entry = { id: wid, label: lbl, on: true, colSpan: 12, height: 'med' };
      list.push(entry);
      cfg = { ...entry, idx: list.length - 1 };
      byId.set(wid, cfg);
    }
    el.classList.toggle('v2-whide', cfg.on === false);
    const sp = [3, 4, 6, 8, 12].includes(Number(cfg.colSpan)) ? Number(cfg.colSpan) : 12;
    const ht = normH(cfg.height);
    const par = (pageId === 'wifi' && el.parentElement && el.parentElement.id === 'rBands') ? el.parentElement.parentElement : el.parentElement;
    const safeZone = par && par !== root && !(par.matches && par.matches('.dirbar')) && ![...par.children].some(ch => ch.matches && ch.matches('.lk-pghd, .v2-tools-back, .v2-proc-subtabs, .dirbar, .devtabs, .v2-dev-topbar, .v2-set-back, #v2BackTools, #sBack, #sTitle, nav, header'));
    if (safeZone) {
      // Break legacy parent-grid traps (Insights/Map/Wi-Fi/Usage/Settings) when activating a Bento zone!
      if (par.style && par.style.display === 'contents') par.style.display = '';
      if (par.parentElement && par.parentElement !== root && !par.parentElement.classList.contains('v2-bento-zone')) {
        par.parentElement.classList.add('v2-bento-host');
      }
      if (par.parentElement === root && root.classList) {
        const col = root.querySelector(':scope > .col');
        if (col && col.contains(par)) col.classList.add('v2-bento-host');
      }
      par.classList.add('v2-bento-zone');
      par.dataset.bentoPage = pageId;
      par.classList.toggle('editing', !!V2.editingLayout);
      // Single source of truth: CSS custom property --v2-span so @media mobile queries always win!
      el.style.gridArea = '';
      el.style.gridRow = 'auto';
      el.style.setProperty('--v2-span', String(sp));
      el.style.order = String(cfg.idx);
      if (el.setAttribute) {
        el.setAttribute('data-col-span', String(sp));
        el.setAttribute('draggable', V2.editingLayout ? 'true' : 'false');
      }
      [3, 4, 6, 8, 12].forEach(s => el.classList.toggle(`span-${s}`, s === sp));
      const applyH = !!cfg.hSet || (pageId === 'map' && wid === 'map_world');
      if (applyH) {
        el.dataset.height = ht;
        if (cfg.hSet) el.dataset.hset = '1'; else delete el.dataset.hset;
        ['short', 'med', 'tall'].forEach(h => el.classList.toggle(`h-${h}`, h === ht));
      } else {
        delete el.dataset.height;
        delete el.dataset.hset;
        ['short', 'med', 'tall'].forEach(h => el.classList.remove(`h-${h}`));
      }
      zones.add(par);
    } else {
      if (par) { par.classList.remove('v2-bento-zone', 'v2-page-bento', 'editing'); }
      el.style.order = '';
      el.style.gridArea = '';
      el.style.gridRow = '';
      el.style.removeProperty('--v2-span');
      [3, 4, 6, 8, 12].forEach(s => el.classList.remove(`span-${s}`));
    }
    // Live Edit chrome ON/OFF (clean teardown with zero page refresh needed!)
    let bar = el.querySelector(':scope > .v2-edit-bar');
    const grip = el.querySelector(':scope > .v2-resize-grip');
    if (V2.editingLayout) {
      el.style.position = 'relative';
      if (!bar) { bar = document.createElement('div'); bar.className = 'v2-edit-bar'; el.insertBefore(bar, el.firstChild); }
      bar.innerHTML = editBarHtml(pageId, wid, resolveWidgetLabel(wid, cfg.label), sp, ht);
      bar.style.display = 'flex';
      let g = grip;
      if (!g) { g = document.createElement('div'); g.className = 'v2-resize-grip w-resize'; el.appendChild(g); }
      g.dataset.wgrip = wid; g.dataset.wpage = pageId;
      g.style.display = safeZone ? 'block' : 'none';
    } else {
      if (bar) bar.remove();
      if (grip) grip.remove();
      el.style.position = '';
      if (el.removeAttribute) el.removeAttribute('draggable');
    }
  });
  // Ensure any non-widget warning/heading children inside a .v2-bento-zone span full width instead of 1/12!
  // NEVER write inline gridArea='auto' (it expands to inline grid-column-start:auto which beats --v2-span!).
  zones.forEach(g => {
    [...g.children].forEach(ch => {
      if (!ch.dataset.widgetKey && !ch.dataset.wid && !ch.classList.contains('v2-portable-slot')) {
        ch.style.gridArea = '';
        ch.style.gridRow = '';
        ch.style.setProperty('--v2-span', '12');
      }
    });
  });

  // UNIFIED SINGLE .v2-bento-zone: merge portable widgets directly alongside native cards!
  // Remove any legacy separate data-bento-portable sibling containers (zero bottom gaps & true drag-anywhere!)
  root.querySelectorAll('.v2-bento-zone[data-bento-portable]').forEach(pz => pz.remove());
  const rawSub = pageId === 'device' ? (targetSubtab || getActiveDeviceSubtab()) : '';
  const devSub = (rawSub === 'live_activity' || rawSub === 'flows') ? 'live' : rawSub === 'doms' ? 'domains' : rawSub === 'dests' ? 'destinations' : rawSub;
  // Strictly purge ALL foreign portable & blk_* nodes inside #detail and #v-clients (EXCLUDING native dev_blk & its .v2-ab-cols children!)
  if (pageId === 'device') {
    root.querySelectorAll('[data-widget-key^="blk_"], [data-wid^="blk_"], [data-portable-id], .v2-portable-slot, .v2-portable-card').forEach(s => {
      if (s.dataset.widgetKey === 'dev_blk' || s.dataset.wid === 'dev_blk') return;
      if (s.closest && s.closest('.v2-ab-cols[data-native-ab="1"]')) return;
      if (s.dataset.ownerKey !== storeKey || s.dataset.subtab !== devSub) s.remove();
    });
  } else {
    root.querySelectorAll('[data-widget-key^="blk_"], [data-wid^="blk_"], [data-portable-id], .v2-portable-slot, .v2-portable-card').forEach(s => {
      if (pageId === 'devices' && s.closest && s.closest('#detail')) return;
      if (s.closest && s.closest('.v2-ab-cols[data-native-ab="1"]')) return;
      if (s.dataset.ownerKey && s.dataset.ownerKey !== storeKey) s.remove();
      else if (pageId === 'devices' && !s.dataset.ownerKey) s.remove();
    });
  }
  const primaryZone = (pageId === 'device'
    ? root.querySelector(`.v2-dev-tab-zone[data-dev-subtab="${rawSub}"]`) || root.querySelector(`.v2-dev-tab-zone[data-dev-subtab="${devSub}"]`) || root.querySelector('.v2-dev-tab-zone')
    : null) || [...zones][0] || root.querySelector('.v2-bento-zone') || null;
  const extras = list.filter(w => {
    if (w.on === false || !PORTABLE_IDS.has(w.id) || presentKeys.has(w.id)) return false;
    // Never mount portable duplicates of native Diagnostics 4-card suite while on Diagnostics page (prevents flicker & self-links!)
    if (pageId === 'diagnostics' && (w.id.startsWith('diag_lat_') || w.id.startsWith('diag_link_'))) return false;
    // Never mount CPU/Memory overview portable duplicates onto the Running Processes table tab
    if (pageId === 'processes' && (V2.procTab || 'cpu') === 'procs' && String(w.id).startsWith('proc_')) return false;
    if (pageId === 'device') {
      if (!DEVICE_PORTABLE_IDS.has(w.id)) return false;
      if (devSub === 'apps' && w.id.startsWith('blk_')) return false;
    }
    return true;
  });
  const dataVer = `${V2.editingLayout ? 1 : 0}|${V2.blocksLoaded ? 1 : 0}|${Object.keys(V2.blocks?.global || {}).length}|${Object.keys(V2.blocks?.devices || {}).length}|${V2._insAt || 0}|${V2.metrics?.ts || 0}|${V2.speedtest?.ts || 0}`;
  const nextPortableSig = `${storeKey}|${devSub}|${dataVer}|${extras.map(w => `${w.id}:${w.colSpan}:${normH(w.height)}:${list.findIndex(x => x.id === w.id)}`).join(',')}`;
  const curSlots = primaryZone ? [...primaryZone.querySelectorAll(':scope > .v2-portable-slot')] : [];
  const slotsMatch = !!primaryZone && !V2.editingLayout && primaryZone.dataset.portableSig === nextPortableSig
    && curSlots.length === extras.length
    && curSlots.every(s => s.dataset.ownerKey === storeKey && (pageId !== 'device' || s.dataset.subtab === devSub));
  if (!slotsMatch) {
    if (primaryZone) {
      primaryZone.querySelectorAll(':scope > .v2-portable-slot').forEach(s => s.remove());
      primaryZone.dataset.portableSig = nextPortableSig;
    }
    if (extras.length) {
      const targetZone = primaryZone || getOrCreatePortableZone(storeKey, root);
      if (targetZone.classList) targetZone.classList.add('v2-bento-zone');
      targetZone.dataset.bentoPage = pageId;
      targetZone.dataset.portableSig = nextPortableSig;
      if (targetZone !== primaryZone) targetZone.innerHTML = '';
      extras.forEach(w => {
        const html = renderPortableWidget(w.id);
        if (!html) return;
        const unifiedIdx = list.findIndex(x => x.id === w.id);
        const sp = [3, 4, 6, 8, 12].includes(Number(w.colSpan)) ? Number(w.colSpan) : 4;
        const ht = normH(w.height);
        const lbl = resolveWidgetLabel(w.id, w.label);
        const slot = document.createElement('div');
        slot.className = `v2-portable-slot span-${sp}${w.hSet ? ` h-${ht}` : ''}`;
        if (w.hSet) { slot.dataset.height = ht; slot.dataset.hset = '1'; }
        slot.dataset.wid = w.id; slot.dataset.widgetKey = w.id; slot.dataset.wlbl = lbl;
        slot.dataset.ownerKey = storeKey;
        if (pageId === 'device') slot.dataset.subtab = devSub;
        // Do NOT set slot.style.gridArea = 'auto' (that forces inline 1/12 track width!). Use --v2-span only.
        slot.style.gridArea = '';
        slot.style.gridRow = '';
        slot.style.setProperty('--v2-span', String(sp));
        slot.setAttribute('data-col-span', String(sp));
        slot.style.order = String(unifiedIdx >= 0 ? unifiedIdx : list.length);
        slot.style.position = V2.editingLayout ? 'relative' : 'static';
        slot.style.minWidth = '0';
        if (slot.setAttribute) slot.setAttribute('draggable', V2.editingLayout ? 'true' : 'false');
        if (V2.editingLayout) {
          slot.innerHTML = `<div class="v2-edit-bar" style="display:flex">${editBarHtml(pageId, w.id, lbl, sp, ht)}</div>${html}<div class="v2-resize-grip w-resize" data-wgrip="${esc(w.id)}" data-wpage="${esc(pageId)}" style="display:block"></div>`;
        } else {
          slot.innerHTML = html;
        }
        targetZone.appendChild(slot);
      });
      zones.add(targetZone);
    }
  } else if (extras.length && primaryZone) {
    zones.add(primaryZone);
  }
  // Physically sort direct widget children in every zone by unified `order` so DnD + CSS match 1:1
  zones.forEach(g => {
    const kids = [...g.children].filter(ch => ch.dataset && (ch.dataset.widgetKey || ch.dataset.wid));
    if (kids.length > 1) {
      kids.sort((a, b) => (Number(a.style && a.style.order) || 0) - (Number(b.style && b.style.order) || 0));
      kids.forEach(ch => g.appendChild(ch));
    }
    g.classList.toggle('editing', !!V2.editingLayout);
    if (V2.editingLayout) bindPageBentoDnD(g, pageId);
  });
}
const DEVICE_PORTABLE_IDS = new Set(['blk_active', 'blk_popular', 'blk_cats']);
function getActiveDeviceMac() {
  const m = (location.hash || '').match(/^#devices\/([0-9a-f:]{17})/i);
  if (m) return decodeURIComponent(m[1]).toLowerCase();
  const sel = document.querySelector('#detail [data-v2-mac]');
  return (sel && sel.dataset.v2Mac ? sel.dataset.v2Mac : '').toLowerCase();
}
function normDevSubtab(raw) {
  const s = String(raw || 'overview').toLowerCase().trim();
  if (s === 'doms' || s.includes('dom')) return 'domains';
  if (s === 'dest' || s === 'dests' || s.includes('dest')) return 'destinations';
  if (s === 'logs' || s.includes('log') || s.includes('conn')) return 'logs';
  if (s.includes('app')) return 'apps';
  if (s.includes('live') || s === 'flows') return 'live';
  if (s.includes('pres')) return 'presence';
  if (s.includes('hist') || s.includes('speed')) return 'history';
  return 'overview';
}
function getActiveDeviceSubtab() {
  // Prefer authoritative active .v2-dev-tab-zone attribute emitted by renderDetail()
  const zone = document.querySelector('#detail .v2-dev-tab-zone[data-dev-subtab]');
  if (zone && zone.dataset.devSubtab) return normDevSubtab(zone.dataset.devSubtab);
  const bar = document.querySelector('#detail .lk-dev-tabs[data-devtab-active]');
  if (bar && bar.dataset.devtabActive) return normDevSubtab(bar.dataset.devtabActive);
  const on = document.querySelector('#detail [data-devtab].on, #detail .lk-subtabs button.on, #detail .dev-tabs button.on');
  return normDevSubtab(on && (on.dataset.devtab || on.textContent));
}
function getDeviceLabelByMac(mac) {
  const D = (window.LK && window.LK.D && window.LK.D()) || null;
  const ml = String(mac || '').toLowerCase();
  const pool = D ? ([]).concat(Array.isArray(D.devices) ? D.devices : [], Array.isArray(D.offline) ? D.offline : []) : [];
  const d = pool.find(x => String(x.mac || '').toLowerCase() === ml);
  return (d && (d.name || d.host || (d._c && d._c.label))) || (ml ? `Device ${ml.slice(-5)}` : 'This Device');
}
function layoutStorageKey(pageId, targetMac, targetSubtab) {
  if (pageId === 'device') {
    const mac = String(targetMac || getActiveDeviceMac() || 'default').toLowerCase();
    let sub = String(targetSubtab || getActiveDeviceSubtab() || 'overview').toLowerCase();
    if (sub === 'live_activity') sub = 'live';
    return `device:${mac}:${sub}`;
  }
  if (pageId === 'processes') {
    const pt = V2.procTab || 'cpu';
    return `processes:${pt === 'mem' ? 'memory' : pt === 'procs' ? 'procs' : 'processor'}`;
  }
  return pageId;
}
const PROC_CPU_IDS = new Set(['proc_cpu_ov', 'proc_cores', 'proc_split', 'proc_intr', 'proc_hist', 'proc_peaks', 'proc_svcs']);
const PROC_MEM_IDS = new Set(['proc_mem_ov', 'proc_mem_avail', 'proc_slab', 'proc_usb', 'proc_hist', 'proc_peaks', 'proc_svcs', 'proc_mem_map']);
const DIAG_NET_IDS = new Set(['diag_net_ov', 'diag_health_ov', 'diag_lat_alerts', 'diag_link_alerts', 'diag_lat_inc', 'diag_link_inc']);
const getPageDefaults = (vid, key) => {
  const base = (PAGE_WIDGETS[vid] || []).map(({ id, label, on, colSpan, height }) => ({ id, label, on, colSpan, height }));
  if (vid === 'processes') {
    if (key === 'processes:procs') {
      base.forEach(w => { w.on = (w.id === 'proc_table'); });
    } else if (key === 'processes:processor') {
      base.forEach(w => { w.on = PROC_CPU_IDS.has(w.id); });
    } else if (key === 'processes:memory') {
      base.forEach(w => { w.on = PROC_MEM_IDS.has(w.id); });
    }
  }
  return base;
};
const getPageLayout = (prefs, vid, targetMac, targetSubtab) => {
  if (vid === 'overview') {
    if (Array.isArray(prefs.widgets)) prefs.widgets.forEach(w => { if (w && !w.label) w.label = resolveWidgetLabel(w.id, w.id); });
    return prefs.widgets;
  }
  prefs.layouts = sanitizeLayouts(prefs.layouts).cleaned;
  const key = layoutStorageKey(vid, targetMac, targetSubtab);
  if (!Array.isArray(prefs.layouts[key]) || !prefs.layouts[key].length) {
    prefs.layouts[key] = getPageDefaults(vid, key);
  } else {
    prefs.layouts[key].forEach(w => { if (w && !w.label) w.label = resolveWidgetLabel(w.id, w.id); });
  }
  return prefs.layouts[key];
};

/* ---------- Pure Client-Side QR Generator ---------- */
const QR_GF_EXP = new Uint8Array(512), QR_GF_LOG = new Uint8Array(256);
(() => { let x = 1; for (let i = 0; i < 255; i++) { QR_GF_EXP[i] = x; QR_GF_LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; } for (let i = 255; i < 512; i++) QR_GF_EXP[i] = QR_GF_EXP[i - 255]; })();
const gfMul = (a, b) => (a === 0 || b === 0) ? 0 : QR_GF_EXP[QR_GF_LOG[a] + QR_GF_LOG[b]];
function rsGen(ecLen) { let p = [1]; for (let i = 0; i < ecLen; i++) { const q = [1, QR_GF_EXP[i]], next = new Array(p.length + 1).fill(0); for (let a = 0; a < p.length; a++) for (let b = 0; b < q.length; b++) next[a + b] ^= gfMul(p[a], q[b]); p = next; } return p; }
function rsEc(data, ecLen) { const gen = rsGen(ecLen), res = new Uint8Array(data.length + ecLen); res.set(data); for (let i = 0; i < data.length; i++) { const f = res[i]; if (f !== 0) for (let j = 0; j < gen.length; j++) res[i + j] ^= gfMul(gen[j], f); } return res.slice(data.length); }
const QR_SPEC = [null, { size: 21, data: 19, ec: 7, align: [] }, { size: 25, data: 34, ec: 10, align: [6, 18] }, { size: 29, data: 55, ec: 15, align: [6, 22] }, { size: 33, data: 80, ec: 20, align: [6, 26] }, { size: 37, data: 108, ec: 26, align: [6, 30] }, { size: 41, data: 136, ec: 18, blocks: 2, align: [6, 34] }];
function qrEncodeSVG(text) {
  const bytes = new TextEncoder().encode(text); let ver = 1;
  while (ver < QR_SPEC.length && bytes.length + 2 > QR_SPEC[ver].data) ver++;
  if (ver >= QR_SPEC.length) return '<div class="muted small">Text too long for QR</div>';
  const spec = QR_SPEC[ver], n = spec.size, bits = [], push = (v, len) => { for (let i = len - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
  push(4, 4); push(bytes.length, 8); for (const b of bytes) push(b, 8);
  push(0, Math.min(4, spec.data * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const cw = []; for (let i = 0; i < bits.length; i += 8) { let v = 0; for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j]; cw.push(v); }
  for (let p = 0; cw.length < spec.data; p++) cw.push([0xec, 0x11][p & 1]);
  let fb;
  if (spec.blocks === 2) { const h = spec.data / 2, d1 = cw.slice(0, h), d2 = cw.slice(h), e1 = rsEc(d1, spec.ec), e2 = rsEc(d2, spec.ec); fb = []; for (let i = 0; i < h; i++) fb.push(d1[i], d2[i]); for (let i = 0; i < spec.ec; i++) fb.push(e1[i], e2[i]); }
  else fb = cw.concat(Array.from(rsEc(cw, spec.ec)));
  const mat = Array.from({ length: n }, () => new Int8Array(n).fill(-1)), resv = Array.from({ length: n }, () => new Uint8Array(n));
  const setM = (r, c, v, rv) => { if (r >= 0 && r < n && c >= 0 && c < n) { mat[r][c] = v ? 1 : 0; if (rv) resv[r][c] = 1; } };
  const fnd = (tr, tc) => { for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) setM(tr + r, tc + c, r >= 0 && r < 7 && c >= 0 && c < 7 && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4)), true); };
  fnd(0, 0); fnd(0, n - 7); fnd(n - 7, 0);
  for (let i = 8; i < n - 8; i++) { setM(6, i, i % 2 === 0, true); setM(i, 6, i % 2 === 0, true); }
  for (const ar of spec.align) for (const ac of spec.align) { if (!resv[ar][ac]) for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) setM(ar + r, ac + c, Math.max(Math.abs(r), Math.abs(c)) !== 1, true); }
  setM(n - 8, 8, 1, true);
  for (let i = 0; i < 9; i++) { resv[8][i] = 1; resv[i][8] = 1; }
  for (let i = 0; i < 8; i++) { resv[8][n - 1 - i] = 1; resv[n - 1 - i][8] = 1; }
  const st = []; for (const b of fb) for (let i = 7; i >= 0; i--) st.push((b >>> i) & 1);
  let si = 0, up = true;
  for (let col = n - 1; col > 0; col -= 2) { if (col === 6) col--; for (let i = 0; i < n; i++) { const r = up ? n - 1 - i : i; for (let dc = 0; dc < 2; dc++) { const c = col - dc; if (!resv[r][c]) { let bit = si < st.length ? st[si++] : 0; if ((r + c) % 2 === 0) bit ^= 1; mat[r][c] = bit; } } } up = !up; }
  const fmt = 0x77c4;
  for (let i = 0; i < 6; i++) setM(8, i, (fmt >>> (14 - i)) & 1, true);
  setM(8, 7, (fmt >>> 8) & 1, true); setM(8, 8, (fmt >>> 7) & 1, true); setM(7, 8, (fmt >>> 6) & 1, true);
  for (let i = 9; i < 15; i++) setM(14 - i, 8, (fmt >>> (14 - i)) & 1, true);
  for (let i = 0; i < 8; i++) setM(8, n - 1 - i, (fmt >>> i) & 1, true);
  for (let i = 0; i < 7; i++) setM(n - 7 + i, 8, (fmt >>> (14 - i)) & 1, true);
  const q = 4, total = n + q * 2; let paths = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (mat[r][c] === 1) paths += `M${c + q},${r + q}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#fff"/><path d="${paths}" fill="#000"/></svg>`;
}
const wifiQrString = (ssid, pass, enc) => {
  const q = s => String(s || '').replace(/([\\;,":])/g, '\\$1');
  const t = !enc || enc === 'none' ? 'nopass' : /^wep$/i.test(String(enc)) ? 'WEP' : 'WPA';
  return t === 'nopass' ? `WIFI:T:nopass;S:${q(ssid)};;` : `WIFI:T:${t};S:${q(ssid)};P:${q(pass)};;`;
};
function ensureV2Dialog(id) {
  let d = $(id);
  if (!d) {
    d = document.createElement('dialog'); d.id = id; document.body.appendChild(d);
    d.addEventListener('click', e => {
      if (e.target === d) d.close();
      const cl = e.target.closest('[data-v2-close]'); if (cl) $(cl.dataset.v2Close)?.close();
      const cp = e.target.closest('[data-copy-txt]'); if (cp && window.LOOKOUT_KIT) window.LOOKOUT_KIT.copyText(cp.dataset.copyTxt, 'Copied');
    });
  }
  return d;
}
function showQrModal(ssid, pass, enc, opts = {}) {
  const aps = Array.isArray(opts.aps) ? opts.aps.filter(a => a && a.ssid) : [];
  const dlg = ensureV2Dialog('v2QrDlg');
  const render = (curSsid, curPass, curEnc, curIdx) => {
    const payload = wifiQrString(curSsid, curPass, curEnc);
    const eyeOn = document.documentElement.classList.contains('redact');
    const hasPass = !!curPass && curEnc && curEnc !== 'none';
    const tabs = aps.length > 1
      ? `<div class="v2-qr-tabs" role="tablist" aria-label="Choose Wi-Fi network">${aps.map((a, i) => `<button type="button" role="tab" aria-selected="${i === curIdx}" class="${i === curIdx ? 'on' : ''}" data-qr-idx="${i}">${esc(a.is_guest ? 'Guest' : (a.band ? a.band + ' GHz' : a.ssid))}</button>`).join('')}</div>`
      : '';
    dlg.innerHTML = `<div class="card dlgc"><h2>Share Wi-Fi: ${esc(curSsid)}</h2>${tabs}<p class="muted small">Generated locally in your browser. QR stays scannable when Privacy Eye is on.</p><div class="v2-qr-box${hasPass ? ' has-pass' : ''}" id="v2QrBox"><div class="v2-qr-svg">${qrEncodeSVG(payload)}</div>${hasPass ? '<div class="v2-qr-eye-note">Password hidden by Privacy Eye · Click Reveal to show</div>' : ''}<div class="v2-qr-text">SSID: <b>${esc(curSsid)}</b>${hasPass ? `<br>Password: <span class="sen v2-qr-pass">${esc(curPass)}</span>` : '<br>Open network'}</div></div><div class="dlgb">${eyeOn && hasPass ? '<button class="btn" type="button" id="v2QrRevealBtn">Reveal</button>' : ''}<button class="btn" type="button" data-copy-txt="${esc(hasPass ? curPass : '')}" ${hasPass ? '' : 'disabled'}>Copy Password</button><span class="grow"></span><button class="btn pri" type="button" data-v2-close="v2QrDlg">Close</button></div></div>`;
  };
  let idx = aps.findIndex(a => a.ssid === ssid);
  if (idx < 0) idx = 0;
  render(ssid, pass, enc, idx);
  dlg.onclick = e => {
    const tb = e.target.closest && e.target.closest('[data-qr-idx]');
    if (!tb) return;
    const ni = Number(tb.dataset.qrIdx);
    const a = aps[ni];
    if (a) render(a.ssid, a.key || '', a.encryption || (a.key ? 'psk2' : 'none'), ni);
  };
  dlg.showModal();
}
function openQuickQrModal() {
  const aps = ((V2.wifi && Array.isArray(V2.wifi.ifaces)) ? V2.wifi.ifaces : []).filter(a => a && a.ssid && !a.disabled && a.mode !== 'sta');
  if (!aps.length) {
    toast('No active Wi-Fi AP found yet — opening Wi-Fi settings');
    if (window.V2_GO) window.V2_GO('wifimgmt');
    return;
  }
  const first = aps[0];
  showQrModal(first.ssid, first.key || '', first.encryption || (first.key ? 'psk2' : 'none'), { aps });
}

/* ---------- Hash Routing ---------- */
function parseHash() {
  const h = (location.hash || '').replace(/^#/, '');
  if (!h || h.startsWith('luci=')) return null;
  if (h === 'overview') return { dock: 'overview', view: 'dash' };
  if (h.startsWith('activity')) return { dock: 'activity', view: { insights: 'ins', live: 'flows', map: 'map', usage: 'logs' }[h.split('/')[1] || 'insights'] || 'ins' };
  if (h.startsWith('devices')) { const mac = h.split('/')[1]; return { dock: 'devices', view: 'clients', mac: mac && /^[0-9a-f:]{17}$/i.test(decodeURIComponent(mac)) ? decodeURIComponent(mac).toLowerCase() : null }; }
  if (h.startsWith('network')) return { dock: 'network', view: { wifi: 'wifimgmt', repeater: 'wifimgmt', lan: 'lan', topology: 'topo', aps: 'aps', radios: 'wifimgmt', channels: 'wifimgmt' }[h.split('/')[1] || 'wifi'] || 'wifimgmt' };
  if (h.startsWith('tools')) {
    const slug = h.split('/')[1] || '';
    if (slug === 'vpn') return { dock: 'tools', view: 'vpn', toolSlug: 'vpn' };
    if (slug === 'firewall') return { dock: 'tools', view: 'firewall', toolSlug: 'firewall' };
    if (slug === 'storage') return { dock: 'tools', view: 'storage', toolSlug: 'storage' };
    return { dock: 'tools', view: 'tools', toolSlug: slug };
  }
  if (h.startsWith('system')) {
    const sub = h.split('/')[1] || 'general';
    return { dock: 'system', view: 'settings', sysSub: SET_CATS.some(c => c.id === sub) ? sub : 'general' };
  }
  return null;
}
function hashFor(view, mac) {
  if (view === 'dash') return '#overview';
  if (view === 'ins') return '#activity/insights';
  if (view === 'flows') return '#activity/live';
  if (view === 'map') return '#activity/map';
  if (view === 'logs') return '#activity/usage';
  if (view === 'clients') return mac ? `#devices/${mac.toLowerCase()}` : '#devices';
  if (['wifimgmt', 'radios', 'wifi', 'channels'].includes(view)) return '#network/wifi';
  if (view === 'lan') return '#network/lan';
  if (view === 'aps') return '#network/aps';
  if (view === 'topo') return '#network/topology';
  if (view === 'tools') return curToolSlug ? `#tools/${curToolSlug}` : '#tools';
  if (view === 'vpn') return '#tools/vpn';
  if (view === 'firewall') return '#tools/firewall';
  if (view === 'storage') return '#tools/storage';
  if (view === 'perf') return '#tools/processes';
  if (['settings', 'sync', 'remote', 'backup'].includes(view)) return `#system/${V2.sysSub || 'general'}`;
  return '#overview';
}
function syncHeaderLayoutIcons() {
  const vid = activeLayoutView();
  const canCustom = CUSTOMIZABLE_VIEWS.has(vid);
  const noLayout = !canCustom;
  const eb = $('v2EditLayoutBtn'), cb = $('v2CustomizeBtn');
  if (eb) {
    eb.disabled = noLayout;
    eb.hidden = noLayout;
    eb.classList.toggle('on', !noLayout && !!V2.editingLayout);
    eb.setAttribute('aria-pressed', !noLayout && V2.editingLayout ? 'true' : 'false');
    eb.title = noLayout ? 'Not available on this page' : (V2.editingLayout ? 'Finish editing layout' : 'Edit layout');
  }
  if (cb) {
    cb.disabled = noLayout;
    cb.hidden = noLayout;
    cb.title = noLayout ? 'Not available on this page' : `Customize ${PAGE_TITLES[vid] || vid} widgets`;
  }
}
function ensureApsPlaceholder() {
  const ap = $('apPage');
  if (ap && !ap.innerHTML.trim() && !window.LK_APS) {
    ap.innerHTML = `<div class="card2 emp"><div class="th"><h2>Access points</h2></div><p class="lead">Loading access points…</p></div>`;
  } else if (ap && !ap.innerHTML.trim() && window.LK_APS && window.LK_APS.draw) {
    try { window.LK_APS.draw(); } catch (e) { console.error('[LK_APS.draw]', e); }
  }
}
function ensureToolBackBtn(sectionId, title) {
  const sec = $(sectionId); if (!sec) return;
  const hd = sec.querySelector('.lk-pghd'); if (!hd) return;
  const h1 = hd.querySelector('h1'); if (h1 && title) h1.textContent = title;
  if (!hd.querySelector('.v2-tools-back')) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'v2-tools-back'; b.id = 'v2BackTools'; b.textContent = '← Back to Tools';
    b.style.marginRight = '10px';
    hd.insertBefore(b, hd.firstChild);
  }
  if (sectionId === 'v-vpn') {
    const vp = $('vpnPage');
    if (!vp) return;
    const isPh = vp.dataset.v2Ph === '1' || !vp.querySelector('.vhd-os, .vcards-grid, .vemp');
    if (!window.LK_VPN) {
      if (!vp.innerHTML.trim()) {
        vp.dataset.v2Ph = '1';
        vp.innerHTML = `<div class="card pad" style="display:grid;gap:10px;"><h2 style="margin:0;font-size:15px;">VPN Tunnels</h2><p class="dim small" style="margin:0;">Loading WireGuard / VPN manager…</p></div>`;
      }
    } else if (isPh || !vp.innerHTML.trim()) {
      try { window.LK_VPN.draw(); } catch (e) { console.error('[LK_VPN.draw]', e); }
    }
  }
}
function syncDockAndSubnav(view, mac) {
  curView = view;
  if (view !== 'tools') restorePerfBody();
  clearForeignPortableZones(activeLayoutView());
  const dock = VIEW_TO_DOCK[view] || 'overview';
  document.querySelectorAll('nav.v2-dock button[data-dock]').forEach(b => {
    b.classList.remove('on', 'active');
    b.removeAttribute('aria-current');
  });
  document.querySelectorAll(`nav.v2-dock button[data-dock="${dock}"]`).forEach(b => {
    b.classList.add('on');
    b.setAttribute('aria-current', 'page');
  });
  const railCntEl = $('v2RailDevCnt');
  if (railCntEl) {
    const D = (window.LK && window.LK.D && window.LK.D()) || null;
    const n = D && Array.isArray(D.devices) ? D.devices.filter(d => !d.offline).length : 0;
    railCntEl.hidden = n <= 0;
    if (n > 0) railCntEl.textContent = String(n);
  }
  const wantHash = hashFor(view, mac);
  const normPath = view === 'vpn' ? location.pathname.replace(/\/vpn\/?$/, '/') : location.pathname;
  if (location.pathname !== normPath || (location.hash !== wantHash && !/^#luci=/.test(location.hash))) {
    history.replaceState(history.state, '', normPath + location.search + wantHash);
  }
  syncHeaderLayoutIcons();
  const subBar = $('v2Subnav');
  const hdrSub = $('v2HdrSubnav');
  const grp = DOCK_GROUPS[dock];
  if (!grp || !grp.tabs.length) {
    if (subBar && (!subBar.hidden || subBar.innerHTML)) { subBar.hidden = true; subBar.innerHTML = ''; subBar.dataset.subSig = ''; }
    if (hdrSub && (hdrSub.innerHTML || hdrSub.dataset.subSig)) { hdrSub.innerHTML = ''; hdrSub.dataset.subSig = ''; hdrSub.hidden = true; }
  } else {
    const activeTabId = (dock === 'network' && ['radios', 'wifi', 'channels'].includes(view)) ? 'wifimgmt' : view;
    const subSig = `${dock}|${activeTabId}`;
    const pillHtml = `<div class="v2-pill-track" role="tablist">${grp.tabs.map(t => {
      const isOn = activeTabId === t.id;
      return `<button type="button" role="tab" aria-selected="${isOn}" class="${isOn ? 'on' : ''}" data-v2tab="${t.id}">${esc(t.label)}</button>`;
    }).join('')}</div>`;
    if (subBar) {
      subBar.hidden = false;
      if (subBar.dataset.subSig !== subSig) {
        subBar.dataset.subSig = subSig;
        subBar.innerHTML = pillHtml;
        const activeBtn = subBar.querySelector('button.on');
        if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
          try { activeBtn.scrollIntoView({ inline: 'nearest', block: 'nearest' }); } catch (_) {}
        }
      }
    }
    if (hdrSub) {
      hdrSub.hidden = false;
      if (hdrSub.dataset.subSig !== subSig) {
        hdrSub.dataset.subSig = subSig;
        hdrSub.innerHTML = pillHtml;
      }
    }
  }
  if (view === 'settings') {
    buildSettingsShell();
    filterSettingsSections(V2.sysSub || 'general');
    if (V2.sysSub === 'general') { loadSysInfo(); loadLed(); syncThemeControls(); }
    if (V2.sysSub === 'interfaces') loadIfaceRoles();
    if (V2.sysSub === 'storage') loadStorage(true);
    if (V2.sysSub === 'privacy') loadSsh();
    if (V2.sysSub === 'diagnostics') { loadDiagProbe(); loadDoctor(); }
    if (V2.sysSub === 'backup') loadSysInfo();
  }
  if (view === 'dash') loadOverviewData();
  if (view === 'wifimgmt' || view === 'radios') loadWifiIfaces();
  if (view === 'lan') loadLan();
  if (view === 'firewall') loadFirewall();
  if (view === 'storage') loadStorage();
  if (view === 'vpn') ensureToolBackBtn('v-vpn', 'VPN Tunnels');
  if (view === 'aps') ensureApsPlaceholder();
  if (view === 'tools') {
    const body = $('v2ToolsBody');
    if (curToolSlug) {
      if (!body || body.dataset.activeSlug !== curToolSlug) openToolPage(curToolSlug, true);
    } else if (!body || body.dataset.activeSlug !== 'hub') {
      renderTools();
    }
  }
  if (view === 'clients') { loadDeviceBlocks(true); loadStaticMacs(); }
}

/* ---------- Overview: 12-Col Bento Grid (Tight Aligned Hero Status Strip!) ---------- */
async function loadOverviewData() {
  if (V2.editingLayout) return;
  const tasks = [loadSpeedtest(), loadMetrics(), loadMapPreview(), loadWifiIfaces(true), loadStorage(true), loadFirewall(true), loadInterfaces(true), loadDeviceBlocks(true)];
  const p = V2.prefs || DEFAULT_PREFS;
  if ((p.widgets || []).some(w => w.on !== false && (String(w.id).startsWith('ins_') || String(w.id).startsWith('map_')))) {
    tasks.push(ensureInsData());
  }
  await Promise.allSettled(tasks);
  if (!V2.editingLayout) renderOverviewTop();
}
async function loadSpeedtest() {
  try {
    V2.speedtest = await call('x', 'speedtest');
    if (V2.speedtest && V2.speedtest.running && !V2.speedTimer) {
      V2.speedTimer = setInterval(async () => {
        try {
          V2.speedtest = await call('x', 'speedtest');
          if (curView === 'tools' && curToolSlug === 'speedtest') openToolPage('speedtest', true, true);
          else renderOverviewTop();
          if (!V2.speedtest.running) { clearInterval(V2.speedTimer); V2.speedTimer = null; toast('Speedtest finished'); }
        } catch (e) {}
      }, 2500);
    }
  } catch (e) {}
}
async function loadMetrics() { try { V2.metrics = await call('x', 'v2_metrics'); } catch (e) {} }
async function loadMapPreview() { try { V2.mapPreview = await call('x', 'v2_map_preview'); } catch (e) {} }
async function loadInterfaces(silent) {
  try { V2.interfaces = await call('x', 'v2_interfaces'); V2.ifacesErr = false; }
  catch (e) { V2.ifacesErr = true; }
  if (!silent) renderOverviewTop();
}

function buildWidgetHtml(id) {
  const m = V2.metrics || {}, sp = V2.speedtest || {}, mp = V2.mapPreview || { countries: [] };
  const D = (window.LK && window.LK.D && window.LK.D()) || null;
  const guestOn = !!(V2.wifi && V2.wifi.guest_timer), guestRem = guestOn ? fmtTimer(V2.wifi.guest_timer.remaining_s) : '';
  const wifiOn = V2.wifi ? !V2.wifi.radios.every(r => r.disabled) : true;
  const paused = !!(V2.wifi && V2.wifi.internet_paused) || V2.internetPaused;

  if (id === 'speedtest') {
    const upSub = sp.up_mbps != null ? 'Mbps' : (sp.up_note || 'Install curl for upload');
    const note = sp.running ? 'Measuring real throughput…' : sp.status === 'incomplete' ? 'Incomplete (< 1 MB) — retry' : `Cached · ${fmtAgoTime(sp.ts)}${sp.source && sp.source !== 'none' ? ` (${esc(sp.source)})` : ''}`;
    return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('amber', 'speed')}Speedtest</h3><button type="button" class="btn" id="v2RunSpeed" ${sp.running ? 'disabled' : ''}>${sp.running ? 'Testing…' : 'Run Test'}</button></div>
      <div class="v2-sp-nums"><div class="v2-sp-stat"><span>Download</span><b>${sp.down_mbps != null ? sp.down_mbps : '—'}</b><small>Mbps</small></div><div class="v2-sp-stat"><span>Upload</span><b>${sp.up_mbps != null ? sp.up_mbps : '—'}</b><small>${esc(upSub)}</small></div><div class="v2-sp-stat"><span>Ping</span><b>${sp.ping_idle_ms != null ? sp.ping_idle_ms : '—'}</b><small>${sp.ping_loaded_ms != null ? `/ ${sp.ping_loaded_ms} ms` : 'ms'}</small></div></div>
      <div class="dim small">${note}</div></div>`;
  }
  if (id === 'metrics') {
    return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('teal', 'cpu')}System Metrics</h3><button type="button" class="btn" data-v2tool="processes">Details</button></div>
      <div class="v2-met-grid">
        <div class="v2-met-item"><span>CPU</span><b>${m.cpu_pct != null ? m.cpu_pct + '%' : '—'}</b></div>
        <div class="v2-met-item"><span>Active RAM</span><b>${m.mem_total_kb ? `${Math.round((m.mem_used_kb || 0) / 1024)}/${Math.round(m.mem_total_kb / 1024)}M` : '—'}</b></div>
        <div class="v2-met-item"><span>Buff / Cache</span><b>${m.mem_cached_kb != null ? Math.round(m.mem_cached_kb / 1024) + ' MB' : '—'}</b></div>
        <div class="v2-met-item"><span>Connections</span><b>${m.conns != null ? m.conns : '—'}</b></div>
        <div class="v2-met-item"><span>Storage</span><b>${m.storage ? `${fmtDecKb(m.storage.used_kb)}/${fmtDecKb(m.storage.total_kb)}` : '—'}</b></div>
        <div class="v2-met-item"><span>Temp</span><b>${m.temp_c != null ? m.temp_c + '°C' : '—'}</b></div>
      </div></div>`;
  }
  if (id === 'map') {
    const mpHtml = (mp.countries && mp.countries.length)
      ? `<div class="v2-mp-list">${mp.countries.map(c => `<div class="v2-mp-row"><span class="v2-mp-cc">${ccBadge(c)}</span><div class="v2-mp-bar"><i style="width:${Math.max(4, c.pct)}%"></i></div><span class="r dim">${c.pct}%</span></div>`).join('')}</div>`
      : `<div class="dim small">No geo traffic yet. Open Map to probe.</div>`;
    return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('blue', 'globe')}Top Countries</h3><button type="button" class="btn" data-v2nav="map">Open Map</button></div>${mpHtml}</div>`;
  }
  if (id === 'quick') {
    const gSub = guestOn ? (guestRem ? `On · ${guestRem}` : 'On') : 'Off';
    return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('purple', 'bolt')}Quick Actions</h3></div>
      <div class="v2-qa-cc">
        <button type="button" class="v2-cc-tile guest${guestOn ? ' is-on' : ''}" data-qa="guest_wifi" aria-pressed="${guestOn ? 'true' : 'false'}"><span class="v2-cc-ico"><svg viewBox="0 0 24 24"><path d="M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01"/></svg></span><span class="v2-cc-txt"><b>Guest Wi-Fi</b><small>${esc(gSub)}</small></span></button>
        <button type="button" class="v2-cc-tile wifi${wifiOn ? ' is-on' : ''}" data-qa="wifi_toggle" aria-pressed="${wifiOn ? 'true' : 'false'}"><span class="v2-cc-ico"><svg viewBox="0 0 24 24"><path d="M2 8.8a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16.2a5 5 0 0 1 7 0M12 20h.01"/></svg></span><span class="v2-cc-txt"><b>Wi-Fi</b><small>${wifiOn ? 'On' : 'Off'}</small></span></button>
        <button type="button" class="v2-cc-tile qr" data-qa="wifi_qr"><span class="v2-cc-ico"><svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M14 14h3v3h-3zM18 18h3v3h-3zM14 20h2M20 14v2"/></svg></span><span class="v2-cc-txt"><b>Wi-Fi QR</b><small>Show network QR</small></span></button>
        <button type="button" class="v2-cc-tile pause${paused ? ' is-warn' : ''}" data-qa="pause_internet" aria-pressed="${paused ? 'true' : 'false'}"><span class="v2-cc-ico"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/></svg></span><span class="v2-cc-txt"><b>${paused ? 'Resume Internet' : 'Pause Internet'}</b><small>${paused ? 'Paused' : 'Normal'}</small></span></button>
        <button type="button" class="v2-cc-tile danger reboot" data-qa="reboot"><span class="v2-cc-ico"><svg viewBox="0 0 24 24"><path d="M12 2v10M18.4 6.6a9 9 0 1 1-12.8 0"/></svg></span><span class="v2-cc-txt"><b>Reboot</b></span></button>
      </div></div>`;
  }
  if (id === 'uplink') {
    const up = V2.wifi && V2.wifi.uplink, aps = (V2.wifi && V2.wifi.ifaces) || [];
    const rows = [
      up ? `<div class="v2-hs-row"><span class="v2-hs-l"><i class="v2-hs-dot${up.connected ? '' : ' warn'}"></i>STA: ${esc(up.ssid)}</span><span class="v2-hs-r">${up.connected ? `${fmtSig(up.signal)} · Ch ${up.live_channel || up.channel}` : 'Down'}</span></div>` : '',
      ...aps.map(a => `<div class="v2-hs-row"><span class="v2-hs-l"><i class="v2-hs-dot${a.disabled ? ' off' : ''}"></i>${esc(a.ssid || a.id)}</span><span class="v2-hs-r">${a.disabled ? 'OFF' : `${esc(a.band)} · ${a.clients || 0} dev${a.clients === 1 ? '' : 's'}`}</span></div>`),
    ].filter(Boolean).join('');
    return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('green', 'wifi')}Active Uplink &amp; SSIDs</h3><button type="button" class="btn" data-v2nav="wifimgmt">Manage</button></div><div class="v2-hero-strip">${rows || '<div class="dim small">Loading Wi-Fi links…</div>'}</div></div>`;
  }
  if (id === 'storage_sum') {
    const st = V2.storage, ov = st && (st.partitions?.overlay || findMount(st.mounts, ['/overlay', '/rom/overlay'])), lk = st && (st.partitions?.lookout || findMount(st.mounts, ['/srv/lookout']));
    return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('teal', 'hdd')}Storage &amp; Swap</h3><button type="button" class="btn" data-v2tool="storage">Open</button></div><div class="v2-met-grid"><div class="v2-met-item"><span>Overlay Free</span><b>${ov ? fmtDecKb(ov.avail_kb) : '—'}</b></div><div class="v2-met-item"><span>USB (/srv)</span><b>${lk ? `${fmtDecKb(lk.used_kb)}/${fmtDecKb(lk.total_kb)}` : '—'}</b></div><div class="v2-met-item"><span>Swap Used</span><b>${st ? fmtDecKb(st.swap_used_kb) : '—'}</b></div></div></div>`;
  }
  if (id === 'vpn_sum') {
    const n = D && D.vpn && Array.isArray(D.vpn.conns) ? D.vpn.conns.length : 0;
    return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('purple', 'lock')}VPN Status</h3><button type="button" class="btn" data-v2tool="vpn">${n ? 'Manage' : 'Add Tunnel'}</button></div><div class="small">${n ? `${n} tunnel(s) configured.` : 'No WireGuard tunnel configured.'}</div></div>`;
  }
  if (id === 'fw_sum') {
    const fw = V2.firewall;
    return `<div class="v2-wcard"><div class="v2-wcard-hd"><h3>${sq('rose', 'shield')}Firewall &amp; Offload</h3><button type="button" class="btn" data-v2tool="firewall">Open</button></div><div class="small">SW: <b>${fw?.flow_offloading ? 'ON' : 'OFF'}</b> · HW: <b>${fw?.flow_offloading_hw ? 'ON' : 'OFF'}</b> · Forwards: <b>${fw?.redirects?.length || 0}</b></div></div>`;
  }
  if (id === 'blocked_ev') {
    return renderActiveBlockedWidget();
  }
  if (id === 'lan_if') {
    const rawIfs = (V2.interfaces && Array.isArray(V2.interfaces.interfaces)) ? V2.interfaces.interfaces : null;
    const ifs = (rawIfs && rawIfs.length) ? rawIfs : ((V2.lan && Array.isArray(V2.lan.interfaces)) ? V2.lan.interfaces : []);
    const h = ifs.length ? ifs.map(i => `<div class="v2-hs-row"><span class="v2-hs-l"><i class="v2-hs-dot${i.up ? '' : ' off'}"></i>${esc(String(i.name || i.dev || 'if').toUpperCase())}</span><span class="v2-hs-r">${i.up ? `UP${i.ip ? ' · ' + esc(i.ip) : ''}` : 'DOWN'}</span></div>`).join('')
      : V2.ifacesErr ? `<div class="small dim">Failed to load. <button type="button" class="btn" id="v2RetryIfaces">Retry</button></div>`
        : rawIfs ? `<div class="dim small">No interfaces reported.</div>`
          : `<div class="dim small">Loading interfaces…</div>`;
    return `<div class="v2-wcard" data-locked-wcard="lan_if"><div class="v2-wcard-hd"><h3>${sq('blue', 'lan')}LAN Interfaces</h3><button type="button" class="btn" data-v2nav="lan" data-locked-btn="Manage">Manage</button></div><div class="v2-hero-strip">${h}</div></div>`;
  }
  if (id === 'blk_active' || id === 'blk_popular' || id === 'blk_cats') {
    const isDevCtx = activeLayoutView() === 'device';
    const dMac = isDevCtx ? getActiveDeviceMac() : '';
    const scope = isDevCtx && dMac ? 'device' : 'global';
    if (id === 'blk_popular') return renderBlockerGrid(scope, dMac, 'popular', []);
    if (id === 'blk_cats') return renderBlockerGrid(scope, dMac, 'cats', []);
    if (scope === 'global') return renderActiveBlockedWidget();
    // Strictly device-scoped active apps list inside Device Detail!
    const activeNames = [];
    const seen = new Set();
    const pushApp = n => { const s = String(n || '').trim(); if (s && !seen.has(s)) { seen.add(s); activeNames.push(s); } };
    const extractApp = a => typeof a === 'string' ? a : (Array.isArray(a) ? a[0] : (a && (a.name || a.app)));
    if (V2.activeDevApps && V2.activeDevApps.mac === dMac && Array.isArray(V2.activeDevApps.apps)) {
      V2.activeDevApps.apps.forEach(pushApp);
    }
    if (D && Array.isArray(D.devices)) {
      const dev = D.devices.find(x => String(x.mac || '').toLowerCase() === dMac);
      if (dev && Array.isArray(dev.apps)) dev.apps.forEach(a => pushApp(extractApp(a)));
    }
    if (!activeNames.length && V2.blocks) {
      const scanDom = dom => {
        for (const [rx, name] of DOM_RULES_V2) { if (rx.test(dom)) { pushApp(name); return; } }
      };
      Object.keys((V2.blocks.devices && V2.blocks.devices[dMac]) || {}).forEach(scanDom);
    }
    return renderBlockerGrid('device', dMac, 'active', activeNames.slice(0, 12));
  }
  return '';
}

let NATIVE_DASH = null;
function getNativeDash() {
  if (!NATIVE_DASH) {
    NATIVE_DASH = {
      router_live: $('cardR'), traffic: $('cardT'), diag_card: $('cardDiag'),
      router_health: $('cardH'), adblock_sum: $('cardA'),
      radios: $('tRad') && $('tRad').closest('.tg'),
      top_dev: $('tDev') && $('tDev').closest('.tg'),
      top_app: $('tApp') && $('tApp').closest('.tg'),
      wifi: $('cardW'), aps_card: $('cardAp'),
    };
  }
  return NATIVE_DASH;
}
function syncHeroWifiPills() {
  const cardR = $('cardR'); if (!cardR) return;
  let strip = $('v2HeroWifiPills');
  const aps = (V2.wifi && V2.wifi.ifaces) || [], up = V2.wifi && V2.wifi.uplink;
  if (!aps.length && !up) { if (strip) strip.remove(); return; }
  if (!strip) { strip = document.createElement('div'); strip.id = 'v2HeroWifiPills'; strip.className = 'v2-kv-list'; cardR.appendChild(strip); }
  const upRow = up ? `<div class="v2-kv-row"><span class="k"><i class="v2-hs-dot${up.connected ? '' : ' warn'}"></i>STA: <span class="sen">${esc(up.ssid)}</span></span><span class="v">${up.connected ? `${fmtSig(up.signal)} · Ch ${up.live_channel || up.channel}` : 'Down'}</span></div>` : '';
  const apRows = aps.map(a => {
    const chLbl = a.live_channel ? `Ch ${a.live_channel}` : (a.channel !== 'auto' ? `Ch ${a.channel}` : 'auto');
    return `<div class="v2-kv-row"><span class="k"><i class="v2-hs-dot${a.disabled ? ' off' : ''}"></i><span class="sen">${esc(a.ssid || a.id)}</span></span><span class="v">${a.disabled ? 'OFF' : `${esc(a.band)} · ${chLbl} · ${a.clients || 0} dev${a.clients === 1 ? '' : 's'}`}</span></div>`;
  }).join('');
  strip.innerHTML = upRow + apRows;
}

function renderOverviewTop() {
  const wrap = $('v2DashTop'); if (!wrap) return;
  const prefs = V2.prefs || DEFAULT_PREFS;
  if (!wrap.querySelector('.v2-dash-wrap')) {
    wrap.innerHTML = `<div class="v2-dash-wrap"><div class="v2-bento${V2.editingLayout ? ' editing' : ''}" id="v2Bento"></div></div>`;
  }
  const bento = $('v2Bento'); if (!bento) return;
  bento.classList.toggle('editing', !!V2.editingLayout);
  syncHeaderLayoutIcons();

  const nativeMap = getNativeDash();
  const tgSet = new Set(['radios', 'top_dev', 'top_app']);
  const stash = $('v2HiddenStash') || (() => { const d = document.createElement('div'); d.id = 'v2HiddenStash'; d.hidden = true; document.body.appendChild(d); return d; })();
  Object.values(nativeMap).forEach(el => { if (el) stash.appendChild(el); });

  const frag = document.createDocumentFragment();
  const normH = h => h === 'compact' ? 'short' : h === 'standard' ? 'med' : (['short', 'med', 'tall'].includes(h) ? h : 'med');
  for (const w of prefs.widgets) {
    if (w.on === false) continue;
    if (w.id === 'blocked_ev' && prefs.widgets.some(x => x.on !== false && x.id === 'blk_active')) continue;
    if (w.id === 'aps_card' && nativeMap.aps_card && nativeMap.aps_card.hidden) continue;
    const span = [3, 4, 6, 8, 12].includes(Number(w.colSpan)) ? Number(w.colSpan) : 6;
    const ht = normH(w.height);
    const cell = document.createElement('div');
    cell.className = `v2-bcell span-${span}${w.hSet ? ` h-${ht}` : ''}`;
    if (w.hSet) { cell.dataset.height = ht; cell.dataset.hset = '1'; }
    cell.dataset.wid = w.id; cell.draggable = !!V2.editingLayout;
    const nextH = ht === 'short' ? 'med' : ht === 'med' ? 'tall' : 'short';
    const hLbl = ht === 'short' ? 'Short' : ht === 'med' ? 'Med' : 'Tall';
    cell.innerHTML = `<div class="v2-edit-bar">${editBarHtml('overview', w.id, resolveWidgetLabel(w.id, w.label), span, ht)}</div>`;
    if (nativeMap[w.id]) {
      const nel = nativeMap[w.id]; nel.classList.remove('v2-whide'); nel.style.display = '';
      if (tgSet.has(w.id)) { const box = document.createElement('div'); box.className = 'card2 v2-tg-card'; box.appendChild(nel); cell.appendChild(box); }
      else cell.appendChild(nel);
    } else {
      const html = renderPortableWidget(w.id);
      if (!html) continue;
      const tmp = document.createElement('div'); tmp.innerHTML = html;
      if (!tmp.firstElementChild) continue;
      cell.appendChild(tmp.firstElementChild);
    }
    cell.style.setProperty('--v2-span', String(span));
    cell.setAttribute('data-col-span', String(span));
    const grip = document.createElement('div'); grip.className = 'v2-resize-grip w-resize'; grip.dataset.wgrip = w.id;
    cell.appendChild(grip);
    frag.appendChild(cell);
  }
  bento.innerHTML = ''; bento.appendChild(frag);
  syncHeroWifiPills();
  if (V2.editingLayout) bindBentoDnD(bento);
}

function bindBentoDnD(bento) {
  bento.querySelectorAll('.w-drag, .v2-bcell').forEach(hdl => {
    hdl.addEventListener('dragstart', e => {
      if (!V2.editingLayout) return;
      if (e.target.closest && e.target.closest('button, a, input, select, textarea, .v2-sz-pills, .v2-resize-grip')) { e.preventDefault(); return; }
      const cell = hdl.classList.contains('v2-bcell') ? hdl : hdl.closest('.v2-bcell');
      activeDrag = hdl.dataset.wdrag || (cell && cell.dataset.wid);
      if (!activeDrag) return;
      if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', activeDrag); } catch (_) {} }
      cell?.classList.add('dragging');
    });
    hdl.addEventListener('dragend', () => { clearDragGhosts(); });
  });
  bento.querySelectorAll('.v2-bcell').forEach(cell => {
    cell.addEventListener('dragover', e => { if (!V2.editingLayout || !activeDrag || activeDrag === cell.dataset.wid) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'; cell.classList.add('drag-over', 'v2-drag-over'); });
    cell.addEventListener('dragleave', () => cell.classList.remove('drag-over', 'v2-drag-over'));
    cell.addEventListener('drop', e => {
      const srcId = activeDrag || (e.dataTransfer && e.dataTransfer.getData ? e.dataTransfer.getData('text/plain') : null);
      if (!V2.editingLayout || !srcId || srcId === cell.dataset.wid) return;
      e.preventDefault(); cell.classList.remove('drag-over', 'v2-drag-over');
      const p = V2.prefs || DEFAULT_PREFS;
      const from = p.widgets.findIndex(x => x.id === srcId), to = p.widgets.findIndex(x => x.id === cell.dataset.wid);
      if (from >= 0 && to >= 0) { const [moved] = p.widgets.splice(from, 1); p.widgets.splice(to, 0, moved); clearDragGhosts(); renderOverviewTop(); persistLayoutSoon(p); }
      activeDrag = null;
    });
  });
  bento.querySelectorAll('.w-resize').forEach(grip => {
    grip.addEventListener('pointerdown', e => {
      if (!V2.editingLayout) return;
      e.preventDefault(); e.stopPropagation();
      const wid = grip.dataset.wgrip, p = V2.prefs || DEFAULT_PREFS, w = p.widgets.find(x => x.id === wid), cell = grip.closest('.v2-bcell');
      if (!w || !cell) return;
      const startX = e.clientX, startSpan = Number(w.colSpan) || 6, colW = Math.max(40, (bento.getBoundingClientRect().width || 1200) / 12), stops = [3, 4, 6, 8, 12];
      let curSpan = startSpan, resized = false;
      const onMove = ev => { const raw = startSpan + Math.round((ev.clientX - startX) / colW); const snap = stops.reduce((b, s) => Math.abs(s - raw) < Math.abs(b - raw) ? s : b, stops[0]); if (snap !== curSpan) { curSpan = snap; w.colSpan = snap; w.sSet = true; layoutDirty = true; resized = true; stops.forEach(s => cell.classList.toggle(`span-${s}`, s === snap)); cell.style.setProperty('--v2-span', String(snap)); cell.setAttribute('data-col-span', String(snap)); } };
      const onUp = () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp); if (resized) { renderOverviewTop(); persistLayoutSoon(p); } };
      window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
    });
  });
}

/* ---------- True Per-Page Customize Widgets Modal (3 Clean Sections) ---------- */
function openCustomizeModal() {
  const vid = activeLayoutView();
  if (!CUSTOMIZABLE_VIEWS.has(vid)) {
    toast('Customize is not available on this page');
    return;
  }
  const dlg = ensureV2Dialog('v2CustomDlg');
  const prefs = JSON.parse(JSON.stringify(V2.prefs || DEFAULT_PREFS));
  const devSub = vid === 'device' ? getActiveDeviceSubtab() : '';
  const devDefs = vid === 'device' ? (PAGE_WIDGETS.device || []) : [];
  const nativeIdSet = new Set((PAGE_WIDGETS[vid] || []).map(w => w.id));
  const devTabAllowed = id => {
    if (vid === 'device') {
      if (DEVICE_PORTABLE_IDS.has(id)) return devSub !== 'apps';
      const d = devDefs.find(x => x.id === id);
      if (!d) return false;
      return !Array.isArray(d.tabs) || d.tabs.includes(devSub);
    }
    if (vid === 'processes') {
      const pt = V2.procTab || 'cpu';
      if (PORTABLE_IDS.has(id) && !String(id).startsWith('proc_')) return true;
      if (pt === 'procs') return id === 'proc_table';
      if (pt === 'mem') return PROC_MEM_IDS.has(id);
      return PROC_CPU_IDS.has(id);
    }
    if (vid === 'diagnostics') {
      const dt = V2.diagTab || 'net';
      if (PORTABLE_IDS.has(id) && !String(id).startsWith('diag_')) return true;
      return dt === 'doctor' ? id === 'diag_doctor' : DIAG_NET_IDS.has(id);
    }
    return true;
  };
  const ownList = getPageLayout(prefs, vid);
  const pageTitle = PAGE_TITLES[vid] || (vid.charAt(0).toUpperCase() + vid.slice(1));
  const SPAN_OPTS = [[3, '1/4'], [4, '1/3'], [6, '1/2'], [8, '2/3'], [12, 'Full']];
  const spanSelect = (attr, cur) => `<select ${attr} class="v2-cust-sp">${SPAN_OPTS.map(([s, l]) => `<option value="${s}" ${(cur || 6) == s ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  let q = '';
  let moreOpen = false;
  let otherOpen = false;
  const activeIndices = () => {
    const res = [];
    for (let i = 0; i < ownList.length; i++) {
      const w = ownList[i];
      if (w && w.on !== false && devTabAllowed(w.id)) res.push(i);
    }
    return res;
  };
  const moreIndices = () => {
    const res = [];
    for (let i = 0; i < ownList.length; i++) {
      const w = ownList[i];
      if (w && w.on === false && nativeIdSet.has(w.id) && devTabAllowed(w.id)) res.push(i);
    }
    return res;
  };
  const otherListAll = () => PORTABLE_WIDGET_DEFS.filter(w => {
    if (nativeIdSet.has(w.id)) return false;
    if (vid === 'device' && !DEVICE_PORTABLE_IDS.has(w.id)) return false;
    if (vid === 'device' && devSub === 'apps' && w.id.startsWith('blk_')) return false;
    const ex = ownList.find(x => x.id === w.id);
    return !(ex && ex.on !== false);
  });
  const paint = () => {
    const prevList = dlg.querySelector('.v2-modal-list');
    const prevScroll = prevList ? prevList.scrollTop : 0;
    const prevMore = dlg.querySelector('#v2CustMoreDet');
    const prevOther = dlg.querySelector('#v2CustOtherDet');
    if (prevMore) moreOpen = !!prevMore.open;
    if (prevOther) otherOpen = !!prevOther.open;
    const ql = q.trim().toLowerCase();
    const actIdxs = activeIndices();
    const actRows = actIdxs.map((idx, pos) => {
      const w = ownList[idx];
      const wLbl = resolveWidgetLabel(w.id, w.label);
      if (ql && !wLbl.toLowerCase().includes(ql)) return '';
      return `<div class="v2-wrow"><label class="sw" style="margin:0"><input type="checkbox" data-wi="${idx}" checked><i aria-hidden="true"></i></label><b>${esc(wLbl)}</b>${spanSelect(`data-wsp="${idx}"`, w.colSpan)}<button type="button" class="ord" data-wmv="up" data-wi="${idx}" ${pos === 0 ? 'disabled' : ''}>↑</button><button type="button" class="ord" data-wmv="dn" data-wi="${idx}" ${pos === actIdxs.length - 1 ? 'disabled' : ''}>↓</button></div>`;
    }).join('');
    const moreIdxs = moreIndices();
    const moreFiltered = moreIdxs.filter(idx => {
      const wLbl = resolveWidgetLabel(ownList[idx].id, ownList[idx].label);
      return !ql || wLbl.toLowerCase().includes(ql);
    });
    const moreRows = moreFiltered.map(idx => {
      const w = ownList[idx];
      const wLbl = resolveWidgetLabel(w.id, w.label);
      return `<div class="v2-wrow v2-wrow-off"><label class="sw" style="margin:0"><input type="checkbox" data-wi="${idx}"><i aria-hidden="true"></i></label><b>${esc(wLbl)}</b></div>`;
    }).join('');
    const moreBlock = moreRows
      ? `<details id="v2CustMoreDet" class="v2-cust-other"${(moreOpen || (ql && moreFiltered.length)) ? ' open' : ''}><summary class="dim small" style="cursor:pointer;font-weight:600;padding:8px 2px;">More widgets for this page (${moreFiltered.length})</summary><div class="v2-cust-other-list">${moreRows}</div></details>`
      : '';
    const otherList = otherListAll().filter(w => !ql || w.label.toLowerCase().includes(ql) || w.cat.toLowerCase().includes(ql));
    const otherRows = otherList.map(w => `<div class="v2-wrow v2-wrow-other" data-wother-row="${esc(w.id)}"><label class="sw" style="margin:0"><input type="checkbox" data-wother-id="${esc(w.id)}" data-wother-lbl="${esc(w.label)}" data-wother-sp="${w.colSpan}" data-wother-ht="${w.height}"><i aria-hidden="true"></i></label><b>${esc(w.label)} <span class="dim small">(${esc(w.cat)})</span></b></div>`).join('');
    const otherBlock = otherRows
      ? `<details id="v2CustOtherDet" class="v2-cust-other"${(otherOpen || (ql && otherList.length)) ? ' open' : ''}><summary class="dim small" style="cursor:pointer;font-weight:600;padding:8px 2px;">From other pages (${otherList.length})</summary><div class="v2-cust-other-list">${otherRows}</div></details>`
      : '';
    dlg.innerHTML = `<div class="card dlgc"><div class="v2-cust-hd"><h2>Customize ${esc(pageTitle)} Widgets</h2><span class="v2-cust-cnt" id="v2CustActCnt">${actIdxs.length} active</span></div><input type="search" class="v2-cust-search" id="v2CustQ" value="${esc(q)}" placeholder="Search widgets…"><div class="v2-modal-list"><div class="v2-cust-cat">Active on this page</div>${actRows || '<div class="dim small">No active matching widgets.</div>'}${moreBlock}${otherBlock}</div><div class="dlgb"><button class="btn" type="button" id="v2CustomReset">Reset Default</button><span class="grow"></span><button class="btn" type="button" data-v2-close="v2CustomDlg">Cancel</button><button class="btn pri" type="button" id="v2CustomSave">Save Layout</button></div></div>`;
    const nextList = dlg.querySelector('.v2-modal-list');
    if (nextList && prevScroll > 0) nextList.scrollTop = prevScroll;
    const mDet = dlg.querySelector('#v2CustMoreDet');
    if (mDet) mDet.ontoggle = () => { moreOpen = !!mDet.open; };
    const oDet = dlg.querySelector('#v2CustOtherDet');
    if (oDet) oDet.ontoggle = () => { otherOpen = !!oDet.open; };
  };
  paint();
  dlg.oninput = e => { if (e.target.id === 'v2CustQ') { q = e.target.value; paint(); const inp = $('v2CustQ'); if (inp) { inp.focus(); inp.setSelectionRange(q.length, q.length); } } };
  dlg.onclick = e => {
    if (e.target === dlg || e.target.closest('[data-v2-close]')) return dlg.close();
    const mv = e.target.closest('[data-wmv]');
    if (mv) {
      const actIdxs = activeIndices();
      const idx = Number(mv.dataset.wi);
      const pos = actIdxs.indexOf(idx);
      const swapPos = mv.dataset.wmv === 'up' ? pos - 1 : pos + 1;
      if (pos >= 0 && swapPos >= 0 && swapPos < actIdxs.length) {
        const j = actIdxs[swapPos];
        const tmp = ownList[idx]; ownList[idx] = ownList[j]; ownList[j] = tmp;
        paint();
      }
      return;
    }
    if (e.target.closest('#v2CustomReset')) {
      const def = vid === 'overview'
        ? PAGE_WIDGETS.overview.map(({ id, label, on, colSpan, height }) => ({ id, label, on, colSpan, height }))
        : getPageDefaults(vid, layoutStorageKey(vid));
      ownList.splice(0, ownList.length, ...def);
      moreOpen = false; otherOpen = false;
      paint();
      return;
    }
    if (e.target.closest('#v2CustomSave')) {
      // Prune ANY non-native cross-page widget left toggled OFF so no ghost rows remain
      for (let k = ownList.length - 1; k >= 0; k--) {
        if (!nativeIdSet.has(ownList[k].id) && ownList[k].on === false) ownList.splice(k, 1);
      }
      const needsIns = ownList.some(w => w.on !== false && (String(w.id).startsWith('ins_') || String(w.id).startsWith('map_')));
      savePrefs(prefs, { toast: 'Layout saved' });
      dlg.close();
      if (needsIns) ensureInsData().then(() => applyPageLayout(vid));
    }
  };
  dlg.onchange = e => {
    const t = e.target;
    if (t.dataset.wi != null) {
      ownList[Number(t.dataset.wi)].on = t.checked;
      paint();
      return;
    }
    if (t.dataset.wsp != null) { ownList[Number(t.dataset.wsp)].colSpan = Number(t.value); return; }
    if (t.dataset.wotherId != null) {
      const id = t.dataset.wotherId;
      let existing = ownList.find(x => x.id === id);
      if (t.checked) {
        if (existing) { existing.on = true; existing.xPage = true; }
        else ownList.push({ id, label: t.dataset.wotherLbl, on: true, xPage: true, colSpan: Number(t.dataset.wotherSp) || 6, height: t.dataset.wotherHt || 'med' });
      } else if (existing) {
        existing.on = false;
      }
      paint();
    }
  };
  dlg.showModal();
}

/* ---------- Network: Wi-Fi & Repeater ---------- */
function openGuestCreateModal() {
  const dlg = ensureV2Dialog('v2GuestDlg'), radios = (V2.wifi && V2.wifi.radios) || [{ id: 'radio0', band: '2.4G' }, { id: 'radio1', band: '5G' }];
  dlg.innerHTML = `<form class="card dlgc" id="v2GuestForm"><h2>Create Guest Wi-Fi</h2><p class="muted small">Provisions isolated <code>192.168.10.1/24</code> subnet, DHCP &amp; firewall zone.</p><div class="v2-form-grid"><label>Guest SSID<input name="ssid" required maxlength="32" value="Lookout-Guest"></label><label>Password (blank = open)<input name="key" minlength="8" maxlength="63"></label><label>Radio<select name="device">${radios.map(r => `<option value="${esc(r.id)}">${esc(r.id)} (${esc(r.band)})</option>`).join('')}</select></label><label>Auto-off<select name="minutes"><option value="0">Stay On</option><option value="60">1 hour</option><option value="120" selected>2 hours</option></select></label><label style="display:flex;align-items:center;gap:8px;flex-direction:row;"><input type="checkbox" name="isolate" checked> Client isolation</label></div><div class="dlgb"><button class="btn" type="button" data-v2-close="v2GuestDlg">Cancel</button><button class="btn pri" type="submit">Create</button></div></form>`;
  dlg.showModal();
  $('v2GuestForm').onsubmit = async ev => { ev.preventDefault(); const fd = new FormData(ev.target); const p = { ssid: fd.get('ssid'), key: fd.get('key') || '', device: fd.get('device'), minutes: Number(fd.get('minutes')) || 0, isolate: !!ev.target.isolate.checked }; try { await call('x', 'v2_guest_create', p); dlg.close(); toast('Guest Wi-Fi created'); loadWifiIfaces(); showQrModal(p.ssid, p.key, p.key ? 'psk2' : 'none'); } catch (err) { toast('Failed', 'bad'); } };
}
function channelChoicesForRadio(r) {
  if (r && Array.isArray(r.supported_channels) && r.supported_channels.length) return r.supported_channels;
  return (r && r.band === '5G') ? [36, 40, 44, 48, 149, 153, 157, 161, 165] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
}
function resolveUplinkRadio(up, radios) {
  if (!radios || !radios.length) return 'radio1';
  if (up && up.device && radios.some(r => r.id === up.device)) return up.device;
  if (up && up.ifname) {
    const m = String(up.ifname).match(/^(?:phy|wl)(\d+)/);
    if (m && radios.some(r => r.id === `radio${m[1]}`)) return `radio${m[1]}`;
  }
  if (up && up.band) {
    const hit = radios.find(r => r.band === up.band);
    if (hit) return hit.id;
  }
  return (radios.find(r => r.band === '5G') || radios[radios.length - 1]).id;
}
function openUplinkEditModal(up, preset) {
  const dlg = ensureV2Dialog('v2UplinkDlg'), radios = (V2.wifi && V2.wifi.radios) || [{ id: 'radio0', band: '2.4G' }, { id: 'radio1', band: '5G' }];
  const base = preset || up || {};
  const selDev = resolveUplinkRadio(base, radios);
  const selR = radios.find(r => r.id === selDev) || radios[0];
  const curCh = preset && preset.channel ? String(preset.channel) : (up && up.channel ? String(up.channel) : 'auto');
  const buildChOpts = (r, want) => {
    const chs = channelChoicesForRadio(r);
    return `<option value="auto" ${want === 'auto' || !want ? 'selected' : ''}>Auto (follow upstream AP)</option>` +
      chs.map(c => `<option value="${c}" ${String(want) === String(c) ? 'selected' : ''}>Ch ${c}</option>`).join('');
  };
  const isEditing = !!(up && !preset);
  const hasSavedKey = !!(isEditing && up && up.encryption && up.encryption !== 'none');
  dlg.innerHTML = `<form class="card dlgc" id="v2UplinkForm"><h2>${isEditing ? 'Edit Uplink (STA)' : 'Add Repeater Uplink (STA)'}</h2>
    <div class="v2-form-grid">
      <label>Radio<select name="device" id="v2UpRadSel">${radios.map(r => `<option value="${esc(r.id)}" ${r.id === selDev ? 'selected' : ''}>${esc(r.id)} (${esc(r.band === '5G' ? '5 GHz' : '2.4 GHz')})</option>`).join('')}</select></label>
      <label>Channel<select name="channel" id="v2UpChSel">${buildChOpts(selR, curCh)}</select></label>
      <label>Upstream SSID<input name="ssid" required maxlength="32" value="${esc(base.ssid || '')}"></label>
      <label>BSSID pin (optional)<input name="bssid" maxlength="17" placeholder="aa:bb:cc:dd:ee:ff" value="${esc(base.bssid || '')}"></label>
      <label>Password${hasSavedKey ? ' (blank = keep saved)' : ' (blank if open)'}<input name="key" type="password" autocomplete="new-password" maxlength="63" value="${isEditing ? '' : esc(base.key || '')}"></label>
      <label>Mode<select name="repeater_mode"><option value="nat" ${(V2.wifi?.repeater_mode || 'nat') === 'nat' ? 'selected' : ''}>NAT Mode</option><option value="relayd" ${V2.wifi?.repeater_mode === 'relayd' ? 'selected' : ''}>Relayd / WDS Bridge</option></select></label>
    </div>
    <p class="dim small" style="margin:8px 0 0;line-height:1.4;">Note: In STA repeater mode, a single radio locks to the upstream AP's broadcast channel. Changing it modifies the radio channel and may drop the link unless matched.</p>
    ${hasSavedKey ? '<label class="small" style="display:flex;align-items:center;gap:6px;margin-top:8px;"><input type="checkbox" name="open_net"> Switch to Open network (remove password)</label>' : ''}
    <div class="dlgb"><button class="btn" type="button" data-v2-close="v2UplinkDlg">Cancel</button><button class="btn v2-btn-primary" type="submit">Save &amp; Connect</button></div>
  </form>`;
  dlg.showModal();
  $('v2UpRadSel').onchange = ev => {
    const r = radios.find(x => x.id === ev.target.value) || radios[0];
    $('v2UpChSel').innerHTML = buildChOpts(r, 'auto');
  };
  $('v2UplinkForm').onsubmit = async ev => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const keyVal = String(fd.get('key') || '');
    const openNet = !!(ev.target.open_net && ev.target.open_net.checked);
    const payload = {
      id: (isEditing && up.id) ? up.id : undefined,
      device: fd.get('device'),
      channel: fd.get('channel') || 'auto',
      bssid: String(fd.get('bssid') || '').trim(),
      ssid: fd.get('ssid'),
      key: keyVal,
      keep_key: hasSavedKey && !keyVal && !openNet,
      open_net: openNet,
      repeater_mode: fd.get('repeater_mode'),
    };
    try { await call('x', 'v2_wifi_uplink', payload); dlg.close(); toast('Connecting to uplink…'); setTimeout(loadWifiIfaces, 1500); }
    catch (err) { toast('Failed: ' + (err.message || err), 'bad'); }
  };
}
function openWifiEditModal(it) {
  const dlg = ensureV2Dialog('v2WifiDlg'), radios = (V2.wifi && V2.wifi.radios) || [{ id: 'radio0', band: '2.4G' }, { id: 'radio1', band: '5G' }];
  const f = it || { id: '', device: radios[0].id, ssid: '', encryption: 'psk2', key: '', network: 'lan' };
  dlg.innerHTML = `<form class="card dlgc" id="v2WifiForm"><h2>${f.id ? 'Edit Wi-Fi' : 'Add Wi-Fi'}</h2><div class="v2-form-grid"><label>Radio<select name="device">${radios.map(r => `<option value="${esc(r.id)}" ${r.id === f.device ? 'selected' : ''}>${esc(r.id)} (${esc(r.band)})</option>`).join('')}</select></label><label>SSID<input name="ssid" required maxlength="32" value="${esc(f.ssid)}"></label><label>Encryption<select name="encryption"><option value="psk2" ${f.encryption === 'psk2' ? 'selected' : ''}>WPA2-PSK</option><option value="sae-mixed" ${f.encryption === 'sae-mixed' ? 'selected' : ''}>WPA2/WPA3 Mixed</option><option value="none" ${f.encryption === 'none' ? 'selected' : ''}>Open</option></select></label><label>Password<input name="key" maxlength="63" value="${esc(f.key)}"></label><label>Network<input name="network" value="${esc(f.network || 'lan')}"></label></div><div class="dlgb"><button class="btn" type="button" data-v2-close="v2WifiDlg">Cancel</button><button class="btn pri" type="submit">Save</button></div></form>`;
  dlg.showModal();
  $('v2WifiForm').onsubmit = async ev => { ev.preventDefault(); const fd = new FormData(ev.target); try { await call('x', 'v2_wifi_save', { id: f.id || undefined, device: fd.get('device'), ssid: fd.get('ssid'), mode: 'ap', encryption: fd.get('encryption'), key: fd.get('key'), network: fd.get('network') }); dlg.close(); toast('Wi-Fi saved'); setTimeout(loadWifiIfaces, 1200); } catch (err) { toast('Failed', 'bad'); } };
}
async function loadWifiIfaces(silent) {
  try {
    const next = await call('x', 'wifi_ifaces');
    const sig = JSON.stringify(next || {});
    const changed = V2._wifiSig !== sig;
    V2._wifiSig = sig;
    V2.wifi = next;
    const ae = document.activeElement, wm = $('v2WifiMgmtBody');
    const busy = V2.editingLayout || V2.scanningRep || (wm && ae && wm.contains(ae) && ['INPUT', 'SELECT'].includes(ae.tagName));
    if (!silent && changed && !busy) renderWifiMgmt();
  } catch (e) {}
}
function injectRadioTuneDrawers() {
  const w = V2.wifi; if (!w || !Array.isArray(w.radios)) return;
  const chOpts = band => band === '5G' ? ['auto', 36, 40, 44, 48, 149, 153, 157, 161, 165] : ['auto', 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13];
  const htOpts = band => band === '5G' ? ['VHT20', 'VHT40', 'VHT80', 'VHT160', 'HE20', 'HE40', 'HE80'] : ['HT20', 'HT40', 'HE20', 'HE40'];
  document.querySelectorAll('#v-radios .bandc').forEach(card => {
    const is5 = !card.classList.contains('b24'), r = w.radios.find(x => (is5 ? x.band === '5G' : x.band !== '5G'));
    if (!r || card.querySelector('.v2-inline-tune')) return;
    const det = document.createElement('details'); det.className = 'v2-inline-tune';
    det.innerHTML = `<summary>⚙ Tune ${esc(r.band)} Radio (${esc(r.id)} · Ch ${r.live_channel || r.channel})</summary><form class="v2-radio-tuning v2-radio-form" data-radio="${esc(r.id)}"><label>Channel<select name="channel">${chOpts(r.band).map(c => `<option value="${c}" ${String(r.channel) === String(c) ? 'selected' : ''}>${c === 'auto' ? 'Auto' : 'Ch ' + c}</option>`).join('')}</select></label><label>HT/VHT Mode<select name="htmode">${htOpts(r.band).map(h => `<option value="${h}" ${r.htmode === h ? 'selected' : ''}>${h}</option>`).join('')}</select></label><label>Country<select name="country">${['IN', 'US', 'GB', 'DE', 'JP', 'AU', 'SG'].map(c => `<option value="${c}" ${(r.country || 'IN') === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label><label>Tx Power<select name="txpower">${[0, 10, 14, 17, 20, 23, 27, 30].map(p => `<option value="${p}" ${(r.txpower || 0) == p ? 'selected' : ''}>${p === 0 ? 'Auto' : p + ' dBm'}</option>`).join('')}</select></label><div style="grid-column:1 / -1;display:flex;justify-content:flex-end;"><button class="btn pri" type="submit">Apply</button></div></form>`;
    det.querySelector('form').onsubmit = async ev => { ev.preventDefault(); const fd = new FormData(ev.target); try { await call('x', 'v2_radio_set', { device: r.id, channel: fd.get('channel'), htmode: fd.get('htmode'), country: fd.get('country'), txpower: Number(fd.get('txpower')) || 0 }); toast('Radio updated'); setTimeout(loadWifiIfaces, 1200); } catch (err) { toast('Failed', 'bad'); } };
    card.appendChild(det);
  });
}
function renderWifiMgmt() {
  const el = $('v2WifiMgmtBody'); if (!el) return;
  const w = V2.wifi; if (!w) { el.innerHTML = '<div class="card pad muted">Loading Wi-Fi…</div>'; return; }
  const up = w.uplink, hasGuest = (w.ifaces || []).some(x => x.is_guest);
  const apCards = (w.ifaces || []).map(it => {
    const chTxt = it.live_channel ? `Ch ${it.live_channel}${it.channel === 'auto' ? ' (auto)' : ''}` : `Ch ${it.channel}`;
    return `<div class="v2-wifi-card"><div class="v2-wifi-hd"><b class="sen">${esc(it.ssid || '(unnamed)')}</b><label class="sw" style="margin:0"><input type="checkbox" data-wifi-tog="${esc(it.id)}" data-wifi-dis="${it.disabled ? '0' : '1'}" ${it.disabled ? '' : 'checked'}><i aria-hidden="true"></i></label></div><div class="v2-wifi-badges"><span class="v2-band-pill ${it.band === '5G' ? 'g5' : ''}">${esc(it.band)}</span><span class="v2-pill gray">${esc(chTxt)}</span><span class="v2-pill teal">${esc(it.encryption === 'none' ? 'Open' : it.encryption.toUpperCase())}</span><span class="v2-pill blue">${it.clients} client${it.clients === 1 ? '' : 's'}</span>${it.is_guest ? '<span class="v2-pill purple">Guest</span>' : ''}</div><div class="v2-wifi-acts"><button type="button" class="btn" data-wifi-qr="${esc(it.id)}">QR Share</button><button type="button" class="btn" data-wifi-edit="${esc(it.id)}">Edit</button><button type="button" class="btn dng" data-wifi-del="${esc(it.id)}">Remove</button></div></div>`;
  }).join('');
  const staChTxt = up ? (up.live_channel ? `Ch ${up.live_channel}` : `Ch ${up.channel}`) : '';
  const staCard = `<div class="v2-wifi-card"><div class="v2-wifi-hd"><b>${up ? `Uplink: <span class="sen">${esc(up.ssid)}</span>` : 'Repeater Uplink (STA)'}</b><span style="display:inline-flex;align-items:center;gap:8px;flex:none;"><span class="v2-pill ${up && up.connected ? 'green' : up ? 'amber' : 'gray'}">${up && up.connected ? 'Connected' : up ? 'Disconnected' : 'None'}</span>${up ? `<label class="sw" style="margin:0" title="Enable or disable uplink"><input type="checkbox" data-uplink-tog="${esc(up.id)}" data-wifi-dis="${up.disabled ? '0' : '1'}" ${up.disabled ? '' : 'checked'}><i aria-hidden="true"></i></label>` : ''}</span></div><div class="v2-wifi-badges">${up ? `<span class="v2-band-pill ${up.band === '5G' ? 'g5' : ''}">${esc(up.band)}</span><span class="v2-pill ${up.signal != null && -Math.abs(up.signal) >= -70 ? 'green' : 'amber'}">${fmtSig(up.signal)}</span><span class="v2-pill gray">${esc(staChTxt)}</span>${up.bitrate ? `<span class="v2-pill teal">${esc(up.bitrate)}</span>` : ''}<span class="v2-pill purple">${esc((w.repeater_mode || 'nat').toUpperCase())}</span>` : '<span class="dim small">Click + Add Uplink or Scan below.</span>'}</div><div class="v2-wifi-acts">${up ? `<button type="button" class="btn" id="v2EditUplinkBtn">Edit</button><button type="button" class="btn dng" data-uplink-del="${esc(up.id)}">Remove</button>` : `<button type="button" class="btn pri" id="v2AddUplinkBtn">+ Add Uplink</button>`}</div></div>`;
  const defScan = V2.scanRadioChoice || 'all';
  const repNets = V2.repScanNets || [];
  const scanErrs = V2.repScanErrors && typeof V2.repScanErrors === 'object' ? Object.entries(V2.repScanErrors) : [];
  const scanStatList = V2.repScanStatus && typeof V2.repScanStatus === 'object' ? Object.entries(V2.repScanStatus) : [];
  const scanStatHtml = scanStatList.length ? `<div class="v2-blk-status">${scanStatList.map(([r, m]) => `<span class="v2-pill ${V2.repScanErrors && V2.repScanErrors[r] ? 'amber' : 'green'}">${esc(m)}</span>`).join('')}</div>` : '';
  const scanErrHtml = scanStatHtml || (scanErrs.length ? `<div class="v2-blk-note">${scanErrs.map(([r, m]) => `<div><b>${esc(r)}:</b> ${esc(m)}</div>`).join('')}</div>` : '');
  const fmtEncChip = raw => {
    const s = String(raw || 'none');
    if (/none/i.test(s)) return '<span class="v2-pill gray">Open</span>';
    const proto = /sae|wpa3/i.test(s) ? 'WPA2/WPA3' : /wpa2/i.test(s) ? 'WPA2' : /wpa/i.test(s) ? 'WPA' : 'Secured';
    const cip = /ccmp/i.test(s) ? 'CCMP' : /tkip/i.test(s) ? 'TKIP' : '';
    return `<span class="v2-pill teal">${proto}</span>${cip ? `<div class="dim small">${cip}</div>` : ''}`;
  };
  const sigBars = s => { const v = -Math.abs(Number(s) || 99); const cls = v >= -60 ? 'green' : v >= -74 ? 'amber' : 'rose'; return `<span class="v2-pill ${cls}">${fmtSig(s)}</span>`; };
  el.style.visibility = 'hidden';
  el.innerHTML = `<div class="lk-pghd"><div class="pgt"><h1>Wi-Fi &amp; Repeater</h1><span class="pgsub">Manage uplinks, Wi-Fi networks, channels &amp; signal</span></div><div class="leg v2-wifi-hd-acts">${hasGuest ? '' : '<button type="button" class="btn" id="v2GuestCreateBtn">+ Guest Wi-Fi</button>'}<button type="button" class="btn" id="v2AddUplinkBtnTop">+ Add Uplink</button><button type="button" class="btn v2-btn-primary" id="v2WifiAddBtn">+ Add SSID</button></div></div><div class="v2-bento-zone" data-bento-page="wifi"><div class="v2-net-grid v2-wifi-links3 span-12" data-wid="wifi_links" data-widget-key="wifi_links" style="--v2-span:12">${staCard}${apCards}</div><details class="card pad v2-rep-card span-12" data-wid="wifi_repeater" data-widget-key="wifi_repeater" style="--v2-span:12" open><summary style="cursor:pointer;font-weight:600;display:flex;align-items:center;gap:8px;list-style:none;">${sq('amber', 'wifi')}Repeater Mode &amp; Nearby Scan <span class="dim small" style="margin-left:auto;">${esc((w.repeater_mode || 'nat').toUpperCase())}</span></summary><div style="display:grid;gap:12px;margin-top:12px;"><div class="v2-wcard-hd">${repNets.length ? `<button type="button" class="btn" id="v2RepScanTog">${V2.repScanOpen ? 'Hide results' : `Show results (${repNets.length})`}</button>` : ''}</div><div class="v2-mode-box"><button type="button" class="v2-mode-opt${w.repeater_mode === 'nat' ? ' on' : ''}" data-rep-mode="nat"><b>NAT Mode (Recommended)</b><p>Works with any main router. Clients get local subnet IPs.</p></button><button type="button" class="v2-mode-opt${w.repeater_mode !== 'nat' ? ' on' : ''}" data-rep-mode="relayd"><b>Relayd / WDS Bridge</b><p>Clients share the main router's subnet directly.</p></button></div><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding-bottom:6px;"><select id="v2ScanRadio" style="height:36px;border-radius:10px;border:1px solid var(--line-2);background:var(--card);color:inherit;padding:0 12px;"><option value="all" ${defScan === 'all' ? 'selected' : ''}>All bands (2.4G + 5G)</option>${(w.radios || []).map(r => `<option value="${esc(r.id)}" ${defScan === r.id ? 'selected' : ''}>${esc(r.id)} (${esc(r.band === '5G' ? '5 GHz' : '2.4 GHz')})</option>`).join('')}</select><button type="button" class="btn v2-btn-primary" id="v2ScanBtn" ${V2.scanningRep ? 'disabled' : ''}>${V2.scanningRep ? 'Scanning…' : 'Scan Nearby Wi-Fi'}</button></div>${scanErrHtml}${repNets.length && V2.repScanOpen ? `<div class="tblwrap v2-tbl-scroll v2-scan-scroll"><table><thead><tr><th>SSID</th><th>Band</th><th>Ch</th><th>Signal</th><th>Security</th><th>BSSID</th><th class="r">Action</th></tr></thead><tbody>${repNets.slice(0, 40).map(n => `<tr><td><b class="sen">${esc(n.ssid || '(hidden)')}</b></td><td><span class="v2-band-pill ${n.band === '5G' ? 'g5' : ''}">${esc(n.band || (n.channel > 14 ? '5G' : '2.4G'))}</span></td><td class="mono">${n.channel}</td><td>${sigBars(n.signal)}</td><td class="nowrap">${fmtEncChip(n.encryption)}</td><td class="mono small sen">${esc(n.bssid || '—')}</td><td class="r"><button type="button" class="btn" data-uplink-ssid="${esc(n.ssid)}" data-uplink-radio="${esc(n.radio || (n.channel > 14 ? 'radio1' : 'radio0'))}" data-uplink-bssid="${esc(n.bssid || '')}" data-uplink-ch="${esc(n.channel || '')}">Connect</button></td></tr>`).join('')}</tbody></table></div>` : ''}</div></details></div>`;
  try { applyPageLayout('wifi'); } catch (e) {}
  el.style.visibility = '';
  setTimeout(injectRadioTuneDrawers, 50);
}

/* ---------- Network: Complete LAN, Interfaces, DNS & IPv6 ---------- */
async function loadLan() { try { V2.lan = await call('x', 'v2_lan'); renderLan(); } catch (e) {} }
function renderLan() {
  const el = $('v2LanBody'); if (!el) return; const ln = V2.lan; if (!ln) { el.innerHTML = '<div class="card pad muted">Loading LAN…</div>'; return; }
  const ifs = ln.interfaces || [], dns = ln.dns || {}, v6 = ln.ipv6 || {}, act = ln.active_leases || [];
  const ifRows = ifs.map(i => `<tr><td><b>${esc(i.name.toUpperCase())}</b></td><td><span class="v2-pill ${i.up ? 'green' : 'gray'}">${i.up ? 'UP' : 'DOWN'}</span></td><td class="mono">${esc(i.ip || '—')}</td><td class="mono small">${esc(i.ip6 || '—')}</td><td class="mono small sen">${esc(i.mac || '—')}</td><td class="mono small">${esc(i.gateway || '—')}</td><td class="r nowrap">${i.mtu || '—'}</td><td class="r nowrap small">↓ ${fmtBytes(i.rx_bytes)} · ↑ ${fmtBytes(i.tx_bytes)}</td></tr>`).join('');
  const actRows = act.map(l => `<tr><td><b>${esc(l.name || '—')}</b></td><td class="mono">${esc(l.ip)}</td><td class="mono sen">${esc(l.mac)}</td><td class="dim small">${l.expires ? fmtAgoTime(l.expires) : '—'}</td><td class="r"><button type="button" class="btn" data-v2-devctrl="static_ip" data-mac="${esc(l.mac)}">Pin Static IP</button></td></tr>`).join('');
  el.innerHTML = `<div class="lk-pghd"><div class="pgt"><h1>LAN &amp; Interfaces</h1><span class="pgsub">Interfaces, DHCP pool, DNS forwarders, IPv6 &amp; leases</span></div></div>
    <div class="v2-bento-zone" id="v2LanBento" data-bento-page="lan">
      <div class="v2-bcell span-12" data-wid="lan_ifaces"><div class="card pad" style="display:grid;gap:10px;"><h3 style="margin:0">${sq('blue', 'lan')}Interface Status</h3><div class="tblwrap"><table><thead><tr><th>Interface</th><th>State</th><th>IPv4</th><th>IPv6</th><th>MAC</th><th>Gateway</th><th class="r">MTU</th><th class="r">RX / TX</th></tr></thead><tbody>${ifRows || '<tr><td colspan="8" class="dim">No interfaces found.</td></tr>'}</tbody></table></div></div></div>
      <div class="v2-bcell span-6" data-wid="lan_dhcp"><form class="card pad v2-lan-form" id="v2LanForm"><h3 style="margin:0">LAN IP &amp; DHCP Pool</h3><div class="v2-net-grid" style="grid-template-columns:repeat(2,minmax(0,1fr));"><label style="display:grid;gap:4px;"><span class="small muted">LAN IP</span><input name="ipaddr" class="field" value="${esc(ln.ipaddr)}" required></label><label style="display:grid;gap:4px;"><span class="small muted">Netmask</span><input name="netmask" class="field" value="${esc(ln.netmask)}" required></label><label style="display:grid;gap:4px;"><span class="small muted">DHCP Start</span><input name="dhcp_start" type="number" class="field" value="${ln.dhcp_start}"></label><label style="display:grid;gap:4px;"><span class="small muted">DHCP Limit</span><input name="dhcp_limit" type="number" class="field" value="${ln.dhcp_limit}"></label><label style="display:grid;gap:4px;"><span class="small muted">Lease Time</span><input name="leasetime" class="field" value="${esc(ln.leasetime)}"></label><label style="display:flex;align-items:center;gap:8px;padding-top:18px;"><span class="sw"><input type="checkbox" name="dhcp_enabled" ${ln.dhcp_enabled ? 'checked' : ''}><i aria-hidden="true"></i></span><span>DHCP Enabled</span></label></div><div class="v2-lan-foot"><button type="submit" class="btn pri">Save LAN</button></div></form></div>
      <div class="v2-bcell span-6" data-wid="lan_dns"><form class="card pad v2-lan-form" id="v2DnsForm"><h3 style="margin:0">DNS &amp; Forwarders</h3><label style="display:grid;gap:4px;"><span class="small muted">Upstream Preset</span><select name="preset" class="field" id="v2DnsPreset"><option value="">Custom / Automatic</option><option value="1.1.1.1 1.0.0.1">Cloudflare (1.1.1.1)</option><option value="8.8.8.8 8.8.4.4">Google (8.8.8.8)</option><option value="9.9.9.9 149.112.112.112">Quad9 (9.9.9.9)</option><option value="94.140.14.14 94.140.15.15">AdGuard DNS</option></select></label><label style="display:grid;gap:4px;"><span class="small muted">Custom DNS Servers (space/comma separated)</span><input name="dns_servers" id="v2DnsServersIn" class="field" value="${esc(dns.servers || '')}" placeholder="Automatic / ISP"></label><label style="display:grid;gap:4px;"><span class="small muted">Local Domain Suffix</span><input name="local_domain" class="field" value="${esc(dns.domain || 'lan')}"></label><label style="display:flex;align-items:center;gap:8px;"><span class="sw"><input type="checkbox" name="rebind_protection" ${dns.rebind_protection !== false ? 'checked' : ''}><i aria-hidden="true"></i></span><span>DNS Rebind Protection</span></label><div class="v2-lan-foot"><button type="submit" class="btn pri">Save DNS</button></div></form></div>
      <div class="v2-bcell span-6" data-wid="lan_ipv6"><form class="card pad v2-lan-form" id="v2V6Form"><h3 style="margin:0">IPv6 &amp; Router Advertisements</h3><div class="v2-net-grid" style="grid-template-columns:repeat(2,minmax(0,1fr));"><label style="display:grid;gap:4px;"><span class="small muted">DHCPv6 Mode</span><select name="dhcpv6" class="field">${['disabled', 'server', 'relay'].map(m => `<option value="${m}" ${v6.dhcpv6 === m ? 'selected' : ''}>${m}</option>`).join('')}</select></label><label style="display:grid;gap:4px;"><span class="small muted">RA Mode</span><select name="ra" class="field">${['disabled', 'server', 'relay'].map(m => `<option value="${m}" ${v6.ra === m ? 'selected' : ''}>${m}</option>`).join('')}</select></label><label style="display:grid;gap:4px;"><span class="small muted">IPv6 Assign Length</span><select name="ip6assign" class="field">${['60', '64'].map(m => `<option value="${m}" ${String(v6.ip6assign) === m ? 'selected' : ''}>/${m}</option>`).join('')}</select></label><label style="display:grid;gap:4px;"><span class="small muted">ULA Prefix</span><input class="field mono" value="${esc(v6.ula_prefix || '—')}" readonly></label></div><div class="v2-lan-foot"><button type="submit" class="btn pri">Save IPv6</button></div></form></div>
      <div class="v2-bcell span-12" data-wid="lan_active"><div class="card pad" style="display:grid;gap:10px;"><h3 style="margin:0">Active DHCP Leases (${act.length})</h3><div class="tblwrap"><table><thead><tr><th>Hostname</th><th>IPv4</th><th>MAC</th><th>Expires</th><th class="r">Action</th></tr></thead><tbody>${actRows || '<tr><td colspan="5" class="dim">No active leases.</td></tr>'}</tbody></table></div></div></div>
      <div class="v2-bcell span-12" data-wid="lan_static"><div class="card pad" style="display:grid;gap:10px;"><div class="v2-wcard-hd"><h3 style="margin:0">Static DHCP Leases</h3><button type="button" class="btn" id="v2AddLeaseBtn">Add Lease</button></div><div class="tblwrap"><table><thead><tr><th>Name</th><th>MAC</th><th>IPv4</th><th class="r">Action</th></tr></thead><tbody>${(ln.leases || []).map(l => `<tr><td>${esc(l.name || '—')}</td><td class="mono sen">${esc(l.mac)}</td><td><b>${esc(l.ip)}</b></td><td class="r"><button type="button" class="btn dng" data-lease-del="${esc(l.id)}">Delete</button></td></tr>`).join('') || '<tr><td colspan="4" class="dim">No static leases.</td></tr>'}</tbody></table></div></div></div>
    </div>`;
  if ($('v2DnsPreset')) $('v2DnsPreset').onchange = ev => { if (ev.target.value && $('v2DnsServersIn')) $('v2DnsServersIn').value = ev.target.value; };
  $('v2LanForm').onsubmit = async ev => { ev.preventDefault(); const fd = new FormData(ev.target); try { const r = await call('x', 'v2_lan_save', { ipaddr: fd.get('ipaddr'), netmask: fd.get('netmask'), dhcp_enabled: !!ev.target.dhcp_enabled.checked, dhcp_start: Number(fd.get('dhcp_start')), dhcp_limit: Number(fd.get('dhcp_limit')), leasetime: fd.get('leasetime') }); if (r?.lan) V2.lan = r.lan; toast('LAN saved'); renderLan(); } catch (err) { toast('Failed', 'bad'); } };
  $('v2DnsForm').onsubmit = async ev => { ev.preventDefault(); const fd = new FormData(ev.target); try { const r = await call('x', 'v2_lan_save', { dns_servers: fd.get('dns_servers'), local_domain: fd.get('local_domain'), rebind_protection: !!ev.target.rebind_protection.checked }); if (r?.lan) V2.lan = r.lan; toast('DNS settings saved'); renderLan(); } catch (err) { toast('Failed', 'bad'); } };
  $('v2V6Form').onsubmit = async ev => { ev.preventDefault(); const fd = new FormData(ev.target); try { const r = await call('x', 'v2_lan_save', { dhcpv6: fd.get('dhcpv6'), ra: fd.get('ra'), ip6assign: fd.get('ip6assign') }); if (r?.lan) V2.lan = r.lan; toast('IPv6 settings saved'); renderLan(); } catch (err) { toast('Failed', 'bad'); } };
  applyPageLayout('lan');
}

/* ---------- Verified BusyBox 7-Col `top -bn1` Parser ---------- */
function parseTopTable(txt) {
  const rows = []; let load = '', cpuLine = '', memLine = '';
  for (const raw of String(txt || '').split('\n')) {
    const l = raw.trim();
    if (/^Load average:/i.test(l)) { load = l.replace(/^Load average:\s*/i, ''); continue; }
    if (/^CPU:/i.test(l)) { cpuLine = l; continue; }
    if (/^Mem:/i.test(l)) { memLine = l; continue; }
    // Exact OpenWrt 24.10.5 BusyBox format: PID PPID USER STAT VSZ %VSZ %CPU COMMAND
    const m = l.match(/^(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+([\d.]+[kmgKMG]?)\s+(\d+)%\s+(\d+)%\s+(.+)$/);
    if (m) { rows.push({ pid: +m[1], ppid: +m[2], user: m[3], stat: m[4], vsz: m[5], vszPct: +m[6], cpu: +m[7], cmd: m[8] }); continue; }
    // Fallback BusyBox `ps w` format: PID USER VSZ STAT COMMAND
    const pm = l.match(/^(\d+)\s+(\S+)\s+([\d.]+[kmgKMG]?)\s+([RSDZTW<NLs+]+)\s+(.+)$/);
    if (pm) rows.push({ pid: +pm[1], ppid: 0, user: pm[2], stat: pm[4], vsz: pm[3], vszPct: 0, cpu: 0, cmd: pm[5] });
  }
  return { rows, load, cpuLine, memLine };
}
function routePurpose(dest, dev, gw) {
  if (dest === 'default' || dest === '0.0.0.0/0') return ['Internet Gateway', 'green'];
  if (/^fe80::/i.test(dest)) return ['IPv6 Link-Local', 'gray'];
  if (/sta|wwan|wan/i.test(dev)) return ['Upstream Wi-Fi', 'purple'];
  if (/^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(dest) || dev === 'br-lan') return ['Local LAN', 'blue'];
  return [gw === 'direct' ? 'Connected' : 'Static Route', 'teal'];
}
function parseRoutesTable(txt) {
  return String(txt || '').split('\n').filter(Boolean).map(l => {
    const dest = l.split(/\s+/)[0] || 'default';
    const gw = (l.match(/\bvia\s+(\S+)/) || [])[1] || 'direct';
    const dev = (l.match(/\bdev\s+(\S+)/) || [])[1] || '—';
    const metric = (l.match(/\bmetric\s+(\S+)/) || [])[1] || (l.match(/\bproto\s+(\S+)/) || [])[1] || '—';
    const [purpose, pCls] = routePurpose(dest, dev, gw);
    return { dest, gw, dev, metric, purpose, pCls };
  });
}
function scoreChannelsForBand(nets, band, country) {
  const validNets = (nets || []).filter(n => Number(n.channel) > 0 && (band === '5G' ? Number(n.channel) > 14 : Number(n.channel) <= 14));
  const isEU = /^(IN|GB|DE|FR|ES|IT|NL|AU|SG|JP)$/i.test(String(country || 'IN'));
  const allChans = band === '5G'
    ? [36, 40, 44, 48, 52, 56, 60, 64, 100, 104, 108, 112, 116, 120, 124, 128, 132, 136, 140, 144, 149, 153, 157, 161, 165]
    : (isEU ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  const nonDfs5 = [36, 40, 44, 48, 149, 153, 157, 161, 165];
  const dfsSet5 = new Set([52, 56, 60, 64, 100, 104, 108, 112, 116, 120, 124, 128, 132, 136, 140, 144]);
  const cands = band === '5G' ? nonDfs5 : [1, 6, 11];
  const byCh = {};
  const sigW = s => { const v = -Math.abs(Number(s) || 95); return Math.max(0.2, (v + 100) / 70); };
  validNets.forEach(n => {
    const ch = Number(n.channel);
    if (!byCh[ch]) byCh[ch] = { ap: 0, maxSig: -100, w: 0 };
    byCh[ch].ap++;
    const sv = -Math.abs(Number(n.signal) || 99);
    if (sv > byCh[ch].maxSig) byCh[ch].maxSig = sv;
    byCh[ch].w += sigW(n.signal);
  });
  const scores = {};
  cands.forEach(ch => {
    let score = 0, overlap = 0;
    const direct = byCh[ch] ? byCh[ch].ap : 0;
    if (band === '2.4G') {
      Object.entries(byCh).forEach(([k, info]) => {
        const diff = Math.abs(Number(k) - ch);
        if (diff === 0) score += info.w * 1.0;
        else if (diff <= 4) { const f = (5 - diff) / 5; score += info.w * f * 0.65; overlap += info.ap; }
      });
    } else {
      score = byCh[ch] ? byCh[ch].w : 0;
    }
    scores[ch] = { ch, direct, overlap, score: Math.round(score * 100) / 100, maxSig: byCh[ch] ? byCh[ch].maxSig : null };
  });
  const sorted = Object.values(scores).sort((a, b) => a.score - b.score || a.direct - b.direct || a.ch - b.ch);
  const best = sorted[0] ? sorted[0].ch : cands[0];
  const bestInfo = sorted[0] || { ch: best, direct: 0, overlap: 0, score: 0 };
  const activeContenders = sorted.filter(s => s.direct > 0 || s.overlap > 0 || s.ch === best).slice(0, 4);
  const clearNonDfs = band === '5G' ? nonDfs5.filter(ch => !byCh[ch] || byCh[ch].ap === 0) : [];
  const busyPeers = Object.entries(byCh)
    .map(([k, v]) => ({ ch: Number(k), ap: v.ap, maxSig: v.maxSig }))
    .filter(x => x.ch !== best)
    .sort((a, b) => b.ap - a.ap || b.maxSig - a.maxSig)
    .slice(0, 2);
  let reason;
  if (!validNets.length) {
    reason = `No nearby ${band} APs detected yet. Defaulting to clean non-DFS Ch ${best}.`;
  } else if (band === '5G' && clearNonDfs.length) {
    const avoid = busyPeers.length ? `; Ch ${best} avoids ${busyPeers.map(p => `Ch ${p.ch} (${p.ap} AP${p.ap === 1 ? '' : 's'})`).join(' and ')}` : '';
    reason = `${clearNonDfs.length} clear channel${clearNonDfs.length === 1 ? '' : 's'} found${avoid}.`;
  } else {
    const vs = busyPeers.length ? ` vs. ${busyPeers.map(p => `Ch ${p.ch} (${p.ap} AP${p.ap === 1 ? '' : 's'}${p.maxSig != null ? `, ${p.maxSig} dBm` : ''})`).join(', ')}` : '';
    reason = `Ch ${best} has ${bestInfo.direct} AP${bestInfo.direct === 1 ? '' : 's'}${bestInfo.overlap > 0 ? ' (lowest overlap)' : ' (cleanest)'}${vs}.`;
  }
  return { best, scores, sorted, activeContenders, clearNonDfs, allChans, nonDfs5, dfsSet5, validNets, byCh, reason, scannedLabel: band === '5G' ? `${nonDfs5.length} non-DFS channels` : `Ch ${allChans[0]}–${allChans[allChans.length - 1]}` };
}
function recommendBestChannel(nets, band) {
  return scoreChannelsForBand(nets, band, 'IN').best;
}

/* ---------- Tools: 17 Dedicated Full Pages (ZERO Blinking / ZERO Kickback!) ---------- */
function restorePerfBody() {
  const pf = $('pfBody'), host = document.querySelector('#v-perf .fw');
  if (pf && host && !host.contains(pf)) host.appendChild(pf);
}
function mountPerfBody(mountId, mode) {
  const target = $(mountId);
  if (!target) return;
  target.classList.add('v-perf-scope');
  withLayoutLock(target, () => {
    target.innerHTML = '';
    let pf = $('pfBody');
    if (window.LK_PERF && window.LK_PERF.ensureContainer) {
      pf = window.LK_PERF.ensureContainer(target);
    } else if (!pf) {
      pf = document.createElement('div');
      pf.id = 'pfBody';
      target.appendChild(pf);
    } else {
      target.appendChild(pf);
    }
    pf.hidden = false;
    if (window.LK_PERF && window.LK_PERF.setMode) {
      window.LK_PERF.setMode(mode);
    } else {
      pf.innerHTML = `<div class="v2-perf-skel" aria-busy="true"><div class="card pad"><b>${mode === 'mem' ? 'Memory Overview' : mode === 'net' ? 'Network Diagnostics' : 'Processor Overview'}</b><div class="dim small" style="margin-top:6px;">Loading telemetry…</div></div></div>`;
      let tries = 0;
      const waitPerf = setInterval(() => {
        tries++;
        if (window.LK_PERF && window.LK_PERF.setMode) {
          clearInterval(waitPerf);
          const curPf = window.LK_PERF.ensureContainer ? window.LK_PERF.ensureContainer(target) : $('pfBody');
          if (curPf && document.body.contains(curPf)) window.LK_PERF.setMode(mode);
        } else if (tries >= 20) clearInterval(waitPerf);
      }, 150);
    }
  });
}
function renderTools() {
  restorePerfBody();
  curToolSlug = '';
  const el = $('v2ToolsBody'); if (!el) return;
  el.dataset.activeSlug = 'hub';
  const dynSwap = formatSwapSubtitle(V2.storage);
  el.innerHTML = `<div class="lk-pghd"><div class="pgt"><h1>Tools</h1><span class="pgsub">Dedicated router diagnostics, blocking &amp; system utilities</span></div></div><div class="v2-tools-grid">${TOOLS_CATALOG.map(t => `<button type="button" class="v2-tool-tile" data-v2tool="${t.slug}">${sq(t.color, t.ic)}<b>${esc(t.title)}</b><span>${esc(t.slug === 'storage' ? dynSwap : t.desc)}</span></button>`).join('')}</div>`;
}
function renderToolsIfIdle() {
  const el = $('v2ToolsBody'); if (!el) return;
  if (!curToolSlug && el.dataset.activeSlug !== 'hub') renderTools();
}
function toolPageShell(title, sub, inner, rightHtml = '') {
  return `<div class="v2-tool-page"><div class="lk-pghd"><div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;"><button type="button" class="v2-tools-back" id="v2BackTools">← Back to Tools</button><div class="pgt"><h1>${esc(title)}</h1>${sub ? `<span class="pgsub">${esc(sub)}</span>` : ''}</div></div><div class="leg">${rightHtml}</div></div>${inner}</div>`;
}
async function openToolPage(slug, fromSync, force) {
  if (slug === 'vpn') { restorePerfBody(); curToolSlug = 'vpn'; if (!fromSync && window.V2_GO) window.V2_GO('vpn'); return; }
  if (slug === 'firewall') { restorePerfBody(); curToolSlug = 'firewall'; if (!fromSync && window.V2_GO) window.V2_GO('firewall'); return; }
  if (slug === 'storage') { restorePerfBody(); curToolSlug = 'storage'; if (!fromSync && window.V2_GO) window.V2_GO('storage'); return; }
  curToolSlug = slug;
  if (!fromSync && curView !== 'tools' && window.V2_GO) { window.V2_GO('tools'); return; }
  const el = $('v2ToolsBody'); if (!el) return;
  if (!force && fromSync && el.dataset.activeSlug === slug) return; // prevents poll() flicker/wipe!
  // CRITICAL: ALWAYS evacuate #pfBody back to #v-perf BEFORE overwriting el.innerHTML!
  restorePerfBody();
  el.dataset.activeSlug = slug;
  if (location.hash !== `#tools/${slug}`) history.replaceState(history.state, '', location.pathname + location.search + `#tools/${slug}`);

  if (slug === 'processes') {
    const ptab = V2.procTab || 'cpu';
    const subTabs = `<div class="v2-proc-subtabs" role="tablist">${[['cpu', 'Processor'], ['mem', 'Memory'], ['procs', 'Running Processes']].map(([id, lb]) => `<button type="button" role="tab" aria-selected="${ptab === id}" class="${ptab === id ? 'on' : ''}" data-v2-proctab="${id}">${lb}</button>`).join('')}</div>`;
    if (ptab === 'cpu' || ptab === 'mem') {
      el.innerHTML = toolPageShell('Processes & Performance', ptab === 'cpu' ? 'CPU history, per-core load & service breakdown' : 'Memory history, slab/conntrack & service RSS', `${subTabs}<div id="v2PerfMount" class="v-perf-scope"></div>`);
      mountPerfBody('v2PerfMount', ptab);
      return;
    }
    el.innerHTML = toolPageShell('Processes & Performance', 'Live BusyBox process table', `${subTabs}<div class="v2-bento-zone" data-bento-page="processes" data-proc-subtab="procs"><div class="card pad muted" data-wid="proc_table" data-widget-key="proc_table">Loading processes…</div></div>`, '<button type="button" class="btn" id="v2RefProcs">Refresh</button>');
    applyPageLayout('processes');
    try {
      const r = await Promise.race([
        call('x', 'v2_procs', null, null, { force: true }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('Request timed out after 12s')), 12000)),
      ]);
      if (curToolSlug !== 'processes' || V2.procTab !== 'procs') return;
      const rawText = (r && (r.text || (r.result && r.result.text))) || '';
      const parsed = parseTopTable(rawText);
      V2.procsData = parsed;
      const sorted = [...parsed.rows].sort((a, b) => b.cpu - a.cpu || b.vszPct - a.vszPct);
      el.innerHTML = toolPageShell('Processes & Performance', `${parsed.rows.length} running processes${parsed.load ? ' · Load ' + parsed.load : ''}`, `${subTabs}
        <div class="v2-bento-zone" data-bento-page="processes" data-proc-subtab="procs"><div class="card pad" data-wid="proc_table" data-widget-key="proc_table" data-wlbl="Running Processes Table"><div class="tblwrap"><table><thead><tr><th>PID</th><th>User</th><th>Stat</th><th class="r">VSZ</th><th class="r">CPU%</th><th class="r">MEM%</th><th>Command</th></tr></thead><tbody>${sorted.slice(0, 100).map(p => `<tr><td class="mono">${p.pid}</td><td>${esc(p.user)}</td><td class="dim">${esc(p.stat)}</td><td class="r mono nowrap">${esc(fmtVsz(p.vsz))}</td><td class="r"><div style="display:flex;align-items:center;gap:6px;justify-content:flex-end;"><span>${p.cpu}%</span><div class="v2-proc-bar"><i style="width:${Math.min(100, p.cpu)}%"></i></div></div></td><td class="r">${p.vszPct}%</td><td class="mono small">${esc(p.cmd)}</td></tr>`).join('') || '<tr><td colspan="7" class="dim">No processes parsed.</td></tr>'}</tbody></table></div></div></div>`, '<button type="button" class="btn" id="v2RefProcs">Refresh</button>');
      applyPageLayout('processes');
    } catch (e) {
      if (curToolSlug !== 'processes' || V2.procTab !== 'procs') return;
      el.innerHTML = toolPageShell('Processes & Performance', '', `${subTabs}<div class="v2-bento-zone" data-bento-page="processes" data-proc-subtab="procs"><div class="card pad muted" data-wid="proc_table" data-widget-key="proc_table">Failed to load processes: ${esc(e.message || e.error || 'unknown error')}</div></div>`, '<button type="button" class="btn" id="v2RefProcs">Retry</button>');
      applyPageLayout('processes');
    }
    return;
  }
  if (slug === 'diagnostics') {
    const dtab = V2.diagTab || 'net';
    const subTabs = `<div class="v2-proc-subtabs" role="tablist">${[['net', 'Network Diagnostics'], ['doctor', 'Lookout Mxv Diagnostics']].map(([id, lb]) => `<button type="button" role="tab" aria-selected="${dtab === id}" class="${dtab === id ? 'on' : ''}" data-v2-diagtab="${id}">${lb}</button>`).join('')}</div>`;
    if (dtab === 'doctor') {
      el.innerHTML = toolPageShell('Diagnostics & Doctor', 'Probes, flash/RAM limits & lookout doctor checks', `${subTabs}
        <div class="v2-bento-zone" data-bento-page="diagnostics" data-diag-subtab="doctor"><div class="card pad" data-wid="diag_doctor" data-widget-key="diag_doctor" data-wlbl="Lookout Mxv Doctor & Probes"><div class="th" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;"><h2 style="margin:0;font-size:15px;">Lookout Mxv Diagnostics</h2><div style="display:flex;gap:6px;"><button type="button" class="btn2 ghost" data-copy-txt="lookout doctor --report > report.json">Copy CLI report</button><button type="button" class="btn2 ghost" id="v2LoadDoctor">Run checks again</button></div></div><div id="v2DiagProbeBody" class="v2-kv-list" style="margin:8px 0 12px;"></div><div id="v2DoctorBody" class="small muted">Loading diagnostics…</div></div></div>`);
      applyPageLayout('diagnostics');
      loadDiagProbe(); loadDoctor();
      return;
    }
    el.innerHTML = toolPageShell('Diagnostics & Doctor', 'Ping, Traceroute, Nslookup & live network diagnostics capture', `${subTabs}
      <div class="card pad v2-diag-cmdbar" data-diag-cmdbar="1" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <select id="v2DiagTool" class="field" style="width:140px;height:36px;"><option value="ping">Ping</option><option value="traceroute">Traceroute</option><option value="nslookup">Nslookup</option></select>
        <input id="v2DiagTgt" class="field" value="1.1.1.1" placeholder="Target host/IP" style="flex:1;min-width:180px;height:36px;">
        <button type="button" class="btn pri" id="v2RunDiag">Run</button>
      </div>
      ${V2.diagOut ? `<div class="card pad"><h3 style="margin:0 0 6px">${esc(V2.diagTitle)}</h3><pre class="v2-doc-pre">${esc(V2.diagOut)}</pre></div>` : ''}
      <div id="v2PerfDiagMount" class="v-perf-scope"></div>`);
    mountPerfBody('v2PerfDiagMount', 'net');
    return;
  }
  if (slug === 'appblock') {
    await loadDeviceBlocks(true);
    const D = (window.LK && window.LK.D && window.LK.D()) || null;
    const active = D ? [...new Set((D.dns?.apps || []).map(a => a[0]))].slice(0, 12) : [];
    const nextSig = appBlockSignature('global', '', active);
    const curCard = el.querySelector('.v2-ab-card');
    if (!force && curCard && curCard.dataset.abSig === nextSig) return;
    const abSnap = snapshotAbUiState(el);
    el.innerHTML = toolPageShell('Block Applications', 'Block apps and websites across your entire home network', renderAppBlockerPanel('global', '', active));
    restoreAbUiState(el, abSnap);
    return;
  }
  if (slug === 'adblock') {
    const adEl = $('sAd');
    el.innerHTML = toolPageShell('Ad Blocking', 'StevenBlack unified DNS filter (separate from App Blocking)', '<div id="v2AdHost"></div>');
    if (adEl && $('v2AdHost')) { adEl.hidden = false; adEl.classList.remove('v2-sys-hidden'); $('v2AdHost').appendChild(adEl); }
    return;
  }
  if (slug === 'speedtest') {
    const sp = V2.speedtest || {};
    el.innerHTML = toolPageShell('Internet Speedtest', 'Cloudflare 25 MB single-stream HTTPS download test', `
      <div class="card pad" style="display:grid;gap:14px;">
        <div class="v2-sp-nums"><div class="v2-sp-stat"><span>Download</span><b>${sp.down_mbps != null ? sp.down_mbps : '—'}</b><small>Mbps</small></div><div class="v2-sp-stat"><span>Upload</span><b>${sp.up_mbps != null ? sp.up_mbps : '—'}</b><small>${esc(sp.up_note || 'Install curl for upload')}</small></div><div class="v2-sp-stat"><span>Ping</span><b>${sp.ping_idle_ms != null ? sp.ping_idle_ms : '—'}</b><small>${sp.ping_loaded_ms != null ? `/ ${sp.ping_loaded_ms} ms loaded` : 'ms'}</small></div></div>
        <div class="dim small">Last run: ${fmtAgoTime(sp.ts)}${sp.source ? ` (${esc(sp.source)})` : ''} · Note: <code>uclient-fetch</code> runs a single HTTPS stream over the active link (may read below multi-stream ISP plans on a Wi-Fi repeater); install <code>curl</code> for upload tests.</div>
        <div><button type="button" class="btn pri" id="v2RunSpeed" ${sp.running ? 'disabled' : ''}>${sp.running ? 'Testing…' : 'Run Speedtest Now'}</button></div>
      </div>`);
    return;
  }
  if (slug === 'lanspeed') {
    const r = V2.lanTestRes;
    el.innerHTML = toolPageShell('LAN Speed Test', 'Pure HTTP router-to-browser throughput check', `<div class="card pad" style="display:grid;gap:12px;"><p class="small muted" style="margin:0;">Downloads local router web assets repeatedly to estimate browser-to-router LAN speed (no iperf3 required).</p><div><button type="button" class="btn pri" id="v2RunLanSpeed" ${V2.lanTesting ? 'disabled' : ''}>${V2.lanTesting ? 'Testing LAN…' : 'Start LAN Test'}</button></div>${r ? `<div class="v2-met-grid"><div class="v2-met-item"><span>Measured Speed</span><b>${r.mbps} Mbps</b></div><div class="v2-met-item"><span>Bytes Read</span><b>${fmtBytes(r.bytes)}</b></div><div class="v2-met-item"><span>Elapsed</span><b>${r.ms} ms</b></div></div>` : ''}</div>`);
    return;
  }
  if (slug === 'routes') {
    el.innerHTML = toolPageShell('Route Table', 'IPv4 & IPv6 kernel routes with plain-English purpose badges', '<div class="card pad muted">Loading routes…</div>', '<button type="button" class="btn" id="v2RefRoutes">Refresh</button>');
    try {
      const r = await Promise.race([
        call('x', 'v2_routes'),
        new Promise((_, rej) => setTimeout(() => rej(new Error('Request timed out after 10s')), 10000)),
      ]);
      if (curToolSlug !== 'routes') return;
      const mk = rows => `<div class="tblwrap v2-tbl-scroll"><table><thead><tr><th>Purpose</th><th>Destination</th><th>Gateway</th><th>Interface</th><th>Metric/Proto</th></tr></thead><tbody>${rows.map(x => `<tr><td><span class="v2-pill ${x.pCls}">${esc(x.purpose)}</span></td><td class="mono"><b>${esc(x.dest)}</b></td><td class="mono">${esc(x.gw)}</td><td><span class="v2-pill blue">${esc(x.dev)}</span></td><td class="dim">${esc(x.metric)}</td></tr>`).join('') || '<tr><td colspan="5" class="dim">No routes.</td></tr>'}</tbody></table></div>`;
      el.innerHTML = toolPageShell('Route Table', 'IPv4 & IPv6 routing tables', `<div class="card pad"><h3>IPv4 Routes</h3>${mk(parseRoutesTable(r && r.ipv4))}</div><div class="card pad"><h3>IPv6 Routes</h3>${mk(parseRoutesTable(r && r.ipv6))}</div>`, '<button type="button" class="btn" id="v2RefRoutes">Refresh</button>');
    } catch (e) {
      if (curToolSlug !== 'routes') return;
      el.innerHTML = toolPageShell('Route Table', '', `<div class="card pad" style="display:grid;gap:10px;"><span class="muted">Failed to load routes: ${esc((e && (e.message || e.error)) || 'unknown error')}</span><div><button type="button" class="btn pri" id="v2RefRoutes">Retry</button></div></div>`, '<button type="button" class="btn" id="v2RefRoutes">Refresh</button>');
    }
    return;
  }
  if (slug === 'channels') {
    const nets = (V2.chanScanNets || []).map(n => ({ ...n, channel: Number(n.channel) > 0 ? Number(n.channel) : null }));
    const radios = (V2.wifi && Array.isArray(V2.wifi.radios) && V2.wifi.radios.length) ? V2.wifi.radios : [{ id: 'radio0', band: '2.4G' }, { id: 'radio1', band: '5G' }];
    const r24 = radios.find(r => r.band !== '5G') || { id: 'radio0', band: '2.4G' };
    const r5 = radios.find(r => r.band === '5G') || { id: 'radio1', band: '5G' };
    const up = V2.wifi && V2.wifi.uplink;
    const a24 = scoreChannelsForBand(nets, '2.4G', r24.country || 'IN');
    const a5 = scoreChannelsForBand(nets, '5G', r5.country || 'IN');
    const cur24 = Number(r24.live_channel || r24.channel) || null;
    const cur5 = Number(r5.live_channel || r5.channel) || null;
    const unkCount = nets.filter(n => !n.channel).length;
    const scanSel = V2.chanScanChoice || 'all';
    const tblBand = V2.chanTblBand || 'all';
    // Normalized congestion score (drives BOTH bar width and semantic Clear/Low/Moderate/High pill!)
    const scoreForBar = (ch, analysis, band) => {
      const info = analysis.byCh[ch];
      const ap = info ? info.ap : 0;
      if (ap === 0) return { raw: 0, ap: 0, lvl: 'Clear', cls: 'gray' };
      const w = info.w || ap;
      let adj = 0;
      if (band === '2.4G') {
        Object.entries(analysis.byCh).forEach(([k, o]) => {
          const d = Math.abs(Number(k) - ch);
          if (d > 0 && d <= 4) adj += (o.w || o.ap) * ((5 - d) / 5) * 0.45;
        });
      }
      const raw = Math.round((w + adj) * 100) / 100;
      const lvl = raw >= 4.2 || ap >= 5 ? ['High', 'rose'] : raw >= 1.5 || ap >= 2 ? ['Moderate', 'amber'] : ['Low', 'green'];
      return { raw, ap, lvl: lvl[0], cls: lvl[1] };
    };
    const buildBars = (analysis, curCh, band) => {
      const chSet = new Set(Object.keys(analysis.byCh).map(Number));
      if (analysis.best) chSet.add(analysis.best);
      if (curCh) chSet.add(curCh);
      const chList = [...chSet].filter(ch => ch > 0).sort((a, b) => a - b);
      if (!chList.length) return '';
      const scored = chList.map(ch => ({ ch, ...scoreForBar(ch, analysis, band) }));
      const maxRaw = Math.max(4.5, ...scored.map(x => x.raw));
      const rows = scored.map(x => {
        const isCur = curCh === x.ch, isBest = analysis.best === x.ch;
        const pct = x.raw === 0 ? 0 : Math.min(100, Math.max(8, Math.round((x.raw / maxRaw) * 100)));
        const barCol = x.cls === 'rose' ? 'var(--v2-rose)' : x.cls === 'amber' ? 'var(--v2-amber)' : x.cls === 'green' ? 'var(--v2-green)' : 'transparent';
        return `<div class="v2-ch-row"><span class="v2-ch-lbl">Ch ${x.ch}${isCur ? ' <em class="v2-ch-tag cur">Now</em>' : ''}${isBest ? ' <em class="v2-ch-tag best">Best</em>' : ''}</span><div class="v2-mp-bar v2-ch-track"><i style="width:${pct}%;background:${barCol}"></i></div><span class="v2-pill ${x.cls}">${x.lvl}</span><span class="r dim small nowrap v2-tabnum">${x.ap} AP${x.ap === 1 ? '' : 's'}</span></div>`;
      }).join('');
      return `<div class="v2-ch-bars"><div class="v2-ch-bars-hd">Channel Occupancy</div>${rows}</div>`;
    };
    const buildBandCard = (rad, analysis, curCh, band) => {
      const shareSta = !!(up && up.device === rad.id);
      const opts = [`<option value="auto"${String(rad.channel) === 'auto' ? ' selected' : ''}>Auto</option>`].concat(analysis.allChans.map(ch => {
        const tags = [];
        if (ch === analysis.best) tags.push('Best');
        if (ch === curCh) tags.push('Current');
        if (band === '5G' && analysis.dfsSet5.has(ch)) tags.push('DFS');
        return `<option value="${ch}"${ch === curCh ? ' selected' : ''}>Ch ${ch}${tags.length ? ' (' + tags.join(', ') + ')' : ''}</option>`;
      })).join('');
      const chips = analysis.activeContenders.map(s => `<span class="v2-ch-chip${s.ch === analysis.best ? ' is-best' : ''}">Ch ${s.ch} · ${s.direct} AP${s.direct === 1 ? '' : 's'}</span>`).join('')
        + (analysis.clearNonDfs.length > 1 ? `<span class="v2-ch-chip is-clear">+${analysis.clearNonDfs.length} clear</span>` : '');
      return `<div class="card pad v2-ch-card">
        <div class="v2-ch-card-hd">
          <div class="v2-ch-title"><b>${band === '5G' ? '5 GHz' : '2.4 GHz'}</b><span class="v2-ch-rad">${esc(rad.id)}</span></div>
          <div class="v2-ch-badges">${curCh ? `<span class="v2-pill gray">Current: Ch ${curCh}</span>` : ''}<span class="v2-pill green">Best: Ch ${analysis.best}</span></div>
        </div>
        <div class="dim small v2-ch-meta">${esc(analysis.scannedLabel)} · ${analysis.validNets.length} AP${analysis.validNets.length === 1 ? '' : 's'}</div>
        <p class="v2-ch-reason small">${esc(analysis.reason)}</p>
        <div class="v2-ch-chips">${chips}</div>
        ${buildBars(analysis, curCh, band)}
        ${shareSta ? `<div class="v2-ch-warn">⚠ Repeater uplink <code>"${esc(up.ssid || 'STA')}"</code> shares ${esc(rad.id)} — changing channel manually may briefly drop the link.</div>` : ''}
        <div class="v2-ch-foot">
          <button type="button" class="btn pri v2-ch-rec-btn" data-apply-ch="${analysis.best}" data-apply-rad="${esc(rad.id)}">Apply Recommended (Ch ${analysis.best})</button>
          <div class="v2-ch-pick-row"><select id="v2Pick_${esc(rad.id)}" class="field v2-ch-sel" aria-label="Custom ${band} channel">${opts}</select><button type="button" class="btn v2-ch-apply" data-apply-pick="v2Pick_${esc(rad.id)}" data-apply-rad="${esc(rad.id)}">Apply</button></div>
        </div>
      </div>`;
    };
    const show24 = scanSel === 'all' || scanSel === r24.id;
    const show5 = scanSel === 'all' || scanSel === r5.id;
    const cardsHtml = `${show24 ? buildBandCard(r24, a24, cur24, '2.4G') : ''}${show5 ? buildBandCard(r5, a5, cur5, '5G') : ''}`;
    const tblNets = nets.filter(n => {
      if (tblBand === 'all') return true;
      const b = n.band || (n.channel && n.channel > 14 ? '5G' : '2.4G');
      return tblBand === '5G' ? b === '5G' : b !== '5G';
    });
    const bandPills = `<div class="v2-ch-seg" role="tablist" aria-label="Scan band filter">
      <button type="button" role="tab" aria-selected="${scanSel === 'all'}" class="${scanSel === 'all' ? 'on' : ''}" data-ch-scanband="all">All bands</button>
      <button type="button" role="tab" aria-selected="${scanSel === r24.id}" class="${scanSel === r24.id ? 'on' : ''}" data-ch-scanband="${esc(r24.id)}">2.4 GHz</button>
      <button type="button" role="tab" aria-selected="${scanSel === r5.id}" class="${scanSel === r5.id ? 'on' : ''}" data-ch-scanband="${esc(r5.id)}">5 GHz</button>
    </div>`;
    const tblPills = `<div class="v2-ch-seg sm" role="tablist" aria-label="Filter nearby networks">
      <button type="button" class="${tblBand === 'all' ? 'on' : ''}" data-ch-tblband="all">All</button>
      <button type="button" class="${tblBand === '2.4G' ? 'on' : ''}" data-ch-tblband="2.4G">2.4 GHz</button>
      <button type="button" class="${tblBand === '5G' ? 'on' : ''}" data-ch-tblband="5G">5 GHz</button>
    </div>`;
    el.innerHTML = toolPageShell('Channel Analysis', 'Real channel scoring, overlap rationale & custom channel picker', `
      <div class="v2-ch-toolbar">
        ${bandPills}
        <button type="button" class="btn pri" id="v2ScanBtnTool" ${V2.scanningChan ? 'disabled' : ''}>${V2.scanningChan ? 'Scanning…' : 'Scan Channels'}</button>
        ${unkCount ? `<span class="v2-pill gray">${unkCount} unknown ch</span>` : ''}
      </div>
      <div class="v2-ch-grid${show24 && show5 ? ' is-pair' : ''}">${cardsHtml}</div>
      <div class="card v2-ch-tbl-card">
        <div class="v2-ch-tbl-hd">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;"><b>Nearby Networks</b><span class="v2-pill gray v2-tabnum">${tblNets.length} AP${tblNets.length === 1 ? '' : 's'}</span></div>
          ${tblPills}
        </div>
        ${tblNets.length ? `<div class="v2-ch-tbl-scroll"><table class="v2-ch-tbl"><thead><tr><th>SSID</th><th>BSSID</th><th>Band</th><th>Ch</th><th>Signal</th><th>Security</th></tr></thead><tbody>${tblNets.slice(0, 60).map(n => `<tr><td><b class="sen">${esc(n.ssid || '(hidden)')}</b></td><td class="mono small sen">${esc(n.bssid || '—')}</td><td><span class="v2-band-pill ${n.band === '5G' ? 'g5' : ''}">${esc(n.band || (n.channel && n.channel > 14 ? '5G' : '2.4G'))}</span></td><td class="v2-tabnum">${n.channel ? 'Ch ' + n.channel : '<span class="dim">—</span>'}</td><td class="v2-tabnum nowrap">${fmtSig(n.signal)}</td><td><span class="v2-ch-sec">${esc(n.encryption || 'Open')}</span></td></tr>`).join('')}</tbody></table></div>` : '<div class="dim small" style="padding:18px 16px;">Click Scan Channels to populate real occupancy bars and nearby APs.</div>'}
      </div>`);
    return;
  }
  if (slug === 'logs') {
    el.innerHTML = toolPageShell('System Log', 'Latest 200 logread lines', `<div class="card pad"><div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;align-items:center;">${['all', 'err', 'warn', 'info'].map(s => `<button type="button" class="btn ${V2.logSev === s ? 'pri' : ''}" data-logsev="${s}">${s.toUpperCase()}</button>`).join('')}<input type="search" id="v2LogFilter" class="field" placeholder="Filter log…" style="flex:1;min-width:140px;height:32px;"></div><div id="v2SysLogBox" class="v2-log-box">Loading…</div></div>`, '<button type="button" class="btn" id="v2DlLog">Download</button><button type="button" class="btn" id="v2RefreshLog">Refresh</button>');
    loadSysLog(); return;
  }
  if (slug === 'antileech') {
    const D = (window.LK && window.LK.D && window.LK.D()) || null, devs = D ? D.devices : [];
    el.innerHTML = toolPageShell('Anti-Leech Guard', 'Quick quarantine & stranger blocking', `<div class="card pad"><div class="tblwrap"><table><thead><tr><th>Device</th><th>IP</th><th>MAC</th><th class="r">Action</th></tr></thead><tbody>${devs.map(d => `<tr><td><b>${esc(d._c ? d._c.label : d.mac)}</b>${d.me ? ' <span class="you">You</span>' : ''}</td><td>${esc(d.ip || '—')}</td><td class="mono">${esc(d.mac)}</td><td class="r">${d.me ? '<span class="dim small">trusted</span>' : `<button type="button" class="v2-row-blk${d.blocked ? ' un' : ''}" data-quickblk="${esc(d.mac)}" data-qact="${d.blocked ? 'unblock' : 'block'}">${d.blocked ? 'Unblock' : 'Block'}</button>`}</td></tr>`).join('') || '<tr><td colspan="4" class="dim">No devices online.</td></tr>'}</tbody></table></div></div>`);
    return;
  }
  if (slug === 'opkg') {
    el.innerHTML = toolPageShell('Software Packages (opkg)', 'Core OpenWrt packages are locked', '<div id="v2OpkgBody" class="card pad muted">Loading packages…</div>', '<button type="button" class="btn" id="v2OpkgUpdBtn">Update Lists</button>');
    loadOpkg(); return;
  }
  if (slug === 'services') {
    el.innerHTML = toolPageShell('Startup Services', 'Boot symlinks (/etc/rc.d/S*) & runtime state', '<div class="card pad"><div id="v2ServicesBody" class="small muted">Loading…</div></div>', '<label class="small" style="display:flex;align-items:center;gap:6px;"><input type="checkbox" id="v2ShowBootSvcs"' + (V2.showLowLevelSvcs ? ' checked' : '') + '> Show low-level boot scripts</label>');
    loadServices(); return;
  }
  if (slug === 'cron') {
    el.innerHTML = toolPageShell('Scheduled Tasks (Cron)', 'Background scheduler for automatic router tasks (/etc/crontabs/root)', `<div class="card pad" style="display:grid;gap:10px;"><div class="kv ctl">
      <div><span class="k">Hourly Speedtest</span><span class="v"><label class="sw"><input type="checkbox" id="v2CronSpeed"><i aria-hidden="true"></i></label></span></div>
      <div><span class="k">Daily Adblock Refresh (04:00)</span><span class="v"><label class="sw"><input type="checkbox" id="v2CronAd"><i aria-hidden="true"></i></label></span></div>
      <div><span class="k">Night Mode LEDs (off 23:00 / on 07:00)</span><span class="v"><label class="sw"><input type="checkbox" id="v2CronLed"><i aria-hidden="true"></i></label></span></div>
      <div><span class="k">Daily Log &amp; Temp Cleanup (03:15)</span><span class="v"><label class="sw"><input type="checkbox" id="v2CronClean"><i aria-hidden="true"></i></label></span></div>
      <div><span class="k">Block-IP Refresh (every 15m, fallback)</span><span class="v"><label class="sw"><input type="checkbox" id="v2CronBlkRef"><i aria-hidden="true"></i></label></span></div>
      <div><span class="k">Weekly Config Backup (Sun 03:30)</span><span class="v"><label class="sw"><input type="checkbox" id="v2CronBak"><i aria-hidden="true"></i></label></span></div>
      <div><span class="k">Weekly Scheduled Reboot (Sun 04:00)</span><span class="v"><label class="sw"><input type="checkbox" id="v2CronReb"><i aria-hidden="true"></i></label></span></div>
    </div><div style="display:flex;gap:8px;flex-wrap:wrap;"><input id="v2CronCustom" class="field" placeholder="Custom cron line (e.g. 0 5 * * * /bin/cmd)" style="flex:1;min-width:200px;height:34px;"><button type="button" class="btn pri" id="v2CronAddBtn">Add Entry</button></div><pre id="v2CronPre" class="v2-doc-pre">Loading…</pre></div>`);
    loadCron(); return;
  }
  if (slug === 'qr') {
    await loadWifiIfaces(true);
    const aps = (V2.wifi && V2.wifi.ifaces) || [];
    el.innerHTML = toolPageShell('Wi-Fi QR Poster', 'Printable QR share cards generated in browser', `<div class="v2-qr-grid">${aps.map(a => { const pl = wifiQrString(a.ssid, a.key, a.encryption); return `<div class="v2-qr-poster-card"><h3 style="margin:0">${esc(a.ssid || a.id)}</h3><span class="v2-band-pill ${a.band === '5G' ? 'g5' : ''}">${esc(a.band)}${a.is_guest ? ' · Guest' : ''}</span>${qrEncodeSVG(pl)}<div class="small mono dim">${esc(a.encryption === 'none' ? 'Open network' : 'WPA/WPA2/WPA3')}</div><button type="button" class="btn" data-copy-txt="${esc(a.key || '')}" ${a.key ? '' : 'disabled'}>Copy Password</button></div>`; }).join('') || '<div class="card pad dim">No Wi-Fi APs found.</div>'}</div>`);
    return;
  }
  renderTools();
}

/* ---------- Firewall & Router Storage ---------- */
async function loadFirewall(silent) { try { V2.firewall = await call('x', 'v2_firewall'); if (!silent) renderFirewall(); } catch (e) {} }
function renderFirewall() {
  const el = $('v2FirewallBody'); if (!el) return; const fw = V2.firewall; if (!fw) { el.innerHTML = '<div class="card pad muted">Loading firewall…</div>'; return; }
  el.innerHTML = toolPageShell('Firewall & Offload', 'Flow offloading, port forwards & zones', `<div class="card pad" style="display:grid;gap:12px;"><h3 style="margin:0">Flow Offloading</h3><div style="display:flex;flex-wrap:wrap;gap:20px;align-items:center;"><label style="display:flex;align-items:center;gap:8px;cursor:pointer;"><span class="sw"><input type="checkbox" id="v2SwOffload" ${fw.flow_offloading ? 'checked' : ''}><i aria-hidden="true"></i></span><span>Software Flow Offloading</span></label><label style="display:flex;align-items:center;gap:8px;cursor:pointer;"><span class="sw"><input type="checkbox" id="v2HwOffload" ${fw.flow_offloading_hw ? 'checked' : ''}><i aria-hidden="true"></i></span><span>Hardware Flow Offloading (MT7621)</span></label></div><p class="dim small" style="margin:0;">Note: hardware flow offloading lets already-established streams bypass software drop rules.</p></div><div class="card pad" style="display:grid;gap:10px;"><div class="v2-wcard-hd"><h3 style="margin:0">Port Forwarding</h3><button type="button" class="btn" id="v2AddFwdBtn">Add Rule</button></div><div class="tblwrap"><table><thead><tr><th>Name</th><th>Proto</th><th>External</th><th>Internal</th><th class="r">Action</th></tr></thead><tbody>${(fw.redirects || []).map(r => `<tr><td><b>${esc(r.name)}</b></td><td>${esc(r.proto).toUpperCase()}</td><td>${esc(r.src_dport)}</td><td>${esc(r.dest_ip)}:${esc(r.dest_port)}</td><td class="r"><button type="button" class="btn dng" data-fwd-del="${esc(r.id)}">Delete</button></td></tr>`).join('') || '<tr><td colspan="5" class="dim">No rules.</td></tr>'}</tbody></table></div></div><div class="card pad" style="display:grid;gap:10px;"><h3 style="margin:0">Zones</h3><div class="tblwrap"><table><thead><tr><th>Zone</th><th>Input</th><th>Output</th><th>Forward</th><th>MASQ</th></tr></thead><tbody>${(fw.zones || []).map(z => `<tr><td><b>${esc(z.name)}</b></td><td>${esc(z.input)}</td><td>${esc(z.output)}</td><td>${esc(z.forward)}</td><td>${z.masq ? 'Yes' : 'No'}</td></tr>`).join('')}</tbody></table></div></div>`);
}
function findMount(mounts, targets) { if (!Array.isArray(mounts)) return null; for (const t of targets) { const hit = mounts.find(m => String(m.mount || '').trim() === t); if (hit) return hit; } return null; }
async function loadStorage(silent) { try { V2.storage = await call('x', 'storage_info'); if (!silent) renderStorage(); } catch (e) {} }
function renderStorage() {
  const el = $('v2StorageBody'); if (!el) return; const st = V2.storage; if (!st) { el.innerHTML = '<div class="card pad muted">Loading storage &amp; swap…</div>'; return; }
  const mounts = st.mounts || [], rom = st.partitions?.rom || findMount(mounts, ['/rom', '/']), tmp = st.partitions?.tmp || findMount(mounts, ['/tmp']), ov = st.partitions?.overlay || findMount(mounts, ['/overlay', '/rom/overlay']), lk = st.partitions?.lookout || findMount(mounts, ['/srv/lookout', '/mnt/sda1']);
  const bar = (t, p) => p ? `<div class="v2-st-row"><div class="v2-st-hd"><b>${esc(t)} <span class="dim small">${esc(p.mount)}</span></b><span class="nowrap">${fmtKb(p.used_kb)} / ${fmtKb(p.total_kb)} (${p.pct}%)</span></div><div class="v2-st-bar"><i class="${p.pct >= 90 ? 'bad' : p.pct >= 75 ? 'warn' : ''}" style="width:${Math.min(100, p.pct)}%"></i></div></div>` : `<div class="v2-st-row"><div class="v2-st-hd"><b>${esc(t)}</b><span class="dim">Not mounted</span></div><div class="v2-st-bar"><i style="width:0%"></i></div></div>`;
  const swPct = st.swap_total_kb ? Math.round((st.swap_used_kb / st.swap_total_kb) * 100) : 0;
  el.innerHTML = toolPageShell('Router Storage & USB', 'Partitions, mounts & /srv/lookout swapfile', `<div class="v2-net-grid" style="grid-template-columns:repeat(auto-fit,minmax(340px,1fr));"><div class="card pad"><div class="v2-st-list">${bar('ROM (Firmware)', rom)}${bar('Tmp (RAM /tmp)', tmp)}${bar('Overlay (/rom/overlay)', ov)}${bar('USB Storage (/srv/lookout)', lk)}<div class="v2-st-row"><div class="v2-st-hd"><b>Swapfile (${esc(st.swapfile_path)})</b><span class="nowrap">${st.swapfile_active ? `Active · ${fmtKb(st.swap_used_kb)} / ${fmtKb(st.swap_total_kb)} (${swPct}%)` : st.swapfile_exists ? 'Present (inactive)' : 'Not found'}</span></div><div class="v2-st-bar"><i class="${swPct >= 80 ? 'warn' : ''}" style="width:${st.swapfile_active ? swPct : 0}%"></i></div></div></div></div><div class="card pad" style="display:grid;gap:10px;"><h3 style="margin:0">Mounts</h3><div class="tblwrap v2-tbl-scroll"><table><thead><tr><th>Device</th><th>Mount</th><th class="r nowrap">Used</th><th class="r nowrap">Free</th><th class="r nowrap">%</th></tr></thead><tbody>${mounts.map(m => `<tr><td class="mono">${esc(m.fs)}</td><td><b>${esc(m.mount)}</b></td><td class="r nowrap">${fmtKb(m.used_kb)}</td><td class="r nowrap">${fmtKb(m.avail_kb)}</td><td class="r nowrap">${m.pct}%</td></tr>`).join('')}</tbody></table></div></div></div>`, '<button type="button" class="btn" id="v2CleanTmpBtn">Clean Temp Logs</button>');
}

/* ---------- Rebuilt 6-Category Settings (NO Forced Setup Redirects!) ---------- */
function sysCardKey(c) {
  if (c.id) return c.id;
  if (c.querySelector('#sDns')) return '_dns';
  if (c.querySelector('#sStorage')) return '_storage';
  if (c.querySelector('#sCloud')) return '_cloud';
  if (c.querySelector('#resetAll')) return '_reset';
  if (c.querySelector('#signout')) return '_signout';
  const h = c.querySelector('h2'); if (h && /dashboard/i.test(h.textContent)) return '_dashauth';
  return '';
}
function buildSettingsShell() {
  const vSet = $('v-settings'); if (!vSet) return;
  const col = vSet.querySelector('.col'); if (!col || col.parentElement.classList.contains('v2-set-shell')) return;
  const shell = document.createElement('div'); shell.className = 'v2-set-shell';
  const menu = document.createElement('nav'); menu.className = 'v2-set-menu'; menu.id = 'v2SetMenu';
  menu.innerHTML = SET_CATS.map(c => `<button type="button" class="v2-set-item${V2.sysSub === c.id ? ' on' : ''}" data-setcat="${c.id}">${sq(c.color, c.ic)}<span class="meta"><b>${esc(c.label)}</b><small>${esc(c.desc)}</small></span><span class="dim">›</span></button>`).join('');
  col.parentNode.insertBefore(shell, col); shell.appendChild(menu); shell.appendChild(col);
  const back = document.createElement('button'); back.type = 'button'; back.className = 'v2-tools-back v2-set-back'; back.id = 'v2SetBack'; back.textContent = '← Settings';
  col.insertBefore(back, col.firstChild);
  injectSystemCards();
}
function filterSettingsSections(sub) {
  const vSet = $('v-settings'); if (!vSet) return;
  vSet.classList.remove('indexOnly');
  vSet.classList.toggle('v2-set-idx', !!V2.setIndexMobile);
  vSet.classList.toggle('v2-if-mode', sub === 'interfaces');
  document.querySelectorAll('#v2SetMenu .v2-set-item').forEach(b => b.classList.toggle('on', b.dataset.setcat === sub));
  const groups = {
    general:    ['v2SysInfoCard', 'sUpd', 'v2GeneralPrefs', 'v2SysHostCard', '_signout'],
    interfaces: ['sDnsCard', '_dns', 'v2NetProfCard'],
    storage:    ['_storage', 'sRec'],
    // Single canonical deterministic order for Access & Privacy (never shuffles between .scol wrappers!)
    privacy:    ['sDashAuth', 'sShell', 'v2AppBlkLinkCard', 'sAllow', 'sBlk', '_cloud', 'sRemoteC'],
    backup:     ['v2BackupCard', 'v2SvcRstCard', 'v2DangerCard', 'v2SetupResetCard'],
  };
  const showSet = new Set(groups[sub] || groups.general);
  const canonOrder = new Map((groups[sub] || []).map((k, i) => [k, i]));
  // Synchronously stamp data-widget-key & --v2-span BEFORE first paint to eliminate 1/12 strip flash!
  const setLayout = getPageLayout(V2.prefs || DEFAULT_PREFS, 'settings');
  const setById = new Map((setLayout || []).map(w => [w.id, w]));
  const usedSetKeys = new Set();
  const setDefs = PAGE_WIDGETS.settings || [];
  document.querySelectorAll('#v-settings .card2').forEach(c => {
    const key = sysCardKey(c), show = !!key && showSet.has(key);
    if (key) c.dataset.v2Key = key;
    c.classList.toggle('v2-sys-hidden', !show); c.hidden = !show;
    if (show) {
      if (canonOrder.has(key)) c.style.order = String(canonOrder.get(key));
      const wKey = semanticKeyFor('settings', c, setDefs, usedSetKeys);
      if (wKey) {
        usedSetKeys.add(wKey);
        c.dataset.widgetKey = wKey;
        c.dataset.wid = wKey;
        const cfg = setById.get(wKey);
        const sp = cfg && [3, 4, 6, 8, 12].includes(Number(cfg.colSpan)) ? Number(cfg.colSpan) : 12;
        c.style.setProperty('--v2-span', String(sp));
        c.setAttribute('data-col-span', String(sp));
        [3, 4, 6, 8, 12].forEach(s => c.classList.toggle(`span-${s}`, s === sp));
      } else {
        c.style.setProperty('--v2-span', '12');
      }
    }
  });
  document.querySelectorAll('#v-settings .scol').forEach(sc => {
    sc.hidden = ![...sc.querySelectorAll('.card2')].some(c => !c.classList.contains('v2-sys-hidden'));
  });
  // Keep Access & Privacy cards inside ONE deterministic container so background polls never shuffle them!
  const detail = $('sDetail');
  if (detail) {
    let pWrap = $('v2PrivWrap');
    if (sub === 'privacy') {
      if (!pWrap) { pWrap = document.createElement('div'); pWrap.id = 'v2PrivWrap'; pWrap.className = 'v2-priv-wrap v2-bento-zone'; pWrap.dataset.bentoPage = 'settings'; detail.appendChild(pWrap); }
      const pOrder = groups.privacy;
      pOrder.forEach(k => {
        const el = k === '_cloud'
          ? (detail.querySelector('.card2[data-v2-key="_cloud"]') || document.querySelector('#v-settings .card2[data-v2-key="_cloud"]'))
          : $(k);
        if (el) {
          el.dataset.v2OrigPar = el.dataset.v2OrigPar || (el.parentElement && el.parentElement !== pWrap ? (el.parentElement.id || el.parentElement.dataset.section || '') : '');
          if (el.parentElement !== pWrap) pWrap.appendChild(el);
        }
      });
      pWrap.hidden = false;
    } else if (pWrap) {
      pWrap.hidden = true;
    }
  }
  // Keep Interface Roles & DNS & Network Links inside a single .v2-bento-zone with layout lock
  const ifCard = $('v2NetProfCard'), dnsCard = $('sDnsCard');
  if (detail && ifCard && dnsCard) {
    let wrap = $('v2IfWrap');
    withLayoutLock(detail, () => {
      if (sub === 'interfaces') {
        if (!wrap) { wrap = document.createElement('div'); wrap.id = 'v2IfWrap'; wrap.className = 'v2-if-wrap v2-bento-zone'; wrap.dataset.bentoPage = 'settings'; detail.appendChild(wrap); }
        else { wrap.classList.add('v2-bento-zone'); wrap.dataset.bentoPage = 'settings'; }
        if (ifCard.parentElement !== wrap) wrap.appendChild(ifCard);
        if (dnsCard.parentElement !== wrap) wrap.appendChild(dnsCard);
        wrap.hidden = false;
        applyPageLayout('settings');
      } else if (wrap) {
        wrap.hidden = true;
        const ex = $('v2SysExtra'); if (ex && ifCard.parentElement === wrap) ex.appendChild(ifCard);
        const ns = detail.querySelector('.scol[data-section="network"]'); if (ns && dnsCard.parentElement === wrap) ns.insertBefore(dnsCard, ns.firstChild);
      }
    });
  }
  if (sub === 'privacy') updateBlockedDevicesNote();
}
function updateBlockedDevicesNote() {
  const note = $('v2AppBlkDevsNote'); if (!note) return;
  const devs = (V2.blocks && V2.blocks.devices) || {};
  const macs = Object.keys(devs).filter(m => Object.values(devs[m] || {}).some(Boolean));
  if (!macs.length) { note.hidden = true; note.innerHTML = ''; return; }
  const labels = macs.slice(0, 4).map(m => `<b>${esc(getDeviceLabelByMac(m))}</b>`).join(', ');
  note.hidden = false;
  note.innerHTML = `${macs.length} device${macs.length === 1 ? '' : 's'} with per-device app blocks (${labels}${macs.length > 4 ? ` +${macs.length - 4}` : ''}) · <button type="button" class="linkbtn blue small" data-v2tool="appblock">Open Block Applications</button>`;
}
function syncThemeControls() {
  const curTh = document.documentElement.dataset.theme || 'system';
  document.querySelectorAll('[data-v2th]').forEach(x => x.classList.toggle('on', x.dataset.v2th === curTh));
  if ($('v2RedactDef')) $('v2RedactDef').checked = document.documentElement.classList.contains('redact');
  const p = V2.prefs || DEFAULT_PREFS;
  document.querySelectorAll('[data-v2-preset]').forEach(x => x.classList.toggle('on', x.dataset.v2Preset === (p.themePreset || 'ocean')));
  if ($('v2Col1')) $('v2Col1').value = p.primaryColor || '#2563eb';
  if ($('v2Col2')) $('v2Col2').value = p.secondaryColor || '#06b6d4';
}
function injectSystemCards() {
  const detail = $('sDetail') || document.querySelector('#v-settings .col'); if (!detail) return;
  let extra = $('v2SysExtra');
  if (!extra) { extra = document.createElement('div'); extra.className = 'scol'; extra.id = 'v2SysExtra'; detail.insertBefore(extra, detail.firstChild); }
  const prefs = V2.prefs || DEFAULT_PREFS;
  if (!$('v2SysInfoCard')) {
    const c = document.createElement('div'); c.className = 'card2'; c.id = 'v2SysInfoCard';
    c.innerHTML = `<div class="th"><h2>Device Info</h2></div><div id="v2SysInfoBody" class="v2-sysinfo-grid"><div class="dim small">Loading…</div></div>`;
    extra.appendChild(c);
  }
  if (!$('v2GeneralPrefs')) {
    const c = document.createElement('div'); c.className = 'card2'; c.id = 'v2GeneralPrefs';
    c.innerHTML = `<div class="th"><h2>Appearance &amp; Theme</h2></div><div class="kv ctl">
      <div><span class="k">Appearance</span><span class="v"><span class="seg" id="v2ThSeg"><button type="button" data-v2th="light">Light</button><button type="button" data-v2th="dark">Dark</button><button type="button" data-v2th="system">System</button></span></span></div>
      <div><span class="k">Hide Sensitive Details</span><span class="v"><label class="sw"><input type="checkbox" id="v2RedactDef"><i aria-hidden="true"></i></label></span></div>
      <div><span class="k">Auto Refresh</span><span class="v"><label class="sw"><input type="checkbox" id="v2AutoRef" ${prefs.autoRefresh !== false ? 'checked' : ''}><i aria-hidden="true"></i></label></span></div>
      <div><span class="k">Refresh Interval</span><span class="v"><select id="v2RefInt" class="field" style="height:32px">${[2, 5, 10, 30].map(s => `<option value="${s}" ${(prefs.refreshInterval || 5) == s ? 'selected' : ''}>${s}s</option>`).join('')}</select></span></div>
      <div class="v2-layout-row"><span class="k">Layout &amp; Customization</span><span class="v"><button type="button" class="btn" id="v2ResetAllLayouts">Reset All Layouts</button></span></div>
    </div><div style="padding-top:10px;"><div class="v2-preset-grid">${PRESETS.map(pr => `<button type="button" class="v2-preset-btn${(prefs.themePreset || 'ocean') === pr.id ? ' on' : ''}" data-v2-preset="${pr.id}"><span class="v2-preset-sw" style="background:linear-gradient(135deg,${pr.c1} 0%,${pr.c2} 55%,${pr.c3} 100%)"></span>${esc(pr.label)}</button>`).join('')}</div><div class="v2-color-pick-row"><label>Primary <input type="color" id="v2Col1" value="${esc(prefs.primaryColor || '#2563eb')}"></label><label>Secondary <input type="color" id="v2Col2" value="${esc(prefs.secondaryColor || '#06b6d4')}"></label><button type="button" class="linkbtn blue small" id="v2ResetColors">Reset</button></div></div>`;
    extra.appendChild(c);
  }
  if (!$('v2SysHostCard')) {
    const c = document.createElement('div'); c.className = 'card2'; c.id = 'v2SysHostCard';
    c.innerHTML = `<div class="th"><h2>Hostname, Timezone &amp; LEDs</h2></div><div style="display:grid;gap:10px;">
      <label class="small muted">Hostname<input id="v2HostIn" class="field" placeholder="OpenWrt" style="height:34px;margin-top:3px;"></label>
      <label class="small muted">Timezone<select id="v2TzIn" class="field" style="height:34px;margin-top:3px;">${TZ_CHOICES.map(([z, l]) => `<option value="${esc(z)}">${esc(l)}</option>`).join('')}</select></label>
      <div style="display:flex;align-items:center;justify-content:space-between;"><span class="small">Night Mode LEDs</span><label class="sw" style="margin:0"><input type="checkbox" id="v2LedNight"><i aria-hidden="true"></i></label></div>
      <div><button type="button" class="btn pri" id="v2SaveHostTz">Save Identity</button></div></div>`;
    extra.appendChild(c);
  }
  if (!$('v2NetProfCard')) {
    const c = document.createElement('div'); c.className = 'card2'; c.id = 'v2NetProfCard';
    c.innerHTML = `<div class="th"><h2>Interface Roles</h2><button type="button" class="btn2 ghost" id="v2IfRolesRef">Refresh</button></div><div id="v2IfRolesBody" class="small muted">Loading interfaces…</div><div class="v2-ifrole-acts"><button type="button" class="btn pri" id="v2IfRolesSave">Save &amp; Apply</button></div>`;
    extra.appendChild(c);
  }
  if (!$('v2AppBlkLinkCard')) {
    const c = document.createElement('div'); c.className = 'card2'; c.id = 'v2AppBlkLinkCard';
    c.innerHTML = `<div class="th"><h2>Filtering Tools</h2></div><p class="small muted" style="margin:0 0 10px;">Ad Blocking and Router-Level App Blocking live in dedicated Tools pages.</p><div style="display:flex;gap:8px;flex-wrap:wrap;"><button type="button" class="btn pri" data-v2tool="appblock">Block Applications</button><button type="button" class="btn" data-v2tool="adblock">Ad Blocking</button></div>`;
    extra.appendChild(c);
  }
  if (!$('v2DiagPageCard')) {
    const c = document.createElement('div'); c.className = 'card2 v2-span2'; c.id = 'v2DiagPageCard';
    c.innerHTML = `<div class="th"><h2>Lookout Mxv Diagnostics</h2><div class="r" style="display:flex;gap:6px;"><button type="button" class="btn2 ghost" data-copy-txt="lookout doctor --report > report.json">Copy CLI report</button><button type="button" class="btn2 ghost" id="v2LoadDoctor">Run checks again</button></div></div><div id="v2DiagProbeBody" class="v2-sysinfo-grid" style="margin-bottom:12px;"></div><div id="v2DoctorBody" class="small muted">Loading diagnostics…</div>`;
    extra.appendChild(c);
  }
  if (!$('v2BackupCard')) {
    const c = document.createElement('div'); c.className = 'card2'; c.id = 'v2BackupCard';
    c.innerHTML = `<div class="th"><h2>Backup &amp; Restore</h2></div><div style="display:flex;gap:8px;flex-wrap:wrap;padding:4px 0;"><a class="btn pri" href="api/x?op=v2_backup" download="lookout-mxv-backup.tar.gz">Download (.tar.gz)</a><label class="btn" style="cursor:pointer;">Restore (.tar.gz)<input type="file" id="v2RestoreFile" accept=".gz,.tgz" hidden></label></div><p class="dim small" style="margin:6px 0 0;">Validated with <code>tar tzf</code> before extracting.</p>`;
    extra.appendChild(c);
  }
  if (!$('v2SvcRstCard')) {
    const c = document.createElement('div'); c.className = 'card2'; c.id = 'v2SvcRstCard';
    c.innerHTML = `<div class="th"><h2>Service Restarts</h2></div><div class="v2-svcrst-grid"><button type="button" class="btn" data-v2svc-rst="lookout">Restart Lookout</button><button type="button" class="btn" data-v2svc-rst="dnsmasq">Restart DNS</button><button type="button" class="btn" data-v2svc-rst="firewall">Restart Firewall</button><button type="button" class="btn" data-v2svc-rst="network">Restart Network</button></div>`;
    extra.appendChild(c);
  }
  if (!$('v2DangerCard')) {
    const c = document.createElement('div'); c.className = 'card2 v2-danger-card'; c.id = 'v2DangerCard';
    c.innerHTML = `<div class="th"><h2 style="color:var(--v2-rose)">Danger Zone</h2></div><p class="small" style="margin:0 0 8px">Rebooting disconnects all devices (~45s).</p><button type="button" class="btn dngf" data-qa="reboot">Reboot Router</button>`;
    extra.appendChild(c);
  }
  if (!$('v2SetupResetCard')) {
    const c = document.createElement('div'); c.className = 'card2'; c.id = 'v2SetupResetCard';
    c.innerHTML = `<div class="th"><h2>Setup &amp; Reset</h2></div><div style="display:flex;gap:8px;flex-wrap:wrap;"><a class="btn" href="setup.html">Re-run Full Setup Wizard</a><button type="button" class="btn dng" id="v2ResetAllProxy">Reset All History &amp; Devices</button></div>`;
    extra.appendChild(c);
  }
}

/* ---------- Loaders ---------- */
async function loadSysInfo() {
  try {
    V2.sysInfo = await call('x', 'v2_sys_info');
    if ($('v2HostIn')) $('v2HostIn').value = V2.sysInfo.hostname || '';
    if ($('v2TzIn') && V2.sysInfo.zonename) $('v2TzIn').value = V2.sysInfo.zonename;
    if ($('v2SysInfoBody')) {
      const si = V2.sysInfo;
      $('v2SysInfoBody').className = 'v2-kv-list';
      $('v2SysInfoBody').innerHTML = `<div class="v2-kv-row"><span class="k">Model</span><span class="v">${esc(si.model || '—')}</span></div><div class="v2-kv-row"><span class="k">Hostname</span><span class="v">${esc(si.hostname || '—')}</span></div><div class="v2-kv-row"><span class="k">OpenWrt</span><span class="v">${esc(si.release || '—')}</span></div><div class="v2-kv-row"><span class="k">Kernel</span><span class="v">${esc(si.kernel || '—')}</span></div><div class="v2-kv-row"><span class="k">Uptime</span><span class="v">${si.uptime_s ? fmtUptime(si.uptime_s) : '—'}</span></div><div class="v2-kv-row"><span class="k">Lookout Version</span><span class="v nowrap">${esc(si.version || '2.0.0')}</span></div>`;
    }
  } catch (e) {}
}
async function loadDiagProbe() {
  const el = $('v2DiagProbeBody'); if (!el) return;
  try {
    const p = await call('x', 'v2_diag_probe'); V2.diagProbe = p;
    el.className = 'v2-kv-list';
    el.innerHTML = `<div class="v2-kv-row"><span class="k">Model</span><span class="v">${esc(p.model || '—')}</span></div><div class="v2-kv-row"><span class="k">Firmware</span><span class="v">${esc(p.release || '—')}</span></div><div class="v2-kv-row"><span class="k">RAM</span><span class="v">${p.mem_total_kb ? Math.round(p.mem_total_kb / 1024) + ' MB' : '—'}</span></div><div class="v2-kv-row"><span class="k">Free Flash</span><span class="v">${fmtDecKb(p.free_flash_kb)}</span></div><div class="v2-kv-row"><span class="k">Packages</span><span class="v">${esc(p.pkg_mgr || 'opkg')}</span></div><div class="v2-kv-row"><span class="k">Version</span><span class="v nowrap">${esc(p.version || '2.0.0')}</span></div>`;
  } catch (e) {}
}
async function loadLed() { try { V2.led = await call('x', 'v2_led'); if ($('v2LedNight')) $('v2LedNight').checked = !!V2.led.night_mode; } catch (e) {} }
async function loadIfaceRoles() {
  const el = $('v2IfRolesBody'); if (!el) return;
  try {
    const r = await call('x', 'v2_ifaces_roles');
    const list = (r && r.interfaces) || [];
    V2.ifRoles = list;
    if (!list.length) { el.innerHTML = '<div class="dim small">No network interfaces detected.</div>'; return; }
    el.innerHTML = list.map((it, idx) => `<div class="v2-ifrole-row" data-ifrole-idx="${idx}" data-ifname="${esc(it.name)}" data-ifkind="${esc(it.kind || 'logical')}">
      <div class="v2-ifrole-meta">
        <b><span class="sen">${esc(it.name === 'wan6' ? 'wan6 (IPv6)' : it.name)}</span> <span class="v2-pill ${it.up ? 'green' : 'gray'}">${it.up ? 'UP' : 'DOWN'}</span></b>
        <span class="dim small mono">${esc(it.device || '')}${it.ip4 ? ` · <span class="sen">${esc(it.ip4)}</span>` : ''}</span>
      </div>
      <select class="field v2-ifrole-sel" aria-label="Role for ${esc(it.name)}">
        <option value="wan" ${it.role === 'wan' ? 'selected' : ''}>WAN / Internet</option>
        <option value="lan" ${it.role === 'lan' ? 'selected' : ''}>Main network</option>
        <option value="guest" ${it.role === 'guest' ? 'selected' : ''}>Guest</option>
        <option value="ignore" ${it.role === 'ignore' ? 'selected' : ''}>Ignore</option>
      </select>
      <input type="text" class="field v2-ifrole-lbl" value="${esc(it.label || '')}" placeholder="Optional label (e.g. Jio 5G)" maxlength="32">
    </div>`).join('');
  } catch (e) {
    el.innerHTML = `<span class="dim small">Could not load interface roles: ${esc(e.message || e.error || 'error')}</span>`;
  }
}
async function loadSsh() {
  const el = $('sSsh'); if (!el) return;
  try {
    V2.ssh = await call('x', 'v2_ssh');
    if ($('sShell') && V2.sysSub === 'privacy') $('sShell').hidden = false;
    el.innerHTML = `<div class="lk-ssh-wrap"><div class="v2-ssh-row1 lk-ssh-row1"><span style="display:inline-flex;align-items:center;gap:8px;font-weight:600;">SSH (Dropbear) <span class="v2-pill ${V2.ssh.running ? 'green' : 'gray'}">${V2.ssh.running ? 'Running' : 'Stopped'}</span></span><label class="sw" style="margin:0"><input type="checkbox" id="v2SshEn" ${V2.ssh.enabled ? 'checked' : ''}><i aria-hidden="true"></i></label></div><div class="v2-ssh-row2 lk-ssh-row2"><label class="small muted">Port <input id="v2SshPort" type="number" min="1" max="65535" value="${V2.ssh.port || 22}" style="width:84px;height:32px;border-radius:8px;border:1px solid var(--line-2);background:var(--card);color:inherit;padding:0 8px;margin-left:4px;"></label><label class="small" style="display:inline-flex;align-items:center;gap:6px;"><input type="checkbox" id="v2SshPass" ${V2.ssh.password_auth ? 'checked' : ''}> Password auth</label><button type="button" class="btn pri v2-ssh-save" id="v2SshSave">Save SSH</button></div></div>`;
  } catch (e) { el.innerHTML = '<span class="dim small">Could not read Dropbear config.</span>'; }
}
function doctorFixAction(label, state, fix) {
  if (state === 'ok') return '';
  const k = String(label || '').toLowerCase();
  if (k.includes('flows.offload') || k.includes('offload')) {
    return `<button type="button" class="btn" data-v2tool="firewall">Manage Offload</button><button type="button" class="btn" id="v2DisableHwOffload">Disable HW</button>`;
  }
  if (k.includes('capture.tool') || k.includes('tcpdump')) {
    return `<button type="button" class="btn" data-v2-opkg-q="tcpdump-mini" title="30s Live Flow &amp; DNS Capture works without tcpdump-mini">Install tcpdump-mini</button>`;
  }
  if (k.includes('sys.ram') || k.includes('mem')) {
    return `<button type="button" class="btn" data-v2tool="processes">Check Memory</button>`;
  }
  if (k.includes('adblock')) {
    return `<button type="button" class="btn" data-v2tool="adblock">Open Ad Blocking</button>`;
  }
  if (k.includes('fw.block') || k.includes('dns.')) {
    return `<button type="button" class="btn" data-v2tool="appblock">Open App Blocker</button>`;
  }
  const cmd = (fix && typeof fix === 'object' && fix.cmd) ? String(fix.cmd) : (typeof fix === 'string' && /^(opkg|uci|nft|\/etc\/)/.test(fix.trim()) ? fix.trim() : '');
  if (cmd) return `<button type="button" class="btn" data-copy-txt="${esc(cmd)}" title="${esc(cmd)}">Copy cmd</button>`;
  return '';
}
async function loadDoctor(manual) {
  const body = $('v2DoctorBody'), btn = $('v2LoadDoctor'); if (!body) return;
  if (btn) { btn.disabled = true; btn.textContent = 'Checking…'; }
  try {
    const r = await call('x', 'doctor'), items = []; let nOk = 0, nWarn = 0, nOff = 0;
    const add = (label, state, msg, fix, required) => {
      if (state === 'warn') nWarn++; else if (state === 'ok') nOk++; else nOff++;
      const cls = state === 'ok' ? 'green' : state === 'warn' ? 'amber' : 'gray', fixTxt = fmtFix(fix);
      const actHtml = doctorFixAction(label, state, fix);
      const reqPill = required === true ? `<span class="v2-pill blue">REQ</span>` : (required === false ? `<span class="v2-pill gray">OPT</span>` : '');
      const capNote = /capture\.tool/i.test(label) && state !== 'ok' ? '<div class="msg">30s Live Flow &amp; DNS Capture on Device Detail works without tcpdump-mini.</div>' : '';
      items.push(`<div class="v2-doc-row"><div style="min-width:0"><div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;"><b>${esc(label)}</b>${reqPill}</div>${msg ? `<div class="msg">${esc(msg)}</div>` : ''}${capNote}${fixTxt ? `<div class="fix">fix: ${esc(fixTxt)}</div>` : ''}</div><div class="v2-doc-acts">${actHtml}<span class="v2-pill ${cls}">${state.toUpperCase()}</span></div></div>`);
    };
    const classify = (v, isOpt) => {
      if (!v || typeof v !== 'object') return v === true || v === 'ok' ? 'ok' : 'off';
      const st = String(v.state || v.status || v.level || '').toLowerCase(), why = String(v.why || '').toLowerCase();
      if (st === 'warn' || st === 'warning' || st === 'degraded' || st === 'error' || st === 'fail' || why === 'hw_offload' || why === 'low_coverage' || why === 'partial_coverage') return 'warn';
      if (st === 'off' || st === 'disabled' || st === 'missing' || st === 'unsupported' || v.ok === false) return (!isOpt && fmtFix(v.fix)) ? 'warn' : 'off';
      return v.ok === true || st === 'ok' ? 'ok' : 'off';
    };
    const seenIds = new Set();
    if (r && Array.isArray(r.checks)) r.checks.forEach(c => {
      const id = c.name || c.id || 'Check';
      if (id === 'capture.tool' && r.checks.some(x => (x.id || x.name) === 'pkg.tcpdump')) return;
      seenIds.add(id);
      add(id, classify(c, c.required === false), c.summary || c.detail || c.msg || '', c.fix, c.required);
    });
    if (r && r.caps) Object.entries(r.caps).forEach(([k, v]) => {
      if (seenIds.has(k)) return;
      add(k, classify(v, false), v && (v.summary || v.detail || v.reason || v.value || v.src || ''), v && v.fix);
    });
    const ts = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    body.innerHTML = `<div class="v2-doc-summary"><span class="v2-pill green">${nOk} working</span><span class="v2-pill amber">${nWarn} limited</span><span class="v2-pill gray">${nOff} not available</span><span class="dim small" style="margin-left:auto;align-self:center;">Checked ${esc(ts)}</span></div><div class="v2-doc-rows">${items.join('') || '<div class="dim">No checks returned.</div>'}</div>`;
    if (manual) toast(`Diagnostics refreshed (${nOk} OK · ${nWarn} limited)`);
  } catch (e) {
    const em = e && (e.message || e.error) ? String(e.message || e.error) : 'No doctor report available yet.';
    body.textContent = em;
    if (manual) toast('Check failed: ' + em, 'bad');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Run checks again'; }
  }
}
function paintSysLog() {
  const box = $('v2SysLogBox'); if (!box) return;
  const prevTop = box.scrollTop;
  const f = ($('v2LogFilter')?.value || '').toLowerCase(), sev = V2.logSev;
  const rows = (V2.logLines || []).filter(l => {
    const low = l.toLowerCase(); if (f && !low.includes(f)) return false;
    if (sev === 'err') return /\b(err|error|crit|fail|fatal)\b/.test(low);
    if (sev === 'warn') return /\b(warn|warning)\b/.test(low);
    if (sev === 'info') return /\b(info|notice)\b/.test(low);
    return true;
  }).map(l => { const low = l.toLowerCase(); const cls = /\b(err|error|crit|fail|fatal)\b/.test(low) ? 'log-err' : /\b(warn|warning)\b/.test(low) ? 'log-warn' : 'log-info'; return `<div class="v2-log-line ${cls}">${esc(l)}</div>`; });
  const next = rows.join('') || '<span class="dim">No matching log lines.</span>';
  if (box.__h !== next) { box.innerHTML = next; box.__h = next; box.scrollTop = prevTop; }
}
async function loadSysLog() {
  try {
    const r = await Promise.race([call('x', 'v2_syslog'), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 10000))]);
    if (r && r.error) throw new Error(r.error);
    V2.logLines = ((r && r.text) || '').split('\n').filter(Boolean);
    paintSysLog();
  } catch (e) {
    const msg = (e && (e.message || e.error)) ? String(e.message || e.error) : 'unknown error';
    if ($('v2SysLogBox')) $('v2SysLogBox').innerHTML = `Could not load logs: <code>${esc(msg)}</code> <button type="button" class="btn" id="v2RefreshLog">Retry</button>`;
  }
}
async function loadCron() {
  try {
    V2.cron = await call('x', 'v2_cron');
    if ($('v2CronPre')) $('v2CronPre').textContent = (V2.cron && V2.cron.text) || '(empty)';
    const map = { v2CronSpeed: 'speedtest_hourly', v2CronAd: 'adblock_daily', v2CronLed: 'led_night', v2CronClean: 'log_cleanup', v2CronBlkRef: 'block_ip_refresh', v2CronBak: 'weekly_backup', v2CronReb: 'weekly_reboot' };
    Object.entries(map).forEach(([id, k]) => { if ($(id)) $(id).checked = !!V2.cron[k]; });
  } catch (e) {}
}
async function loadServices() {
  const el = $('v2ServicesBody'); if (!el) return;
  try {
    const r = await call('x', 'v2_services'), svcs = (r.services || []).filter(s => V2.showLowLevelSvcs || !s.low_level);
    el.innerHTML = `<div class="tblwrap"><table><thead><tr><th>Service</th><th>Boot</th><th>Runtime</th><th class="r">Action</th></tr></thead><tbody>${svcs.map(s => `<tr><td><b>${esc(s.name)}</b>${s.protected ? ' <span class="v2-pill blue">core</span>' : ''}</td><td><span class="v2-pill ${s.enabled ? 'green' : 'gray'}">${s.enabled ? 'Enabled' : 'Disabled'}</span></td><td><span class="v2-pill ${s.running ? 'teal' : 'gray'}">${s.running ? 'Running' : 'Stopped'}</span></td><td class="r nowrap">${s.protected ? '<span class="dim small">protected</span>' : `<button type="button" class="btn" data-svcname="${esc(s.name)}" data-svcact="${s.enabled ? 'disable' : 'enable'}">${s.enabled ? 'Disable' : 'Enable'}</button>`} <button type="button" class="btn" data-svcname="${esc(s.name)}" data-svcact="restart">Restart</button></td></tr>`).join('')}</tbody></table></div>`;
  } catch (e) { el.textContent = 'Could not load services.'; }
}
function paintOpkg(r) {
  const el = $('v2OpkgBody'); if (!el) return;
  const freeKb = r.free_kb || 0, cls = freeKb < 1024 ? 'rose' : freeKb < 3072 ? 'amber' : 'teal';
  el.className = 'card pad';
  const emptyPkgMsg = (V2.opkgMode === 'available' && !(r.packages || []).length)
    ? "Package lists haven't been downloaded yet. Click Update Lists to browse available packages."
    : 'No matching packages.';
  el.innerHTML = `<div style="display:grid;gap:10px;"><div class="v2-st-hd"><b>Free /overlay space (opkg)</b><span class="v2-pill ${cls}">${fmtKb(freeKb)} free${freeKb < 2048 ? ' — low space!' : ''}</span></div><div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;"><button type="button" class="btn ${V2.opkgMode === 'installed' ? 'pri' : ''}" data-opkgmode="installed">Installed</button><button type="button" class="btn ${V2.opkgMode === 'available' ? 'pri' : ''}" data-opkgmode="available">Available</button><input id="v2OpkgQ" type="search" value="${esc(V2.opkgQ)}" placeholder="Search packages…" style="flex:1;min-width:160px;height:32px;border-radius:8px;border:1px solid var(--line-2);background:var(--card);color:inherit;padding:0 8px;"></div><div class="tblwrap"><table><thead><tr><th>Package</th><th>Version</th><th class="r">Size</th><th class="r">Action</th></tr></thead><tbody>${(r.packages || []).slice(0, 120).map(p => `<tr><td><b>${esc(p.name)}</b><div class="dim small">${esc(p.desc)}</div></td><td class="mono">${esc(p.version)}</td><td class="r nowrap">${fmtPkgSize(p.size)}</td><td class="r nowrap">${V2.opkgMode === 'installed' ? (p.protected ? '<span class="v2-pill gray">core</span>' : `<button type="button" class="btn dng" data-opkgact="remove" data-opkgname="${esc(p.name)}">Remove</button>`) : `<button type="button" class="btn" data-opkgact="install" data-opkgname="${esc(p.name)}" ${freeKb < 512 ? 'disabled' : ''}>Install</button>`}</td></tr>`).join('') || `<tr><td colspan="4" class="dim">${esc(emptyPkgMsg)}</td></tr>`}</tbody></table></div></div>`;
}
async function loadOpkg() {
  const el = $('v2OpkgBody'); if (!el) return;
  const cacheKey = `${V2.opkgMode}::${V2.opkgQ}`;
  if (V2.opkgCache[cacheKey]) paintOpkg(V2.opkgCache[cacheKey]);
  const seq = ++opkgReqSeq;
  try {
    const r = await Promise.race([call('x', 'v2_opkg', null, { mode: V2.opkgMode, q: V2.opkgQ }), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 10000))]);
    if (seq !== opkgReqSeq) return;
    V2.opkgCache[cacheKey] = r;
    if (curView === 'tools' && curToolSlug === 'opkg') paintOpkg(r);
  } catch (e) { if (seq === opkgReqSeq && !V2.opkgCache[cacheKey] && $('v2OpkgBody')) $('v2OpkgBody').innerHTML = 'Failed to load opkg. <button type="button" class="btn" id="v2RetryOpkg">Retry</button>'; }
}
async function loadDeviceBlocks() { try { V2.blocks = await call('x', 'device_blocks') || { global: {}, devices: {} }; V2.blocksLoaded = true; updateBlockedDevicesNote(); } catch (e) {} }
async function loadStaticMacs() { try { V2.staticMacs = await call('x', 'dhcp_static') || {}; } catch (e) {} }

/* ---------- Clean 3-Grid App & Category Blocker (Native nftset Ready!) ---------- */
function isAppBlocked(mac, appName, scope) {
  const dom = APP_DOMAIN_PRIMARY[appName] || (isDomainName(appName) ? appName.toLowerCase() : null); if (!dom) return false;
  if (scope === 'global') return !!(V2.blocks && V2.blocks.global && V2.blocks.global[dom]);
  const m = String(mac || '').toLowerCase();
  if (!m || !V2.blocks || !V2.blocks.devices) return false;
  const entry = V2.blocks.devices[m] || V2.blocks.devices[mac];
  return !!(entry && entry[dom]);
}
function getCategoryBlockState(mac, cat, scope) {
  if (!cat || !Array.isArray(cat.domains) || !cat.domains.length) return { blocked: 0, total: 0, state: 'none' };
  const m = String(mac || '').toLowerCase();
  const devMap = (scope !== 'global' && V2.blocks && V2.blocks.devices) ? (V2.blocks.devices[m] || V2.blocks.devices[mac] || {}) : {};
  const globMap = (V2.blocks && V2.blocks.global) || {};
  let blocked = 0;
  for (const d of cat.domains) {
    const isOn = scope === 'global' ? !!globMap[d] : !!(devMap[d] || globMap[d]);
    if (isOn) blocked++;
  }
  const total = cat.domains.length;
  return { blocked, total, state: blocked >= total ? 'all' : blocked > 0 ? 'partial' : 'none' };
}
function isCatBlocked(mac, cat, scope) {
  return getCategoryBlockState(mac, cat, scope).state === 'all';
}
const isRandomMac = mac => /^[0-9a-f][26ae]:/i.test(String(mac || '').trim());
function getAppUsageTag(appName, scope, mac) {
  const D = (window.LK && window.LK.D && window.LK.D()) || null;
  if (!D) return '';
  const nmL = String(appName || '').toLowerCase();
  if (scope !== 'global' && mac) {
    const ml = String(mac).toLowerCase();
    const dev = (Array.isArray(D.devices) ? D.devices : []).find(x => String(x.mac || '').toLowerCase() === ml);
    const list = dev && Array.isArray(dev.apps) ? dev.apps : [];
    const hit = list.find(a => String((Array.isArray(a) ? a[0] : (a && (a.name || a.app))) || '').toLowerCase() === nmL);
    if (hit) {
      if (Array.isArray(hit)) {
        const cnt = Number(hit[1]) || 0;
        return cnt > 0 ? `${cnt} hit${cnt === 1 ? '' : 's'}` : '';
      }
      const b = Number(hit.bytes || hit.rx_bytes || 0);
      if (b >= 100) return fmtBytes(b);
      const cnt = Number(hit.lookups || hit.hits || hit.reqs || 0);
      if (cnt > 0) return `${cnt} hit${cnt === 1 ? '' : 's'}`;
      if (hit.live) return 'Active';
    }
    return '';
  }
  const apps = D.dns && Array.isArray(D.dns.apps) ? D.dns.apps : [];
  const hit = apps.find(a => String((Array.isArray(a) ? a[0] : (a && (a.name || a.app))) || '').toLowerCase() === nmL);
  if (hit) {
    const cnt = Array.isArray(hit) ? Number(hit[1]) : Number(hit.devices || hit.clients || 0);
    if (cnt > 0) return `${cnt} device${cnt === 1 ? '' : 's'}`;
  }
  return '';
}
function renderBlockerGrid(scope, mac, part, usedApps) {
  const mLow = String(mac || '').toLowerCase();
  const globBlk = Object.values((V2.blocks && V2.blocks.global) || {}).filter(Boolean).length;
  const devBlk = scope !== 'global' && mLow ? Object.values(((V2.blocks && V2.blocks.devices && (V2.blocks.devices[mLow] || V2.blocks.devices[mac])) || {})).filter(Boolean).length : 0;
  const scopeActive = scope === 'global' ? globBlk > 0 : (devBlk > 0 || globBlk > 0);
  const scopeBadge = scope === 'global'
    ? `<span class="v2-scope-badge ${scopeActive ? 'global is-active' : 'neutral'}">Global · All Devices</span>`
    : `<span class="v2-scope-badge ${devBlk > 0 ? 'global is-active' : 'device'}">${esc(getDeviceLabelByMac(mac))}</span>`;
  const appCard = (n, showTag) => {
    const lbl = appDispName(n);
    const blk = isAppBlocked(mac, n, scope) || (scope !== 'global' && isAppBlocked(mac, n, 'global'));
    const tag = showTag ? getAppUsageTag(n, scope, mac) : '';
    const subTxt = blk ? 'Blocked' : 'Allowed';
    return `<button type="button" class="v2-app-card v2-app-row${blk ? ' blocked' : ''}" data-v2-appblk="${esc(n)}" data-v2-scope="${scope}" data-v2-mac="${esc(mac || '')}" aria-pressed="${blk ? 'true' : 'false'}">${appIconBadge(n)}<span class="v2-app-meta"><span class="nm" title="${esc(n)}">${esc(lbl)}</span><span class="st">${subTxt}${tag ? ` <span class="v2-app-tag">· ${esc(tag)}</span>` : ''}</span></span><span class="sw" aria-hidden="true"><input type="checkbox" tabindex="-1" ${blk ? 'checked' : ''} readonly><i></i></span></button>`;
  };
  if (part === 'active') {
    const list = (usedApps || []).filter(Boolean);
    const inner = list.length
      ? list.map(n => appCard(n, true)).join('')
      : `<div class="dim small v2-blk-empty">${scope === 'global' ? 'No active apps detected yet.' : 'No active apps detected yet for this device.'}</div>`;
    return `<div class="v2-wcard v2-blk-col-card"><div class="v2-wcard-hd"><h3 style="margin:0">Active Apps</h3>${scopeBadge}</div><div class="v2-blk-list-wrap"><div class="v2-ab-scroll v2-blk-list">${inner}</div><i class="v2-blk-fade" aria-hidden="true"></i></div></div>`;
  }
  if (part === 'popular') return `<div class="v2-wcard v2-blk-col-card"><div class="v2-wcard-hd"><h3 style="margin:0">Popular / General Apps</h3>${scopeBadge}</div><div class="v2-blk-list-wrap"><div class="v2-ab-scroll v2-blk-list">${POPULAR_APPS.map(n => appCard(n, false)).join('')}</div><i class="v2-blk-fade" aria-hidden="true"></i></div></div>`;
  return `<div class="v2-wcard v2-blk-col-card"><div class="v2-wcard-hd"><h3 style="margin:0">App Categories</h3>${scopeBadge}</div><div class="v2-blk-list-wrap"><div class="v2-ab-scroll v2-blk-list">${CAT_META.map(c => {
    const st = getCategoryBlockState(mac, c, scope);
    const cls = st.state === 'all' ? ' blocked' : st.state === 'partial' ? ' partial' : '';
    const sub = st.state === 'all' ? `${st.total} domains · Blocked`
      : st.state === 'partial' ? `${st.blocked} of ${st.total} blocked`
      : `${st.total} domains · Allowed`;
    return `<div class="v2-cat-card v2-cat-row${cls}"><div class="v2-cat-hd">${sq(c.color, c.ic)}<div class="v2-cat-meta"><b>${esc(c.label)}</b><div class="dim small">${esc(sub)}</div></div><label class="sw" title="Toggle ${esc(c.label)}"><input type="checkbox" data-v2-catblk="${c.id}" data-v2-scope="${scope}" data-v2-mac="${esc(mac || '')}" ${st.state === 'all' ? 'checked' : ''}><i></i></label></div><details class="v2-cat-det" data-cat="${esc(c.id)}"><summary class="dim small">Show domains</summary><div class="dim small mono v2-cat-doms">${esc(c.domains.join(', '))}</div></details></div>`;
  }).join('')}</div><i class="v2-blk-fade" aria-hidden="true"></i></div></div>`;
}
function domainToAppName(dom) {
  const dl = String(dom || '').toLowerCase().replace(/^\.+/, '');
  if (!dl) return dl;
  // 1. Exact or longest canonical suffix match first (ALL 8 YouTube domains -> YouTube, NEVER Google!)
  for (const [suf, app] of _CANON_REV_LIST) {
    if (dl === suf || dl.endsWith('.' + suf)) return app;
  }
  // 2. Regex fallback
  for (const [rx, nm] of DOM_RULES_V2) {
    if (rx.test(dl)) return nm;
  }
  return dl;
}
function setBlockPending(el, pending, statusTxt) {
  if (!el) return;
  const row = el.closest ? (el.closest('.v2-app-row, .v2-cat-row, .v2-abw-chip, .v2-abw-row') || el) : el;
  if (pending) {
    el.dataset.prevDisabled = el.disabled ? '1' : '0';
    el.disabled = true;
    el.classList.add('is-pending');
    el.setAttribute('aria-busy', 'true');
    row.classList.add('is-pending');
    row.classList.remove('is-err');
    row.setAttribute('aria-busy', 'true');
    const st = row.querySelector('.st, .v2-cat-meta .dim');
    if (st && statusTxt) {
      if (st.dataset.origTxt == null) st.dataset.origTxt = st.textContent;
      st.textContent = statusTxt;
    }
    if (el.classList && el.classList.contains('v2-abw-x') && statusTxt) {
      if (el.dataset.origLbl == null) el.dataset.origLbl = el.textContent;
      el.textContent = statusTxt;
    }
  } else {
    el.disabled = el.dataset.prevDisabled === '1';
    delete el.dataset.prevDisabled;
    el.classList.remove('is-pending');
    el.removeAttribute('aria-busy');
    row.classList.remove('is-pending');
    row.removeAttribute('aria-busy');
    const st = row.querySelector('.st, .v2-cat-meta .dim');
    if (st && st.dataset.origTxt != null && !statusTxt) {
      st.textContent = st.dataset.origTxt;
      delete st.dataset.origTxt;
    } else if (st && statusTxt) {
      st.textContent = statusTxt;
      row.classList.add('is-err');
    }
    if (el.classList && el.classList.contains('v2-abw-x') && el.dataset.origLbl != null) {
      el.textContent = el.dataset.origLbl;
      delete el.dataset.origLbl;
    }
  }
}
function renderActiveBlockedWidget() {
  const b = V2.blocks || {};
  const gMap = b.global || {};
  const dMapAll = b.devices || {};
  const appEntry = new Map();
  const ensureEntry = app => {
    const k = String(app || '').trim();
    if (!appEntry.has(k)) appEntry.set(k, { name: k, isGlobal: false, macs: new Set(), doms: new Set() });
    return appEntry.get(k);
  };
  Object.entries(gMap).forEach(([dom, v]) => {
    if (!v) return;
    const en = ensureEntry(domainToAppName(dom));
    en.isGlobal = true;
    en.doms.add(String(dom).toLowerCase());
  });
  const activeDevMacs = new Set();
  Object.entries(dMapAll).forEach(([rawMac, dm]) => {
    if (!dm || typeof dm !== 'object') return;
    const mac = String(rawMac || '').toLowerCase();
    const doms = Object.entries(dm).filter(([, v]) => !!v).map(([d]) => d);
    if (!doms.length) return;
    activeDevMacs.add(mac);
    doms.forEach(d => {
      const en = ensureEntry(domainToAppName(d));
      en.macs.add(mac);
      en.doms.add(String(d).toLowerCase());
    });
  });
  const entries = [...appEntry.values()].sort((a, z) => (z.isGlobal - a.isGlobal) || (z.macs.size - a.macs.size) || a.name.localeCompare(z.name));
  const totalRules = entries.length;
  const gCount = entries.filter(e => e.isGlobal).length;
  const dMacList = [...activeDevMacs];
  const smartManageBtn = (gCount === 0 && dMacList.length === 1)
    ? `<button type="button" class="btn" data-v2-open-devblk="${esc(dMacList[0])}">Manage</button>`
    : (gCount === 0 && dMacList.length > 1)
      ? `<details class="v2-abw-manage"><summary class="btn">Manage ▾</summary><div class="v2-abw-menu"><button type="button" data-v2tool="appblock">Global Blocker</button>${dMacList.slice(0, 8).map(m => `<button type="button" data-v2-open-devblk="${esc(m)}">${esc(getDeviceLabelByMac(m))}</button>`).join('')}</div></details>`
      : `<button type="button" class="btn" data-v2tool="appblock">Manage</button>`;
  const body = entries.length ? entries.map(en => {
    const macs = [...en.macs];
    const lbl = appDispName(en.name);
    const domTip = `${en.doms.size} domain${en.doms.size === 1 ? '' : 's'}`;
    const globHtml = en.isGlobal
      ? `<div class="v2-abw-chip is-global"><span>Global</span><button type="button" class="v2-abw-x" data-v2-appblk="${esc(en.name)}" data-v2-scope="global" data-v2-mac="">Unblock</button></div>`
      : '';
    const devChips = macs.map(m => {
      const dName = getDeviceLabelByMac(m);
      return `<div class="v2-abw-chip"><button type="button" class="v2-abw-devlnk" data-v2-open-devblk="${esc(m)}" title="Open ${esc(dName)} App Blocker">${esc(dName)}</button><button type="button" class="v2-abw-x" data-v2-appblk="${esc(en.name)}" data-v2-scope="device" data-v2-mac="${esc(m)}" aria-label="Unblock ${esc(lbl)} on ${esc(dName)}">×</button></div>`;
    }).join('');
    const unblkAllBtn = macs.length >= 2
      ? `<button type="button" class="v2-abw-allbtn" data-v2-unblk-all="${esc(en.name)}" data-v2-macs="${esc(macs.join(','))}">Unblock all</button>`
      : '';
    const devWrap = macs.length === 0 ? ''
      : macs.length <= 2
        ? `<div class="v2-abw-devs">${devChips}${unblkAllBtn}</div>`
        : `<details class="v2-abw-exp"><summary class="v2-pill amber">${macs.length} devices ▾</summary><div class="v2-abw-devs">${devChips}${unblkAllBtn}</div></details>`;
    const metaPill = en.isGlobal
      ? `<span class="v2-pill rose" title="${esc(domTip)}">Global</span>`
      : `<span class="v2-pill amber" title="${esc(domTip)}">${macs.length} device${macs.length === 1 ? '' : 's'}</span>`;
    return `<div class="v2-abw-row" title="${esc(domTip)}"><div class="v2-abw-top">${appIconBadge(en.name)}<b class="nm" title="${esc(en.name)} · ${esc(domTip)}">${esc(lbl)}</b><span class="grow"></span>${metaPill}</div>${globHtml}${devWrap}</div>`;
  }).join('') : `<div class="dim small v2-blk-empty">No apps are currently blocked on your network.</div>`;
  const totalDoms = entries.reduce((acc, en) => acc + en.doms.size, 0);
  const foot = `<div class="v2-abw-foot"><span class="dim small">${totalRules ? `${totalRules} app${totalRules === 1 ? '' : 's'} · ${totalDoms} domain${totalDoms === 1 ? '' : 's'} blocked` : 'All apps allowed'}</span></div>`;
  return `<div class="v2-wcard v2-blk-col-card v2-abw-card"><div class="v2-wcard-hd"><h3 style="margin:0">Active Blocked Apps</h3><div style="display:flex;align-items:center;gap:6px;">${totalRules ? `<span class="v2-pill rose">${totalRules}</span>` : `<span class="v2-pill gray">0</span>`}${smartManageBtn}</div></div><div class="v2-abw-list">${body}</div>${foot}</div>`;
}
function countBlockedAppsInScope(scope, mac) {
  const b = V2.blocks || {};
  const gMap = b.global || {};
  const m = String(mac || '').toLowerCase();
  const dMap = (scope !== 'global' && b.devices && (b.devices[m] || b.devices[mac])) || {};
  const names = new Set([...Object.keys(APP_DOMAIN_PRIMARY || {}), ...POPULAR_APPS]);
  let gApps = 0, dApps = 0;
  for (const n of names) {
    const dom = APP_DOMAIN_PRIMARY[n] || (isDomainName(n) ? n.toLowerCase() : null);
    if (!dom) continue;
    if (gMap[dom]) gApps++;
    if (dMap[dom]) dApps++;
  }
  const gDoms = Object.values(gMap).filter(Boolean).length;
  const dDoms = Object.values(dMap).filter(Boolean).length;
  return { gApps, dApps, gDoms, dDoms };
}
function renderBlockingStatusBar(scope, mac) {
  const b = V2.blocks || {};
  const confDir = b.conf_dir || 'detecting…';
  const gCnt = b.global_count != null ? b.global_count : Object.keys(b.global || {}).filter(k => b.global[k]).length;
  const dCnt = b.dev_dom_count != null ? b.dev_dom_count : Object.values(b.devices || {}).reduce((n, o) => n + Object.keys(o || {}).length, 0);
  const cnt = countBlockedAppsInScope(scope, mac);
  const ns = b.nft_stats || { sets: {}, drop_packets: 0, drop_bytes: 0, app_drop_packets: 0, app_drop_bytes: 0, strict_drop_packets: 0, strict_nat_packets: 0 };
  const setEntries = Object.entries(ns.sets || {});
  const appDrops = ns.app_drop_packets != null ? ns.app_drop_packets : (ns.drop_packets || 0);
  const appDropB = ns.app_drop_bytes != null ? ns.app_drop_bytes : (ns.drop_bytes || 0);
  const strictDrops = ns.strict_drop_packets || 0;
  const strictNat = ns.strict_nat_packets || 0;
  const totalIps = setEntries.reduce((s, [, v]) => s + (Number(v) || 0), 0);
  const setSummary = setEntries.length ? `${setEntries.length} set${setEntries.length === 1 ? '' : 's'} · ${totalIps} IPs` : '0 IPs matched';
  const offloadOn = !!(b.offload_sw || b.offload_hw);
  const strictOn = !!b.strict_blocking;
  const randMac = scope !== 'global' && isRandomMac(mac);
  const bypassMap = b.upstream_bypass || (ns && ns.upstream_bypass) || {};
  const bypassInfo = scope !== 'global' ? bypassMap[String(mac || '').toLowerCase()] : null;
  const modeLbl = scope === 'global'
    ? `Global DNS blocking (${confDir}/lookout-apps-deny.conf)`
    : (b.block_mode === 'nftset' ? 'Native nftset mode (dnsmasq-full)' : 'IP-set fallback mode (stock dnsmasq)');
  const countPill = scope === 'global'
    ? (cnt.gApps > 0 || gCnt > 0
        ? `<span class="v2-pill rose">${cnt.gApps > 0 ? `${cnt.gApps} app${cnt.gApps === 1 ? '' : 's'} blocked` : `${gCnt} site${gCnt === 1 ? '' : 's'} blocked`}</span>`
        : `<span class="v2-pill gray">No apps blocked</span>`)
    : `${cnt.dApps > 0 || cnt.dDoms > 0
        ? `<span class="v2-pill rose">${cnt.dApps > 0 ? `${cnt.dApps} blocked on this device` : `${cnt.dDoms} site${cnt.dDoms === 1 ? '' : 's'} blocked on this device`}</span>`
        : `<span class="v2-pill gray">No device blocks</span>`}
       ${cnt.gApps > 0 || gCnt > 0
        ? `<span class="v2-pill amber">${cnt.gApps > 0 ? `${cnt.gApps} blocked globally` : `${gCnt} global`}</span>`
        : ''}`;
  return `<div class="v2-blk-head-stack">
  <div class="v2-blk-status">
    ${countPill}
    ${strictOn
      ? `<span class="v2-pill green">Strong protection active</span>`
      : `<span class="v2-pill amber">Standard protection · Some apps may bypass <button type="button" class="v2-inline-act" data-v2-enable-strict="1">Turn on</button></span>`}
    ${offloadOn ? `<span class="v2-pill amber">Fast path ON · Applies to new connections <button type="button" class="v2-inline-act" data-v2tool="firewall">Manage</button></span>` : ''}
    ${bypassInfo ? `<span class="v2-pill amber" data-bypass-warn="1">${esc(bypassInfo.reason || 'Traffic may be bypassing blocks')}</span>` : ''}
    ${randMac ? `<span class="v2-pill amber" title="Disable Private Wi-Fi Address on this device for this network so blocks stick.">Private Wi-Fi Address · Turn off for this network if blocks reset</span>` : ''}
  </div>
  <div class="v2-strict-box">
    <div style="min-width:0">
      <b style="font-size:13.5px;">Strong Blocking</b>
      <p>Prevents apps from bypassing blocks using private or custom DNS.</p>
    </div>
    <label class="sw" style="margin:2px 0 0;flex-shrink:0;"><input type="checkbox" id="v2StrictBlk" ${strictOn ? 'checked' : ''}><i aria-hidden="true"></i></label>
  </div>
  <div class="v2-blk-note">Already-open apps may keep working briefly — close and reopen the app to test immediately.</div>
  <details class="v2-blk-tech" data-blk-tech="1">
    <summary>Technical details</summary>
    <div class="v2-blk-tech-body">
      <div class="v2-blk-status">
        <span class="v2-pill blue">conf-dir: <code>${esc(confDir)}</code></span>
        <span class="v2-pill teal">${scope === 'global' ? `${gCnt} global domain(s)` : `${dCnt} device · ${gCnt} global`}</span>
        <span class="v2-pill ${appDrops > 0 ? 'rose' : 'gray'}">App drops: ${appDrops} pkt${appDrops === 1 ? '' : 's'} (${fmtBytes(appDropB)}) · ${esc(setSummary)}</span>
        <span class="v2-pill purple">Strict DNS/DoT: ${strictNat} redirected · ${strictDrops} DoT rejected</span>
        <span class="v2-pill gray">${esc(modeLbl)}</span>
        ${offloadOn ? `<span class="v2-pill amber">${b.offload_hw ? 'HW Offload ON (MT7621)' : 'SW Offload ON'}</span>` : ''}
        ${randMac ? `<span class="v2-pill amber">MAC: <code>${esc(mac)}</code> (U/L bit set)</span>` : ''}
      </div>
      <p class="dim small" style="margin:8px 0 0;line-height:1.45;">When Strong Blocking is enabled, the router redirects IPv4 &amp; IPv6 LAN port 53 traffic to itself (stops hardcoded 8.8.8.8/1.1.1.1), rejects outbound DNS-over-TLS (port 853) so Android Private DNS falls back, and blocks Firefox DoH / iCloud Private Relay canaries (<code>use-application-dns.net</code>, <code>mask.icloud.com</code>). Global rules write to <code>${esc(confDir)}/lookout-apps-deny.conf</code>.</p>
    </div>
  </details>
  </div>`;
}
function snapshotAbUiState(root) {
  if (!root) return null;
  const scrolls = [...root.querySelectorAll('.v2-ab-col .v2-ab-scroll')].map(el => el.scrollTop);
  const openCats = [...root.querySelectorAll('details[data-cat][open]')].map(d => d.dataset.cat);
  const techOpen = !!root.querySelector('details.v2-blk-tech[open]');
  const inp = root.querySelector('#v2CustomDomIn');
  return { scrolls, openCats, techOpen, custVal: inp ? inp.value : '', custFocus: inp && document.activeElement === inp };
}
function restoreAbUiState(root, snap) {
  if (!root || !snap) return;
  [...root.querySelectorAll('.v2-ab-col .v2-ab-scroll')].forEach((el, i) => {
    if (snap.scrolls[i]) el.scrollTop = snap.scrolls[i];
  });
  (snap.openCats || []).forEach(cid => {
    const d = root.querySelector(`details[data-cat="${cid}"]`);
    if (d) d.open = true;
  });
  if (snap.techOpen) {
    const td = root.querySelector('details.v2-blk-tech');
    if (td) td.open = true;
  }
  const inp = root.querySelector('#v2CustomDomIn');
  if (inp && snap.custVal) {
    inp.value = snap.custVal;
    if (snap.custFocus) { inp.focus(); try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {} }
  }
}
function appBlockSignature(scope, mac, usedApps) {
  const b = V2.blocks || {};
  const m = String(mac || '').toLowerCase();
  const dObj = scope === 'global' ? {} : ((b.devices && (b.devices[m] || b.devices[mac])) || {});
  const gObj = b.global || {};
  const ns = b.nft_stats || {};
  return JSON.stringify([scope, m, usedApps || [], Object.keys(gObj).sort(), Object.keys(dObj).sort(), !!b.strict_blocking, !!b.offload_hw, !!b.offload_sw, ns.app_drop_packets || ns.drop_packets || 0, ns.strict_drop_packets || 0, ns.strict_nat_packets || 0, Object.keys(ns.sets || {}).length, Object.values(ns.sets || {}).reduce((a, v) => a + (Number(v) || 0), 0)]);
}
function renderAppBlockerPanel(scope, mac, usedApps) {
  const activeNames = [...new Set((usedApps || []).filter(Boolean))].slice(0, 12);
  const sig = appBlockSignature(scope, mac, activeNames);
  const sub = scope === 'global'
    ? 'Block apps and websites across your entire home network'
    : 'Block apps for this device only';
  return `<div class="card pad v2-ab-card"${scope === 'device' ? ' data-widget-key="dev_blk"' : ''} data-ab-sig="${esc(sig)}" style="display:grid;gap:14px;">
    <div style="display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:6px;">
      <div>
        <b style="font-size:15px;">${scope === 'global' ? 'Router-Level App Blocker' : 'Block Apps Used by This Device'}</b>
        <div class="dim small" style="margin-top:2px;">${sub}</div>
      </div>
    </div>
    ${renderBlockingStatusBar(scope, mac)}
    <div class="v2-ab-cols" data-native-ab="1">
      <div class="v2-ab-col" data-widget-key="blk_active">${renderBlockerGrid(scope, mac, 'active', activeNames)}</div>
      <div class="v2-ab-col" data-widget-key="blk_popular">${renderBlockerGrid(scope, mac, 'popular', [])}</div>
      <div class="v2-ab-col" data-widget-key="blk_cats">${renderBlockerGrid(scope, mac, 'cats', [])}</div>
    </div>
    <div class="v2-custom-dom-foot"><div class="v2-custom-dom-hd">Custom Domain</div><div class="v2-custom-dom"><input type="text" id="v2CustomDomIn" placeholder="Block domain (e.g. gpcdn.net, tmdb.org)"><button type="button" class="btn${scope === 'global' ? ' pri' : ''}" data-v2-custblk="${scope}" data-v2-mac="${esc(mac || '')}">${scope === 'global' ? 'Block Globally' : 'Block Device'}</button>${scope === 'global' ? '' : `<button type="button" class="btn dng" data-v2-custblk="global" data-v2-mac="">Block All</button>`}</div></div>
  </div>`;
}
const appQuickBlockHtml = (mac, usedApps) => renderAppBlockerPanel('device', mac, usedApps);
function appBlockCellsHtml(mac, appName) {
  const dBlk = isAppBlocked(mac, appName, 'device'), gBlk = isAppBlocked(mac, appName, 'global');
  return `<td class="r nowrap"><button type="button" class="v2-blk-sw${dBlk ? ' on' : ''}" data-v2-appblk="${esc(appName)}" data-v2-scope="device" data-v2-mac="${esc(mac)}">${dBlk ? 'Unblock' : 'Block'}</button></td><td class="r nowrap"><button type="button" class="v2-blk-sw${gBlk ? ' on' : ''}" data-v2-appblk="${esc(appName)}" data-v2-scope="global" data-v2-mac="">${gBlk ? 'Unblock' : 'Block All'}</button></td>`;
}
function extraDeviceControlsHtml(d) {
  const isStatic = !!(V2.staticMacs && V2.staticMacs[String(d.mac || '').toLowerCase()]);
  return `<button type="button" class="btn" data-v2-devctrl="static_ip" data-mac="${esc(d.mac)}">${isStatic ? 'Static IP' : 'Pin IP'}</button>${d.ip ? `<button type="button" class="btn" data-v2-devctrl="portfwd" data-mac="${esc(d.mac)}" data-ip="${esc(d.ip)}">Port Fwd</button>` : ''}<button type="button" class="btn" data-v2-devctrl="wol" data-mac="${esc(d.mac)}">Wake LAN</button>`;
}

/* ---------- Events (Zero Stray Toasts / Zero Mac Validation Bugs!) ---------- */
// Prevent Map globe / underlying widgets from capturing clicks on Edit Mode bar buttons (registered once at top-level!)
document.addEventListener('pointerdown', ev => {
  if (ev.target && ev.target.closest && ev.target.closest('.v2-edit-bar button')) ev.stopPropagation();
}, true);
document.addEventListener('mousedown', ev => {
  if (ev.target && ev.target.closest && ev.target.closest('.v2-edit-bar button')) ev.stopPropagation();
}, true);

document.addEventListener('click', async e => {
  const t = e.target; if (!t.closest) return;
  const db = t.closest('nav.v2-dock button[data-dock], #v2TopNav button[data-dock]');
  if (db && window.V2_GO) {
    const dt = $('detail'); if (dt) dt.style.visibility = '';
    $('xtip')?.classList.remove('on');
    curToolSlug = ''; if (db.dataset.dock === 'system') V2.setIndexMobile = true; window.V2_GO(DOCK_GROUPS[db.dataset.dock]?.defaultView || 'dash'); return;
  }
  const sb = t.closest('[data-v2tab]');
  if (sb && window.V2_GO) {
    const dt = $('detail'); if (dt) dt.style.visibility = '';
    $('xtip')?.classList.remove('on');
    window.V2_GO(sb.dataset.v2tab); return;
  }
  const sc = t.closest('[data-setcat]');
  if (sc) { V2.sysSub = sc.dataset.setcat; V2.setIndexMobile = false; filterSettingsSections(V2.sysSub); syncDockAndSubnav('settings'); if (V2.sysSub === 'interfaces') loadIfaceRoles(); return; }
  if (t.closest('#v2SetBack')) { V2.setIndexMobile = true; $('v-settings')?.classList.add('v2-set-idx'); return; }
  if (t.closest('#v2ResetAllProxy')) { $('resetAll')?.click(); return; }

  const pr = t.closest('[data-v2-preset]');
  if (pr) {
    const val = String(pr.dataset.v2Preset || '').toLowerCase();
    if (!PRESET_ALLOW.has(val)) return;
    const p = V2.prefs || DEFAULT_PREFS; p.themePreset = val; p.primaryColor = null; p.secondaryColor = null;
    savePrefs(p, { rerender: false }); syncThemeControls(); toast(`Theme: ${val}`); return;
  }
  if (t.closest('#v2ResetColors')) { const p = V2.prefs || DEFAULT_PREFS; p.primaryColor = null; p.secondaryColor = null; savePrefs(p, { rerender: false }); syncThemeControls(); toast('Colors reset'); return; }
  const th = t.closest('[data-v2th]');
  if (th && window.LOOKOUT_KIT?.setTheme) { window.LOOKOUT_KIT.setTheme(th.dataset.v2th); syncThemeControls(); return; }
  const nav = t.closest('[data-v2nav]'); if (nav && window.V2_GO) { curToolSlug = ''; window.V2_GO(nav.dataset.v2nav); return; }

  if (t.closest('[data-v2-hdr-edit]')) {
    clearDragGhosts();
    if (V2.editingLayout && layoutDirty) { layoutDirty = false; savePrefs(V2.prefs || DEFAULT_PREFS, { toast: 'Layout saved', rerender: false }); }
    V2.editingLayout = !V2.editingLayout;
    document.body.classList.toggle('v2-editing', !!V2.editingLayout);
    const vid = activeLayoutView();
    if (vid === 'overview') renderOverviewTop();
    else { syncHeaderLayoutIcons(); document.querySelectorAll('.v2-bento-zone').forEach(b => b.classList.toggle('editing', !!V2.editingLayout)); applyPageLayout(vid); }
    return;
  }
  if (t.closest('#v2ResetAllLayouts')) { resetAllLayouts(); return; }
  if (t.closest('#v2QrRevealBtn')) {
    const box = $('v2QrBox'), btn = $('v2QrRevealBtn');
    if (box) {
      const rev = box.classList.toggle('revealed');
      box.querySelectorAll('.v2-qr-pass.sen').forEach(x => x.classList.toggle('v2-qr-revealed', rev));
      if (btn) btn.textContent = rev ? 'Hide' : 'Reveal';
    }
    return;
  }
  if (t.closest('#v2IfRolesRef')) { loadIfaceRoles(); return; }
  if (t.closest('#v2IfRolesSave')) {
    const rows = [...document.querySelectorAll('#v2IfRolesBody .v2-ifrole-row')];
    const roles = rows.map(r => ({
      name: r.dataset.ifname,
      kind: r.dataset.ifkind || 'logical',
      role: r.querySelector('.v2-ifrole-sel')?.value || 'ignore',
      label: r.querySelector('.v2-ifrole-lbl')?.value || '',
    }));
    const btn = $('v2IfRolesSave'); if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    try { await call('x', 'v2_ifaces_roles_save', { roles }); toast('Interface roles saved — reloading Lookout…'); setTimeout(loadIfaceRoles, 1200); }
    catch (err) { toast('Failed: ' + (err.message || err), 'bad'); }
    finally { if (btn) { btn.disabled = false; btn.textContent = 'Save & Apply'; } }
    return;
  }
  if (t.closest('#v2PwShow')) {
    const ids = ['v2PwCur', 'v2PwNew', 'v2PwConf'];
    const show = ($('v2PwNew')?.type || 'password') === 'password';
    ids.forEach(id => { if ($(id)) $(id).type = show ? 'text' : 'password'; });
    $('v2PwShow').textContent = show ? 'Hide' : 'Show';
    return;
  }
  if (t.closest('[data-v2-customize]')) { openCustomizeModal(); return; }
  const wsz = t.closest('[data-wsz]');
  if (wsz && V2.editingLayout) {
    const pid = wsz.dataset.wpage || activeLayoutView(), p = V2.prefs || DEFAULT_PREFS;
    const list = pid === 'overview' ? p.widgets : getPageLayout(p, pid);
    const w = list.find(x => x.id === wsz.dataset.wsz);
    if (w) {
      const nextSp = Number(wsz.dataset.span);
      w.colSpan = nextSp;
      w.sSet = true;
      layoutDirty = true;
      const card = wsz.closest('[data-wid], [data-widget-key], .v2-bcell');
      if (card) {
        card.style.setProperty('--v2-span', String(nextSp));
        card.setAttribute('data-col-span', String(nextSp));
        [3, 4, 6, 8, 12].forEach(s => card.classList.toggle(`span-${s}`, s === nextSp));
      }
      applyPageLayout(pid);
      persistLayoutSoon(p);
    }
    return;
  }
  const wht = t.closest('[data-wht]');
  if (wht && V2.editingLayout) {
    const pid = wht.dataset.wpage || activeLayoutView(), p = V2.prefs || DEFAULT_PREFS;
    const list = pid === 'overview' ? p.widgets : getPageLayout(p, pid);
    const w = list.find(x => x.id === wht.dataset.wht);
    if (w) {
      const nextH = wht.dataset.ht;
      w.height = nextH;
      w.hSet = true;
      layoutDirty = true;
      const card = wht.closest('[data-wid], [data-widget-key], .v2-bcell');
      if (card) {
        card.dataset.height = nextH;
        card.dataset.hset = '1';
        ['short', 'med', 'tall'].forEach(h => card.classList.toggle(`h-${h}`, h === nextH));
      }
      applyPageLayout(pid);
      requestAnimationFrame(() => {
        try { window.dispatchEvent(new Event('resize')); } catch (_) {}
        if (pid === 'map' && window.LK_MAP && window.LK_MAP.redrawGlobe) {
          try { window.LK_MAP.redrawGlobe(); } catch (_) {}
        }
      });
      persistLayoutSoon(p);
    }
    return;
  }
  const whd = t.closest('[data-whide]');
  if (whd && V2.editingLayout) {
    const pid = whd.dataset.wpage || activeLayoutView(), p = V2.prefs || DEFAULT_PREFS;
    const list = pid === 'overview' ? p.widgets : getPageLayout(p, pid);
    const w = list.find(x => x.id === whd.dataset.whide);
    if (w) { w.on = false; applyPageLayout(pid); persistLayoutSoon(p); toast('Widget hidden (re-enable in Customize)'); }
    return;
  }

  if (t.closest('#v2RetryIfaces')) { loadInterfaces(); return; }
  if (t.closest('#v2RetryOpkg')) { loadOpkg(); return; }
  const df = t.closest('[data-v2-devfilter]');
  if (df) { V2.devFilter = df.dataset.v2Devfilter; document.querySelectorAll('[data-v2-devfilter]').forEach(x => x.classList.toggle('active', x.dataset.v2Devfilter === V2.devFilter)); window.V2_APPLY_DEVFILTER && window.V2_APPLY_DEVFILTER(V2.devFilter); return; }
  if (t.closest('#v2RunSpeed')) { try { await call('x', 'v2_speedtest_run', {}); V2.speedtest = { ...(V2.speedtest || {}), running: true }; if (curView === 'tools' && curToolSlug === 'speedtest') openToolPage('speedtest', true, true); else renderOverviewTop(); toast('Speedtest started…'); loadSpeedtest(); } catch (err) { toast('Failed', 'bad'); } return; }

  const qa = t.closest('[data-qa]');
  if (qa) {
    const kind = qa.dataset.qa;
    if (kind === 'wifi_qr') { openQuickQrModal(); return; }
    if (kind === 'reboot') { if (!confirm('Reboot the router now?')) return; try { await call('x', 'v2_quick', { kind: 'reboot' }); toast('Router is rebooting…'); } catch (err) { toast('Reboot failed', 'bad'); } }
    else if (kind === 'guest_wifi') {
      const hasGuest = V2.wifi && (V2.wifi.ifaces || []).some(x => x.is_guest);
      if (!hasGuest) { openGuestCreateModal(); return; }
      const on = !(V2.wifi && V2.wifi.guest_timer);
      try { await call('x', 'v2_quick', { kind: 'guest_wifi', on, minutes: on ? 120 : 0 }); toast(on ? 'Guest Wi-Fi enabled (2h)' : 'Guest Wi-Fi disabled'); loadWifiIfaces(true); setTimeout(renderOverviewTop, 400); } catch (err) { openGuestCreateModal(); }
    } else if (kind === 'wifi_toggle') {
      const on = V2.wifi ? !V2.wifi.radios.every(r => r.disabled) : true;
      try { await call('x', 'v2_quick', { kind: 'wifi_toggle', on: !on }); toast(!on ? 'Wi-Fi turned on' : 'Wi-Fi turned off'); loadWifiIfaces(true); setTimeout(renderOverviewTop, 400); } catch (err) { toast('Failed', 'bad'); }
    } else if (kind === 'pause_internet') {
      const next = !((V2.wifi && V2.wifi.internet_paused) || V2.internetPaused);
      try { await call('x', 'v2_quick', { kind: 'pause_internet', on: next }); V2.internetPaused = next; if (V2.wifi) V2.wifi.internet_paused = next; renderOverviewTop(); toast(next ? 'Internet paused' : 'Internet resumed'); } catch (err) { toast('Failed', 'bad'); }
    }
    return;
  }

  // Zero-plugin 30s Live Flow & DNS Capture (root-privileged via lookoutd!)
  const lc = t.closest('[data-v2-livecap]');
  if (lc) {
    const out = $('v2LiveCapOut'); if (!out) return;
    const mac = lc.dataset.v2Livecap, ip = lc.dataset.v2Ip || '';
    lc.disabled = true; const flowsMap = new Map(), dnsSet = new Set(); let tick = 0, lastErr = '';
    const run = async () => {
      tick++;
      try {
        const body = {}; if (mac) body.mac = mac; if (ip) body.ip = ip;
        const r = await call('x', 'v2_dev_live_cap', body);
        if (r && r.error) { lastErr = String(r.error); }
        else {
          lastErr = '';
          (r.flows || []).forEach(f => flowsMap.set(`${f.proto}:${f.dst}:${f.dport}`, f));
          (r.dns || []).forEach(d => dnsSet.add(d));
          if (r.ct_readable === false && r.dns_readable === false) lastErr = 'conntrack & dns.log unreadable';
        }
      } catch (err) { lastErr = String((err && (err.message || err.error)) || err || 'capture_failed'); }
      const pct = Math.min(100, Math.round(tick / 10 * 100));
      const errHtml = lastErr ? `<div class="small" style="color:var(--v2-rose);margin-top:4px;">Capture error: <code>${esc(lastErr)}</code></div>` : '';
      out.innerHTML = `<div class="v2-cap-prog" style="margin:8px 0;"><i style="width:${pct}%"></i></div><div class="small">Captured <b>${flowsMap.size}</b> flow(s) · <b>${dnsSet.size}</b> DNS query(ies) ${tick < 10 ? `(${tick * 3}s / 30s)…` : '— done!'}</div>${errHtml}`;
      if (tick < 10 && !lastErr) setTimeout(run, 3000);
      else {
        lc.disabled = false;
        if (!lastErr) {
          const blob = new Blob([JSON.stringify({ mac, ip, flows: [...flowsMap.values()], dns: [...dnsSet] }, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          out.innerHTML += `<div style="margin-top:6px;"><a class="btn" href="${url}" download="capture-${mac.replace(/:/g, '')}.json">Download Snapshot (.json)</a></div>`;
        }
      }
    };
    run(); return;
  }

  // Processes & Performance sub-tabs + Doctor Fix Actions + Storage Save
  const pt = t.closest('[data-v2-proctab]');
  if (pt) { V2.procTab = pt.dataset.v2Proctab; document.querySelectorAll('#v2ToolsBody [data-layout-synced], #v2ToolsBody [data-portable-sig]').forEach(x => { delete x.dataset.layoutSynced; delete x.dataset.portableSig; }); openToolPage('processes', true, true); return; }
  const dt = t.closest('[data-v2-diagtab]');
  if (dt) { V2.diagTab = dt.dataset.v2Diagtab; document.querySelectorAll('#v2ToolsBody [data-layout-synced], #v2ToolsBody [data-portable-sig]').forEach(x => { delete x.dataset.layoutSynced; delete x.dataset.portableSig; }); openToolPage('diagnostics', true, true); return; }
  if (t.closest('#v2RepScanTog')) { V2.repScanOpen = !V2.repScanOpen; renderWifiMgmt(); return; }
  const opq = t.closest('[data-v2-opkg-q]');
  if (opq) { V2.opkgMode = 'available'; V2.opkgQ = opq.dataset.v2OpkgQ || ''; openToolPage('opkg', false, true); return; }
  if (t.closest('#v2DisableHwOffload')) {
    if (!confirm('Disable Hardware Flow Offloading? Software offloading stays off so app-blocking rules catch all streams.')) return;
    try { await call('x', 'v2_fw_offload', { flow_offloading: false, flow_offloading_hw: false }); toast('Hardware offloading disabled'); loadDoctor(true); }
    catch (err) { toast('Failed: ' + (err.message || err), 'bad'); }
    return;
  }
  if (t.closest('#v2StorSaveBtn')) {
    const mode = document.querySelector('input[name="v2StorMode"]:checked')?.value || 'usb';
    const history_days = Number($('v2StorDays')?.value) || 31;
    const btn = $('v2StorSaveBtn'); if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    try {
      await call('x', 'v2_storage_pref_save', { mode, history_days });
      V2.retentionDays = history_days; V2._retOverride = true;
      window.V2_REFRESH_RETENTION && window.V2_REFRESH_RETENTION(history_days);
      toast(`Storage saved (${mode.toUpperCase()} · ${history_days}d) — reloading Lookout…`);
      setTimeout(() => loadStorage(true), 1500);
    } catch (err) { toast('Failed: ' + (err.message || err), 'bad'); }
    finally { if (btn) { btn.disabled = false; btn.textContent = 'Save & Apply'; } }
    return;
  }

  // Dedicated Tools routing
  if (t.closest('#v2BackTools')) { curToolSlug = ''; if (curView !== 'tools' && window.V2_GO) window.V2_GO('tools'); else { renderTools(); history.replaceState(history.state, '', location.pathname + location.search + '#tools'); } return; }
  const tl = t.closest('[data-v2tool]');
  if (tl) { openToolPage(tl.dataset.v2tool, false, true); return; }
  if (t.closest('#v2RefProcs')) { openToolPage('processes', true, true); return; }
  if (t.closest('#v2RefRoutes')) { openToolPage('routes', true, true); return; }
  if (t.closest('#v2RunDiag')) { const tool = $('v2DiagTool')?.value || 'ping', target = $('v2DiagTgt')?.value || '1.1.1.1'; try { const r = await call('x', 'v2_diag', { tool, target }); V2.diagTitle = `${tool} ${target}`; V2.diagOut = r.output || ''; openToolPage('diagnostics', true, true); } catch (err) { toast('Invalid target', 'bad'); } return; }
  const chsb = t.closest('[data-ch-scanband]');
  if (chsb) { V2.chanScanChoice = chsb.dataset.chScanband; openToolPage('channels', true, true); return; }
  const chtb = t.closest('[data-ch-tblband]');
  if (chtb) { V2.chanTblBand = chtb.dataset.chTblband; openToolPage('channels', true, true); return; }
  if (t.closest('#v2ScanBtnTool')) { const chChoice = V2.chanScanChoice || 'all'; V2.scanningChan = true; openToolPage('channels', true, true); try { const r = await call('x', 'v2_wifi_scan', { radio: chChoice }); V2.chanScanNets = r?.networks || []; } catch (err) { toast('Scan failed', 'bad'); } V2.scanningChan = false; openToolPage('channels', true, true); return; }
  const apick = t.closest('[data-apply-pick]');
  if (apick) {
    const sel = $(apick.dataset.applyPick);
    const chVal = sel ? sel.value : 'auto';
    const rad = apick.dataset.applyRad;
    apick.disabled = true; const prevTxt = apick.textContent; apick.textContent = 'Applying…';
    try { await call('x', 'v2_radio_set', { device: rad, channel: chVal }); toast(`Applied ${chVal === 'auto' ? 'Auto' : 'Ch ' + chVal} on ${rad}`); setTimeout(loadWifiIfaces, 1200); }
    catch (err) { toast('Failed: ' + (err.message || err), 'bad'); }
    finally { apick.disabled = false; apick.textContent = prevTxt; }
    return;
  }
  const ac = t.closest('[data-apply-ch]');
  if (ac) {
    const up = V2.wifi && V2.wifi.uplink;
    if (up && up.device === ac.dataset.applyRad && !confirm(`Repeater uplink "${up.ssid || 'STA'}" shares ${ac.dataset.applyRad}.\n\nSwitch to Ch ${ac.dataset.applyCh}? This may briefly disconnect the uplink.`)) return;
    ac.disabled = true; const prevTxt = ac.textContent; ac.textContent = 'Applying…';
    try { await call('x', 'v2_radio_set', { device: ac.dataset.applyRad, channel: ac.dataset.applyCh }); toast(`Applied Ch ${ac.dataset.applyCh} on ${ac.dataset.applyRad}`); setTimeout(loadWifiIfaces, 1200); }
    catch (err) { toast('Failed: ' + (err.message || err), 'bad'); }
    finally { ac.disabled = false; ac.textContent = prevTxt; }
    return;
  }
  if (t.closest('#v2RunLanSpeed')) {
    V2.lanTesting = true; openToolPage('lanspeed', true, true);
    const t0 = performance.now(); let bytes = 0;
    try { for (let i = 0; i < 4; i++) { const res = await fetch(`app.js?t=${Date.now()}_${i}`, { cache: 'no-store' }); bytes += (await res.arrayBuffer()).byteLength; } const ms = Math.max(1, Math.round(performance.now() - t0)); V2.lanTestRes = { bytes, ms, mbps: ((bytes * 8) / (ms / 1000) / 1e6).toFixed(1) }; }
    catch (err) { toast('LAN test failed', 'bad'); }
    V2.lanTesting = false; openToolPage('lanspeed', true, true); return;
  }
  if (t.closest('#v2CronAddBtn')) { const line = ($('v2CronCustom')?.value || '').trim(); if (line.length < 9) return toast('Enter valid cron entry', 'bad'); try { V2.cron = await call('x', 'v2_cron_set', { ...cronPayload(), custom_add: line }); $('v2CronCustom').value = ''; if ($('v2CronPre')) $('v2CronPre').textContent = V2.cron.text || '(empty)'; toast('Cron entry added'); } catch (err) { toast('Failed', 'bad'); } return; }

  // Wi-Fi / LAN / Firewall / Storage / Services / opkg / Settings
  if (t.closest('#v2WifiAddBtn')) { openWifiEditModal(null); return; }
  if (t.closest('#v2GuestCreateBtn')) { openGuestCreateModal(); return; }
  if (t.closest('#v2AddUplinkBtn') || t.closest('#v2AddUplinkBtnTop')) { openUplinkEditModal(null); return; }
  if (t.closest('#v2EditUplinkBtn')) { openUplinkEditModal(V2.wifi?.uplink || null); return; }
  const upTog = t.closest('[data-uplink-tog], [data-uplink-tog-btn]');
  if (upTog) {
    const id = upTog.dataset.uplinkTog || upTog.dataset.uplinkTogBtn;
    const disabling = upTog.dataset.wifiDis === '1';
    if (disabling && !confirm('Disable this active repeater uplink? Devices will lose upstream Wi-Fi internet until re-enabled.')) { if (upTog.type === 'checkbox') upTog.checked = true; return; }
    try { await call('x', 'v2_wifi_toggle', { id, disabled: disabling }); toast(disabling ? 'Disabling uplink…' : 'Enabling uplink…'); setTimeout(loadWifiIfaces, 1200); }
    catch (err) { toast('Failed: ' + (err.message || err), 'bad'); }
    return;
  }
  const ud = t.closest('[data-uplink-del]'); if (ud) { if (!confirm('Remove this repeater uplink?')) return; try { await call('x', 'v2_uplink_del', { id: ud.dataset.uplinkDel, clean_wwan: true }); toast('Uplink removed'); setTimeout(loadWifiIfaces, 1200); } catch (err) { toast('Failed', 'bad'); } return; }
  const wt = t.closest('[data-wifi-tog]'); if (wt) { try { await call('x', 'v2_wifi_toggle', { id: wt.dataset.wifiTog, disabled: wt.dataset.wifiDis === '1' }); toast('Updating Wi-Fi…'); setTimeout(loadWifiIfaces, 1200); } catch (err) { toast('Failed', 'bad'); } return; }
  const qrBtn = t.closest('[data-wifi-qr]'); if (qrBtn) { const it = (V2.wifi?.ifaces || []).find(x => x.id === qrBtn.dataset.wifiQr); if (it) showQrModal(it.ssid, it.key, it.encryption); return; }
  const edBtn = t.closest('[data-wifi-edit]'); if (edBtn) { const it = (V2.wifi?.ifaces || []).find(x => x.id === edBtn.dataset.wifiEdit); if (it) openWifiEditModal(it); return; }
  const dlBtn = t.closest('[data-wifi-del]'); if (dlBtn) { if (!confirm('Remove this SSID?')) return; try { await call('x', 'v2_wifi_del', { id: dlBtn.dataset.wifiDel }); toast('SSID removed'); setTimeout(loadWifiIfaces, 1200); } catch (err) { toast('Failed', 'bad'); } return; }
  const rm = t.closest('[data-rep-mode]'); if (rm) { try { await call('x', 'v2_wifi_uplink', { repeater_mode: rm.dataset.repMode }); if (V2.wifi) V2.wifi.repeater_mode = rm.dataset.repMode; renderWifiMgmt(); toast('Repeater mode updated'); } catch (err) { toast('Failed', 'bad'); } return; }
  if (t.closest('#v2ScanBtn')) {
    const choice = $('v2ScanRadio')?.value || 'all';
    V2.scanRadioChoice = choice;
    V2.scanningRep = true; V2.repScanErrors = {}; V2.repScanStatus = {}; renderWifiMgmt();
    try {
      const res = await call('x', 'v2_wifi_scan', { radio: choice });
      V2.repScanNets = res?.networks || [];
      V2.repScanErrors = res?.errors || {};
      V2.repScanStatus = res?.radio_status || {};
      V2.scanRadioChoice = choice;
      V2.repScanOpen = true;
    } catch (err) { toast('Scan failed: ' + (err.message || err), 'bad'); }
    V2.scanningRep = false; renderWifiMgmt(); return;
  }
  const upCon = t.closest('[data-uplink-ssid]');
  if (upCon) {
    const chNum = Number(upCon.dataset.uplinkCh) || 0;
    openUplinkEditModal(V2.wifi?.uplink || null, {
      ssid: upCon.dataset.uplinkSsid || '',
      device: upCon.dataset.uplinkRadio || (chNum > 14 ? 'radio1' : 'radio0'),
      bssid: upCon.dataset.uplinkBssid || '',
      channel: chNum ? String(chNum) : 'auto',
      band: chNum > 14 ? '5G' : '2.4G',
    });
    return;
  }
  if (t.closest('#v2AddLeaseBtn')) { const mac = await window.LK.ask({ title: 'Add Static DHCP Lease', body: 'MAC', input: true, label: 'MAC', ok: 'Next' }); if (!mac) return; const ip = await window.LK.ask({ title: 'Assign IPv4', body: mac, input: true, label: 'IPv4', ok: 'Save' }); if (!ip) return; try { await call('x', 'v2_static_ip', { mac, ip, name: 'device' }); toast('Lease added'); loadLan(); } catch (err) { toast('Invalid', 'bad'); } return; }
  const ld = t.closest('[data-lease-del]'); if (ld) { try { await call('x', 'v2_lan_lease_del', { id: ld.dataset.leaseDel }); toast('Deleted'); loadLan(); } catch (err) { toast('Failed', 'bad'); } return; }
  if (t.closest('#v2AddFwdBtn')) { const ip = await window.LK.ask({ title: 'Add Port Forward', body: 'LAN IP', input: true, label: 'IP', ok: 'Next' }); if (!ip) return; const p = await window.LK.ask({ title: 'TCP Port', body: ip, input: true, label: 'Port', ok: 'Add' }); if (!p) return; try { await call('x', 'v2_portfwd', { ip, ext_port: Number(p), int_port: Number(p), proto: 'tcp', name: 'Fwd_' + p }); toast('Rule added'); loadFirewall(); } catch (err) { toast('Failed', 'bad'); } return; }
  const fd = t.closest('[data-fwd-del]'); if (fd) { try { await call('x', 'v2_fw_fwd_del', { id: fd.dataset.fwdDel }); toast('Deleted'); loadFirewall(); } catch (err) { toast('Failed', 'bad'); } return; }
  if (t.closest('#v2CleanTmpBtn')) { try { const r = await call('x', 'v2_storage_cleanup', {}); if (r?.storage) V2.storage = r.storage; renderStorage(); toast('Temp logs trimmed'); } catch (err) { toast('Failed', 'bad'); } return; }
  const rst = t.closest('[data-v2svc-rst]'); if (rst) { try { await call('x', 'v2_restart_svc', { service: rst.dataset.v2svcRst }); toast(`Restarting ${rst.dataset.v2svcRst}…`); } catch (err) { toast('Failed', 'bad'); } return; }
  if (t.closest('#v2SaveHostTz')) { try { await call('x', 'v2_sys_tz_save', { hostname: $('v2HostIn')?.value, zonename: $('v2TzIn')?.value }); toast('Identity & timezone saved'); } catch (err) { toast('Failed', 'bad'); } return; }
  if (t.closest('#v2SshSave')) { try { await call('x', 'v2_ssh_save', { enabled: !!$('v2SshEn')?.checked, port: Number($('v2SshPort')?.value) || 22, password_auth: !!$('v2SshPass')?.checked }); toast('SSH saved'); loadSsh(); } catch (err) { toast('Failed', 'bad'); } return; }
  if (t.closest('#v2LoadDoctor')) { loadDiagProbe(); loadDoctor(true); return; }
  if (t.closest('#v2RefreshLog')) { loadSysLog(); return; }
  if (t.closest('#v2DlLog')) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([V2.logLines.join('\n')], { type: 'text/plain' })); a.download = 'lookout-syslog.log'; a.click(); return; }
  const ls = t.closest('[data-logsev]'); if (ls) { V2.logSev = ls.dataset.logsev; document.querySelectorAll('[data-logsev]').forEach(x => x.classList.toggle('pri', x.dataset.logsev === V2.logSev)); paintSysLog(); return; }
  const sa = t.closest('[data-svcact]'); if (sa) { try { await call('x', 'v2_service_act', { name: sa.dataset.svcname, action: sa.dataset.svcact }); toast(`${sa.dataset.svcname}: ${sa.dataset.svcact}`); setTimeout(loadServices, 500); } catch (err) { toast('Blocked/failed', 'bad'); } return; }
  const om = t.closest('[data-opkgmode]'); if (om) { V2.opkgMode = om.dataset.opkgmode; loadOpkg(); return; }
  if (t.closest('#v2OpkgUpdBtn')) { try { await call('x', 'v2_opkg_update', {}); toast('Updating package lists…'); } catch (err) { toast('Failed', 'bad'); } return; }
  const oa = t.closest('[data-opkgact]'); if (oa) { if (oa.dataset.opkgact === 'install' && !confirm(`Install ${oa.dataset.opkgname}? Check free /overlay space.`)) return; try { await call('x', 'v2_opkg_act', { name: oa.dataset.opkgname, action: oa.dataset.opkgact }); V2.opkgCache = {}; toast(`${oa.dataset.opkgact}: ${oa.dataset.opkgname}`); loadOpkg(); } catch (err) { toast('Failed: ' + (err.message || err), 'bad'); } return; }

  const dc = t.closest('[data-v2-devctrl]');
  if (dc) {
    const kind = dc.dataset.v2Devctrl, mac = dc.dataset.mac, ip = dc.dataset.ip;
    if (kind === 'wol') { try { await call('x', 'v2_wol', { mac }); toast(`Magic packet sent to ${mac}`); } catch (err) { toast('WoL failed', 'bad'); } }
    else if (kind === 'static_ip') { const val = await window.LK.ask({ title: 'Pin Static IP', body: mac, input: true, label: 'IPv4', ok: 'Pin' }); if (!val) return; try { await call('x', 'v2_static_ip', { mac, ip: val, name: 'device' }); toast(`Pinned ${val}`); loadStaticMacs(); } catch (err) { toast('Failed', 'bad'); } }
    else if (kind === 'portfwd' && ip) { const p = await window.LK.ask({ title: `Port Forward ${ip}`, body: 'TCP port', input: true, label: 'Port', value: '8080', ok: 'Add' }); if (!p) return; try { await call('x', 'v2_portfwd', { ip, ext_port: Number(p), int_port: Number(p), proto: 'tcp', name: 'Lookout_' + p }); toast(`Port ${p} forwarded`); } catch (err) { toast('Failed', 'bad'); } }
    return;
  }

  // App / Category / Custom Domain Blocking — NEVER send mac:"" on global blocks!
  const cust = t.closest('[data-v2-custblk]');
  if (cust) {
    const dom = ($('v2CustomDomIn')?.value || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, '');
    if (!isDomainName(dom)) return toast('Enter valid domain', 'bad');
    if (INFRA_WARN_RE.test(dom) && !confirm(`"${dom}" looks like an infrastructure domain. Block anyway?`)) return;
    if (CONN_CHECK_RE.test(dom) && !confirm(`"${dom}" is an OS connectivity-check domain. Blocking it can cause phones/laptops to report "No Internet". Block anyway?`)) return;
    const scope = cust.dataset.v2Custblk, mac = cust.dataset.v2Mac;
    const payload = { scope, domain: dom, block: true };
    if (scope !== 'global' && mac) payload.mac = mac;
    try {
      const r = await call('x', 'v2_app_block', payload);
      if (r?.blocks) V2.blocks = r.blocks;
      if ($('v2CustomDomIn')) $('v2CustomDomIn').value = '';
      toast(`Blocked ${dom}`);
    } catch (err) { toast('Failed: ' + (err.message || err), 'bad'); return; }
    try {
      if (curView === 'tools' && curToolSlug === 'appblock') openToolPage('appblock', true, true);
      window.V2_REDRAW_DETAIL && window.V2_REDRAW_DETAIL();
    } catch (uiErr) { console.warn('[v2.app_block redraw]', uiErr); }
    return;
  }
  if (t.closest('[data-v2-enable-strict]')) {
    const sw = $('v2StrictBlk');
    if (sw && !sw.checked) { sw.checked = true; sw.dispatchEvent(new Event('change', { bubbles: true })); }
    return;
  }
  const openDevBlk = t.closest('[data-v2-open-devblk]');
  if (openDevBlk && window.V2_GO) {
    const m = openDevBlk.dataset.v2OpenDevblk;
    if (m) {
      openDevBlk.closest('details')?.removeAttribute('open');
      window.V2_GO('clients', m);
      setTimeout(() => {
        const appBtn = document.querySelector('#detail [data-devtab="apps"]');
        if (appBtn) appBtn.click();
      }, 180);
    }
    return;
  }
  const unblkAll = t.closest('[data-v2-unblk-all]');
  if (unblkAll) {
    if (unblkAll.getAttribute('aria-busy') === 'true') return;
    const app = unblkAll.dataset.v2UnblkAll;
    const macs = String(unblkAll.dataset.v2Macs || '').split(',').filter(Boolean);
    if (!app || !macs.length) return;
    setBlockPending(unblkAll, true, 'Removing…');
    const origTxt = unblkAll.textContent; unblkAll.textContent = 'Removing…';
    try {
      for (const m of macs) {
        const r = await call('x', 'v2_app_block', { scope: 'device', app, mac: m, block: false });
        if (r?.blocks) V2.blocks = r.blocks;
      }
      toast(`Unblocked ${app} on ${macs.length} device${macs.length === 1 ? '' : 's'}`);
    } catch (err) {
      unblkAll.textContent = origTxt;
      setBlockPending(unblkAll, false, 'Failed — tap to retry');
      toast('Failed: ' + (err.message || err), 'bad');
      return;
    }
    try {
      const av = activeLayoutView();
      if (av === 'overview') renderOverviewTop();
      else if (av !== 'appblock' && av !== 'device') applyPageLayout(av);
      if (curView === 'tools' && curToolSlug === 'appblock') openToolPage('appblock', true, true);
      window.V2_REDRAW_DETAIL && window.V2_REDRAW_DETAIL();
    } catch (uiErr) { console.warn('[v2.unblk_all redraw]', uiErr); }
    setBlockPending(unblkAll, false);
    return;
  }
  const ab = t.closest('[data-v2-appblk]');
  if (ab) {
    if (ab.getAttribute('aria-busy') === 'true' || ab.closest('.is-pending')) return;
    const app = ab.dataset.v2Appblk, scope = ab.dataset.v2Scope, mac = ab.dataset.v2Mac;
    const isChipX = ab.classList.contains('v2-abw-x');
    const on = isChipX ? false : !isAppBlocked(mac, app, scope);
    const payload = { scope, app, block: on };
    if (scope !== 'global' && mac) payload.mac = mac;
    setBlockPending(ab, true, isChipX ? 'Removing…' : (on ? 'Blocking…' : 'Unblocking…'));
    try {
      const r = await call('x', 'v2_app_block', payload);
      if (r?.blocks) V2.blocks = r.blocks;
      const devNm = scope !== 'global' && mac ? ` on ${getDeviceLabelByMac(mac)}` : '';
      toast(`${app} ${on ? 'blocked' : 'unblocked'}${devNm}`);
    } catch (err) {
      setBlockPending(ab, false, 'Failed — tap to retry');
      toast('Failed: ' + (err.message || err), 'bad');
      return;
    }
    try {
      const av = activeLayoutView();
      if (av === 'overview') renderOverviewTop();
      else if (av !== 'appblock' && av !== 'device') applyPageLayout(av);
      if (curView === 'tools' && curToolSlug === 'appblock') openToolPage('appblock', true, true);
      window.V2_REDRAW_DETAIL && window.V2_REDRAW_DETAIL();
    } catch (uiErr) {
      console.warn('[v2.app_block redraw]', uiErr);
      const dt = $('detail'); if (dt) dt.style.visibility = '';
    }
    setBlockPending(ab, false);
    return;
  }
});

const cronPayload = () => ({
  speedtest_hourly: !!$('v2CronSpeed')?.checked, adblock_daily: !!$('v2CronAd')?.checked,
  led_night: !!$('v2CronLed')?.checked, log_cleanup: !!$('v2CronClean')?.checked,
  block_ip_refresh: !!$('v2CronBlkRef')?.checked, weekly_backup: !!$('v2CronBak')?.checked,
  weekly_reboot: !!$('v2CronReb')?.checked,
});
document.addEventListener('change', async e => {
  if (e.target && e.target.id === 'v2ScanRadio') { V2.scanRadioChoice = e.target.value || 'all'; return; }
  if (e.target.dataset && e.target.dataset.v2Catblk) {
    const cb = e.target, cat = cb.dataset.v2Catblk, scope = cb.dataset.v2Scope, mac = cb.dataset.v2Mac, on = !!cb.checked;
    if (cb.getAttribute('aria-busy') === 'true') return;
    const payload = { scope, category: cat, block: on };
    if (scope !== 'global' && mac) payload.mac = mac;
    setBlockPending(cb, true, on ? 'Blocking…' : 'Unblocking…');
    try {
      const r = await call('x', 'v2_app_block', payload);
      if (r?.blocks) V2.blocks = r.blocks;
      cb.closest('.v2-cat-card')?.classList.toggle('blocked', on);
      toast(`${on ? 'Blocked' : 'Unblocked'} ${cat}`);
    } catch (err) {
      cb.checked = !on;
      setBlockPending(cb, false, 'Failed — tap to retry');
      toast('Failed: ' + (err.message || err), 'bad');
      return;
    }
    try {
      const av = activeLayoutView();
      if (av === 'overview') renderOverviewTop();
      else if (av !== 'appblock' && av !== 'device') applyPageLayout(av);
      if (curView === 'tools' && curToolSlug === 'appblock') openToolPage('appblock', true, true);
      window.V2_REDRAW_DETAIL && window.V2_REDRAW_DETAIL();
    } catch (uiErr) {
      console.warn('[v2.cat_block redraw]', uiErr);
      const dt = $('detail'); if (dt) dt.style.visibility = '';
    }
    setBlockPending(cb, false);
    return;
  }
  if (e.target.id === 'v2AutoRef') { const p = V2.prefs || DEFAULT_PREFS; p.autoRefresh = e.target.checked; savePrefs(p, { rerender: false }); toast(e.target.checked ? 'Auto refresh ON' : 'Auto refresh OFF'); }
  else if (e.target.id === 'v2RefInt') { const p = V2.prefs || DEFAULT_PREFS; p.refreshInterval = Number(e.target.value) || 5; savePrefs(p, { rerender: false }); toast(`Refresh: ${p.refreshInterval}s`); }
  else if (e.target.id === 'v2Col1') { const p = V2.prefs || DEFAULT_PREFS; p.primaryColor = e.target.value; savePrefs(p, { rerender: false }); }
  else if (e.target.id === 'v2Col2') { const p = V2.prefs || DEFAULT_PREFS; p.secondaryColor = e.target.value; savePrefs(p, { rerender: false }); }
  else if (e.target.id === 'v2RedactDef') { const btn = $('redact'); if (btn) btn.click(); }
  else if (e.target.id === 'v2StrictBlk') {
    const on = e.target.checked;
    if (on && !confirm('Enable Strong Blocking?\n\nPrevents apps from bypassing blocks using private or custom DNS on your home network.')) { e.target.checked = false; return; }
    try {
      const r = await call('x', 'v2_strict_blocking', { enabled: on });
      if (r?.blocks) V2.blocks = r.blocks;
      toast(on ? 'Strong Blocking enabled' : 'Strong Blocking disabled');
    } catch (err) {
      e.target.checked = !on;
      toast('Failed: ' + (err.message || err), 'bad');
      return;
    }
    try {
      if (curView === 'tools' && curToolSlug === 'appblock') openToolPage('appblock', true, true);
      window.V2_REDRAW_DETAIL && window.V2_REDRAW_DETAIL();
    } catch (uiErr) { console.warn('[v2.strict_blocking redraw]', uiErr); }
  }
  else if (e.target.id === 'v2LedNight') { try { await call('x', 'v2_led_save', { night_mode: e.target.checked }); toast(e.target.checked ? 'LED Night Mode ON' : 'LEDs restored'); } catch (err) { toast('Failed', 'bad'); } }
  else if (e.target.name === 'v2StorMode') { document.querySelectorAll('.v2-stor-radios label').forEach(l => l.classList.toggle('on', !!l.querySelector('input:checked'))); }
  else if (e.target.id === 'v2ShowBootSvcs') { V2.showLowLevelSvcs = e.target.checked; loadServices(); }
  else if (['v2CronSpeed', 'v2CronAd', 'v2CronLed', 'v2CronClean', 'v2CronBlkRef', 'v2CronBak', 'v2CronReb'].includes(e.target.id)) {
    try { V2.cron = await call('x', 'v2_cron_set', cronPayload()); if ($('v2CronPre')) $('v2CronPre').textContent = V2.cron.text || '(empty)'; toast('Cron updated'); } catch (err) { toast('Failed', 'bad'); }
  } else if (e.target.id === 'v2SwOffload' || e.target.id === 'v2HwOffload') { try { await call('x', 'v2_fw_offload', { flow_offloading: !!$('v2SwOffload')?.checked, flow_offloading_hw: !!$('v2HwOffload')?.checked }); toast('Offloading updated'); } catch (err) { toast('Failed', 'bad'); } }
  else if (e.target.id === 'v2RestoreFile' && e.target.files?.[0]) {
    const file = e.target.files[0]; if (!confirm(`Restore config from "${file.name}"?`)) return;
    const reader = new FileReader();
    reader.onload = async () => { try { await call('x', 'v2_backup_restore', { b64: String(reader.result || '').split(',')[1] || '' }); toast('Backup restored!'); } catch (err) { toast('Restore failed', 'bad'); } };
    reader.readAsDataURL(file);
  }
});
document.addEventListener('submit', async e => {
  if (e.target.id !== 'v2PwForm') return;
  e.preventDefault();
  const cur = $('v2PwCur')?.value || '', nw = $('v2PwNew')?.value || '', cf = $('v2PwConf')?.value || '';
  const msg = $('v2PwMsg'), btn = $('v2PwSave');
  const setMsg = (txt, bad) => { if (msg) { msg.textContent = txt; msg.style.color = bad ? 'var(--v2-rose)' : 'var(--v2-green, #059669)'; } };
  if (nw.length < 10 || nw.length > 128) return setMsg('New password must be 10-128 characters.', true);
  if (/[^!-~]/.test(nw) || /["';,\\]/.test(nw)) return setMsg('Password cannot contain spaces, quotes, ; , or \\.', true);
  if (nw !== cf) return setMsg('Passwords do not match.', true);
  if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
  try {
    const payload = { new_password: nw };
    if (cur) payload.current_password = cur;
    await call('x', 'v2_password_change', payload);
    if ($('v2PwCur')) $('v2PwCur').value = '';
    if ($('v2PwNew')) $('v2PwNew').value = '';
    if ($('v2PwConf')) $('v2PwConf').value = '';
    setMsg('Password updated! This browser stays signed in.', false);
    toast('Dashboard password updated');
  } catch (err) {
    setMsg('Failed: ' + (err.message || err.error || 'could not update password'), true);
    toast('Password change failed', 'bad');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Save Password'; }
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'v2LogFilter') paintSysLog();
  else if (e.target.id === 'v2OpkgQ') { V2.opkgQ = e.target.value; clearTimeout(V2._opkgT); V2._opkgT = setTimeout(loadOpkg, 300); }
});
addEventListener('hashchange', () => { const r = parseHash(); if (r && window.V2_GO) { if (r.sysSub) V2.sysSub = r.sysSub; if (r.toolSlug != null) curToolSlug = r.toolSlug; window.V2_GO(r.view, r.mac); } });

function openQuickJump() {
  const dlg = ensureV2Dialog('v2CmdKDlg');
  const D = (window.LK && window.LK.D && window.LK.D()) || null;
  const devs = (D && Array.isArray(D.devices) ? D.devices : []).map(d => ({ k: 'Device', t: d.name || d.host || (d._c && d._c.label) || d.mac, sub: d.ip || d.mac, go: () => { if (window.V2_GO) window.V2_GO('clients', d.mac); } }));
  const ssids = ((V2.wifi && V2.wifi.ifaces) || []).map(a => ({ k: 'Wi-Fi', t: a.ssid || a.id, sub: a.band, go: () => { if (window.V2_GO) window.V2_GO('wifimgmt'); } }));
  const pages = [
    ['Dashboard', 'Home live overview', () => window.V2_GO && window.V2_GO('dash')],
    ['Insights', 'ISP uptime & ping', () => window.V2_GO && window.V2_GO('ins')],
    ['Live Activity', 'Real-time streams', () => window.V2_GO && window.V2_GO('flows')],
    ['Map', 'World connections globe', () => window.V2_GO && window.V2_GO('map')],
    ['Usage', 'Daily usage & events', () => window.V2_GO && window.V2_GO('logs')],
    ['LAN & Interfaces', 'DHCP, DNS & IPv6', () => window.V2_GO && window.V2_GO('lan')],
    ['Topology', 'Network graph', () => window.V2_GO && window.V2_GO('topo')],
    ['Access Points', 'AP fleet', () => window.V2_GO && window.V2_GO('aps')],
  ].map(([t, sub, go]) => ({ k: 'Page', t, sub, go }));
  const tools = TOOLS_CATALOG.map(tl => ({ k: 'Tool', t: tl.title, sub: tl.desc, go: () => openToolPage(tl.slug, false, true) }));
  const sets = SET_CATS.map(c => ({ k: 'Settings', t: c.label, sub: c.desc, go: () => { V2.sysSub = c.id; V2.setIndexMobile = false; if (window.V2_GO) window.V2_GO('settings'); } }));
  const all = [...pages, ...devs, ...ssids, ...tools, ...sets];
  dlg.innerHTML = `<div class="card dlgc v2-cmdk-card"><input id="v2CmdKIn" class="field v2-cmdk-in" type="search" placeholder="Jump to device, SSID, tool, or setting…" autocomplete="off"><div id="v2CmdKList" class="v2-cmdk-list"></div></div>`;
  const paint = q => {
    const ql = String(q || '').trim().toLowerCase();
    const hits = ql ? all.filter(x => (x.t + ' ' + x.sub + ' ' + x.k).toLowerCase().includes(ql)).slice(0, 14) : all.slice(0, 14);
    $('v2CmdKList').innerHTML = hits.map((x, i) => `<button type="button" class="v2-cmdk-item" data-kj="${i}"><span class="v2-pill gray">${esc(x.k)}</span><b>${esc(x.t)}</b><span class="dim small">${esc(x.sub || '')}</span></button>`).join('') || '<div class="dim small" style="padding:12px;">No matches.</div>';
    $('v2CmdKList').onclick = ev => { const b = ev.target.closest('[data-kj]'); if (!b) return; const h = hits[Number(b.dataset.kj)]; dlg.close(); if (h && h.go) h.go(); };
  };
  dlg.showModal();
  paint('');
  const inp = $('v2CmdKIn');
  if (inp) { inp.focus(); inp.oninput = () => paint(inp.value); }
}
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key && e.key.toLowerCase() === 'k') { e.preventDefault(); openQuickJump(); }
});
document.addEventListener('click', e => {
  if (e.target.closest && e.target.closest('#v2CmdKBtn')) openQuickJump();
});
function syncHeaderScroll() {
  const hdr = document.querySelector('header.top');
  if (hdr) hdr.classList.toggle('is-scrolled', (window.scrollY || 0) > 12);
}
window.addEventListener('scroll', syncHeaderScroll, { passive: true });
window.V2 = Object.assign(V2, {
  DOM_RULES: DOM_RULES_V2,
  openCustomizeModal, resetAllLayouts, savePrefs, compactPrefsForSave, pruneOffCrossPage,
  wifiQrString, openQuickQrModal,
  domLink, isDomainName, monogramBg, monogramLetter,
  parseHash, syncDockAndSubnav, filterSettingsSections, ensureToolBackBtn,
  parseTopTable, parseRoutesTable, recommendBestChannel, scoreChannelsForBand, domainToAppName, renderActiveBlockedWidget, setBlockPending,
  isStaticToolView: () => (curView === 'tools' && ALL_STATIC_SLUGS.has(curToolSlug)) || ['vpn', 'firewall', 'storage'].includes(curView),
  openStorageSettings: () => { V2.sysSub = 'storage'; V2.setIndexMobile = false; if (window.V2_GO) window.V2_GO('settings'); },
  renderOverviewTop, applyPageLayout, withLayoutLock, ensureApsPlaceholder, reapplyLayoutIfIdle: pid => {
    if (V2.editingLayout) return;
    const cur = activeLayoutView();
    if (pid && pid !== cur) return;
    if (cur === 'device') {
      const zone = document.querySelector('#detail .v2-dev-tab-zone');
      const sk = layoutStorageKey('device');
      if (zone && zone.dataset.layoutSynced === sk) return;
      if (zone) zone.dataset.layoutSynced = sk;
    }
    applyPageLayout(cur);
  }, renderPortableWidget, getCategoryBlockState, isRandomMac, snapshotAbUiState, restoreAbUiState, appBlockSignature, formatSwapSubtitle, loadIfaceRoles, renderWifiMgmt, renderLan, renderFirewall, renderStorage, renderTools, renderToolsIfIdle,
  appQuickBlockHtml, appBlockCellsHtml, extraDeviceControlsHtml,
  injectSystemCards: buildSettingsShell, loadOverviewData,
  init: () => { syncHeaderScroll(); loadPrefs(); renderOverviewTop(); buildSettingsShell(); }
});
})();
