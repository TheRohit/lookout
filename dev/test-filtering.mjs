// Exercise the public lifecycle and delegated events without a browser or DNS server.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const nodes = {}, calls = [], replies = [];
let confirmed = false;
function node(id) {
  return nodes[id] = { value: '', classList: { toggle() {} }, scrollIntoView() {},
    set innerHTML(html) {
      this.html = html;
      for (const [, key] of html.matchAll(/ id="(ag\w+)"/g)) node(key);
    },
    replaceChildren() {
      this.html = '';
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
    return replies.shift();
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
assert.equal(nodes.agBody.disabled, true);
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
leave();
console.log('Filtering view checks passed');
