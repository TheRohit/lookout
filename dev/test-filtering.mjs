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
const editable = { ...state, grant_rev: 'e'.repeat(64), editable: true, rev: next };
replies.push(state);
await Promise.all([draw('lists'),draw('lists')]);
assert.deepEqual(calls, [{action:'status'}]);
assert.doesNotMatch(nodes.agBody.html,/data-ag="permission|data-ag="toggle|data-action="add/);
await click('permission');
assert.equal(calls.length,1);
confirmed = true;
replies.push(editable);
await click('status');
assert.match(nodes.agBody.html,/&lt;svg>/);
replies.push(editable);
await click('toggle:0');
assert.deepEqual(calls.at(-1),{action:'toggle',id:'opaque',enabled:true,rev:next});
nodes.agListUrl.value = 'https://user:secret@example.org/list';
await submit('add');
assert.equal(calls.length,3);
replies.push(editable);
await draw('rules');
nodes.agRules.value = 'é'.repeat(4100);
await submit('rules');
assert.equal(calls.length,4);
nodes.agRules.value = '||example.org^';
replies.push({ok:false,error:'adguard_stale', detail:'secret'});
await submit('rules');
assert.deepEqual(calls.at(-1), {action:'rules',rules:['||example.org^'],rev:next});
assert.equal(nodes.agRules.value,'||example.org^');
assert.doesNotMatch(nodes.agNotice.textContent,/secret/);
await submit('rules'); draw('rules');
confirmed = false;
await click('status');
assert.equal(calls.length,5);
assert.equal(nodes.agBody.disabled,false);
assert.equal(nodes.agRules.readOnly,true);
confirmed = true;
replies.push(editable,{ok:true,remaining_ms:10000,queries:[]});
await draw('queries');
assert.deepEqual(calls.at(-1),{action:'queries',search:''});
nodes.agSearch.value = 'example';
replies.push({ok:true,remaining_ms:23000,queries:[{domain:'<script>',client:'<test>',blocked:true,ts:1}]});
await submit('queries'); draw('queries');
assert.deepEqual(calls.at(-1),{action:'queries',search:'example'});
assert.match(nodes.agResults.html,/class="sen">&lt;script>/);
assert.doesNotMatch(nodes.agResults.html,/<test>/);
let finish;
replies.push(new Promise(resolve => { finish = resolve; }));
const pending = submit('queries');
leave();
assert.deepEqual(Object.keys(nodes),['agFilters']);
replies.push(editable);
await draw('lists');
finish({ok:true,remaining_ms:23000,queries:[{domain:'private',ts:1}]});
await pending;
assert.equal(nodes.agResults,undefined);
assert.equal(calls.length,10);
nodes.agListUrl.value = 'https://adguardteam.github.io/HostlistsRegistry/assets/filter_2.txt';
replies.push(editable); await submit('add');
assert.equal(calls.at(-1).allow, false);
assert.equal(calls.at(-1).name, 'AdAway Default Blocklist');
replies.push({...editable, updated:0, updates_confirmed:false}); await click('refresh');
assert.match(nodes.agNotice.textContent, /No updates confirmed/);
leave();
// A rejected request keeps the draft editable. A lost response can hide a save.
replies.push(editable);
await draw('rules');
nodes.agRules.value = '||draft.example^';
for (const failure of ['adguard_busy','adguard_unreachable','adguard_storage']) {
  replies.push({failure});
  const sent = calls.length;
  await submit('rules');
  assert.equal(calls.length,sent+1);
  assert.equal(nodes.agRules.value,'||draft.example^');
  assert.ok(!nodes.agRules.readOnly);
}
replies.push(Promise.reject({kind:'timeout'}));
await submit('rules');
assert.equal(nodes.agRules.value,'||draft.example^');
assert.equal(nodes.agRules.readOnly,true);
const sent = calls.length;
await submit('rules');
assert.equal(calls.length,sent);
leave();
// Policy revisions and drafts are independent of the filtering snapshot.
const device = { key:'c'.repeat(64), kind:'mac', name:'<phone>', identifier:'<mac>', configured:false,
  inherit:true, inherit_services:true, filtering:true, safe_search:false, safe_browsing:false, parental:false,
  blocked:['chat'], dns:'custom' };
const policies = { ok:true, managed:false, rev, skipped:2, devices:[device], services:[{id:'chat',name:'<chat>'}] };
replies.push(state);
await draw('devices');
await click('policies');
assert.equal(calls.at(-1).action, 'status');
assert.doesNotMatch(nodes.agBody.html, /data-ag="policies"/);
leave();
replies.push(editable, policies);
await draw('devices');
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
assert.equal(nodes.agDomain,undefined);
leave();

replies.push({...editable, managed:true}, {...policies,managed:true});
await draw('devices');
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

// A page change can overlap with a slow collector job. Both settings and
// device commands use the same queue, even after a rejected request.
{
  const starts = [], release = [];
  const w = {fetch: url => new Promise(resolve => {
    starts.push(url);
    release.push(status => resolve({ok:status === 200, status, json:async () => ({ok:status === 200})}));
  })};
  vm.runInNewContext(readFileSync(new URL('../router/www/call.js', import.meta.url),'utf8'),
    {window:w, URLSearchParams, setTimeout, clearTimeout});
  const {call} = w.LOOKOUT_CALL;
  const jobs = ['adguard_connection','adguard_filter','dns_provider'].map(op => call('x',op,{}));
  const done = Promise.allSettled(jobs);
  for (const status of [400,200,200]) {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(release.length,1);
    release.shift()(status);
  }
  assert.deepEqual((await done).map(r => r.status), ['rejected','fulfilled','fulfilled']);
  assert.deepEqual(starts.map(url => url.split('=').pop()), ['adguard_connection','adguard_filter','dns_provider']);
}

// Collector redraws preserve the draft. Only a server-confirmed MAC can
// receive a policy, and revocation must work without a status request.
{
  const handlers = {}, nodes = {}, sent = [], data = [], changes = [], model = {sites:true,adblock:{}};
  const el = id => nodes[id] ||= {replaceChildren() {}, querySelectorAll:()=>[], querySelector:()=>null};
  const w = {
    LOOKOUT_KIT: {$:el, esc:s=>String(s), toast() {}},
    LOOKOUT_CALL: {call:async (_,op,payload) => {
      assert.equal(op, 'adguard_filter');
      sent.push(JSON.parse(JSON.stringify(payload)));
      return data.shift();
    }},
    LK:{ask:async () => true, accessChanged:(l,r) => changes.push(r), refreshRecordRows(){}, D:()=>model}
  };
  vm.runInNewContext(readFileSync(new URL('../router/www/protection.js', import.meta.url),'utf8'),
    {window:w, document:{addEventListener:(key,fn) => handlers[key] = fn}});
  const api = w.LK_PROTECTION, mac = 'de:ad:be:ef:00:02', d = {mac,_c:{label:'Tablet'}};
  const matched = {...device,identifier:mac,inherit:false,inherit_services:true};
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const click = dns => handlers.click({target:{closest:()=>({dataset:{dns}})}});
  api.device(d,'controls');
  api.device(d,'activity','domains');
  assert.equal(sent.length,0);
  model.adblock.filterAccess = true;
  data.push({...policies,devices:[matched]});
  api.device(d,'controls');
  await tick();
  await handlers.change({target:{dataset:{dnsField:'parental'},checked:true}});
  api.device(d,'controls'); api.mount();
  assert.match(el('dnsDevice').innerHTML,/Unsaved changes/);
  assert.match(el('dnsDevice').innerHTML,/Custom/);
  for (const error of ['adguard_busy','adguard_unreachable']) {
    data.push({ok:false,error});
    await click('save'); await tick();
    assert.match(el('dnsDevice').innerHTML,/Unsaved changes/);
    assert.match(el('dnsDevice').innerHTML,/Try again|try again/);
  }
  api.device(d,'overview');
  data.push({...policies,devices:[matched]});
  api.device(d,'controls'); await tick();
  assert.match(el('dnsDevice').innerHTML,/Unsaved changes/);
  data.push({...policies,devices:[{...matched,parental:true}]});
  await click('save'); await tick();
  assert.deepEqual(sent.map(x=>x.action), ['policies','policy','policy','policies','policy']);
  assert.equal(sent.at(-1).parental,true);
  assert.equal(sent.at(-1).inherit_services,true);
  assert.equal(sent.at(-1).dns,'custom');
  assert.doesNotMatch(el('dnsDevice').innerHTML,/Unsaved changes/);
  data.push(policies);
  api.device({...d,mac:'de:ad:be:ef:00:04'},'controls');
  await tick();
  assert.match(el('dnsDevice').innerHTML,/Can’t identify/);
  assert.doesNotMatch(el('dnsDevice').innerHTML,/data-dns-field/);
  data.push({ok:false,error:'adguard_busy'});
  api.device(d,'activity','domains'); await tick();
  assert.match(api.domains(mac).scope,/Reload/);
  data.push(editable);
  await click('reload'); await tick();
  assert.match(api.domains(mac).row('example.org','2 lookups'),/Set rule/);
  api.settings({}, {state:'unavailable',url:'https://dns.lan',editable:true,grant_rev:next},false);
  assert.match(el('dnsSummary').innerHTML,/Revoke access/);
  data.push({ok:true,revoked:true,editable:false});
  await click('revoke'); await tick();
  assert.deepEqual(sent.slice(8),[{action:'permission',enabled:false,rev:next}]);
  assert.equal(changes[0].revoked,true);
}
console.log('DNS protection checks passed');
