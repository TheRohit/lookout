import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseState } from '../model/index.ts'
import { applyDelta, stateId } from './delta.ts'
import { createTransport } from './index.ts'

const home = { wifi: true }
const profile = { key: 'test', local: 'https://home.local' }
const mac = '02:00:5e:00:00:01'
const base = {
  schema: 2,
  ts: 100,
  interval_s: 2,
  router: { uptime_s: 10 },
  you: { mac },
  wan: { spark_down_mbps: [1, null, 2] },
  devices: [{ mac, flows: [['unchanged']], using: { apps: [['Music', 1]] } }],
  events: [[100, 'join', mac, 'Joined']],
}
const step = { delta: 1, from: '100-10', to: '102-12', set: { ts: 102 }, merge: { router: { uptime_s: 12 } } }

test('all recorded collector patches reconstruct the exact snapshot without mutating the last one', async () => {
  const fixture = new URL('../../../tests/fixtures/delta/steps.json', import.meta.url)
  const steps = JSON.parse(readFileSync(fixture, 'utf8'))
  let i = 0
  const client = createTransport(profile, {
    fetch: async (url) => {
      const { full, delta } = steps[i]
      if (i) assert.equal(new URL(url).searchParams.get('since'), stateId(steps[i - 1].full))
      return Response.json(delta || full)
    },
  })
  let held = (await client.state(home)).raw
  for (i = 1; i < steps.length; i++) {
    const { raw } = await client.state(home)
    assert.ok(held && raw)
    assert.deepEqual(raw, steps[i].full)
    assert.deepEqual(held, steps[i - 1].full)
    if (i === 1) {
      assert.equal(raw.caps, held.caps)
      assert.equal((raw.devices as unknown[])[0], (held.devices as unknown[])[0])
    }
    held = raw
  }
})

test('whole private device replacement, gaps and event removal survive normalization', () => {
  const raw = applyDelta(base, {
    ...step,
    lists: { devices: { set: { [mac]: { mac, private: true } } } },
    del: ['events'],
  })
  assert.ok(raw)
  assert.equal(raw.you, base.you)
  assert.equal(raw.wan, base.wan)
  assert.deepEqual(raw.devices, [{ mac, private: true }])
  assert.equal('events' in raw, false)
  const current = parseState(raw)
  assert.deepEqual(current.spark, [1, null, 2])
  assert.deepEqual(current.devices[0].apps, [])
  assert.equal(current.devices[0].private, true)
  assert.deepEqual(parseState(base).devices[0].apps, ['Music'])
})

test('reject ambiguous lists, unsafe patches and mismatched document identities', () => {
  const sub = (flows: unknown) => ({ sub: { [mac]: { flows } } })
  const invalidLists = [
    { set: { [mac]: { mac: 'other' } } },
    { order: [mac, mac] },
    { order: ['missing'] },
    { merge: { missing: { name: 'test' } } },
    { order: [], ...sub({ 0: [] }) },
    { sub: { [mac]: { unknown: {} } } },
    sub({ 1: [] }),
    sub({ '00': [] }),
    sub({ length: 0 }),
    sub([]),
    { merge: { [mac]: JSON.parse('{"__proto__":{"hidden":true}}') } },
  ]
  for (const devices of invalidLists) assert.equal(applyDelta(base, { ...step, lists: { devices } }), null)
  for (const wrong of [
    { to: '999-12' },
    { from: '100-9' },
    { delta: 2 },
    { del: ['you'] },
    { merge: { you: { mac: 'other' } } },
    { merge: { wan: [] } },
    { lists: { events: { order: [] } } },
    { set: JSON.parse('{"__proto__":{"hidden":true}}') },
  ])
    assert.equal(applyDelta(base, { ...step, ...wrong }), null)
})

function scripted(replies: Response[]) {
  const queries: string[] = []
  const client = createTransport(profile, {
    fetch: async (url) => {
      queries.push(new URL(url).search)
      return replies.shift()!
    },
  })
  return { client, queries }
}

test('204 works without ETags and a delta advances the events revision used by slim snapshots', async () => {
  const { events, ...slim } = base
  const { client, queries } = scripted([
    Response.json(base),
    new Response(null, { status: 204 }),
    Response.json({ ...step, ev: 'current' }, { headers: { ETag: '"two"', 'X-Lookout-Delta': '1' } }),
    Response.json({ ...slim, ts: 108 }, { headers: { 'X-Lookout-Ev': 'current' } }),
    Response.json({ ...slim, ts: 110 }),
    Response.json(base),
  ])
  await client.state(home)
  assert.equal((await client.state(home)).raw, null)
  assert.equal((await client.state(home)).raw?.ts, 102)
  assert.deepEqual((await client.state(home)).raw?.events, events)
  assert.equal((await client.state(home)).raw?.events, undefined)
  await client.state({ ...home, force: true })
  assert.deepEqual(queries, [
    '?op=state&fast=1',
    '?op=state&since=100-10',
    '?op=state&since=100-10',
    '?op=state&rev=two&ev=current&since=102-12',
    '?op=state&ev=current&since=108-10',
    '?op=state',
  ])
})

test('a mismatched patch retries once without any revisions, never looping on a broken endpoint', async () => {
  const mismatch = { ...step, from: '100-0' }
  const { client, queries } = scripted([
    Response.json(base, { headers: { ETag: '"start"', 'X-Lookout-Ev': 'old' } }),
    Response.json(mismatch),
    Response.json(base),
    Response.json(mismatch),
    Response.json(step),
    Response.json(base),
  ])
  await client.state(home)
  assert.deepEqual((await client.state(home)).raw, base)
  await assert.rejects(client.state(home), { code: 'invalid' })
  await client.state(home)
  assert.deepEqual(queries, [
    '?op=state&fast=1',
    '?op=state&rev=start&ev=old&since=100-10',
    '?op=state',
    '?op=state&since=100-10',
    '?op=state',
    '?op=state&fast=1',
  ])
})

test('handoff, revocation and reset each discard the previous route’s baseline', async () => {
  const remote = 'https://home.test.ts.net'
  const pairedKeys = { [profile.local]: 'local-pair', [remote]: 'remote-pair' }
  const requests: string[] = []
  const client = createTransport(
    { ...profile, pairedKeys, tailscale: remote },
    {
      fetch: async (url, { headers }) => {
        requests.push(headers.Cookie + new URL(url).search)
        if (requests.length === 3) return Response.json({ error: 'key' }, { status: 401 })
        return Response.json(base)
      },
    },
  )
  await client.state(home)
  await client.state({ wifi: false })
  await assert.rejects(client.state({ wifi: false }), { code: 'key' })
  await client.state({ wifi: false })
  client.reset()
  await client.state({ wifi: false })
  assert.deepEqual(requests, [
    'lookout_key=local-pair?op=state&fast=1',
    'lookout_key=remote-pair?op=state&fast=1',
    'lookout_key=remote-pair?op=state&since=100-10',
    'lookout_key=remote-pair?op=state&fast=1',
    'lookout_key=remote-pair?op=state&fast=1',
  ])
})

test('refresh the viewer identity periodically even while patches keep arriving', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_700_000_000_000 })
  for (const [you, interval] of [
    [{}, 30_000],
    [{ mac }, 300_000],
  ] as const) {
    const { client, queries } = scripted([
      Response.json({ ...base, you }),
      Response.json(step),
      Response.json(base),
    ])
    await client.state(home)
    t.mock.timers.tick(interval - 1)
    await client.state(home)
    t.mock.timers.tick(1)
    await client.state(home)
    assert.deepEqual(queries, ['?op=state&fast=1', '?op=state&since=100-10', '?op=state'])
  }
})
