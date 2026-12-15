// Exercise the public lifecycle and delegated events without a browser or DNS server.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const nodes = {}, calls = [], replies = [];
let confirmed = false;
function node(id) {
  return nodes[id] = { value: '', checked:false, focus() {}, classList: { toggle() {} }, scrollIntoView() {},
    querySelectorAll(selector) { return [selector.startsWith('button') ? nodes.agMinutes : nodes.agRules].filter(Boolean); },
    set innerHTML(html) {
      this.html = html;
      for (const [, key, attrs] of html.matchAll(/ id="(ag\w+)"([^>]*)/g)) node(key).checked = attrs.includes('checked');
    },
    replaceChildren() {
      this.html = '';
      if (id !== 'agFilters') return;
      for (const key of Object.keys(nodes)) if (key !== id) delete nodes[key];
    }
  };
}
const root = node('agFilters');
const window = {
  addEventListener() {},
  LOOKOUT_KIT: { $: id => id === 'keybox' ? {hidden:true} : nodes[id], esc: s => s.replaceAll('<', '&lt;') },
  LOOKOUT_CALL: { call(endpoint, op, args, query, options) {
    calls.push(JSON.parse(JSON.stringify(args)));
    assert.equal(endpoint, 'x'); assert.equal(op, 'adguard_filter');
    assert.equal(query, undefined); assert.equal(options.long, true);
    const r = replies.shift();
    if (r?.failure) throw {code:r.failure};
    return r;
  } },
  LK: {ask: async () => confirmed}
};
vm.runInNewContext(readFileSync(new URL('../router/www/filtering.js', import.meta.url), 'utf8'), { window, TextEncoder, document: window, setTimeout, clearTimeout });
const { draw, leave } = window.LK_FILTERING;
const click = ag => root.onclick({ target: { closest: () => ({ dataset: { ag } }) } });
const submit = action => root.onsubmit({ preventDefault() {}, target: { dataset: { action } } });
const rev = 'a'.repeat(64), next = 'b'.repeat(64);
const state = { ok: true, managed: false, editable: false, rev, protection: true, filtering: true,
  lists: [{ name: '<svg>', id: 'opaque', allow: true, enabled: false, count: 12 }], rules: [] };
const editable = { ...state, editable: true, rev: next };
replies.push(state);
await Promise.all([draw(), draw()]); draw();
assert.deepEqual(calls, [{ action: 'status' }]);
assert.match(nodes.agBody.html, /&lt;svg>/);
assert.doesNotMatch(nodes.agBody.html, /data-ag="toggle|data-action="add/);
await click('permission');
assert.equal(calls.length, 1);
confirmed = true;
replies.push(editable);
await click('permission');
assert.deepEqual(calls.at(-1), { action: 'permission', rev, enabled: true });
replies.push(editable);
await click('toggle:0');
assert.deepEqual(calls.at(-1), { action: 'toggle', id: 'opaque', enabled: true, rev: next });
nodes.agMinutes.value = '30';
replies.push(editable);
await click('pause');
assert.deepEqual(calls.at(-1), { action: 'protection', enabled: false, minutes: 30, rev: next });
nodes.agListUrl.value = 'https://user:secret@example.org/list';
await submit('add');
nodes.agListUrl.value = '';
nodes.agRules.value = 'é'.repeat(4100);
await submit('rules');
assert.equal(calls.length, 4);
nodes.agRules.value = '||example.org^';
replies.push({ ok: false, error: 'adguard_stale', detail: 'secret' });
await submit('rules');
assert.deepEqual(calls.at(-1), { action: 'rules', rules: ['||example.org^'], rev: next });
assert.equal(nodes.agRules.value, '||example.org^');
assert.doesNotMatch(nodes.agNotice.textContent, /secret/);
await submit('rules'); draw();
assert.equal(calls.length, 5);
confirmed = false;
await click('status');
assert.equal(calls.length, 5);
assert.equal(nodes.agBody.disabled, false);
assert.equal(nodes.agRules.readOnly, true);
assert.equal(nodes.agMinutes.disabled, true);
confirmed = true;
replies.push(editable);
await click('status');
nodes.agSearch.value = 'example';
replies.push({ ok: true, queries: [{ domain: '<script>', client: '<test>', blocked: true, ts: 1 }] });
await submit('queries'); draw();
assert.deepEqual(calls.at(-1), { action: 'queries', search: 'example' });
assert.match(nodes.agResults.html, /class="sen">&lt;script>/);
assert.doesNotMatch(nodes.agResults.html, /<test>/);
let finish;
replies.push(new Promise(resolve => { finish = resolve; }));
const pending = submit('queries');
leave();
assert.deepEqual(Object.keys(nodes), ['agFilters']);
replies.push(state);
await draw();
finish({ ok: true, queries: [{ domain: 'private', ts: 1 }] });
await pending;
assert.equal(nodes.agResults, undefined);
assert.equal(calls.length, 9);
for (const enabled of [true,false]) {
  if (!enabled) { replies.push(editable); await click('status'); }
  replies.push({ok:true, permission_saved:true, status_unavailable:true, editable:enabled});
  await click('permission');
  assert.equal(nodes.agBody.html, '');
  assert.match(nodes.agNotice.textContent, enabled ? /Access granted/ : /Access revoked/);
}
replies.push(editable); await click('status');
nodes.agListUrl.value = 'https://adguardteam.github.io/HostlistsRegistry/assets/filter_2.txt';
replies.push(editable); await submit('add');
assert.equal(calls.at(-1).allow, false);
assert.equal(calls.at(-1).name, 'AdAway Default Blocklist');
replies.push({...editable, updated:0, updates_confirmed:false}); await click('refresh');
assert.match(nodes.agNotice.textContent, /No updates confirmed/);
leave();
// Policy revisions and drafts are independent of the filtering snapshot.
const device = { key:'c'.repeat(64), kind:'mac', name:'<phone>', identifier:'<mac>', configured:false,
  inherit:true, inherit_services:true, filtering:true, safe_search:false, safe_browsing:false, parental:false,
  blocked:['chat'], dns:'custom' };
const policies = { ok:true, managed:false, rev, skipped:2, devices:[device], services:[{id:'chat',name:'<chat>'}] };
replies.push(state);
await draw();
await click('policies');
assert.equal(calls.at(-1).action, 'status');
assert.doesNotMatch(nodes.agBody.html, /data-ag="policies"/);
leave();
replies.push(editable, policies);
await draw();
nodes.agDomain.value = 'keep.example';
await click('policies');
assert.deepEqual(calls.at(-1), {action:'policies'});
assert.match(nodes.agDevices.html, /class="sen">&lt;phone> · &lt;mac>/);
await click('device:0');
assert.match(nodes.agDevices.html, /&lt;chat>/);
assert.match(nodes.agDevices.html, /agUpstream" disabled/);
nodes.agUpstream.value = 'google_doh';
nodes.agP_filtering.checked = nodes.agP_service0.checked = false;
root.oninput({target:{closest:()=>true}});
confirmed = false;
const before = calls.length;
await click('devices');
await click('policies');
await click('status');
await submit('policy');
assert.equal(calls.length, before);
confirmed = true;
replies.push({failure:'adguard_stale'}, {...policies,rev:next});
await submit('policy');
assert.deepEqual(calls.at(-2), {action:'policy',rev,key:device.key,inherit:true,inherit_services:true,
  filtering:true,safe_search:false,safe_browsing:false,parental:false,blocked:['chat'],dns:'custom'});
assert.deepEqual(calls.at(-1), {action:'policies'});
assert.match(nodes.agPolicyNotice.textContent,/Not saved/);
assert.equal(nodes.agDomain.value,'keep.example');
leave();

replies.push({...editable, managed:true}, {...policies,managed:true});
await draw();
await click('policies');
await click('device:0');
assert.match(nodes.agDevices.html, /agUpstream" disabled/);
await click('devices');
await click('device:new');
assert.ok(nodes.agFilterOptions.disabled && nodes.agServiceOptions.hidden && nodes.agP_filtering.checked);
const loaded = calls.length;
for (const id of ['-bad','1bad','Upper','bad-','x'.repeat(64),'10.0.0.1']) {
  nodes.agClient.value = id;
  await submit('policy');
}
assert.equal(calls.length,loaded);
nodes.agClient.value = 'my-phone';
nodes.agP_inherit.checked = nodes.agP_inherit_services.checked = false;
root.oninput({target:{closest:()=>true}});
assert.ok(!nodes.agFilterOptions.disabled && !nodes.agServiceOptions.hidden);
nodes.agP_parental.checked = nodes.agP_service0.checked = true;
nodes.agUpstream.value = 'google_doh';
replies.push({...policies,managed:true,rev:next});
await submit('policy');
assert.deepEqual(calls.at(-1), {action:'policy',rev,client_id:'my-phone',inherit:false,inherit_services:false,
  filtering:true,safe_search:false,safe_browsing:false,parental:true,blocked:['chat'],dns:'google_doh'});
replies.push(new Promise(resolve => { finish = resolve; }));
const loading = click('policies');
leave();
finish(policies);
await loading;
assert.deepEqual(Object.keys(nodes), ['agFilters']);
console.log('Filtering view checks passed');
