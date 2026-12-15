/* Ad blocking. One snapshot per visit; edits always refer to the displayed revision. */
(() => {
const { $, esc } = window.LOOKOUT_KIT;
const errors = {
  adguard_auth: 'Reconnect in Settings to check the sign-in details.',
  adguard_busy: 'Another change is in progress. Reload shortly.',
  adguard_unreachable: 'Could not reach the DNS server. To remove access while offline, disconnect in Settings.',
  adguard_tls: 'Could not verify the server certificate. Check the connection in Settings.',
  adguard_no_curl: 'This router cannot make a secure connection to the DNS server.',
  adguard_invalid: 'Check the values and try again.',
  adguard_storage: 'Check the storage drive and available space.',
  adguard_stale: 'Filtering changed elsewhere. Copy any drafts, then reload to review the latest settings.',
  adguard_readonly: 'This connection is read-only. Reload to check access.',
  adguard_unsupported: 'Connect a supported DNS server in Settings to manage filtering.',
  adguard_unverified: 'Could not verify the change. Reload to check what took effect.',
  adguard_duplicate: 'That list is already connected.',
  adguard_private: 'Use a public HTTPS address without credentials, a query or a fragment.',
  adguard_privacy: 'Queries are unavailable while a device is in privacy mode or its privacy settings cannot be checked.'
};
let visit;
const date = t => new Date(t * 1000).toLocaleString();
const button = (action, label, style = '') => `<button type="button" class="btn2 ghost ${style}" data-ag="${action}">${label}</button>`;
const row = (title, note, actions) => `<div class="agRow"><div class="agText"><strong>${title}</strong><p>${note}</p></div>${actions}</div>`;
function lists(s, allow) {
  const title = allow ? 'Allowlists' : 'Blocklists';
  const canRefresh = !s.lists.some(l => l.allow === allow && l.can_remove === false);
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
function content(s) {
  const on = s.protection, edit = s.editable;
  const status = on ? 'Protection is on' : s.paused_until ? 'Paused until ' + date(s.paused_until) : 'Protection is off';
  const access = edit ? 'Lookout can change filtering and read recent queries.' : 'Read-only connection. Allow changes to edit protection, lists and rules, and view recent queries.';
  return `<section class="card">
    ${row(status, s.filtering ? 'List and custom rule filtering is enabled.' : 'List and custom rule filtering is disabled on the DNS server.',
      !edit ? '' : !on ? button('enable', 'Resume protection') : `<select id="agMinutes" aria-label="Pause duration"><option value="5">5 minutes</option><option value="30">30 minutes</option><option value="60">1 hour</option></select>${button('pause', 'Pause')}${button('disable', 'Turn off', 'dng')}`)}
    ${s.managed ? '' : row('Filtering access', access + ' DNS routing stays unchanged.', button('permission', edit ? 'Revoke access' : 'Allow changes'))}
  </section>
  ${edit && !s.rules_locked ? `<form class="card" data-action="domain" autocomplete="off">
    <h3>Domain rules</h3><p>Applies to the domain and its subdomains. Clear removes only simple block and allow rules for this domain.</p>
    <div class="agRow"><input id="agDomain" class="sen" required aria-label="Domain" placeholder="example.org" autocapitalize="none" spellcheck="false">
    <select id="agMode" aria-label="Rule"><option value="block">Block</option><option value="allow">Allow</option><option value="clear">Clear</option></select><button class="btn2">Apply</button></div></form>` : ''}
  ${lists(s, false)}${lists(s, true)}
  ${edit ? `<details class="card"><summary>Add a list</summary>
    <form data-action="add" autocomplete="off"><p>The DNS server downloads and updates this list. Only use trusted public HTTPS addresses without credentials, queries or fragments.</p>
    <div class="agRow"><input id="agName" class="sen" required aria-label="List name" placeholder="List name"><select id="agType" aria-label="List type"><option value="block">Blocklist</option><option value="allow">Allowlist</option></select></div>
    <div class="agRow"><input type="url" id="agListUrl" class="sen" required aria-label="List address" placeholder="https://example.org/list.txt" spellcheck="false"><button class="btn2 ghost">Add list</button></div></form></details>` : ''}
  ${edit ? `<details class="card"><summary>Custom rules</summary>
    ${s.rules_locked ? '<p>These rules cannot be edited here. Manage them on the DNS server.</p>' : `<form data-action="rules" autocomplete="off"><p>One rule per line. Maximum 256 lines and 8 KiB.</p>
    <textarea id="agRules" class="sen" rows="7" aria-label="Custom rules" spellcheck="false" ${edit ? '' : 'readonly'}>${esc(s.rules.join('\n')).replace(/^\n/, '\n\n')}</textarea>
    ${edit ? '<button class="btn2 ghost">Replace rules</button>' : ''}</form>`}
  </details>
  <details class="card"><summary>Recent DNS queries</summary>
    <form data-action="queries" autocomplete="off"><p>Search the last 50 queries by domain. Results clear after 30 seconds. Device addresses appear only when per-device site lists are on.</p>
    <div class="agRow"><input type="search" id="agSearch" class="sen" aria-label="Search queries" placeholder="Search queries" spellcheck="false"><button class="btn2 ghost">Load queries</button>${button('clear', 'Clear')}</div></form>
    <div id="agResults" role="status"></div></details>` : ''}`;
}
function notice(message, error = false) {
  const el = $('agNotice');
  el.textContent = message;
  el.classList.toggle('agError', error);
  if (error) el.scrollIntoView({ block: 'nearest' });
}
function clearQueries() {
  if (!visit) return;
  clearTimeout(visit.clearTimer);
  visit.clearTimer = null;
  visit.query = null;
  if ($('agSearch')) $('agSearch').value = $('agResults').textContent = '';
}
async function request(v, args) {
  if (v.busy) return;
  const { action } = args, queries = action === 'queries', write = !queries && action !== 'status';
  if (write) {
    if (v.stale || !v.s || (!v.s.editable && action !== 'permission')) return;
    args.rev = v.s.rev;
  }
  v.busy = true;
  $('agBody').disabled = $('agReload').disabled = true;
  if (queries) {
    clearTimeout(v.clearTimer);
    v.query = args;
    $('agResults').textContent = 'Loading queries…';
  } else {
    clearQueries();
    notice(write ? 'Applying changes…' : 'Loading filtering settings…');
  }
  try {
    const r = await window.LOOKOUT_CALL.call('x', 'adguard_filter', args, undefined, { long: true });
    if (v !== visit) return;
    if (queries && v.query !== args) return;
    if (!r?.ok) throw { code: r?.error };
    if (queries) {
      v.clearTimer = setTimeout(clearQueries, 30000);
      $('agResults').innerHTML = r.queries.slice(0, 50).map(q => row(`<span class="sen">${esc(q.domain)}</span>`,
        `${date(q.ts)}${q.client ? ` · <span class="sen">${esc(q.client)}</span>` : ''}`, q.blocked ? 'Blocked' : 'Not blocked')).join('') || 'No matching queries.';
      return;
    }
    if (!/^[a-f0-9]{64}$/i.test(r.rev) || !Array.isArray(r.rules) || !Array.isArray(r.lists)) throw new Error();
    $('agBody').innerHTML = content(r);
    v.s = r;
    v.stale = false;
    notice(action === 'refresh' && Number.isInteger(r.updated) ? `Lists updated: ${r.updated}` : write ? 'Changes saved.' : '');
  } catch (e) {
    if (v !== visit) return;
    const known = typeof e?.code === 'string' && Object.prototype.hasOwnProperty.call(errors, e.code);
    const message = known ? errors[e.code] : 'Could not confirm the result. Reload to check the current settings.';
    if (queries) { if (v.query === args) $('agResults').textContent = message; }
    else {
      if (action === 'status' || write && (!known || ['adguard_stale', 'adguard_unverified', 'adguard_readonly', 'adguard_unreachable', 'adguard_storage', 'adguard_busy'].includes(e.code))) v.stale = true;
      notice(message, true);
    }
  } finally {
    if (v === visit) {
      v.busy = false;
      $('agBody').disabled = !!v.stale;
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
  let args = { action }, warning = '';
  switch (action) {
    case 'status': break;
    case 'permission':
      if (s.managed) return;
      args.enabled = !s.editable;
      warning = args.enabled ? 'Anyone signed in to Lookout will be able to change protection, lists and custom rules and view recent queries. DNS routing will not change. Reconnecting resets access.' : 'Make this connection read-only? Existing filtering changes will remain.';
      break;
    case 'enable': case 'disable': case 'pause':
      args = { action: 'protection', enabled: action === 'enable' };
      if (action === 'pause') args.minutes = Number(value('agMinutes'));
      if (!args.enabled) warning = 'Stop protection for all devices using this DNS server' + (args.minutes ? ` for ${args.minutes} minutes?` : ' until you turn it back on?');
      break;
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
      args.url = value('agListUrl'); args.name = value('agName'); args.allow = value('agType') === 'allow';
      if (!/^https:\/\/[^/?#@\\\s]+(?:\/[^?#\s]*)?$/i.test(args.url)) return notice(errors.adguard_private, true);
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
  const dirty = (action !== 'rules' && $('agRules') && $('agRules').value !== s.rules.join('\n')) ||
    (action !== 'domain' && $('agDomain') && value('agDomain')) || (action !== 'add' && $('agListUrl') && (value('agListUrl') || value('agName')));
  if (dirty) warning += (warning ? '\n\n' : '') + 'Discard unsaved edits in other fields?';
  if (warning && !await window.LK.ask({
    title: action === 'permission' ? (args.enabled ? 'Allow filtering changes?' : 'Revoke filtering access?') : 'Confirm changes',
    body: warning, ok: action === 'permission' ? (args.enabled ? 'Allow changes' : 'Revoke access') : 'Continue',
    danger: ['remove','disable','rules'].includes(action)
  })) return;
  if (v === visit && s === v.s) return request(v, args);
}
function draw() {
  if (visit || !$('keybox').hidden) return;
  const v = visit = {}, root = $('agFilters');
  root.innerHTML = `<div class="agRow"><button class="linkbtn blue" data-go="settings">Back to Settings</button><h2>Ad blocking</h2><button id="agReload" class="btn2 ghost" data-ag="status">Reload</button></div>
    <div id="agNotice" role="status"></div><fieldset id="agBody" aria-label="Filtering settings"></fieldset>`;
  root.onclick = e => {
    const b = e.target.closest('[data-ag]');
    if (b) return act(v, b.dataset.ag);
  };
  root.onsubmit = e => { e.preventDefault(); return act(v, e.target.dataset.action); };
  return request(v, { action: 'status' });
}
function leave() {
  if (!visit) return;
  clearQueries();
  visit = null;
  const root = $('agFilters');
  root.onclick = root.onsubmit = null;
  root.replaceChildren();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) clearQueries(); });
window.addEventListener('pagehide', clearQueries);
window.LK_FILTERING = { draw, leave };
})();
