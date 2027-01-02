import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demoState } from './demo.ts'
import { parseState } from './index.ts'
import { savedConnections, openConnections, filterConnections } from './device-connections.ts'

const mac = '02:00:5e:00:00:01'
const flows = [['music.test', 'tcp', 443, 0, 'Music'], ['updates.test', 'udp', 123, 42], {}, null]
const saved = [1234, 'Music', 'music.test', '203.0.113.7', 'udp', 443, 10, 13]

test('device connections respect privacy, offline status, recording and byte availability', () => {
  const snapshot = parseState({
    ts: 1700000000,
    schema: 2,
    interval_s: 2,
    wan: {},
    router: {},
    devices: [{ mac, flows, private: true }],
    offline: [{ mac, flows }],
    days: [null, '2026-01-01', 'hello'],
    caps: { flows: { ok: true }, flow_bytes: { ok: false } },
  })
  assert.deepEqual(snapshot.devices[0].connections, [])
  assert.deepEqual(snapshot.offline[0].connections, [])
  assert.deepEqual(snapshot.savedDays, ['2026-01-01'])
  assert.equal(snapshot.flowBytes, false)
  assert.deepEqual(
    openConnections(flows, false).map((r) => r.bytes),
    [null, null],
  )
  const rows = openConnections(flows, true)
  assert.deepEqual(
    rows.map((r) => r.bytes),
    [0, 42],
  )
  assert.deepEqual(filterConnections(rows, ' mUSIc '), [rows[0]])
  assert.deepEqual(filterConnections(rows, '123'), [rows[1]])
  assert.equal(rows[1].protocol, 'UDP')
})

test('legacy day records never expose client addresses as remote destinations', () => {
  const read = (record: object) => savedConnections({ dev: { [mac]: { flw: [saved], ...record } } }, mac)
  const [legacy] = read({ dst2: true })
  assert.equal(legacy.destination, 'music.test')
  assert.equal(legacy.ip, '')
  assert.equal(filterConnections([legacy], '203.0.113.7').length, 0)
  const [current] = read({ dst2: true, remote_flows: true })
  assert.equal(current.bytes, 23)
  assert.equal(current.ip, '203.0.113.7')
})

test('saved samples are scoped by MAC and shown newest first, with malformed rows skipped', () => {
  const flw = [saved, null, [], {}, [5678, '', '', '203.0.113.9', 'tcp', 443, 10, 0]]
  const raw = { dev: { [mac]: { flw } } }
  assert.deepEqual(savedConnections(raw, 'other'), [])
  assert.deepEqual(
    savedConnections(raw, mac).map((r) => r.destination),
    ['203.0.113.9', 'music.test'],
  )
  assert.deepEqual(savedConnections({ dev: [] }, mac), [])
})

test('demo live connections agree with the apps shown on the device overview', () => {
  const snapshot = demoState()
  const active = snapshot.devices.filter((d) => d.using?.active.length)
  assert.ok(active.length > 0)
  for (const device of active) {
    const live = openConnections(device.connections, snapshot.flowBytes)
    for (const app of device.using!.active)
      assert.equal(live.filter((row) => row.app === app.name).length, app.open)
  }
})
