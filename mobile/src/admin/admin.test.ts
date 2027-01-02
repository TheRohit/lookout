import test from 'node:test'
import assert from 'node:assert/strict'
import { demoState } from '../model/index.ts'
import { editDemo, parseAdmin } from './state.ts'
import { deviceList } from './filter.ts'
import { parseDestinations, parseDiagnostics, parseUpdate } from './reports.ts'

test('demo controls update the demo only and search excludes private app data', () => {
  const original = demoState()
  const d = original.devices[0],
    mac = d.mac
  const renamed = editDemo(original, { op: 'rename', body: { mac, name: 'North' } })
  const blocked = editDemo(renamed, { op: 'block', body: { mac } })
  const hidden = editDemo(blocked, { op: 'device_privacy', body: { mac, enabled: true } })
  assert.equal(deviceList(hidden.devices, 'Blocked', 'Name', 'Nor')[0].name, 'North')
  assert.equal(deviceList(hidden.devices, 'Online', 'Traffic', d.apps[0]).length, 0)
  assert.equal(original.devices[0].blocked, false)
  assert.notEqual(original.devices[0].name, 'North')
  const allow = editDemo(original, { op: 'adblock_allow', body: { domain: 'test.example', allow: true } })
  assert.ok(allow.admin.protection?.allow.includes('test.example'))
  assert.ok(!original.admin.protection?.allow.includes('test.example'))
  assert.equal(editDemo(allow, { op: 'features', body: { per_device_domains: true } }).admin.domains, true)
})
test('access points and missing probes do not expose router-only actions', () => {
  const data = {
    adblock: { on: true, managed: true },
    caps: { block: { ok: true } },
    features: { per_device_domains: true },
  }
  assert.deepEqual(parseAdmin({ ...data, setup: { topology: 'ap' } }), {
    storage: null,
    ownsBlocker: false,
    block: false,
    vpn: false,
    protection: null,
    domains: null,
    performance: null,
    dns: null,
    mapMissing: false,
    updates: null,
  })
  assert.equal(parseAdmin({}).block, false)
  assert.equal(parseAdmin({ ...data, caps: { adblock: { ok: false } } }).protection, null)
})
test('reports parse only display fields and discard destination secrets and raw errors', () => {
  const parsed = parseDestinations({
    sinks: [
      {
        label: 'Archive',
        url: 'private',
        token: 'private',
        status: { err: 'private', last_ok: 102, fails: 3 },
      },
    ],
  })
  assert.equal(parsed[0].failures, 3)
  assert.ok(!JSON.stringify(parsed).includes('private'))
  assert.deepEqual(parseDiagnostics({ checks: {} }), [])
  assert.throws(() => parseDestinations({}))
})

test('demo VPN assignments and removals update the device and count together', () => {
  const original = demoState()
  const tunnel = original.vpn[0]
  const device = original.devices.find((d) => !d.tunnelId)!
  const { mac } = device
  const assign = { op: 'vpn_device', body: { mac, via: tunnel.id } } as const
  const blocked = { ...original, vpn: [{ ...tunnel, state: 'needs_firewall' }] }
  assert.equal(editDemo(blocked, assign), blocked)
  const restricted = { ...original, admin: { ...original.admin, vpn: false } }
  assert.equal(editDemo(restricted, assign), restricted)
  const edited = editDemo(original, assign)
  assert.equal(edited.vpn[0].count, tunnel.count! + 1)
  assert.equal(edited.devices.find((d) => d.mac === mac)?.vpn, tunnel.name)
  assert.equal(device.tunnelId, null)
  const removed = editDemo(edited, { op: 'vpn_device', body: { mac } })
  assert.equal(removed.vpn[0].count, tunnel.count)
  assert.equal(removed.devices.find((d) => d.mac === mac)?.tunnelId, null)
})

const update = {
  current: '2.9.4',
  latest: '2.10.0',
  newer: true,
  status: 'ok',
  checked: 1234,
  install: { can: true },
}
const job = { id: 'u1', from: update.current, to: update.latest, done: false }

test('only valid newer releases approved by the router can be installed', () => {
  const ready = parseUpdate(update)
  assert.equal(ready.canInstall, true)
  assert.equal(ready.latest, update.latest)
  assert.equal(ready.status, 'Update available')
  assert.equal(ready.checked, 1234)
  assert.equal(ready.reason, null)
  for (const change of [
    { latest: update.current },
    { latest: '2.9.3' },
    { latest: '2.10.0\nunsafe' },
    { newer: false },
    { newer: 'true' },
    { status: 'never' },
    { install: undefined },
    { install: { can: 'true' } },
    { install: { can: true, job: {} } },
  ]) {
    assert.equal(parseUpdate({ ...update, ...change }).canInstall, false)
  }
  const stale = parseUpdate({ ...update, status: 'error' })
  assert.equal(stale.status, 'Last check failed')
  assert.equal(stale.canInstall, false)
  assert.equal(stale.canCheck, true)
  assert.equal(parseUpdate({ current: 'dev', status: 'dev' }).canCheck, false)
  assert.equal(parseUpdate({ current: '2.0.0', status: 'never' }).canCheck, true)
  assert.match(parseUpdate({ ...update, install: { can: false, why: 'setup' } }).reason!, /setting up/)
  assert.match(parseUpdate({ ...update, install: { can: false, why: 'kind' } }).reason!, /manual/)
  assert.throws(() => parseUpdate({}))
})

test('notes are bounded plain text for the target release only', () => {
  const notes = [
    { version: '2.9.9', intro: 'Older changes' },
    {
      version: update.latest,
      intro: ' **Highlights**  ',
      sections: [
        { p: 'First\nparagraph', items: ['Next change', false, {}, 'x'.repeat(500)] },
        { items: Array(20).fill('More changes') },
      ],
    },
  ]
  const result = parseUpdate({ ...update, notes })
  assert.deepEqual(result.notes.slice(0, 3), ['Highlights', 'First paragraph', 'Next change'])
  assert.equal(result.notes[3].length, 400)
  assert.equal(result.notes.length, 12)
  assert.deepEqual(parseUpdate({ ...update, notes, newer: false }).notes, [])
  assert.deepEqual(parseUpdate({ ...update, notes: {} }).notes, [])
})

test('an active installation blocks other actions even after VERSION changes', () => {
  const steps = [{ id: 'start', status: 'running', tech: 'private' }]
  const install = { can: true, job: { ...job, steps } }
  const active = parseUpdate({ ...update, install })
  assert.equal(active.running, true)
  assert.equal(active.canCheck, false)
  assert.equal(active.canInstall, false)
  assert.equal(active.job?.step, 'Restarting Lookout')
  assert.equal(active.job?.failure, null)
  assert.equal(parseUpdate({ ...update, current: job.to, install }).status, 'Installing update')
  const finished = parseUpdate({
    ...update,
    current: job.to,
    newer: false,
    install: { job: { ...job, done: true, ok: true } },
  })
  assert.equal(finished.job?.to, finished.current)
  assert.equal(finished.job?.ok, true)
  assert.equal(finished.status, 'Up to date')
  assert.equal(finished.canCheck, true)
  assert.equal(finished.running, false)
})

test('watch an installation even before the router can supply the complete job', () => {
  for (const install of [{ can: false, why: 'running' }, { job: { done: false } }]) {
    const result = parseUpdate({ ...update, install })
    assert.equal(result.running, true)
    assert.equal(result.job, null)
    assert.equal(result.canCheck, false)
    assert.equal(result.canInstall, false)
  }
})

test('rollback requires the previous version and failures exclude sensitive output', () => {
  const install = {
    can: true,
    job: {
      ...job,
      done: true,
      ok: false,
      rolled_back: true,
      error: 'start',
      tail: ['private'],
      reason: 'private',
      steps: [{ tech: 'private' }],
    },
  }
  const failed = parseUpdate({ ...update, install, command: 'private' })
  assert.equal(failed.status, 'Previous version restored')
  assert.match(failed.job!.failure!, /start/)
  assert.equal(failed.canInstall, true)
  assert.ok(!JSON.stringify(failed).includes('private'))
  assert.equal(parseUpdate({ ...update, install, current: '2.9.5' }).status, 'Installation failed')
  assert.equal(parseUpdate({ ...update, install, latest: '2.11.0' }).status, 'Update available')
})

test('recognized manufacturers are searchable and private devices stay out of brand search', () => {
  const { devices } = demoState()
  assert.equal(deviceList(devices, 'All', 'Name', 'APPLE')[0].name, 'Studio laptop')
  const hidden = devices.map((device) => ({ ...device, private: true }))
  assert.deepEqual(deviceList(hidden, 'All', 'Name', 'Apple'), [])
})

test('sync logos are scoped by service and hostname without keeping the address', () => {
  const parsed = parseDestinations({
    sinks: [
      { type: 'metrics' },
      { type: 'libsql', host: 'private.turso.io' },
      { type: 'libsql', host: 'private-notturso.tech' },
      { type: 'webhook', host: 'private.turso.io' },
    ],
  })
  assert.deepEqual(
    parsed.map((s) => s.mark),
    ['prometheus', 'turso', null, null],
  )
  assert.ok(!JSON.stringify(parsed).includes('private'))
})

test('last seen orders online first, then known times and never exposes private times', () => {
  const d = demoState().devices[0]
  const rows = [
    { ...d, online: false, private: true, lastSeen: 999 },
    { ...d, online: false, lastSeen: 1 },
    { ...d, online: true },
    { ...d, online: false, lastSeen: 10 },
    { ...d, online: false, lastSeen: null },
  ]
  assert.deepEqual(deviceList(rows, 'All', 'Last seen', ''), [rows[2], rows[3], rows[1], rows[0], rows[4]])
})

test('router preferences respect capability, AP role and read-only DNS providers', () => {
  const raw = {
    features: { performance: false },
    dns: { upstream: { provider: 'custom', editable: false } },
    caps: { geo: { ok: false, why: 'geo_db_missing' } },
  }
  const a = parseAdmin(raw)
  assert.equal(a.mapMissing, true)
  assert.deepEqual(a.dns, { provider: 'custom', editable: false })
  assert.equal(a.performance, false)
  assert.equal(parseAdmin({ ...raw, setup: { topology: 'ap' } }).dns, null)
  assert.equal(parseAdmin({ dns: { upstream: { provider: 'unknown', editable: true } } }).dns, null)
  const d = demoState()
  assert.equal(
    editDemo(d, { op: 'dns_provider', body: { provider: 'cloudflare' } }).admin.dns?.provider,
    'cloudflare',
  )
  assert.equal(d.admin.dns?.provider, 'isp')
})
