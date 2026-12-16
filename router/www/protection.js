/* DNS protection on Settings and device pages. Each visit owns one snapshot.
   A collector refresh may redraw the page, but must never replace a draft. */
(() => {
const { $, esc, toast } = window.LOOKOUT_KIT;
const scope = 'Rules affect all devices using this DNS server.';
const help = s => `<span class="dnsHelp">${s}</span>`;
const button = (action, text, style = '') => `<button type="button" class="dnsBtn ${style}" data-dns="${action}">${text}</button>`;
const choice = (action, text) => button(action, text + '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 5l5 5-5 5"/></svg>', 'dnsChoice');
const row = (title, sub, control, cls = '') => `<div class="dnsRow ${cls}"><div><b>${title}</b>${sub ? help(sub) : ''}</div>${control}</div>`;
const head = (title, sub, control = '') => `<div class="dnsHead"><div><strong>${title}</strong>${help(sub)}</div>${control}</div>`;
const card = s => `<div class="card dnsBox">${s}</div>`;
const select = (key, title, value, choices) => `<select class="dnsBtn" aria-label="${title}" data-dns-field="${key}">${Object.entries(choices).map(([k,t]) =>
  `<option value="${k}"${value === k ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
const errors = {
  adguard_busy: 'Another change is in progress. Try again shortly.',
  adguard_unreachable: 'The DNS server is offline. Check the connection and try again.',
  adguard_unverified: 'Could not verify the change. Reload to see what took effect.',
  adguard_forbidden: 'The server denied this operation. Check its access settings.',
  adguard_tls: 'Could not verify the DNS server certificate.',
  adguard_privacy: 'Check device privacy settings before viewing queries.',
  adguard_auth: 'Reconnect in Blocking to check the sign-in details.',
  adguard_wait: 'Too many sign-in attempts. Wait 15 minutes before reconnecting.',
  adguard_stale: 'Settings changed elsewhere. Reload to review the latest changes.',
  adguard_readonly: 'This connection is read-only. Check access in Blocking.',
  adguard_storage: 'Check available storage on the router.',
  adguard_invalid: 'Check your selection and try again.',
  dns_test: 'The DNS server could not reach this provider.',
  dns_clock: 'Check the router’s date and time.'
};
const message = e => errors[e?.code] || 'Could not confirm the result. Reload to check the current settings.';
async function send(args) {
  const r = await window.LOOKOUT_CALL.call('x', 'adguard_filter', args, undefined, {long:true});
  if (!r?.ok) throw {code:r?.error};
  return r;
}
// Keep edits only in memory. A new connection or sign-out discards them.
// Restored drafts must still match both the verified server key and revision.
const drafts = new Map();
let current, dialog;
function signOut() { reset(); drafts.clear(); }
function closeDialog() {
  if (dialog) dialog.close();
}
function sheet(title, contents, ok, accept) {
  closeDialog();
  const el = dialog = document.createElement('dialog');
  el.className = 'dnsPanel';
  el.setAttribute('aria-label', title);
  el.innerHTML = `<h2>${title}</h2>${contents}<div class="dnsActions"><button class="dnsBtn">Cancel</button><button class="dnsBtn chosen">${ok}</button></div>`;
  document.body.append(el);
  el.onclose = () => { el.remove(); if (dialog === el) dialog = null; };
  el.querySelector('.dnsActions button').onclick = () => el.close();
  el.querySelector('.chosen').onclick = () => { if (accept() !== false) el.close(); };
  el.showModal();
  return el;
}
function reset() {
  if (current?.draft && !current.busy && current.saved !== JSON.stringify(current.draft)) {
    drafts.set(current.mac, current.draft);
  }
  current = null;
  closeDialog();
  $('dnsSettings').hidden = true;
  for (const id of ['dnsSummary','dnsDevices','dnsDevice']) {
    const el = $(id);
    if (el) { el.replaceChildren(); el.hidden = id !== 'dnsSummary'; }
  }
}
function rules(s) {
  const result = new Map();
  for (const line of s.rules) {
    const m = /^(@@)?\|\|([a-z0-9.-]+)\^$/i.exec(line);
    if (m) result.set(m[2].toLowerCase(), m[1] ? 'allow' : 'block');
  }
  return result;
}
function domain(name, mode, existing, apply) {
  const choices = {block:'Block', allow:'Allow'};
  if (existing) choices.clear = 'Clear';
  const label = () => choices[mode] + ' for all devices';
  const el = sheet('Domain rule for all devices',
    `<p>This rule affects <b class="sen">${esc(name)}</b> and its subdomains on every device using this DNS server.</p>
     <div class="dnsPick">${Object.entries(choices).map(([k,v]) => `<button data-mode="${k}" aria-pressed="${mode === k}">${v}</button>`).join('')}</div>`,
    label(), () => { apply({action:'domain', domain:name, mode}); });
  el.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
    mode = b.dataset.mode;
    el.querySelectorAll('[data-mode]').forEach(o => o.setAttribute('aria-pressed', o === b));
    el.querySelector('.chosen').textContent = label();
  });
}
function domains(mac) {
  const v = current;
  if (v?.mac !== mac || v.page !== 'domains') return;
  if (v.error) return {scope:row('Domain rules',esc(v.error),button('reload','Reload')), row:null};
  if (v.loading || !v.s?.editable || v.s.rules_locked) return;
  return {scope:help(scope), row(name, count) {
    const mode = v.rules.get(name.toLowerCase());
    const note = mode ? `<small class="${mode === 'block' ? 'dnsAlert' : ''}">${mode === 'block' ? 'Blocked' : 'Allowed'} by rule</small>` : '';
    return `<li><span class="sen">${esc(name)}${note}</span><span>${count}</span><button class="dnsBtn" data-domain="${esc(name)}"${v.busy || v.error ? ' disabled' : ''}>${mode ? 'Change' : 'Set rule'}</button></li>`;
  }};
}

const filters = {
  filtering:['Filter ads and trackers','Use the network’s filter lists.'],
  parental:['Parental controls','Block adult websites.'],
  safe_search:['Safe Search','Filter explicit search results.'],
  safe_browsing:['Safe Browsing','Block known harmful sites.']
};
const providers = {inherit:'Network default', cloudflare_doh:'cloudflare-dns.com (HTTPS)', google_doh:'dns.google (HTTPS)', adguard_doq:'dns.adguard-dns.com (QUIC)'};
function policy(v, p) {
  v.p = p;
  v.draft = null;
  const matches = p.devices.filter(d => d.kind === 'mac' && d.identifier.toLowerCase() === v.mac.toLowerCase());
  const d = matches.length === 1 && matches[0];
  if (!d) return;
  const {key, inherit, inherit_services, dns, blocked} = d;
  v.draft = {action:'policy', rev:p.rev, key, inherit, inherit_services, dns, blocked};
  for (const k of Object.keys(filters)) v.draft[k] = !!d[k];
  v.saved = JSON.stringify(v.draft);
  const prior = drafts.get(v.mac);
  drafts.delete(v.mac);
  if (prior?.key === key) {
    v.draft = prior;
    if (prior.rev !== p.rev) { v.error = errors.adguard_stale; v.locked = true; }
  }
}
function controls(v) {
  const d = v.draft;
  if (!d) return card(head('DNS protection','Can’t identify this device') +
    '<p class="dnsUn">The DNS server can’t reliably tell which requests come from this device. An IP address can change, so a rule could affect someone else.</p>' +
    '<div class="dnsFoot">' + button('devices','How to match this device','dnsLink') + choice('blocking','Network rules') + '</div>');
  const names = v.p.services.filter(s => d.blocked.includes(s.id)).map(s => esc(s.name));
  const services = d.inherit_services ? 'Network default' : names.length > 2 ? names.length + ' blocked' : names.join(', ') || 'None';
  const dirty = v.saved !== JSON.stringify(d);
  return card(head('DNS protection', `Only for <span class="sen">${esc(v.name)}</span>`,
    select('inherit','Filtering',String(d.inherit),{true:'Network defaults',false:'Custom'})) +
    (d.inherit ? '' : Object.entries(filters).map(([k,[title,sub]]) => row(title,sub,
      `<label class="sw"><input role="switch" aria-label="${title}" type="checkbox" data-dns-field="${k}" ${d[k] ? 'checked' : ''}><i></i></label>`, 'dnsSwitch')).join('')) +
    row('Blocked services','',choice('services',services)) +
    row('DNS provider','',v.p.managed && d.dns !== 'custom' ? select('dns','DNS provider',d.dns,providers) : esc(providers[d.dns] || 'Custom')) +
    (v.error ? `<div class="dnsFoot" role="alert"><span>${esc(v.error)}</span>${v.locked ? button('reload','Reload') : ''}</div>` : '') +
    (dirty ? '<div class="dnsFoot"><b>Unsaved changes</b>' + button('save','Save changes','chosen') + '</div>' : ''));
}
function services(v) {
  const d = v.draft;
  const list = v.p.services.slice().sort((a,b) => a.name.localeCompare(b.name));
  const el = sheet('Blocked services', `<p>Choose which services to block on <b class="sen">${esc(v.name)}</b>.</p>
    <label class="dnsServ">Use network defaults<input id="dnsDefault" type="checkbox" ${d.inherit_services ? 'checked' : ''}></label>
    <input type="search" class="dnsField" aria-label="Search services" placeholder="Search services" autocomplete="off">
    <div class="dnsCatalog">${list.map((s,i) => `<label class="dnsServ">${window.LK.appTile(s.name,16,'mini')}<span>${esc(s.name)}</span><input type="checkbox" value="${i}" ${d.blocked.includes(s.id) && !d.inherit_services ? 'checked' : ''}></label>`).join('') || 'No services available.'}</div><div role="alert"></div>`, 'Done', () => {
    const selected = [...el.querySelectorAll('.dnsCatalog input:checked')].map(c => list[c.value].id);
    if (selected.length > 64) { el.querySelector('[role=alert]').textContent = 'Select up to 64 services.'; return false; }
    d.inherit_services = $('dnsDefault').checked;
    d.blocked = d.inherit_services ? JSON.parse(v.saved).blocked : selected;
    mount();
  });
  $('dnsDefault').onchange = () => {
    if ($('dnsDefault').checked) el.querySelectorAll('.dnsCatalog input').forEach(c => c.checked = false);
  };
  el.querySelector('.dnsCatalog').onchange = () => $('dnsDefault').checked = false;
  el.querySelector('input[type=search]').oninput = e => {
    const q = e.target.value.trim().toLowerCase();
    el.querySelectorAll('.dnsCatalog label').forEach((l,i) => l.hidden = !list[i].name.toLowerCase().includes(q));
  };
}
function device(d, tab, kind) {
  const a = window.LK.D().adblock;
  if (!(a?.engine === 'adguard' && a.managed || a?.filterAccess)) {
    if (current || drafts.size) signOut();
    return;
  }
  if (d.private) drafts.delete(d.mac);
  const page = tab === 'controls' ? tab : tab === 'activity' && kind === 'domains' && window.LK.D().sites ? kind : '';
  if (!page) { if (current) reset(); return; }
  if (current?.mac === d.mac && current.page === page) return;
  reset();
  const v = current = {page,mac:d.mac,name:d._c.label};
  load(v);
}
function mount() {
  const v = current, el = $('dnsDevice');
  if (!el || v?.page !== 'controls') return;
  el.hidden = !v.p && !v.error && !v.loading;
  el.innerHTML = v.error && !v.draft ? card(row('DNS protection',esc(v.error),button('reload','Reload'))) :
    v.p ? controls(v) : v.loading ? card(head('DNS protection','Checking device…')) : '';
  if (v.busy || v.locked) el.querySelectorAll('button,select,input').forEach(b => b.disabled = v.busy || b.dataset.dns !== 'reload');
}

function settings(a, link, editing) {
  const managed = !!(a?.engine === 'adguard' && a.managed);
  const external = ['connected','unavailable'].includes(link?.state);
  if (!managed && !external) { if (current) reset(); return; }
  if (current?.page === 'settings' && current.link === link && current.managed === managed) {
    current.editing = editing; current.a = a;
    return paint(current);
  }
  reset();
  const v = current = {page:'settings', managed, link, editing, a};
  if (managed || link.state === 'connected' && link.editable) load(v);
  else paint(v);
}
function summary(v) {
  const l = v.link, s = v.s, offline = l?.state === 'unavailable';
  const stat = (label,n) => `<div>${help(label)}<strong>${Number(n || 0).toLocaleString()}</strong></div>`;
  let body = v.managed ? `<div class="dnsStats">${stat('Blocked today',v.a.blocked_today)}${stat('Domains on the list',v.a.count)}</div>` : '';
  if (!v.managed) {
    body = head('DNS server',`<span class="sen">${esc(l.url || '')}</span>`, offline ? '<span class="dnsAlert">Offline</span>' : 'Connected') +
      (!s ? row('Protection','',offline ? 'Unknown' : l.protection ? 'On' : 'Off') : '') +
      row('Dashboard access', l.editable ? 'Changes are allowed. You can revoke access while the server is offline.' : 'Read-only. Allow changes to manage rules and view recent queries.',
        l.editable ? button('revoke','Revoke access','dnsDanger') : offline ? '' : button('grant','Allow changes','chosen'), 'fit');
  }
  if (v.error) body += row('DNS protection',esc(v.error),button('reload','Reload'));
  else if (v.loading) body += row('DNS protection','Loading settings…','');
  else if (s?.editable) {
    const simple = [...v.rules.values()], blocks = simple.filter(x => x === 'block').length;
    const pause = select('pause','Pause protection','',{'':'Pause',m5:'5 minutes',m30:'30 minutes',m60:'1 hour',off:'Turn off'});
    body += row('Protection', s.protection ? 'On for devices using this DNS server.' : s.paused_until ? 'Paused until ' + new Date(s.paused_until * 1000).toLocaleString() : 'Off',
      s.protection ? pause : button('resume','Resume')) +
      (s.rules_locked ? '' : row('Domain rules',`${blocks} blocked · ${simple.length - blocks} allowed`,choice('domain','Manage'))) +
      row('Filter lists',s.lists.filter(l => l.enabled).length + ' enabled',choice('lists','Manage')) +
      row('Recent DNS queries','Search the last 50 lookups.',choice('queries','View queries')) +
      row('Custom rules','Edit advanced filtering rules as text.',choice('rules','Edit'));
  }
  return body;
}
function deviceList(v) {
  if (!v.s?.editable || v.error) return '';
  const rows = [];
  for (const d of v.p?.devices || []) {
    if (d.kind !== 'mac') continue;
    const device = window.LK.D().byMac[d.identifier.toLowerCase()];
    if (!device || device.private) continue;
    const notes = [];
    if (!d.inherit) {
      for (const [k,[title]] of Object.entries(filters)) if (d[k]) notes.push(title);
      if (!notes.length) notes.push('Filtering off');
    }
    if (!d.inherit_services) notes.push(d.blocked.length ? d.blocked.length + ' blocked service' + (d.blocked.length === 1 ? '' : 's') : 'No services blocked');
    if (d.dns !== 'inherit') notes.push('Custom DNS');
    rows.push(row(`<span class="sen">${esc(device._c.label)}</span>`, notes.join(' · ') || 'Network defaults', choice('edit-' + esc(device.mac),'Edit')));
    if (rows.length === 4) break;
  }
  rows.push(row(rows.length ? 'Other devices' : 'Individual rules','Check which devices can use their own rules.',choice('devices','View devices')));
  return '<h2>Device protection</h2>' + card(rows.join(''));
}
function paint(v) {
  if (v !== current) return;
  if (v.page === 'controls') return mount();
  if (v.page === 'domains') return window.LK.refreshRecordRows();
  const el = $('dnsSummary'), html = summary(v);
  $('dnsSettings').hidden = false;
  const list = deviceList(v);
  $('dnsDevices').hidden = !list;
  if (list !== v.list) { $('dnsDevices').innerHTML = list; v.list = list; }
  if (html !== v.html) { el.innerHTML = html; v.html = html; }
  el.querySelectorAll('button,select').forEach(b => b.disabled = !!(v.busy || v.editing));
}
async function load(v) {
  try {
    v.loading = true;
    paint(v);
    const data = await send({action:v.page === 'controls' ? 'policies' : 'status'});
    if (v !== current) return;
    if (v.page === 'controls') policy(v, data);
    else {
      v.s = data; v.rules = rules(data);
      if (v.page === 'settings' && data.editable) {
        v.loading = false;
        paint(v);
        try { v.p = await send({action:'policies'}); }
        catch { v.p = null; } // The device editor can retry independently.
      }
    }
  } catch (e) {
    if (!v.mac || !['adguard_unsupported','adguard_readonly'].includes(e.code)) v.error = message(e);
  } finally {
    v.loading = false;
    paint(v);
  }
}
async function write(v, args) {
  if (v !== current || v.busy) return;
  v.busy = true;
  v.error = '';
  paint(v);
  try {
    if (args.action === 'permission' && args.enabled) {
      const status = await send({action:'status'});
      if (v !== current || status.url !== v.link.url || status.managed || status.editable) throw {code:'adguard_stale'};
      args.rev = status.rev;
    }
    const data = await send(args);
    if (v !== current) return;
    if (args.action === 'permission') {
      signOut();
      window.LK.accessChanged(v.link,data);
      return;
    }
    if (args.action === 'policy') policy(v, data);
    else { v.s = data; v.rules = rules(data); }
    toast('Changes saved');
  } catch (e) {
    if (v !== current) return;
    v.error = message(e);
    if (v.draft) {
      v.locked = !['adguard_busy','adguard_unreachable','dns_clock','dns_test','adguard_invalid'].includes(e.code);
    } else if (v.page === 'settings' && e.code === 'adguard_busy') {
      toast(v.error,'bad'); v.error = '';
    }
  } finally {
    v.busy = false;
    paint(v);
  }
}
document.addEventListener('change', async e => {
  const el = e.target, k = el.dataset.dnsField, v = current;
  if (!k || !v || v.busy) return;
  if (k === 'pause') {
    const value = el.value, rev = v.s.rev;
    el.value = '';
    if (!value) return;
    const minutes = value === 'off' ? undefined : Number(value.slice(1));
    if (await window.LK.ask({title:'Pause protection?',body:'Stop protection for all devices using this server ' + (minutes ? 'for ' + minutes + ' minutes?' : 'until you turn it back on?'),ok:minutes ? 'Pause' : 'Turn off', danger:!minutes}))
      write(v,{action:'protection',enabled:false,minutes,rev});
    return;
  }
  if (!v.draft) return;
  v.draft[k] = k === 'inherit' ? el.value === 'true' : k === 'dns' ? el.value : el.checked;
  mount();
  $('dnsDevice').querySelector(`[data-dns-field="${k}"]`)?.focus({preventScroll:true});
});
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-dns],[data-domain]'), v = current;
  if (!el || !v || v.busy || el.disabled) return;
  const {dns,domain:name} = el.dataset;
  if (name && v.page === 'domains') {
    const existing = v.rules.get(name.toLowerCase()), rev = v.s.rev;
    return domain(name,existing === 'block' ? 'allow' : 'block',existing,args => write(v,{...args,rev}));
  }
  if (dns === 'reload') {
    if (v.loading) return;
    if (v.page === 'settings' && !v.managed) return $('agRefresh').click();
    if (v.draft && v.saved !== JSON.stringify(v.draft) &&
      !await window.LK.ask({title:'Discard unsaved changes?', body:'Reload the device settings from the DNS server?',ok:'Discard',danger:true})) return;
    if (v !== current) return;
    v.error = ''; v.locked = false; v.p = v.draft = null;
    return load(v);
  }
  if (dns === 'services') return services(v);
  if (dns === 'save' && !v.locked) return write(v,v.draft);
  if (dns?.startsWith('edit-')) return window.LK.openControls(dns.slice(5));
  if (dns === 'blocking') return window.LK.go('settings','blocking');
  if (dns === 'resume') return write(v,{action:'protection',enabled:true,rev:v.s.rev});
  if (dns === 'grant') return sheet('Allow changes?',
    `<p>Anyone signed in to Lookout can change filtering rules and device settings on <b class="sen">${esc(v.link.url)}</b> and view the last 50 DNS queries.</p><p>Your devices will keep using the same DNS server. You can revoke access here at any time, even if the server is offline.</p>`,
    'Allow changes',() => { write(v,{action:'permission',enabled:true}); });
  if (dns === 'revoke') {
    if (await window.LK.ask({title:'Revoke access?',body:'The connection will become read-only. Existing rules will stay in place.',ok:'Revoke access',danger:true}))
      write(v,{action:'permission',enabled:false,rev:v.link.grant_rev});
    return;
  }
  if (['domain','queries','lists','rules','devices'].includes(dns)) {
    window.LK.go('settings','blocking/' + dns);
  }
});
window.LK_PROTECTION = {settings, device, mount, domains, reset, domain, rules, closeDialog, signOut};
})();
