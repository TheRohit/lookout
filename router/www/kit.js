/* lookout UI kit: the helpers the dashboard (index.html) and the setup wizard (setup.html) share.
   A plain script, loaded before the page's own scripts; no build step. window.LOOKOUT_KIT:
     $ esc arr obj plural(n, w[, p]) dkey(date) ago(ts)       formatting, one rule each
     SI.ok|slow|drop|off  si(k, px)                           status glyphs (colour + shape)
     toast(msg[, 'bad'])  copyText(text[, done, sel]) -> ok    feedback (shown inside an open dialog)
     ui() saveUI(patch) setTheme(t[, save])                   the lookout_ui setting (theme, redact, ...)
     pcols(el, cols[, o])                                     the pill-column chart (Insights, Wi-Fi)
     redact(text, names) -> [plain, hidden, plain, ...]       what "Hide sensitive details" hides
     redaction() -> { names(list), set(on) }                  the page side of it (blurs <lk-r>)
   Redaction is privacy-critical: it hides IPv4 (with a /prefix), IPv6, MAC addresses, domain names
   and the names given to redaction().names() (device names, SSIDs). Pure strings in, so it is tested
   without a browser (dev/test-ui.mjs). */
(() => {
const doc = typeof document !== 'undefined' ? document : null;
const $ = id => doc.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const arr = x => Array.isArray(x) ? x : [];
const obj = x => x && typeof x === 'object' && !Array.isArray(x) ? x : {};
const plural = (n, w, p) => `${n} ${n === 1 ? w : (p || w + 's')}`;
const dkey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function downloadCSV(filename, columns, rows) {
  const cell = v => {
    const literal = typeof v === 'string' && /^(?:[\s\u0000-\u001f\u007f-\u009f]*[=+@-]|[\t\r\n])/.test(v);
    return '"' + (literal ? "'" : '') + String(v ?? '').replace(/"/g, '""') + '"';
  };
  const csv = columns.join(',') + '\n' + rows.map(row => row.map(cell).join(',')).join('\n');
  const a = doc.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
// how long ago a unix time was: whole minutes, hours, days (rounded down)
const ago = ts => { const s = Math.max(0, Date.now() / 1000 - ts);
  return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago`; };

/* status glyphs: colour + shape, so state never relies on colour alone */
const SI = {
  ok: '<svg class="si" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="var(--ok)"/><path d="M5 8.3l2 2 4-4.3" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  slow: '<svg class="si" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="var(--slow)"/><path d="M5 8h6" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></svg>',
  drop: '<svg class="si" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="var(--drop)"/><path d="M5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></svg>',
  off: '<svg class="si" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2" fill="none" stroke="var(--off)" stroke-width="1.6"/><path d="M8 4.8v3.4" stroke="var(--off)" stroke-width="1.6" stroke-linecap="round"/></svg>' };
const si = (k, px) => px ? SI[k].replace('class="si"', `class="si" style="width:${px}px;height:${px}px"`) : SI[k];

/* pill-column chart. cols: [{v (0..1 or null), c, lb, tip, ico, gone, pair:[{v,c}], cur}] */
function pcols(el, cols, o = {}) {
  const fill = (v, col) => v == null ? '' : `<b class="f${v <= 0 ? ' z' : ''}" style="height:${Math.max(0, Math.min(100, v * 100))}%;background:${col}"></b>`;
  el.innerHTML = cols.map(c => {
    const trk = c.pair ? `<span class="trk pair">${c.pair.map(p => `<span>${fill(p.v, p.c)}</span>`).join('')}</span>`
      : `<span class="trk${c.gone ? ' gone' : ''}">${c.gone ? '' : fill(c.v, c.c)}</span>`;
    return `<div class="pc${c.cur ? ' cur' : ''}${c.nd ? ' nd' : ''}" tabindex="0" data-tip="${esc(c.tip)}">${trk}${c.ico || ''}<span class="lb">${c.lb || ''}</span></div>`;
  }).join('');
  if (o.thr != null && o.thr > 0 && o.thr < 1) { const t = el.querySelector('.trk'); if (!t) return;
    const r = t.getBoundingClientRect(), b = el.getBoundingClientRect();
    el.insertAdjacentHTML('beforeend', `<div class="thr" style="top:${r.top - b.top + r.height * (1 - o.thr)}px">${o.thrLb ? `<span>${esc(o.thrLb)}</span>` : ''}</div>`); }
}

/* ---------- feedback ---------- */
// a modal dialog covers the page and makes the rest of it inert: the toast shows inside the topmost
// open dialog (it is position:fixed and dialogs have no transform, so it stays at the bottom of the
// window) and goes back to the page when that dialog closes
const topDialog = () => doc && [...doc.querySelectorAll('dialog[open]')].pop();
function toast(msg, kind = '') { const t = $('toast'); if (!t) return; const home = topDialog() || doc.body; if (t.parentNode !== home) home.appendChild(t);
  t.textContent = msg; t.className = 'toast show ' + (kind || ''); clearTimeout(toast.t); toast.t = setTimeout(() => t.className = 'toast', 3200); }
if (doc) doc.addEventListener('close', e => { const t = $('toast'); if (t && e.target.contains && e.target.contains(t)) (topDialog() || doc.body).appendChild(t); }, true);
// The router is served over plain http, where navigator.clipboard does not exist: then the text is
// copied from a hidden textarea, put inside the open dialog when there is one (outside it nothing
// can take focus or a selection). sel: an element showing the text, selected when copying fails so
// that Ctrl+C or Cmd+C still works. -> true when it was copied
async function copyText(t, done = 'Copied', sel) {
  let ok = false;
  try { await navigator.clipboard.writeText(t); ok = true; } catch (e) {}
  if (!ok) {
    const prev = doc.activeElement, a = doc.createElement('textarea');
    a.value = t; a.setAttribute('readonly', ''); a.setAttribute('aria-hidden', 'true'); a.tabIndex = -1;
    a.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;opacity:0;pointer-events:none';
    (topDialog() || doc.body).appendChild(a);
    try { a.focus({ preventScroll: true }); a.select(); a.setSelectionRange(0, t.length); ok = doc.execCommand('copy'); } catch (e) {}
    a.remove(); if (prev && prev.focus) prev.focus({ preventScroll: true });
  }
  if (ok) { toast(done); return true; }
  if (sel) {
    try { const r = doc.createRange(); r.selectNodeContents(sel); const s = getSelection(); s.removeAllRanges(); s.addRange(r); sel.focus({ preventScroll: true }); } catch (e) {}
    toast("Couldn't copy it here. It is selected: press Ctrl+C (Cmd+C on a Mac).", 'bad');
  } else toast('Could not copy from this browser.', 'bad');
  return false;
}

/* ---------- the lookout_ui setting: { range, theme, redact, deviceSort } (the page comes from the address) ---------- */
const ui = () => { try { return obj(JSON.parse(localStorage.getItem('lookout_ui') || '{}')); } catch (e) { return {}; } };
const saveUI = patch => { try { localStorage.setItem('lookout_ui', JSON.stringify({ ...ui(), ...patch })); } catch (e) {} };
function setTheme(t, save = true) {
  const root = doc.documentElement; root.dataset.theme = t;
  const dark = t === 'dark', b = $('theme'), m = doc.querySelector('meta[name=theme-color]');
  if (b) b.setAttribute('aria-label', `Switch to ${dark ? 'light' : 'dark'} theme`);
  if (m) m.content = dark ? '#1B1C1F' : '#FFFFFF';
  if (save) saveUI({ theme: t });
}

/* ---------- redaction ---------- */
const V4 = String.raw`\b(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?\b`;
const MAC = String.raw`\b[0-9a-f]{2}(?::[0-9a-f]{2}){5}\b`;
// IPv6 candidates (hex groups and colons, maybe a trailing IPv4, zone or prefix); v6ok() decides
const V6 = String.raw`(?<![\w:.])(?<v6>(?:[0-9a-f]{0,4}:){2,7}(?:(?:\d{1,3}\.){3}\d{1,3}|[0-9a-f]{0,4})(?:%[\w.-]+)?(?:\/\d{1,3})?)(?![\w:])`;
// domain names, not file names (lookout.conf, ins.json, backup.tar.gz)
const DOM = String.raw`\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?!(?:conf|json|lua|sh|txt|bin|js|css|html|tar|gz|tgz|ipk|apk|log|csv|svg|png|jpg|webp|db|pid|nft|bak|zip|xz|bz2)\b)[a-z]{2,}\b`;
const BASE = [V4, MAC, V6, DOM].join('|');
const HEX = /^[0-9a-f]{1,4}$/i;
function v6ok(s) {
  let a = s.replace(/\/\d+$/, '').replace(/%.*$/, '');
  if (/(?:\d{1,3}\.){3}\d{1,3}$/.test(a)) a = a.replace(/(?:\d{1,3}\.){3}\d{1,3}$/, '0:0');
  const halves = a.split('::');
  if (halves.length > 2) return false;
  const groups = halves.flatMap(h => h ? h.split(':') : []);
  if (!groups.length || !groups.every(g => HEX.test(g))) return false;
  return halves.length === 2 ? groups.length <= 7 : groups.length === 8;
}
// a name is hidden as a whole word: not inside a longer word ("Pixel" in "Pixelbook"), but next to
// punctuation ("Rohit's", "(Living room)")
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
let rxKey = null, RX = null;
function rx(names) {
  const list = [...new Set(arr(names).map(String).filter(x => x.trim().length > 2))].sort((a, b) => b.length - a.length), key = list.join('\n');
  if (key !== rxKey) { rxKey = key; RX = new RegExp(list.map(x => `(?<![\\p{L}\\p{N}_])${reEsc(x)}(?![\\p{L}\\p{N}_])`).concat(BASE).join('|'), 'giu'); }
  return RX;
}
// text -> [plain, hidden, plain, hidden, ..., plain] (always an odd count; one item when nothing is hidden)
function redact(text, names) {
  const v = String(text ?? ''), out = []; let i = 0;
  for (const m of v.matchAll(rx(names))) {
    if (!m[0] || (m.groups && m.groups.v6 && !v6ok(m.groups.v6))) continue;
    out.push(v.slice(i, m.index), m[0]); i = m.index + m[0].length;
  }
  out.push(v.slice(i));
  return out;
}
// the page side: wrap hidden text in custom element <lk-r> (blurred by CSS while html.redact is on).
// A hyphenated autonomous custom element keeps container rules like `.x>span` from styling it.
// SVG text can't hold HTML, so the <text> gets .sen.
if (typeof customElements !== 'undefined' && typeof HTMLElement !== 'undefined' && !customElements.get('lk-r')) {
  try { customElements.define('lk-r', class extends HTMLElement {}); } catch (e) {}
}
const SKIP = 'script,style,pre,textarea,input,select,code,lk-r,.sen,title,#redact';
function redaction() {
  let names = [];
  const text = t => {
    const p = t.parentNode, v = t.nodeValue; if (!p || !v || !v.trim() || p.closest?.(SKIP)) return;
    const parts = redact(v, names); if (parts.length === 1) return;
    if (p.namespaceURI === 'http://www.w3.org/2000/svg') return p.classList.add('sen');
    const f = doc.createDocumentFragment();
    parts.forEach((s, i) => { if (i % 2) { const r = doc.createElement('lk-r'); r.textContent = s; f.append(r); } else if (s) f.append(s); });
    p.replaceChild(f, t);
  };
  const scan = el => {
    if (el.nodeType === 3) return text(el);
    if (el.nodeType !== 1 || el.closest(SKIP)) return;
    const w = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT), a = []; while (w.nextNode()) a.push(w.currentNode); a.forEach(text);
  };
  // MutationObserver callbacks run before paint, so re-rendered text never shows unblurred
  const mo = new MutationObserver(rs => rs.forEach(r => r.type === 'characterData' ? text(r.target) : r.addedNodes.forEach(scan)));
  return {
    names(list) { names = arr(list); },
    set(on) {
      doc.documentElement.classList.toggle('redact', on); const b = $('redact');
      if (b) { b.setAttribute('aria-pressed', on); b.title = on ? 'Show sensitive details' : 'Hide sensitive details (for screenshots)'; b.setAttribute('aria-label', on ? 'Show sensitive details' : 'Hide sensitive details'); }
      if (on) {
        const pw = $('pw'); if (pw && pw.type === 'text') pw.type = 'password';
        scan(doc.body); mo.observe(doc.body, { childList: true, subtree: true, characterData: true });
      } else mo.disconnect();
      saveUI({ redact: on });
    }
  };
}

/* ---------- shared modern chart primitives (window.LK_CHARTS) ---------- */
const LK_CHARTS = (() => {
  // Fritsch-Carlson monotone cubic tangents (never overshoots local extrema)
  function tangents(pts) {
    const n = pts.length, m = new Array(n).fill(0);
    if (n < 2) return m;
    const dx = new Array(n - 1), dy = new Array(n - 1), s = new Array(n - 1);
    for (let i = 0; i < n - 1; i++) {
      dx[i] = pts[i + 1][0] - pts[i][0];
      dy[i] = pts[i + 1][1] - pts[i][1];
      s[i] = dx[i] !== 0 ? dy[i] / dx[i] : 0;
    }
    m[0] = s[0]; m[n - 1] = s[n - 2];
    for (let i = 1; i < n - 1; i++) {
      if (s[i - 1] * s[i] <= 0) m[i] = 0;
      else {
        const w1 = 2 * dx[i] + dx[i - 1], w2 = dx[i] + 2 * dx[i - 1];
        m[i] = (w1 + w2) / (w1 / s[i - 1] + w2 / s[i]);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      if (s[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      const a = m[i] / s[i], b = m[i + 1] / s[i], h = a * a + b * b;
      if (h > 9) { const k = 3 / Math.sqrt(h); m[i] = k * a * s[i]; m[i + 1] = k * b * s[i]; }
    }
    return m;
  }
  const cleanPts = pts => arr(pts).filter(p => Array.isArray(p) && Number.isFinite(+p[0]) && Number.isFinite(+p[1])).map(p => [+p[0], +p[1]]);
  const clampY = (y, lo, hi) => (lo != null && y < lo ? lo : hi != null && y > hi ? hi : y);
  // opts: number clampMin (data-space) OR { minY, maxY } (SVG/Canvas bounds)
  function normBounds(opts) {
    if (typeof opts === 'number' && Number.isFinite(opts)) return { minY: opts, maxY: null };
    if (opts && typeof opts === 'object') return { minY: Number.isFinite(opts.minY) ? opts.minY : null, maxY: Number.isFinite(opts.maxY) ? opts.maxY : null };
    return { minY: null, maxY: null };
  }
  function monotonePath(rawPts, opts) {
    const pts = cleanPts(rawPts);
    const n = pts.length;
    if (!n) return '';
    const { minY, maxY } = normBounds(opts);
    const cy = v => clampY(v, minY, maxY);
    const f = v => Number.isFinite(v) ? v.toFixed(1) : '0.0';
    if (n === 1) return `M${f(pts[0][0])} ${f(cy(pts[0][1]))}h0`;
    if (n === 2) return `M${f(pts[0][0])} ${f(cy(pts[0][1]))}L${f(pts[1][0])} ${f(cy(pts[1][1]))}`;
    const m = tangents(pts);
    let d = `M${f(pts[0][0])} ${f(cy(pts[0][1]))}`;
    for (let i = 0; i < n - 1; i++) {
      const p0 = pts[i], p1 = pts[i + 1], dx = (p1[0] - p0[0]) / 3;
      const c1x = p0[0] + dx, c1y = cy(p0[1] + m[i] * dx);
      const c2x = p1[0] - dx, c2y = cy(p1[1] - m[i + 1] * dx);
      d += `C${f(c1x)} ${f(c1y)},${f(c2x)} ${f(c2y)},${f(p1[0])} ${f(cy(p1[1]))}`;
    }
    return d;
  }
  function areaPath(rawPts, baseY, opts) {
    const pts = cleanPts(rawPts);
    if (pts.length < 2) return '';
    const line = monotonePath(pts, opts);
    const by = Number.isFinite(+baseY) ? (+baseY).toFixed(1) : '0.0';
    return `${line}L${pts[pts.length - 1][0].toFixed(1)} ${by}L${pts[0][0].toFixed(1)} ${by}Z`;
  }
  function canvasMonotone(ctx, rawPts, opts) {
    const pts = cleanPts(rawPts);
    if (!ctx || !pts.length) return false;
    const { minY, maxY } = normBounds(opts);
    const cy = v => clampY(v, minY, maxY);
    if (pts.length === 1) { ctx.moveTo(pts[0][0], cy(pts[0][1])); return true; }
    ctx.moveTo(pts[0][0], cy(pts[0][1]));
    if (pts.length === 2) { ctx.lineTo(pts[1][0], cy(pts[1][1])); return true; }
    const m = tangents(pts);
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i], p1 = pts[i + 1], dx = (p1[0] - p0[0]) / 3;
      ctx.bezierCurveTo(p0[0] + dx, cy(p0[1] + m[i] * dx), p1[0] - dx, cy(p1[1] - m[i + 1] * dx), p1[0], cy(p1[1]));
    }
    return true;
  }
  function pillBar(x, y, w, h, rx = 4) {
    const bw = Math.max(0, +w || 0), bh = Math.max(0, +h || 0);
    if (bw <= 0 || bh <= 0) return '';
    const r = Math.min(Math.max(0, +rx || 0), bw / 2, bh);
    const bx = +x || 0, by = +y || 0, b = by + bh;
    if (r <= 0.2) return `M${bx.toFixed(1)} ${b.toFixed(1)}V${by.toFixed(1)}H${(bx + bw).toFixed(1)}V${b.toFixed(1)}Z`;
    return `M${bx.toFixed(1)} ${b.toFixed(1)}V${(by + r).toFixed(1)}Q${bx.toFixed(1)} ${by.toFixed(1)} ${(bx + r).toFixed(1)} ${by.toFixed(1)}H${(bx + bw - r).toFixed(1)}Q${(bx + bw).toFixed(1)} ${by.toFixed(1)} ${(bx + bw).toFixed(1)} ${(by + r).toFixed(1)}V${b.toFixed(1)}Z`;
  }
  const gradDef = (id, color, topOp = 0.26, botOp = 0) =>
    `<linearGradient id="${esc(id)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" style="stop-color:${color};stop-opacity:${topOp}"/><stop offset="100%" style="stop-color:${color};stop-opacity:${botOp}"/></linearGradient>`;
  const liveDot = (cx, cy, color, r = 3.5) =>
    `<g class="lk-ldot" aria-hidden="true"><circle cx="${(+cx).toFixed(1)}" cy="${(+cy).toFixed(1)}" r="${(r + 3).toFixed(1)}" style="fill:${color}" opacity="0.22"/><circle cx="${(+cx).toFixed(1)}" cy="${(+cy).toFixed(1)}" r="${r}" style="fill:${color};stroke:var(--v2-card,var(--tile,#fff))" stroke-width="1.8"/></g>`;
  const fmtRate = bps => {
    const v = Math.max(0, +bps || 0);
    if (v >= 1e6) { const m = v / 1e6; return (m >= 10 || Math.abs(m - Math.round(m)) < 0.05 ? Math.round(m) : +m.toFixed(1)) + ' Mbps'; }
    if (v >= 1e3) { const k = v / 1e3; return Math.round(k) + ' Kbps'; }
    return Math.round(v) + ' bps';
  };
  // Clean human-friendly upper Y-axis bound (e.g. 5.93 Mbps -> 6 Mbps, 1.42 Mbps -> 2 Mbps)
  function niceMax(rawBps, minFloor = 1000) {
    const v = Math.max(minFloor, +rawBps || 0);
    const unit = v >= 1e6 ? 1e6 : v >= 1e3 ? 1e3 : 1;
    const x = v / unit;
    const p = 10 ** Math.floor(Math.log10(Math.max(1e-6, x)));
    const steps = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
    const pick = steps.find(s => s * p >= x * 0.999) || 10;
    return pick * p * unit;
  }
  // Bounds-clamped tooltip positioner (pure math so it's unit-testable)
  function clampTipPos(x, y, tipW, tipH, boxW, boxH, pad = 6) {
    const left = Math.max(pad, Math.min(Math.max(pad, boxW - tipW - pad), x + 12 + tipW > boxW - pad ? x - tipW - 12 : x + 12));
    const top = Math.max(pad, Math.min(Math.max(pad, boxH - tipH - pad), y - tipH / 2));
    return { left, top };
  }
  function bindHoverTip(wrapEl, opts) {
    if (!wrapEl || !doc) return;
    const o = opts || {};
    const onMove = e => {
      const box = o.selector ? (e.target.closest && e.target.closest(o.selector)) : wrapEl;
      if (!box || !box.dataset || !box.dataset.lkPts) return;
      let pts; try { pts = JSON.parse(box.dataset.lkPts); } catch (_) { return; }
      if (!Array.isArray(pts) || !pts.length) return;
      const r = box.getBoundingClientRect(); if (!r.width || !r.height) return;
      const ev = e.touches && e.touches[0] ? e.touches[0] : e;
      const rx = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
      const idx = pts.length === 1 ? 0 : Math.max(0, Math.min(pts.length - 1, Math.round(rx * (pts.length - 1))));
      const pt = pts[idx];
      let tip = box.querySelector('.lk-chart-tip'), xh = box.querySelector('.lk-chart-xh');
      if (!tip) { tip = doc.createElement('div'); tip.className = 'lk-chart-tip'; box.appendChild(tip); }
      if (!xh) { xh = doc.createElement('div'); xh.className = 'lk-chart-xh'; box.appendChild(xh); }
      const xPct = pts.length === 1 ? 50 : (idx / (pts.length - 1)) * 100;
      xh.style.left = xPct.toFixed(2) + '%'; xh.hidden = false;
      tip.innerHTML = `<div class="lk-ct-hd">${esc(pt.l || '')}</div>` +
        arr(pt.s).map(row => `<div class="lk-ct-rw"><i style="background:${esc(row.c || 'var(--v2-accent)')}"></i><span>${esc(row.n || '')}</span><b>${esc(row.v || '')}</b></div>`).join('');
      tip.hidden = false;
      const pos = clampTipPos(ev.clientX - r.left, ev.clientY - r.top, tip.offsetWidth || 128, tip.offsetHeight || 52, r.width, r.height);
      tip.style.left = pos.left + 'px'; tip.style.top = pos.top + 'px';
    };
    const onLeave = e => {
      const box = o.selector ? (e.target.closest && e.target.closest(o.selector)) : wrapEl;
      const scope = box || wrapEl;
      scope.querySelectorAll('.lk-chart-tip,.lk-chart-xh').forEach(el => { el.hidden = true; });
    };
    if (wrapEl.__lkTipBound) return;
    wrapEl.__lkTipBound = true;
    wrapEl.addEventListener('pointermove', onMove);
    wrapEl.addEventListener('touchmove', onMove, { passive: true });
    wrapEl.addEventListener('pointerleave', onLeave, true);
    wrapEl.addEventListener('pointerout', e => {
      const b = o.selector && e.target.closest && e.target.closest(o.selector);
      if (b && (!e.relatedTarget || !b.contains(e.relatedTarget))) b.querySelectorAll('.lk-chart-tip,.lk-chart-xh').forEach(el => { el.hidden = true; });
    });
  }
  return { monotonePath, areaPath, canvasMonotone, pillBar, gradDef, liveDot, fmtRate, niceMax, clampTipPos, bindHoverTip };
})();

(typeof window !== 'undefined' ? window : globalThis).LK_CHARTS = LK_CHARTS;
(typeof window !== 'undefined' ? window : globalThis).LOOKOUT_KIT = { $, esc, arr, obj, plural, dkey, ago, SI, si, pcols, toast, copyText, downloadCSV, ui, saveUI, setTheme, redact, redaction, charts: LK_CHARTS };
})();
