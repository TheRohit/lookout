/* lookout updates: the header's "Update available", its release notes, Settings › Updates and the
   "lookout was updated" line on the banner. The router checks the download site once a day
   (lib/lookout/update.lua); this page reads api/x?op=update and never asks the internet itself.
   LOOKOUT_MODEL.update() turns the answer and this browser's choices (lookout_ui: updSkip, the
   version skipped in the header; updSeen, the version last seen here) into what is shown.
   Release notes are remote text: every string is escaped; `code` is the only markup kept. */
(() => {
const L = window.LK; if (!L) return;
const { $, esc, ago, toast, copyText, ui, saveUI } = window.LOOKOUT_KIT, { call, say } = window.LOOKOUT_CALL, M = window.LOOKOUT_MODEL;
// state: 'loading' until the first answer, 'ok', or 'fail' (an older router without op=update: no card)
const U = { raw: null, at: 0, busy: null, again: false, checking: false, auto: null, mode: 'new', state: 'loading' };
const vm = () => M.update(U.raw, ui());
const SI = k => window.LOOKOUT_KIT.SI[k];
const inline = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
const X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';

// one request at a time; a forced load while one runs asks again when it ends (the promise settles then)
function load(force) {
  if (U.busy) { if (force) U.again = true; return U.busy; }
  if (!force && Date.now() - U.at < 60000) return Promise.resolve();
  U.busy = (async () => {
    do {
      U.again = false;
      try { U.raw = await call('x', 'update'); U.state = 'ok'; }
      catch (f) { if (U.state === 'loading' && f.kind === 'refused') U.state = 'fail'; }   // (a network error: keep what is shown)
      U.at = Date.now();
    } while (U.again);
    U.busy = null;
    const v = vm(); if (v.seen) saveUI({ updSeen: v.seen });
    paint();
  })();
  return U.busy;
}

/* ---------- the header button: only when a newer version is out and not skipped here ---------- */
function header(v) {
  const b = $('upd'); if (!b) return;
  b.hidden = !v.badge;
  if (v.badge) { b.setAttribute('aria-label', `Update available: lookout ${v.latest}`); b.dataset.tip = `lookout ${v.latest} is available`; }
}

/* ---------- the dialog: what changed (an update that is out, or the one just installed) ---------- */
function notesHtml(list, more, link, missing) {
  if (missing || !list.length) return `<p class="muted">The release notes couldn't be loaded. <a href="${esc(link)}" target="_blank" rel="noopener">Read them online ↗</a></p>`;
  return list.map(r => `<section class="updr"><h3>${esc(r.version)}${r.title ? `<span class="muted"> · ${inline(r.title)}</span>` : ''}</h3>`
    + (r.intro ? `<p>${inline(r.intro)}</p>` : '')
    + r.sections.map(s => (s.h ? `<h4>${inline(s.h)}</h4>` : '') + (s.p ? `<p>${inline(s.p)}</p>` : '') + (s.items.length ? `<ul>${s.items.map(i => `<li>${inline(i)}</li>`).join('')}</ul>` : '')).join('')
    + (r.more ? `<p class="small muted">And ${r.more === 1 ? 'one more change' : r.more + ' more changes'}.</p>` : '') + '</section>').join('')
    + `<p class="small"><a href="${esc(link)}" target="_blank" rel="noopener">${more ? `${more === 1 ? 'One earlier release' : more + ' earlier releases'} in the full release notes ↗` : 'Full release notes ↗'}</a></p>`;
}
function openDlg(mode) {
  const v = vm(), d = $('updDlg'); if (!d) return;
  U.mode = mode;
  if (mode === 'was') {
    const w = v.updated || { from: '', notes: [] };
    $('updT').textContent = `What changed in lookout ${v.current}`;
    $('updSub').textContent = w.from ? `Updated from ${w.from}.` : '';
    $('updNotes').innerHTML = notesHtml(w.notes, 0, `https://github.com/TheRohit/lookout/releases/tag/v${v.current}`, !w.notes.length);
    $('updHow').hidden = $('updSkip').hidden = true;
    seen();
  } else {
    $('updT').textContent = `lookout ${v.latest} is available`;
    $('updSub').textContent = `This ${L.box()} runs ${v.current}.${v.checked ? ` Checked ${ago(v.checked)}.` : ''}`;
    $('updNotes').innerHTML = notesHtml(v.notes, v.more, v.link, v.missing);
    $('updCmd').textContent = v.command;
    $('updHow').hidden = false; $('updSkip').hidden = !v.badge;
  }
  $('updNotes').scrollTop = 0;
  if (!d.open) d.showModal();
}
const seen = () => { const v = vm(); if (v.current !== 'dev') saveUI({ updSeen: v.current }); };

/* ---------- Settings › Updates ---------- */
function settings(v) {
  const c = $('sUpd'), kv = $('sUpdKv'); if (!c || !kv) return;
  c.hidden = U.state === 'fail';
  const box = L.box(), on = U.auto ?? v.auto, retry = on ? ' It tries again in an hour.' : '';
  const st = U.state === 'loading' ? ['', 'Checking…', '']
    : v.status === 'dev' ? ['off', 'A development copy', 'It has no version number to compare.']
    : U.checking ? ['off', 'Checking…', '']
    : v.newer ? ['', `${v.latest} available`, v.checked ? `Checked ${ago(v.checked)}.` : '']
    : v.status === 'error' ? ['slow', "Couldn't check", `The ${box} couldn't reach lookout.rohitm.dev${v.tried ? ` ${ago(v.tried)}` : ''}.${retry}${v.latest ? ` The last check found ${v.latest}.` : ''}`]
    : v.status === 'never' ? ['off', 'Not checked yet', on ? `The ${box} checks once a day.` : 'Automatic checks are off.']
    : ['ok', 'Up to date', v.checked ? `Checked ${ago(v.checked)}.` : ''];
  // aria-disabled, not disabled: a disabled button drops the keyboard focus
  const btn = U.state === 'loading' || v.status === 'dev' ? ''
    : (v.newer ? '<button class="btn2 ghost" data-upd="open">See what changed</button>' : '')
      + `<button class="btn2 ghost" data-upd="check"${U.checking ? ' aria-disabled="true"' : ''}>Check now</button>`;
  const tip = `Once a day the ${box} asks lookout.rohitm.dev for the newest version number. Nothing about your network is sent.`;
  const html = `<div${st[2] ? ` tabindex="0" data-k="updv" data-tip="${esc(st[2])}"` : ''}><span class="k">lookout ${esc(v.current === 'dev' ? '' : v.current)}</span><span class="v">${st[0] ? SI(st[0]) : ''}<span>${esc(st[1])}</span>${btn}</span></div>`
    + (U.state === 'loading' || v.status === 'dev' ? '' : `<div tabindex="0" data-k="updauto" data-tip="${esc(tip)}"><span class="k">Check automatically</span><span class="v"><span class="swst${on ? '' : ' dimv'}">${on ? 'On' : 'Off'}</span><label class="sw"><input type="checkbox" id="updAuto" role="switch" aria-label="Check for updates automatically"${on ? ' checked' : ''}><i aria-hidden="true"></i></label></span></div>`);
  if (kv.__h === html) return;
  // re-rendering replaces the nodes: give the focus back to the same control or row
  const f = document.activeElement, sel = f && kv.contains(f) ? (f.id ? '#' + f.id : f.dataset.upd ? `[data-upd="${f.dataset.upd}"]` : f.dataset.k ? `[data-k="${f.dataset.k}"]` : null) : null;
  kv.innerHTML = kv.__h = html;
  if (sel) { const n = kv.querySelector(sel); if (n) n.focus({ preventScroll: true }); }
}

/* ---------- the banner line after an update (app.js drawBanner asks for it) ---------- */
function banner() {
  const v = vm(); if (!v.updated) return '';
  return `<div class="inset xr act hb lv-info" role="status">${SI('ok')}<div><span class="sr">Note: </span>lookout was updated to ${esc(v.current)}.</div>
    <span class="hbb"><button class="btn2 ghost" data-upd="was">What changed</button><button class="icbtn" data-upd="seen" aria-label="Dismiss">${X}</button></span></div>`;
}

function paint() { const v = vm(); header(v); settings(v); }

async function check() {
  if (U.checking) return;
  U.checking = true; paint();
  try {
    U.raw = await call('x', 'update_check', {}, null, { long: true }); U.at = Date.now(); U.state = 'ok';
    const v = vm();
    if (v.status === 'error') toast(`Couldn't reach lookout.rohitm.dev.${v.auto ? ` The ${L.box()} tries again in an hour.` : ''}`, 'bad');
    else toast(v.newer ? `lookout ${v.latest} is available` : 'lookout is up to date');
  } catch (f) { const t = say(f, { busy: 'A check is already running. Try again in a minute.', update_failed: "Couldn't check for updates." }); if (t) toast(t, 'bad'); }
  U.checking = false; paint();
}
async function setAuto(on) {
  U.auto = on; paint();
  try { await call('x', 'features', { update_check: on }); toast(on ? 'Automatic update checks turned on' : 'Automatic update checks turned off'); }
  catch (f) { U.auto = null; const t = say(f); if (t) toast(`Couldn't change it. ${t}`, 'bad'); }
  await load(true); U.auto = null; paint();
}

document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-upd]'); if (!b) return;
  const a = b.dataset.upd;
  if (a === 'open') openDlg('new');
  else if (a === 'was') openDlg('was');
  else if (a === 'seen') seen();
  else if (a === 'check') check();
});
document.addEventListener('change', e => { if (e.target && e.target.id === 'updAuto') setAuto(e.target.checked); });
$('upd').addEventListener('click', () => openDlg('new'));
$('updX').addEventListener('click', () => $('updDlg').close());
$('updCopy').addEventListener('click', () => copyText($('updCmd').textContent, 'Command copied', $('updCmd')));
$('updSkip').addEventListener('click', () => { const v = vm(); saveUI({ updSkip: v.latest }); header(vm()); $('updDlg').close(); toast(`The header won't show ${v.latest} again. Settings still lists it.`); });
$('updDlg').addEventListener('click', e => { if (e.target === $('updDlg')) $('updDlg').close(); });   // a click on the backdrop
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - U.at > 3600e3) load(true); });
setInterval(() => { if (!document.hidden && Date.now() - U.at > 3600e3) load(true); }, 600e3);   // a page left open learns of a release within the hour after the router does
setTimeout(() => load(true), 1200);   // after the first state document: the dashboard comes first

window.LK_UPD = { banner, settings: () => { load(false); settings(vm()); } };
})();
