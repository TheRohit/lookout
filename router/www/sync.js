/* lookout Settings → Cloud sync (plan 17.7). Lists the upload destinations ("sinks"), edits one at a
   time, and shows exactly what it would send: per table, the columns that go and the ones the
   privacy level strikes out, with sample rows from this router, plus a volume estimate per day.
   The router does all the work (api ops sync, sync_test, sync_preview, sync_estimate, sync_apply,
   sync_remove; lib/lookout/sync/admin.lua). Secrets are typed here and sent once; the router never
   sends them back. Levels, in docs/sync.md:
     totals   router figures, network-wide day totals, router events with addresses masked
     devices  + device names, addresses and traffic, device events
     full     + every site each device looked up, flows and server locations */
(() => {
const L = window.LK; if (!L) return;
const $ = id => document.getElementById(id), esc = L.esc;
const I = () => window.LK_INS || {};
const si = (k, px) => I().si ? I().si(k, px) : '';
const arr = a => Array.isArray(a) ? a : [], obj = o => o && typeof o === 'object' && !Array.isArray(o) ? o : {};
const Y = { v: null, at: 0, err: '', sel: null, d: null, tok: '', prev: null, est: null, pk: '', test: null, busy: '', msg: null, made: null, rm: false, consent: false, sig: '' };

const TYPES = [['libsql', 'Database', 'Turso or your own libSQL server (sqld). Same tables as the hosted history Worker.'],
  ['webhook', 'Webhook', 'Signed JSON batches POSTed to any HTTPS address you run.'],
  ['metrics', 'Prometheus', 'Your Prometheus scrapes the router. Totals only.']];
const LEVELS = [['totals', 'Totals only', 'Router load, internet speed and outages, and daily totals for the whole home. No device names, addresses or sites.'],
  ['devices', 'Per device', 'Adds each device\'s name, address and traffic, and device events. No sites.'],
  ['full', 'Per device + sites', 'Adds every site each device looked up, its connections and where servers are.']];
const EVERY = [[300, 'Every 5 min'], [900, 'Every 15 min'], [3600, 'Every hour'], [21600, 'Every 6 hours']];
const TNAME = { router: 'Router', events: 'Events', days: 'Daily totals', devices: 'Devices', traffic: 'Traffic per device', dns: 'Sites looked up', flows: 'Connections' };
const ago = t => { const s = Math.max(0, Date.now() / 1000 - t); return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`; };
const host = u => { try { return new URL(u.replace(/^libsql:/, 'https:')).host; } catch (e) { return u || ''; } };
const mbd = x => x == null ? '' : x < 0.1 ? '< 0.1 MB a day' : x < 10 ? `≈ ${x.toFixed(1)} MB a day` : `≈ ${Math.round(x)} MB a day`;
const sinks = () => arr(obj(Y.v).sinks);
const cur = () => sinks().find(s => s.id === Y.sel) || null;
const errTxt = e => e.message === 'Failed to fetch' ? 'the router is not answering' : e.message === 'op' ? 'this router\'s lookout is too old for this page' : e.message;

/* ---------- data ---------- */
async function load() {
  if (Y.busy === 'load') return; Y.busy = 'load';
  try { Y.v = await L.api('sync'); Y.err = ''; }
  catch (e) { if (e.message !== 'key') Y.err = errTxt(e); }
  Y.busy = ''; Y.at = Date.now();
  if (Y.v && (Y.sel == null || (Y.sel !== '' && !cur()))) pick(sinks().length ? sinks()[0].id : '');
  paint(true);
}
function pick(id) {
  Y.sel = id; Y.tok = ''; Y.test = null; Y.msg = null; Y.made = null; Y.rm = false; Y.consent = false;
  const s = cur();
  Y.d = s ? { id: s.id, type: s.type, url: s.url || '', level: s.level || 'totals', interval: s.interval || 3600, header: '', enabled: s.enabled !== false }
    : { id: '', type: 'libsql', url: '', level: 'totals', interval: 3600, header: '', enabled: true };
  more();
}
// preview and estimate follow the draft's type and level
let mt = 0;
function more() {
  const k = Y.d.type + '|' + Y.d.level + '|' + Y.d.id; if (k === Y.pk) return; Y.pk = k;
  clearTimeout(mt); mt = setTimeout(async () => {
    const sink = { id: Y.d.id || undefined, type: Y.d.type, level: Y.d.level };
    try { const [p, e] = await Promise.all([L.api('sync_preview', { sink }), L.api('sync_estimate', { sink })]); if (Y.pk === k) { Y.prev = p; Y.est = e; } }
    catch (e) { if (e.message !== 'key') { Y.prev = { error: errTxt(e) }; Y.est = null; } }
    paint(true);
  }, 120);
}
const draft = () => { const d = Object.assign({}, Y.d); if (!d.header) delete d.header; if (d.type === 'metrics') { delete d.url; d.level = 'totals'; } return d; };
async function test() {
  Y.busy = 'test'; Y.test = null; paint(true);
  try { Y.test = await L.api('sync_test', { sink: draft(), token: Y.tok || undefined }); }
  catch (e) { if (e.message !== 'key') Y.test = { ok: false, detail: errTxt(e) }; }
  Y.busy = ''; paint(true);
}
async function save() {
  const d = draft();
  if (!/^[A-Za-z0-9_]{1,24}$/.test(d.id || '')) { Y.msg = ['bad', 'Give it a short name: letters, digits and _ only.']; return paint(true); }
  Y.busy = 'save'; Y.msg = null; paint(true);
  try {
    const r = await L.api('sync_apply', { sink: d, token: Y.tok || undefined, consents: Y.consent ? ['sync_migrate'] : [] });
    if (r.need_consent) { Y.consent = 'ask'; Y.msg = ['slow', r.detail]; }
    else { Y.msg = ['ok', r.token ? 'Saved. Copy the token now: it is shown only once.' : 'Saved. The collector picks it up within a minute.']; Y.made = r.token || null; Y.tok = ''; Y.consent = false;
      L.toast(`Saved ${d.id}`); Y.sel = d.id; Y.v = null; await load(); Y.msg = Y.msg || null; }
  } catch (e) { if (e.message !== 'key') Y.msg = ['bad', errTxt(e)]; }
  Y.busy = ''; paint(true);
}
async function remove() {
  if (!Y.rm) { Y.rm = true; return paint(true); }
  Y.busy = 'rm';
  try { await L.api('sync_remove', { id: Y.sel, forget_queue: true }); L.toast(`Removed ${Y.sel}`); Y.sel = null; Y.v = null; await load(); }
  catch (e) { if (e.message !== 'key') L.toast(`Couldn't remove it: ${errTxt(e)}`, 'bad'); }
  Y.busy = ''; paint(true);
}

/* ---------- page ---------- */
function status(s) {
  const st = obj(s.status);
  if (s.type === 'metrics') return s.enabled ? ['ok', 'Ready to be scraped'] : ['off', 'Off'];
  if (!s.enabled) return ['off', 'Off'];
  if (st.err && st.fails) return ['drop', `Failing, retry ${st.next_retry ? 'in ' + Math.max(1, Math.round((st.next_retry - Date.now() / 1000) / 60)) + ' min' : 'soon'}`];
  if (st.held) return ['slow', 'Waiting: the destination is slow'];
  if (st.last_ok) return ['ok', `Sent ${ago(st.last_ok)}`];
  return ['ok', 'On, nothing sent yet'];
}
function listCard() {
  const S = sinks(), V = obj(Y.v);
  const rows = S.map(s => { const [k, t] = status(s), st = obj(s.status), q = (st.queued_rows || 0);
    return `<button class="sk${s.id === Y.sel ? ' on' : ''}" data-sk="${esc(s.id)}" aria-pressed="${s.id === Y.sel}">
      <span class="sq">${typeIcon(s.type)}</span>
      <span class="sn"><b>${esc(s.id)}</b><small>${esc(TYPES.find(x => x[0] === s.type)?.[1] || s.type)}${s.url ? ` · ${esc(host(s.url))}` : ''}</small></span>
      <span class="ss">${si(k, 12)}<span>${esc(t)}</span>${q ? `<small>${q.toLocaleString()} rows waiting${st.dropped ? `, ${st.dropped.toLocaleString()} dropped` : ''}</small>` : ''}</span>
      <span class="lv lv-${esc(s.level)}">${esc(obj(V.levels)[s.level] || s.level)}</span></button>`; }).join('');
  const hs = V.history_source, src = S.find(s => s.type === 'libsql' && s.enabled);
  const hist = hs === 'off' ? 'Off' : hs === 'worker' ? 'Through the Cloudflare Worker only' : src ? `Read back through the router from ${esc(src.id)}` : 'Needs a database destination';
  return `<div class="card2 a-list">
    <div class="th"><h2>Destinations</h2><span class="note" tabindex="0" data-tip="Each destination gets its own copy of the queue, its own schedule and its own privacy level. Nothing leaves the router until you add one.">${S.length ? `${S.filter(s => s.enabled).length} on` : 'none yet'}</span></div>
    ${S.length ? `<div class="sks">${rows}</div>` : `<div class="nod"><span class="sub">Nothing leaves this router. Add a destination to keep history beyond 35 days or feed your own tools.</span></div>`}
    <button class="chip add${Y.sel === '' ? ' on' : ''}" data-sk="">+ Add destination</button>
    <div class="kv end">
      <div><span class="k" tabindex="0" data-tip="Insights and the map can show up to a year when older days come back from a database destination.">Older days</span><span class="v"><span>${hist}</span></span></div>
      <div><span class="k">Queue in memory</span><span class="v"><span>${V.queue_mb || 4} MB, oldest dropped first</span></span></div>
      ${moved() ? `<div><span class="k" tabindex="0" data-tip="lookout moved the old turso.env setup here. It keeps sending exactly what it sent before, at the level it had.">Moved from turso.env</span><span class="v"><span>${esc(moved().id)}, unchanged</span></span></div>` : ''}
    </div></div>`;
}
const moved = () => sinks().find(s => s.migrated_from);
function typeIcon(t) {
  const p = t === 'webhook' ? '<path d="M9 7a3 3 0 1 1 3 3l-3 5M15 17h-6a3 3 0 1 1-1.5-2.6M15 17a3 3 0 1 0 2.6-1.5L14 10"/>'
    : t === 'metrics' ? '<path d="M4 19V9M9.3 19V5M14.6 19v-7M20 19V7"/>'
    : '<ellipse cx="12" cy="6" rx="7" ry="2.6"/><path d="M5 6v12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6M5 12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6"/>';
  return `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" style="fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round">${p}</svg>`;
}
function editCard() {
  const d = Y.d, s = cur(), isNew = !s, V = obj(Y.v), pd = !!V.per_device_domains, keepFull = s && s.level === 'full';
  const E = obj(obj(Y.est).levels), met = d.type === 'metrics';
  const tok = met ? '' : `<label class="fl"><span>${d.type === 'webhook' ? 'Shared secret' : 'Token'}</span>
      <input class="xin" id="yTok" type="password" autocomplete="off" spellcheck="false" value="${esc(Y.tok)}" placeholder="${s && s.has_token ? 'Saved. Type a new one to replace it' : d.type === 'webhook' ? 'Used to sign every batch (HMAC-SHA256)' : 'Database auth token'}"></label>`;
  const lv = LEVELS.map(([k, t, x]) => { const off = met && k !== 'totals' || k === 'full' && !pd && !keepFull, on = (met ? 'totals' : d.level) === k;
    return `<label class="lvl${on ? ' on' : ''}${off ? ' off' : ''}"><input type="radio" name="yLv" value="${k}"${on ? ' checked' : ''}${off ? ' disabled' : ''}>
      <span class="lt"><b>${t}</b>${E[k] && !met ? `<span class="mb">${mbd(E[k].mb_day)}</span>` : ''}</span><small>${esc(x)}${k === 'full' && !pd && !keepFull ? ' Turn on per-device site lists in Settings first.' : ''}</small></label>`; }).join('');
  const T = Y.test, M = Y.msg;
  return `<div class="card2 a-edit">
    <div class="th"><h2>${isNew ? 'New destination' : esc(d.id)}</h2>${!isNew ? `<div class="r"><label class="sw"><input type="checkbox" id="yOn" role="switch" aria-label="Send to ${esc(d.id)}"${d.enabled ? ' checked' : ''}><i aria-hidden="true"></i></label></div>` : ''}</div>
    ${isNew ? `<div class="seg2 ytype" role="group" aria-label="Kind of destination">${TYPES.map(([k, t]) => `<button data-ty="${k}" aria-pressed="${d.type === k}">${t}</button>`).join('')}</div>` : ''}
    <p class="sub">${esc(TYPES.find(x => x[0] === d.type)?.[2] || '')}</p>
    ${s && obj(s.status).err && obj(s.status).fails ? (st => `<div class="inset xr" role="status">${si('drop', 16)}<div><b>Uploads are failing: ${esc(String(st.err).trim().split(' ').slice(1).join(' ') || 'no answer')}</b><small class="q">${st.fails} ${st.fails === 1 ? 'try' : 'tries'} so far${st.last_ok ? `, last success ${ago(st.last_ok)}` : ''}. lookout retries on its own, waiting longer each time (up to an hour), and keeps up to ${obj(Y.v).queue_mb || 4} MB of rows meanwhile.</small></div></div>`)(obj(s.status)) : ''}
    <div class="fls">
      ${isNew ? `<label class="fl"><span>Name</span><input class="xin" id="yId" maxlength="24" autocomplete="off" spellcheck="false" value="${esc(d.id)}" placeholder="${d.type === 'webhook' ? 'home_hook' : d.type === 'metrics' ? 'prometheus' : 'turso'}"></label>` : ''}
      ${met ? '' : `<label class="fl"><span>Address</span><input class="xin" id="yUrl" type="url" inputmode="url" autocomplete="off" spellcheck="false" value="${esc(d.url)}" placeholder="${d.type === 'webhook' ? 'https://example.com/lookout' : 'libsql://db-name.turso.io'}"></label>`}
      ${tok}
      ${d.type === 'webhook' ? `<label class="fl"><span>Extra header <i>optional</i></span><input class="xin" id="yHdr" autocomplete="off" spellcheck="false" value="${esc(d.header)}" placeholder="${s && s.header_name ? esc(s.header_name) + ': (saved)' : 'Authorization: Bearer …'}"></label>` : ''}
      ${met ? '' : `<label class="fl"><span>Send</span><select class="xin" id="yEv">${EVERY.map(([v, t]) => `<option value="${v}"${+d.interval === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`}
    </div>
    <fieldset class="lvls"><legend>What leaves the router${Y.est ? `<span class="note">${Y.est.basis === 'measured' ? `measured over ${Y.est.hours} h` : 'estimated from the device count'}</span>` : ''}</legend>${lv}</fieldset>
    ${T ? `<div class="inset xr" role="status">${si(T.ok ? 'ok' : 'drop', 16)}<div><b>${T.ok ? 'Connected' : 'Didn\'t connect'}</b><small class="q">${esc(T.detail || '')}${T.layout ? ` Tables: ${esc(T.layout === 'none' ? 'none yet, created on save' : T.layout === 'old' ? 'old layout, upgraded on save' : 'ready')}.` : ''}</small>${T.scrape ? `<pre class="code">${esc(T.scrape)}</pre>` : ''}</div></div>` : ''}
    ${Y.made ? `<div class="inset xr" role="status">${si('ok', 16)}<div><b>Metrics token</b><small class="q">Prometheus sends it as a bearer token. It is shown only this once.</small><pre class="code">${esc(Y.made)}</pre></div></div>` : ''}
    ${M ? `<p class="${M[0] === 'bad' ? 'red2' : 'note'}" role="alert">${esc(M[1])}</p>` : ''}
    ${Y.consent === 'ask' ? `<label class="cns"><input type="checkbox" id="yCns"> I exported the database. Upgrade its tables.</label>` : ''}
    <div class="acts end">
      <button class="btn2" id="ySave"${Y.busy ? ' disabled' : ''}>${Y.busy === 'save' ? 'Saving…' : isNew ? 'Add' : 'Save'}</button>
      <button class="btn2 ghost" id="yTest"${Y.busy ? ' disabled' : ''}>${Y.busy === 'test' ? 'Testing…' : met ? 'Show scrape config' : 'Test connection'}</button>
      ${!isNew ? `<button class="btn2 ghost dng" id="yRm"${Y.busy ? ' disabled' : ''}>${Y.rm ? `Remove ${esc(d.id)} and its queue` : 'Remove'}</button>` : ''}
    </div></div>`;
}
function previewCard() {
  const P = Y.prev, met = Y.d && Y.d.type === 'metrics';
  if (met) return `<div class="card2 a-prev"><div class="th"><h2>What Prometheus can read</h2></div>
    <p class="sub">Router CPU, memory and load, connections, internet up/down and speed, latency, number of devices online by link, Wi-Fi radio channel, power and stations, lookout's own memory and disk use, and each destination's queue. No series carries a device name, address, network name or site.</p></div>`;
  if (!P) return `<div class="card2 a-prev"><div class="th"><h2>Exactly what will be sent</h2></div><div class="wait"><span class="sub">Loading…</span></div></div>`;
  if (P.error) return `<div class="card2 a-prev"><div class="th"><h2>Exactly what will be sent</h2></div><p class="red2">${esc(P.error)}</p></div>`;
  const T = obj(P.tables), order = arr(P.order).filter(t => T[t]);
  const sent = order.filter(t => obj(T[t]).note !== 'not sent at this level'), gone = order.filter(t => !sent.includes(t));
  const tbl = t => { const x = obj(T[t]), cols = arr(x.cols), rm = new Set(arr(x.removed_cols)), rows = arr(x.rows).slice(0, 3);
    return `<details class="ptb"${t === sent[0] ? ' open' : ''}><summary><b>${esc(TNAME[t] || t)}</b><span class="note">${esc(x.note || `${cols.filter(c => !rm.has(c)).length} columns`)}</span></summary>
      <div class="cols">${cols.map(c => rm.has(c) ? `<s data-tip="Not sent at this level">${esc(c)}</s>` : `<code>${esc(c)}</code>`).join('')}</div>
      ${rows.length ? `<div class="tw"><table><thead><tr>${cols.map(c => `<th${rm.has(c) ? ' class="x"' : ''}>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${arr(r).map((v, i) => `<td${rm.has(cols[i]) ? ' class="x"' : ''}>${esc(String(v).length > 60 ? String(v).slice(0, 57) + '…' : v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
        : `<small class="note">${P.collector ? 'No rows of this kind in the last minute.' : 'Sample rows appear once the collector has run for a minute.'}</small>`}</details>`; };
  return `<div class="card2 a-prev">
    <div class="th"><h2>Exactly what will be sent</h2><span class="note" tabindex="0" data-tip="Real rows from this router, filtered for the level you picked. Struck-out columns and tables never leave the router.">sample from this router</span></div>
    <div class="pts">${sent.map(tbl).join('')}</div>
    ${gone.length ? `<div class="gone"><span class="note">Never sent at this level:</span>${gone.map(t => `<s>${esc(TNAME[t] || t)}</s>`).join('')}</div>` : ''}
    ${P.body_sample ? `<details class="ptb raw"><summary><b>${Y.d.type === 'webhook' ? 'Request body' : 'SQL batch'}</b><span class="note">as sent, shortened</span></summary><pre class="code">${esc(P.body_sample)}</pre></details>` : ''}
  </div>`;
}
function paint(force) {
  const body = $('syncBody'); if (!body || !$('v-sync').classList.contains('on')) return;
  if (!Y.v) { body.innerHTML = Y.err ? `<div class="wait"><div class="xbig">Cloud sync didn't load</div><div class="sub">${esc(Y.err)}</div></div>` : `<div class="wait"><div class="sub">Loading…</div></div>`; return; }
  const sig = JSON.stringify([Y.at, Y.sel, Y.d, Y.prev && Y.pk, Y.est && Y.pk, Y.test, Y.busy, Y.msg, Y.made, Y.rm, Y.consent]);
  if (!force && sig === Y.sig) return; Y.sig = sig;
  const ae = document.activeElement, fid = ae && ae.id && body.contains(ae) ? ae.id : null, sel = fid && ae.selectionStart;
  body.innerHTML = listCard() + editCard() + previewCard();
  if (fid && $(fid)) { $(fid).focus({ preventScroll: true }); try { if (sel != null) $(fid).setSelectionRange(sel, sel); } catch (e) {} }
}

document.addEventListener('click', e => {
  const t = e.target; if (!t.closest || !t.closest('#v-sync')) return;
  const k = t.closest('[data-sk]'); if (k) { pick(k.dataset.sk); return paint(true); }
  const ty = t.closest('[data-ty]'); if (ty) { Y.d.type = ty.dataset.ty; if (Y.d.type === 'metrics') Y.d.level = 'totals'; Y.test = null; more(); return paint(true); }
  if (t.closest('#yTest')) return test();
  if (t.closest('#ySave')) return save();
  if (t.closest('#yRm')) return remove();
});
document.addEventListener('input', e => {
  const t = e.target; if (!t.closest || !t.closest('#v-sync')) return;
  if (t.id === 'yTok') Y.tok = t.value;
  if (t.id === 'yUrl') Y.d.url = t.value.trim();
  if (t.id === 'yId') { Y.d.id = t.value.trim(); }
  if (t.id === 'yHdr') Y.d.header = t.value;
});
document.addEventListener('change', e => {
  const t = e.target; if (!t.closest || !t.closest('#v-sync')) return;
  if (t.name === 'yLv') { Y.d.level = t.value; more(); paint(true); }
  if (t.id === 'yEv') Y.d.interval = +t.value;
  if (t.id === 'yOn') Y.d.enabled = t.checked;
  if (t.id === 'yCns') Y.consent = t.checked ? true : 'ask';
});
const draw = () => { if (!Y.v || Date.now() - Y.at > 15000) load(); paint(false); };
window.LK_SYNC = { draw, load };
})();
