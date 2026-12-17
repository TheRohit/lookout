/* Ad blocking. One snapshot per visit; edits always refer to the displayed revision. */
(() => {
const { $, esc } = window.LOOKOUT_KIT;
const errors = {
  adguard_forbidden: 'The server denied access to these settings.',
  adguard_auth: 'Reconnect in Settings to check the sign-in details.',
  dns_clock: 'Check the router’s date and time first.',
  dns_test: 'The DNS server could not reach that resolver. Choose another or keep the server default.',
  adguard_busy: 'Another change is in progress. Try again shortly.',
  adguard_unreachable: 'Could not reach the DNS server. You can still revoke access in Blocking.',
  adguard_tls: 'Could not verify the server certificate. Check the connection in Settings.',
  adguard_no_curl: 'This router cannot make a secure connection to the DNS server.',
  adguard_invalid: 'Check the values and try again.',
  adguard_storage: 'Check the storage drive and available space.',
  adguard_stale: 'Filtering changed elsewhere. Copy any drafts, then reload to review the latest settings.',
  adguard_readonly: 'This connection is read-only. Reload to check access.',
  adguard_unsupported: 'Connect a supported DNS server in Settings to manage filtering.',
  adguard_unverified: 'Could not verify the change. Reload to check what took effect.',
  adguard_duplicate: 'That list is already connected.',
  adguard_private: 'Manage lists outside the catalog on the DNS server.',
  adguard_privacy: 'Queries are unavailable while a device is in privacy mode or its privacy settings cannot be checked.'
};
let visit;
const time = t => {
  const d = new Date(t * 1000);
  return (d.toDateString() === new Date().toDateString() ? '' : d.toLocaleDateString(undefined,{month:'short',day:'numeric'}) + ' · ') +
    d.toLocaleTimeString(undefined, {hour:'numeric',minute:'2-digit'});
};
const date = t => new Date(t * 1000).toLocaleString();
const button = (action, label, style = '') => `<button type="button" class="btn2 ghost ${style}" data-ag="${action}">${label}</button>`;
const row = (title, note, actions) => `<div class="agRow"><div class="agText"><strong>${title}</strong><p>${note}</p></div>${actions}</div>`;
const catalog = [
  ['AdGuard DNS filter', 'https://adguardteam.github.io/HostlistsRegistry/assets/filter_1.txt'],
  ['AdAway Default Blocklist', 'https://adguardteam.github.io/HostlistsRegistry/assets/filter_2.txt']
];
function lists(s, allow) {
  const title = allow ? 'Allowlists' : 'Blocklists';
  const active = s.lists.filter(l => l.allow === allow && l.enabled);
  const canRefresh = active.length && active.every(l => l.can_refresh === true);
  const items = s.lists.map((l, i) => {
    if (l.allow !== allow) return '';
    const note = `${l.enabled ? 'On' : 'Off'} · ${Number(l.count).toLocaleString()} rules${l.updated ? ' · Updated ' + date(l.updated) : ''}`;
    const actions = (l.can_toggle === false ? '' : button('toggle:' + i, l.enabled ? 'Disable' : 'Enable')) +
      (l.can_remove === false ? '' : button('remove:' + i, 'Remove', 'dng'));
    return row(`<span class="sen">${esc(l.name || 'Unnamed list')}</span>`,
      note + (s.editable && l.can_toggle === false ? ' · Manage this list on the DNS server.' : ''),
      s.editable && actions ? `<div class="agButtons">${actions}</div>` : '');
  }).join('');
  return `<section class="card"><div class="agRow"><h3>${title}</h3>${items && s.editable && canRefresh ? button(allow ? 'refreshAllow' : 'refresh', 'Check for updates') : ''}</div>
    ${items || `<p>No ${title.toLowerCase()} connected.</p>`}</section>`;
}
function content(s, pane) {
  if (!s.editable) return '<p>Go back to Blocking and choose Allow changes to manage this server.</p>';
  if (pane === 'devices') return `<section class="card">
    <div class="agRow"><button type="button" class="btn2 ghost" id="agLoad" aria-controls="agDevices" data-ag="policies">Load devices</button></div>
    <div id="agPolicyNotice" role="status"></div><div id="agDevices" role="group" aria-label="Device policies" tabindex="-1"></div>
  </section>`;
  if (pane === 'domain') {
    if (s.rules_locked) return '<p>Manage these rules on the DNS server.</p>';
    const simple = window.LK_PROTECTION.rules(s);
    return `<form class="card" data-action="domain" autocomplete="off">
      <p>Rules affect all devices using this DNS server. Clear removes simple block and allow rules for this domain.</p>
      <div class="agRow"><input id="agDomain" class="sen" required aria-label="Domain" placeholder="example.org" autocapitalize="none" spellcheck="false">
      <select id="agMode" aria-label="Rule"><option value="block">Block</option><option value="allow">Allow</option><option value="clear">Clear</option></select><button class="btn2">Apply</button></div>
      ${[...simple].map(([name,mode]) => row(`<span class="sen">${esc(name)}</span>`,mode === 'block' ? 'Blocked' : 'Allowed',button('change:' + name,'Change'))).join('')}</form>`;
  }
  if (pane === 'lists') return `${lists(s,false)}${lists(s,true)}
    <details class="card"><summary>Add a blocklist</summary>
    <form data-action="add" autocomplete="off"><p>The DNS server downloads this list and keeps it up to date. Add other lists on that server.</p>
    <div class="agRow"><select id="agListUrl" required aria-label="Blocklist"><option value="">Choose a list</option>${catalog.map(([name,url]) => `<option value="${url}">${name}</option>`).join('')}</select><button class="btn2 ghost">Add list</button></div></form></details>`;
  if (pane === 'rules') return s.rules_locked ? '<p>Manage these rules on the DNS server.</p>' :
    `<form class="card" data-action="rules" autocomplete="off"><p>One rule per line. Maximum 256 lines and 8 KiB.</p>
    <textarea id="agRules" class="sen" rows="7" aria-label="Custom rules" spellcheck="false">${esc(s.rules.join('\n')).replace(/^\n/, '\n\n')}</textarea>
    <button class="btn2 ghost">Replace rules</button></form>`;
  return `<section class="card dnsBox">
    <div class="dnsQueryHead"><b>Rules affect all devices using this DNS server.</b>
    <span id="agCountdown" class="dnsHelp">For privacy, results clear within 30 seconds.</span></div>
    <form data-action="queries" autocomplete="off">
      <div class="dnsSearchBar"><input type="search" maxlength="253" id="agSearch" class="sen" aria-label="Search queries" placeholder="Search the last 50 lookups" spellcheck="false">${button('clear','Clear')}</div>
      <div id="agResults" role="status"></div><div class="dnsFoot"><span id="agCount"></span><button class="btn2 ghost">Refresh</button></div>
    </form></section>`;
}
const presets = { inherit: 'Server default', cloudflare_doh: 'cloudflare-dns.com (HTTPS)',
  google_doh: 'dns.google (HTTPS)', adguard_doq: 'dns.adguard-dns.com (QUIC)', custom: 'Custom' };
const filters = { filtering: 'Lists and custom rules', parental: 'Parental controls',
  safe_search: 'Safe search', safe_browsing: 'Safe browsing' };
const duplicate = 'That client ID or name is already in use.';
const clientLabel = d => `<span class="sen">${esc(d.name)}${d.name === d.identifier ? '' : ' · ' + esc(d.identifier)}</span>`;
function policyView(v, index) {
  const p = v.p;
  v.policyDirty = false;
  v.device = null;
  const area = $('agDevices');
  if (index === undefined) {
    area.innerHTML = `<p>${p.devices.length ? 'Choose a device below. If yours is missing, the DNS server needs to assign its address or recognize it by a client ID over encrypted DNS.' : 'No eligible clients. This DNS server must provide DHCP or receive a client ID over encrypted DNS. An IP address alone can change owners.'}</p>
      ${p.skipped ? `<p>Other clients to manage on the DNS server: ${Number(p.skipped)}</p>` : ''}
      <div class="agRow">${button('device:new', 'Add client ID')}</div>
      ${p.devices.map((d,i) => `<div class="agRow"><button type="button" class="linkbtn blue" data-ag="device:${i}">
        ${clientLabel(d)} (${d.kind === 'mac' ? 'MAC' : 'Client ID'}) · ${d.configured ? 'Edit policy' : 'Add policy'}</button></div>`).join('')}`;
  } else {
    const fresh = index === 'new';
    const d = v.device = fresh ? { inherit:true, filtering:true, inherit_services:true, blocked:[], dns:'inherit' } : p.devices[index];
    const check = (id, label, checked) => `<label><input type="checkbox" id="agP_${id}" ${checked ? 'checked' : ''}>${label}</label>`;
    const locked = !p.managed || d.dns === 'custom';
    area.innerHTML = `<form data-action="policy" autocomplete="off">
      <div class="agRow">${button('devices', 'Back to devices')}<strong>${fresh ? 'New client ID' : clientLabel(d)}</strong></div>
      ${fresh ? `<label>Client ID<input id="agClient" class="sen" required maxlength="63" autocapitalize="none" spellcheck="false" aria-describedby="agIdHelp"></label>
        <p id="agIdHelp">Use 1–63 lowercase letters, digits or hyphens. Start with a letter and end with a letter or digit. The ID also becomes the client name.</p>` : ''}
      ${fresh || d.kind === 'client_id' ? '<p>The client must send this ID over encrypted DNS. It does not assign an IP address or hostname. Anyone sending the ID gets this policy; it is not authentication.</p>' : ''}
      ${check('inherit','Use server filtering', d.inherit)}
      <fieldset class="agOptions" id="agFilterOptions" aria-label="Filtering overrides">${Object.entries(filters).map(([id,label]) => check(id,label,d[id])).join('')}</fieldset>
      ${check('inherit_services','Use server service blocks', d.inherit_services)}
      <fieldset class="agOptions" id="agServiceOptions" aria-label="Service overrides"><p>Block up to 64 services.</p>
        ${p.services.length > 12 ? '<input id="agFindService" type="search" aria-label="Find a service" placeholder="Find a service" autocomplete="off">' : ''}
        <div class="agServices">
        ${p.services.map((s,i) => check('service'+i,esc(s.name),d.blocked.includes(s.id))).join('') || 'No services available.'}</div></fieldset>
      <label>DNS upstream<select id="agUpstream" ${locked ? 'disabled' : ''}>
        ${Object.entries(presets).filter(([id]) => locked ? id === d.dns : id !== 'custom').map(([id,label]) =>
          `<option value="${id}" ${id === d.dns ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      <p>${locked ? 'Manage DNS on the DNS server. Saving leaves it unchanged.' : 'Choose the server default and both server settings to reset this policy without deleting the client.'}</p>
      <div class="agRow"><button class="btn2">Save policy</button></div></form>`;
  }
  if (v.device) syncInheritance();
  area.focus();
  area.scrollIntoView({ block:'start' });
}
function syncInheritance() {
  for (const [group, toggle] of [['agFilterOptions','agP_inherit'],['agServiceOptions','agP_inherit_services']]) {
    $(group).hidden = $(group).disabled = $(toggle).checked;
  }
}
function policyArgs(v) {
  const d = v.device, p = v.p;
  const checked = id => $('agP_' + id).checked;
  const args = { action:'policy', rev:p.rev, inherit:checked('inherit'), inherit_services:checked('inherit_services'),
    dns:p.managed && d.dns !== 'custom' ? $('agUpstream').value : d.dns };
  if (d.key) args.key = d.key;
  else {
    args.client_id = $('agClient').value;
    if (!/^[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(args.client_id)) return 'Check the client ID format.';
    if (p.devices.some(c => c.identifier === args.client_id || c.name === args.client_id)) return duplicate;
  }
  for (const id of Object.keys(filters)) args[id] = args.inherit ? !!d[id] : checked(id);
  args.blocked = args.inherit_services ? d.blocked : p.services.filter((s,i) => checked('service'+i)).map(s => s.id);
  if (args.blocked.length > 64) return 'Select at most 64 services.';
  return args;
}
function notice(message, error = false) {
  const el = $('agNotice');
  el.textContent = message;
  el.classList.toggle('agError', error);
  if (error && visit?.pane === 'queries') $('agReload').hidden = false;
  if (error) el.scrollIntoView({ block: 'nearest' });
}
function clearQueries() {
  if (!visit) return;
  clearTimeout(visit.clearTimer);
  visit.clearTimer = null;
  if (visit.query) window.LK_PROTECTION?.closeDialog();
  visit.query = visit.results = null;
  if ($('agCount')) $('agCount').textContent = '';
  if ($('agCountdown')) $('agCountdown').textContent = 'For privacy, results clear within 30 seconds.';
  if ($('agSearch')) $('agSearch').value = $('agResults').textContent = '';
}
async function request(v, args) {
  if (v.busy) return;
  const { action } = args, queries = action === 'queries', policy = action === 'policies' || action === 'policy';
  const write = !queries && !policy && action !== 'status';
  if (policy && (!v.s?.editable || v.stale)) return;
  if (write) {
    if (v.stale || !v.s || !v.s.editable) return;
    args.rev = v.s.rev;
  }
  v.busy = true;
  $('agBody').disabled = $('agReload').disabled = true;
  if (policy) {
    $('agPolicyNotice').textContent = action === 'policy' ? 'Saving policy…' : 'Loading devices…';
  } else if (queries) {
    clearQueries();
    $('agSearch').value = args.search;
    v.query = args;
    v.started = Date.now();
    v.sites = window.LK.D?.().sites;
    $('agResults').textContent = 'Loading queries…';
  } else {
    clearQueries();
    notice(write ? 'Applying changes…' : 'Loading filtering settings…');
  }
  try {
    const send = payload => window.LOOKOUT_CALL.call('x', 'adguard_filter', payload, undefined, { long: true });
    let r;
    try { r = await send(args); }
    catch (error) {
      if (action !== 'policy' || error?.code !== 'adguard_stale') throw error;
      r = {error:error.code};
    }
    const changed = action === 'policy' && r?.error === 'adguard_stale';
    if (changed && v === visit) {
      v.p = v.device = null;
      v.policyDirty = false;
      $('agDevices').replaceChildren();
      $('agPolicyNotice').textContent = 'Device policies changed. Reloading…';
      r = await send({ action:'policies' });
    }
    if (v !== visit) return;
    if (queries && v.query !== args) return;
    if (!r?.ok) throw { code: r?.error };
    if (policy) {
      if (!/^[a-f0-9]{64}$/.test(r.rev) || !Array.isArray(r.services) || !Array.isArray(r.devices) ||
          r.managed !== v.s.managed || r.devices.some(d => !/^[a-f0-9]{64}$/.test(d.key))) throw new Error();
      v.p = r;
      policyView(v);
      $('agPolicyNotice').textContent = changed ? 'Not saved. Device policies changed. Review the latest settings.' : action === 'policy' ? 'Policy saved.' : '';
      $('agLoad').textContent = 'Reload devices';
      return;
    }
    if (queries) {
      if (document.hidden || !(r.remaining_ms > 0)) return clearQueries();
      const end = Math.min(v.started + 30000, Date.now() + r.remaining_ms);
      const tick = () => {
        if (visit !== v || v.query !== args) return;
        const left = end - Date.now();
        if (left <= 0) return clearQueries();
        $('agCountdown').textContent = `For privacy, results clear in ${Math.ceil(left / 1000)} seconds.`;
        v.clearTimer = setTimeout(tick, Math.min(1000, left));
      };
      v.results = r.queries.slice(0, 50);
      $('agResults').innerHTML = v.results.map((q,i) => {
        const who = window.LK.D?.().sites && q.client ? [q.device, q.client].filter(Boolean).map(esc).join(' · ') : '';
        return `<div class="dnsLookup"><div><b class="sen">${esc(q.domain)}</b><span class="dnsHelp"><span class="sen">${who}</span>${who ? ' · ' : ''}${time(q.ts)}</span></div>
          <div class="dnsOutcome">${q.blocked ? '<b class="dnsAlert">Blocked</b>' : ''}${v.s.rules_locked ? '' : button('lookup:' + i,q.blocked ? 'Allow' : 'Block')}</div></div>`;
      }).join('') || 'No matching queries.';
      $('agCount').textContent = `${v.results.length} recent lookups`;
      tick();
      return;
    }
    if (!/^[a-f0-9]{64}$/i.test(r.rev) || !Array.isArray(r.rules) || !Array.isArray(r.lists)) throw new Error();
    $('agBody').innerHTML = content(r, v.pane);
    v.p = v.device = null;
    v.policyDirty = false;
    v.s = r;
    v.stale = false;
    if (action === 'status' && r.editable && (v.pane === 'queries' || v.pane === 'devices')) {
      notice('');
      v.busy = false;
      return await request(v, v.pane === 'queries' ? {action:'queries', search:''} : {action:'policies'});
    }
    notice(action === 'refresh' ? (r.updates_confirmed && r.updated > 0 ? `Lists updated: ${r.updated}` : 'No updates confirmed. Check the lists on the DNS server.') : write ? 'Changes saved.' : '');
  } catch (e) {
    if (v !== visit) return;
    const known = typeof e?.code === 'string' && Object.prototype.hasOwnProperty.call(errors, e.code);
    const message = known ? errors[e.code] : 'Could not confirm the result. Reload to check the current settings.';
    if (policy) {
      if (!['adguard_busy','adguard_unreachable','adguard_invalid','adguard_duplicate','dns_test','dns_clock'].includes(e?.code)) {
        v.p = v.device = null;
        v.policyDirty = false;
        $('agDevices').replaceChildren();
      }
      const el = $('agPolicyNotice');
      el.textContent = e?.code === 'adguard_duplicate' ? duplicate : e?.code === 'adguard_stale'
        ? 'Device policies changed. Reload devices to review the latest settings.' : message;
      el.scrollIntoView({ block:'nearest' });
    } else if (queries) { if (v.query === args) $('agResults').textContent = message; }
    else {
      // A rejected job can be retried. A lost reply may hide a completed write.
      if (action === 'status' || write && (!known || ['adguard_stale', 'adguard_unverified', 'adguard_readonly'].includes(e.code))) v.stale = true;
      notice(message, true);
    }
  } finally {
    if (v === visit) {
      v.busy = false;
      const body = $('agBody');
      body.disabled = false;
      if (v.stale) {
        // Keep drafts focusable and selectable, without allowing another write.
        for (const el of body.querySelectorAll('button, select, input[type=checkbox]')) el.disabled = true;
        for (const el of body.querySelectorAll('textarea, input:not([type=checkbox])')) el.readOnly = true;
      }
      $('agReload').disabled = false;
    }
  }
}
async function act(v, key) {
  if (v !== visit || v.busy) return;
  const s = v.s, [action, index] = key.split(':');
  const value = id => $(id).value.trim();
  if (action === 'clear') {
    clearQueries();
    return;
  }
  if (action === 'queries' && !v.stale) return request(v, { action, search: value('agSearch') });
  if (v.stale && action !== 'status') return notice('Reload before making more changes. Copy any drafts first.', true);
  if (action === 'lookup' || action === 'change') {
    if (action === 'change' && value('agDomain') &&
        !await window.LK.ask({title:'Discard the new domain?', body:'Changing a saved rule clears the domain you typed.', ok:'Discard',danger:true})) return;
    if (visit !== v || v.s !== s || v.busy) return;
    const results = v.results, q = action === 'lookup' && results?.[index];
    if (action === 'lookup' && !q) return;
    const domain = q ? q.domain : index;
    const existing = window.LK_PROTECTION.rules(s).get(domain);
    return window.LK_PROTECTION.domain(domain, (q ? q.blocked : existing === 'block') ? 'allow' : 'block', existing, args => {
      if (visit === v && v.s === s && results === v.results) request(v,args);
    });
  }
  let args = { action }, warning = '';
  if (['policies','devices','device','policy'].includes(action)) {
    const p = v.p, device = v.device;
    if (!s?.editable || (action !== 'policies' && !p)) return;
    if (action === 'policy') {
      if (!device) return;
      args = policyArgs(v);
      if (typeof args === 'string') {
        $('agPolicyNotice').textContent = args;
        $('agPolicyNotice').scrollIntoView({ block:'nearest' });
        return;
      }
      warning = (device.configured ? 'Update this client’s policy? A simultaneous edit on the DNS server could be overwritten.' : 'Create a persistent client with this policy?') +
        ' This can change which sites open for anyone using this identifier.';
    } else if (v.policyDirty) warning = 'Discard the unsaved device policy?';
    if (action === 'policy' && args.dns !== device.dns) warning += ' This also changes where the client’s DNS lookups go.';
    if (warning && !await window.LK.ask({ title:'Device policy', body:warning, ok:action === 'policy' ? 'Save policy' : 'Discard' })) return;
    if (v !== visit || v.busy || v.stale || s !== v.s || p !== v.p || device !== v.device) return;
    if (action === 'devices' || action === 'device') {
      $('agPolicyNotice').textContent = '';
      return policyView(v,index);
    }
    return request(v,args);
  }
  switch (action) {
    case 'status': break;
    case 'refresh': case 'refreshAllow':
      args = { action: 'refresh', allow: action === 'refreshAllow' };
      warning = 'Have the DNS server download available list updates? New rules can change which sites open.';
      break;
    case 'toggle': case 'remove': {
      const list = s.lists[index];
      args.id = list.id;
      if (action === 'toggle') args.enabled = !list.enabled;
      else warning = 'Remove this list and its rules from the DNS server?';
      break;
    }
    case 'domain':
      args.domain = value('agDomain'); args.mode = value('agMode');
      warning = 'Replace or clear the simple rules for this domain on all devices using this DNS server?';
      break;
    case 'add':
      args.url = value('agListUrl'); args.allow = false;
      args.name = catalog.find(([,url]) => url === args.url)?.[0];
      if (!args.name) return notice(errors.adguard_private, true);
      warning = 'Download this list on the DNS server and apply its rules? Only continue if you trust its source.';
      break;
    case 'rules': {
      const text = $('agRules').value;
      args.rules = text ? text.split('\n') : [];
      if (args.rules.length > 256 || new TextEncoder().encode(text).length > 8192) return notice('Use at most 256 lines and 8 KiB.', true);
      warning = 'Replace all custom rules, including domain rules? This cannot be undone.';
      break;
    }
    default: return;
  }
  // A new snapshot rebuilds every editor. Never silently carry a draft over to another revision.
  const policySnapshot = v.p, editor = v.device;
  const dirty = v.policyDirty || (s && ((action !== 'rules' && $('agRules') && $('agRules').value !== s.rules.join('\n')) ||
    (action !== 'domain' && $('agDomain') && value('agDomain')) || (action !== 'add' && $('agListUrl') && value('agListUrl'))));
  if (dirty) warning += (warning ? '\n\n' : '') + 'Discard unsaved edits in other fields?';
  if (warning && !await window.LK.ask({
    title:'Confirm changes', body:warning, ok:'Continue',
    danger: ['remove','rules'].includes(action)
  })) return;
  if (v === visit && s === v.s && policySnapshot === v.p && editor === v.device) return request(v, args);
}
function draw(pane) {
  if (visit && visit.pane !== pane) leave();
  if (visit) {
    if (visit.query && (visit.sites !== window.LK.D?.().sites || window.LK.D?.().devices.some(d => d.private))) clearQueries();
    return;
  }
  if (!$('keybox').hidden) return;
  window.LK_PROTECTION?.reset();
  const v = visit = {pane}, root = $('agFilters');
  root.innerHTML = `<button id="agReload" ${pane === 'queries' ? 'hidden' : ''} class="btn2 ghost" data-ag="status">Reload</button>
    <div id="agNotice" role="status"></div><fieldset id="agBody" aria-label="Filtering settings"></fieldset>`;
  root.onclick = e => {
    const b = e.target.closest('[data-ag]');
    if (b) return act(v, b.dataset.ag);
  };
  root.oninput = e => {
    if (e.target.id === 'agFindService') {
      const q = e.target.value.trim().toLowerCase();
      v.p.services.forEach((s,i) => {
        $('agP_service'+i).closest('label').hidden = !s.name.toLowerCase().includes(q);
      });
      return;
    }
    if (!e.target.closest('[data-action="policy"]')) return;
    v.policyDirty = true;
    if (v.device) syncInheritance();
  };
  root.onsubmit = e => { e.preventDefault(); return act(v, e.target.dataset.action); };
  return request(v, { action: 'status' });
}
function leave() {
  if (!visit) return;
  clearQueries();
  window.LK_PROTECTION?.closeDialog();
  visit = null;
  const root = $('agFilters');
  root.onclick = root.oninput = root.onsubmit = null;
  root.replaceChildren();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) clearQueries(); });
window.addEventListener('pagehide', clearQueries);
window.LK_FILTERING = { draw, leave };
})();
