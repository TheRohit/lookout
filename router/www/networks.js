/* Wi-Fi networks on this box. The same name can belong to several interfaces or access
   points, so only an exact local interface match can put a device under a network. */
(() => {
const { $, esc, plural, arr } = window.LOOKOUT_KIT;
const { call } = window.LOOKOUT_CALL;
const L = window.LK;
let active = false, data, busy = false, next = 0, pending = 0, last = '', retry;
const visible = () => !document.hidden && $('v-networks').classList.contains('on') && $('keybox').hidden;
let trial, deadline, tick, editing, saving = false, revision = 0, message = '', recoverUntil = 0;
const errors = {
  storage: 'The router could not save Wi-Fi settings. Check available storage.',
  busy: 'Another change is underway. Try again shortly.',
  unsupported: 'This router cannot make that change.',
  stale: 'The network changed. Check its settings and try again.',
  invalid_ssid: 'Use 1–32 bytes with no control characters or spaces at either end.',
  invalid_password: 'Use 8–63 printable ASCII characters.',
  last_network: 'Leave at least one Wi-Fi network enabled.',
  connected: 'Connect to the router by cable, then try again.',
  duplicate: 'That name is already in use on this radio.',
  pending_uci: 'Save or discard pending router settings first.',
  apply_failed: 'The router could not apply the change.',
  not_ready: 'Wait for Wi-Fi to restart before keeping this change.',
  expired: 'Time ran out. Check the current settings.',
  rollback_failed: 'Could not undo the change. Check Wi-Fi settings on the router.',
  conflict: 'Settings changed elsewhere. Check Wi-Fi settings on the router.'
};
const titles = { add: 'Add network', rename: 'Rename', password: 'Change password',
  options: 'Advanced settings', enable: 'Enable', disable: 'Disable', remove: 'Remove' };
let expanded;
const manageable = () => data?.can_manage === true && !trial && !saving && !recoverUntil;
function actions(n) {
  if (n.editable !== true) return [];
  const items = n.enabled === false ? (n.can_enable === false ? [] : ['enable'])
    : ['rename', ...(n.can_password === true ? ['password'] : []), ...(n.can_options === false ? [] : ['options']), 'disable'];
  if (n.removable === true) items.push('remove');
  return items;
}
function controls(n, i) {
  if (!manageable() || !actions(n).length) return '';
  return `<button class="btn" data-net="edit" data-id="${esc(n.id)}" aria-describedby="netname${i} netmeta${i}">Edit</button>`;
}
const addRadios = () => arr(data.radios).filter(r => r.can_add !== false);
const canAdd = () => addRadios().length && (data.lan === true || data.guest === true);
const security = { WPA2: 'psk2', 'WPA2/WPA3': 'sae-mixed', WPA3: 'sae' };
function options(n) {
  const guest = n ? n.network === 'guest' : !data.lan;
  const current = n ? security[n.security] : 'psk2';
  const modes = data.sae && (!n || n.can_password && n.can_security !== false && Object.hasOwn(security, n.security))
    ? Object.entries(security).map(([label, value]) =>
      `<option value="${value}"${value === current ? ' selected' : ''}>${label}</option>`).join('') : '';
  return `${modes ? `<label>Security<select id="netSecurity">${modes}</select></label>` : ''}
    <label class="netcheck"><input type="checkbox" id="netHidden"${n?.hidden ? ' checked' : ''}>Hide network name</label>
    <label class="netcheck"><input type="checkbox" id="netIsolate"${guest || n?.isolate ? ' checked' : ''}${guest ? ' disabled' : ''}>Keep devices separate</label>`;
}
function editor(action, n) {
  const add = action === 'add';
  const duplicate = n && data.networks.some(x => x !== n && x.band === n.band && x.ssid === n.ssid);
  const target = add ? '' : `<bdi class="sen">${esc(n.ssid)}</bdi> · ${esc(n.band || '?')} GHz${duplicate ? ` · <bdi class="sen">${esc(n.ifname || n.id)}</bdi>` : ''}`;
  if (action === 'edit') return `<div id="netForm"><b>${target}</b>
    <div class="netbuttons">${actions(n).map(a => `<button class="btn${a === 'remove' ? ' dng' : ''}" data-net="${a}">${titles[a]}</button>`).join('')}</div>
    <button class="btn" data-net="cancel">Cancel</button></div>`;
  return `<form id="netForm" autocomplete="off">
    <b>${titles[action]}${add ? '' : ' · ' + target}</b>
    ${add ? `<label>Band<select id="netRadio">${addRadios().map(r =>
      `<option value="${esc(r.id)}">${esc(r.band)} GHz${data.radios.filter(x => x.band === r.band).length > 1 ? ' · ' + esc(r.id) : ''}</option>`).join('')}</select></label>
      ${data.guest && data.lan ? '<label>Network<select id="netSegment"><option value="lan">Home</option><option value="guest">Guest</option></select></label>' :
        data.guest ? '<span>Guest network</span>' : ''}` : ''}
    ${add && data.guest ? `<span class="note" id="netGuest"${data.lan ? ' hidden' : ''}>Uses your existing guest network and its access rules.</span>` : ''}
    ${add || action === 'rename' ? '<label>Wi-Fi name<input class="sen" id="netSSID" autocomplete="off" required spellcheck="false" autocapitalize="off"></label>' : ''}
    ${add || action === 'password' ? '<label>New password<input type="password" id="netPass" autocomplete="new-password" required><span class="note">8–63 printable ASCII characters</span></label>' : ''}
    ${add ? `<details><summary>Advanced settings</summary>${options()}</details>` : action === 'options' ? options(n) : ''}
    <p class="note">Wi-Fi may disconnect. Reconnect and choose Keep within 90 seconds to prevent automatic undo.</p>
    <div role="alert" id="netError"></div>
    <div class="netbuttons"><button type="submit" class="btn ${['remove','disable'].includes(action) ? 'dngf' : 'pri'}">${action === 'options' ? 'Apply' : titles[action]}</button>
    <button type="button" class="btn" data-net="cancel">Cancel</button></div></form>`;
}
function submit(e) {
  e.preventDefault();
  if (!editing || saving) return;
  const { action, n } = editing;
  const args = action === 'add' ? { action, radio: $('netRadio').value, network: $('netSegment')?.value || (data.lan ? 'lan' : 'guest') }
    : { action, id: n.id, radio: n.radio, expected_ssid: n.ssid };
  if ($('netSSID')) {
    const s = args.ssid = $('netSSID').value;
    if (!s || s !== s.trim() || /[\x00-\x1f\x7f-\x9f]/.test(s) || new TextEncoder().encode(s).length > 32)
      return $('netError').textContent = errors.invalid_ssid;
  }
  if ($('netPass')) {
    args.password = $('netPass').value;
    if (!/^[ -~]{8,63}$/.test(args.password)) return $('netError').textContent = errors.invalid_password;
    $('netPass').value = '';
  }
  if (action === 'add' || action === 'options') {
    args.hidden = $('netHidden').checked;
    args.isolate = (args.network || n?.network) === 'guest' || $('netIsolate').checked;
    const mode = $('netSecurity')?.value;
    if (mode && (!n || mode !== security[n.security])) args.security = mode;
    if (n && !args.security && args.hidden === n.hidden && args.isolate === n.isolate)
      return $('netError').textContent = 'No settings changed.';
  }
  return change(args);
}
let localTrial;
function trialSummary() {
  const { action, ssid, band, radio, target } = trial;
  const name = value => value && `<bdi class="sen">${esc(value)}</bdi>`;
  return [Object.hasOwn(titles, action) ? titles[action] : 'Wi-Fi change', name(ssid),
    band && esc(band) + ' GHz',
    arr(data?.networks).some(n => n.id !== target && n.band === band && n.ssid === ssid) && name(radio)
  ].filter(Boolean).join(' · ');
}
function setTrial(t) {
  const end = Date.now() + Math.max(0, Number(t?.remaining_s) || 0) * 1000;
  deadline = t && t.id === trial?.id ? Math.min(deadline, end) : end;
  trial = t && { ...t };
}
function countdown() {
  clearTimeout(tick);
  if (!visible() || saving || !trial || !$('netTime') || !$('netKeep')) return;
  const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  $('netTime').textContent = left ? left + 's until automatic undo' : 'Checking settings…';
  $('netKeep').disabled = !left || trial.ready !== true;
  const undo = $('netUndo');
  if (undo) undo.disabled = !left;
  if (left) tick = setTimeout(countdown, Math.min(1000, deadline - Date.now()));
}
function banner() {
  if (saving) return '<p class="netnotice" role="status">Waiting for the router…</p>';
  let html = message ? `<p class="netnotice" tabindex="-1" role="status">${esc(message)}</p>` : '';
  if (trial) html += `<div class="netnotice" tabindex="-1"><b>${trialSummary()}</b>
    ${trial.id !== localTrial ? '<span>Found a pending change. Only keep it if you recognize it.</span>' : ''}
    <span id="netTime" role="timer"></span>
    <span class="note">${trial.ready ? 'Connected as expected?' : data?.unavailable ? 'Reconnect to check the change.' : 'Checking Wi-Fi…'}</span>
    <div class="netbuttons"><button id="netKeep" class="btn pri" data-net="confirm" disabled>Keep</button>
    <button id="netUndo" class="btn" data-net="rollback">Undo</button></div></div>`;
  else if (manageable() && canAdd())
    html += '<div class="netnotice"><button class="btn pri" data-net="add">Add network</button></div>';
  return html;
}
// Never replay a write after losing contact. Ask the router whether a trial started.
async function request(args) {
  let timer;
  try {
    return await Promise.race([call('x', args ? 'network_change' : 'networks', args),
      new Promise((_, reject) => { timer = setTimeout(() => reject({ kind: 'timeout' }), args ? 12000 : 5000); })]);
  } finally { clearTimeout(timer); }
}
async function change(args) {
  if (trial) trial.ready = false;
  saving = true; editing = null; revision++; message = '';
  paint();
  try {
    const result = await request(args);
    if (!result?.ok) throw { code: result?.error };
    if (result.pending_change?.id) {
      localTrial = result.pending_change.id;
      setTrial({ ...result.pending_change, ready: false });
    } else if (args.action === 'confirm' || args.action === 'rollback') {
      setTrial(null);
      message = args.action === 'confirm' ? 'Change kept.' : 'Change undone.';
    } else throw { kind: 'unknown' };
  } catch (f) {
    if (!f?.code || ['timeout','network','auth'].includes(f.kind) || (f.status >= 500 && !Object.hasOwn(errors, f.code))) {
      message = 'Change not confirmed. Reconnect and check the current settings.';
      recoverUntil = Date.now() + 30000;
    } else message = Object.hasOwn(errors, f.code) ? errors[f.code] : 'Could not change Wi-Fi settings.';
  } finally {
    saving = false; data = null; next = 0;
    if (visible()) {
      paint();
      list.querySelector('.netnotice')?.focus();
      draw();
    }
  }
}
const list = $('netList');
const editButton = id => [...list.querySelectorAll('[data-net="edit"]')].find(b => b.dataset.id === id);
list.onclick = e => {
  const button = e.target.closest('[data-net]');
  if (!button || saving) return;
  const action = button.dataset.net;
  if (action === 'clients') {
    expanded = expanded === button.dataset.id ? null : button.dataset.id;
    paint(); return;
  }
  if (action === 'cancel') {
    const id = editing?.n?.id;
    if ($('netPass')) $('netPass').value = '';
    editing = null; next = 0; paint();
    (id == null ? list.querySelector('[data-net="add"]') : editButton(id))?.focus();
    draw(); return;
  }
  if (trial) {
    if (deadline > Date.now() && (action === 'rollback' || (action === 'confirm' && trial.ready === true)))
      return change({ action, id: trial.id });
    return;
  }
  if (!manageable()) return;
  const n = action === 'add' ? null : editing?.n || arr(data.networks).find(x => x.id === button.dataset.id);
  if (editing ? editing.action !== 'edit' || !actions(n).includes(action)
      : action === 'add' ? !canAdd() : action !== 'edit' || !n || !actions(n).length) return;
  $('netChannels').hidden = true;
  editing = { action, n }; message = ''; last = ''; revision++;
  clearTimeout(retry);
  list.innerHTML = editor(action, n);
  if (action !== 'edit') $('netForm').onsubmit = submit;
  if ($('netSegment')) {
    let homeIsolation = false;
    $('netSegment').onchange = e => {
      const box = $('netIsolate'), guest = e.target.value === 'guest';
      if (guest) homeIsolation = box.checked;
      box.checked = guest || homeIsolation;
      box.disabled = guest;
      $('netGuest').hidden = !guest;
    };
  }
  list.querySelector(action === 'edit' ? 'button' : 'input,select,[data-net="cancel"]').focus();
};
list.onkeydown = e => {
  if (editing && e.key === 'Escape') {
    e.preventDefault();
    list.querySelector('[data-net="cancel"]').click();
  }
};
function row(n, devices, duplicate, i) {
  const clients = n.enabled !== false && n.up !== false && n.ifname ? devices.filter(d =>
    d.link === 'wifi' && !d.node && d.ifname === n.ifname && (!d.ssid || !n.ssid || d.ssid === n.ssid)) : [];
  const segment = n.network === 'lan' ? 'LAN' : n.network === 'guest' ? 'Guest' : n.network;
  const meta = [n.band ? `${esc(n.band)} GHz` : 'Band unknown', n.security && n.security !== 'Unknown' ? esc(n.security) : 'Security unknown',
    n.hidden && 'Hidden', n.isolate && 'Isolated', segment && `<span class="sen">${esc(segment)}</span>`,
    duplicate && `<span class="sen">${esc(n.ifname || n.id)}</span>`].filter(Boolean);
  const state = n.enabled === false ? 'Disabled' : n.up === false ? 'Not active' : clients.length ? plural(clients.length, 'device')
    : n.up == null ? 'Status unknown' : n.ifname ? '0 devices' : 'Active';
  const open = expanded != null && expanded === n.id;
  const count = clients.length ? `<button class="linkbtn" data-net="clients" data-id="${esc(n.id)}" aria-expanded="${open}" aria-controls="netclients${i}" aria-describedby="netname${i} netmeta${i}">${state}</button>` : `<span>${state}</span>`;
  return `<div class="net" role="listitem"><div class="netrow"><div class="netname">
    <b id="netname${i}">${n.ssid ? `<bdi class="sen">${esc(n.ssid)}</bdi>` : 'Name unavailable'}</b>
    <span id="netmeta${i}" class="note">${meta.join(' · ')}</span></div><div class="netstate">${count}${controls(n, i)}</div></div>
    ${clients.length ? `<div class="netclients" id="netclients${i}"${open ? '' : ' hidden'}>${clients.map(d => `<button data-dev="${esc(d.mac)}" class="linkbtn">${L.devIcon(d, 16)}<span class="sen">${esc(d._c.label)}</span></button>`).join('')}</div>` : ''}</div>`;
}
function paint() {
  $('netChannels').hidden = !!(saving || trial || recoverUntil);
  const D = L.D();
  const networks = arr(data?.networks);
  const label = n => JSON.stringify([n.ssid, n.band]);
  const keys = new Set(), duplicates = new Set();
  for (const n of networks) {
    const k = label(n);
    if (keys.has(k)) duplicates.add(k);
    keys.add(k);
  }
  const html = (data?.error === 'rollback_failed' ? `<p role="alert">${errors.rollback_failed}</p>` : '') + banner() + (!data ? '<p class="note" role="status">Reading Wi-Fi networks…</p>'
    : data.unavailable ? '<div class="netempty" role="status"><b>Could not read Wi-Fi networks</b><span class="note">Trying again shortly.</span></div>'
    : !networks.length ? `<div class="netempty"><b>No local Wi-Fi networks reported</b><span class="note">${D.apRadios.length ? 'See Radios for your paired access points.' : 'Check whether Wi-Fi is set up on this ' + L.box() + '.'}</span></div>`
    : `<div role="list">${networks.map((n, i) => row(n, D.devices, duplicates.has(label(n)), i)).join('')}</div>`);
  if (last === html) return countdown();
  last = html;
  const noticeFocused = document.activeElement?.matches?.('#netList .netnotice');
  const focus = list.contains(document.activeElement) && document.activeElement.dataset;
  list.innerHTML = html;
  countdown();
  if (focus?.net === 'edit' || focus?.net === 'add')
    (focus.net === 'edit' ? editButton(focus.id) : list.querySelector('[data-net="add"]'))?.focus({ preventScroll: true });
  if (noticeFocused) list.querySelector('.netnotice[tabindex]')?.focus({ preventScroll: true });
  if (focus?.net === 'clients') [...list.querySelectorAll('[data-net="clients"]')].find(b => b.dataset.id === focus.id)?.focus({ preventScroll: true });
  if (focus?.dev) [...list.querySelectorAll('[data-dev]')].find(b => b.dataset.dev === focus.dev)?.focus({ preventScroll: true });
  if (trial && ['confirm', 'rollback'].includes(focus?.net))
    list.querySelector(`[data-net="${focus.net}"]`)?.focus({ preventScroll: true });
}
async function draw() {
  if (!visible()) return;
  active = true;
  if (busy || editing || saving) return;
  clearTimeout(retry);
  if (Date.now() < next) {
    paint();
    retry = setTimeout(draw, next - Date.now());
    return;
  }
  busy = true;
  const version = revision;
  try {
    const doc = await request();
    if (version !== revision) return;
    const fresh = Array.isArray(doc?.networks) && !doc.pending && !doc.unavailable && !doc.error;
    if (doc?.pending_change?.id) {
      if (recoverUntil) message = '';
      setTrial({ ...doc.pending_change, ready: fresh && doc.pending_change.ready === true });
      recoverUntil = 0;
    } else if (!fresh || (trial && Date.now() < deadline)) {
      // A cached inventory can predate the write. Only a live trial can enable Keep.
      if (trial) trial.ready = false;
    } else {
      if (trial && !message) message = 'The confirmation period ended. Check the current settings.';
      setTrial(null);
      if (Date.now() >= recoverUntil) recoverUntil = 0;
    }
    if (doc?.pending && (trial || ++pending <= 5)) {
      data = null; next = Date.now() + 1500;
    } else {
      pending = 0; next = Date.now() + 10000;
      data = doc?.networks ? doc : { unavailable: true };
    }
  } catch (f) {
    if (version !== revision) return;
    if (trial) trial.ready = false;
    data = { unavailable: true }; next = Date.now() + 10000;
    if (f?.kind === 'auth') { next = 0; countdown(); return; }
  } finally {
    busy = false;
    if (version !== revision && active) draw();
  }
  if (trial || recoverUntil) next = Date.now() + 1500;
  if (!visible()) return;
  paint();
  retry = setTimeout(draw, Math.max(0, next - Date.now()));
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if ($('netPass')) $('netPass').value = '';
    if (trial) trial.ready = false;
    revision++; next = 0;
    clearTimeout(tick); clearTimeout(retry);
    return;
  }
  countdown();
  return draw();
});
function leave() {
  if (!active) return;
  if (trial) trial.ready = false;
  active = false; expanded = null;
  revision++;
  clearTimeout(retry); clearTimeout(tick);
  next = 0;
  last = '';
  if ($('netPass')) $('netPass').value = '';
  editing = null;
  list.innerHTML = '';
}
window.LK_NETWORKS = { draw, leave };
})();
