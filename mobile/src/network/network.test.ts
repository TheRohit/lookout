/// <reference types="node" />
import test from 'node:test'
import assert from 'node:assert/strict'
import { demoState } from '../model/demo.ts'
import { parseState } from '../model/index.ts'
import { branches, groupRadios } from './graph.ts'
import { services, destinations, resourceHistory, serviceMeterRatio } from './reports.ts'

const base = { schema: 2, interval_s: 2, ts: 1789911601, wan: {}, router: {} }
test('demo radio and VPN assignments match live devices and split traffic', () => {
  const d = demoState()
  assert.equal(d.sparkUp?.at(-1), d.upMbps)
  assert.equal(d.flows.length, 6)
  assert.equal(d.vpn[0].count, d.devices.filter((item) => item.tunnelId === d.vpn[0].id).length)
  assert.equal(d.performance.used, 235000000)
  assert.deepEqual(
    branches(d).map((group) => group.devices.length),
    [6, 2],
  )
})
test('flow lists protect private owners, respect capability gates and keep newest first', () => {
  const raw = {
    ...base,
    devices: [{ mac: '01:02:03:04:05:06', ip4: '10.0.0.1', private: true }],
    feed: [
      [1, '10.0.0.2', 'old', 'tcp', 443, 0],
      [2, '10.0.0.1', 'private', 'tcp', 443, 300],
      [3, '10.0.0.3', 'new', 'udp', 53, 1],
    ],
  }
  assert.deepEqual(
    parseState(raw).flows.map((f) => [f.destination, f.bytes]),
    [
      ['new', 1],
      ['old', 0],
    ],
  )
  assert.equal(parseState({ ...raw, caps: { flow_bytes: { ok: false } } }).flows[0].bytes, null)
  assert.deepEqual(parseState({ ...raw, setup: { topology: 'ap' } }).flows, [])
})
test('topology handles missing parents, cycles and network nodes with two IDs', () => {
  const data = parseState({
    ...base,
    nodes: [
      { id: 'z', ap_id: 'east', parent: { node: 'west' } },
      { id: 'west', parent: { node: 'east' } },
      { id: 'other', parent: { node: 'missing' } },
    ],
  })
  assert.deepEqual(
    branches(data).map((row) => row.node.id),
    ['self', 'east', 'west', 'other'],
  )
})
test('destination periods respect calendar gaps, unknown locations and current estimates', () => {
  const data = {
    days: {
      '2026-12-01': { geo: { v: 2, c: { IN: 50 } } },
      '2026-12-17': { geo: { v: 2, c: { US: 10, '?N': 2 } } },
      '2026-12-18': { geo: { v: 2, c: { US: 6, '?M': 7, SG: -2 } } },
    },
    now: { c: { DE: 5 } },
  }
  assert.equal(destinations(data, 0).total, 5)
  assert.equal(destinations(data, 1).total, 13)
  assert.deepEqual(destinations(data, 7).countries, [
    { name: 'US', size: 16 },
    { name: '--', size: 9 },
  ])
  assert.equal(destinations(data, 30).total, 75)
})
test('performance keeps missing readings separate from measured zero', () => {
  assert.deepEqual(services({ v: 1, pending: true }), [])
  const rows = services({
    v: 1,
    groups: [
      { id: 'wifi', cpu_pct: 0, n: 1 },
      { id: 'svc:abc', mem_bytes: 17 },
    ],
  })
  assert.deepEqual(
    rows.map((r) => [r.name, r.cpu, r.memory]),
    [
      ['Wi-Fi', 0, null],
      ['abc', null, 17],
    ],
  )
})
test('the busiest service retains its actual CPU share while memory compares bytes', () => {
  assert.equal(serviceMeterRatio('cpu', 6.2, 6.2), 0.062)
  assert.equal(serviceMeterRatio('cpu', 6.2, 98), 0.062)
  assert.equal(serviceMeterRatio('cpu', 0, 0), 0)
  assert.equal(serviceMeterRatio('cpu', 100, 100), 1)
  assert.equal(serviceMeterRatio('memory', 12e6, 48e6), 0.25)
  assert.equal(serviceMeterRatio('memory', 0, 0), 0)
})

test('service history preserves gaps and converts units', () => {
  const data = { hist: { h: { t: [60, 180], sec: 60, cpu: [0, 87], mem: [0, 512] } } }
  const range = resourceHistory(data, 'h', 1024 * 1024)
  assert.deepEqual(range?.cpu.slice(-3), [0, null, 8.7])
  assert.deepEqual(range?.memory.slice(-3), [0, null, 50])
  assert.equal(resourceHistory(data, 'd', 1024), null)
})
test('same-band devices belong to one radio on their own access point, never to every radio', () => {
  const data = parseState({
    ...base,
    nodes: [
      { id: 'self', self: true },
      { id: 'box', ap_id: 'east' },
    ],
    radios: [
      { id: 'r0', band: '5' },
      { id: 'r0', band: '5', node: 'east' },
      { id: 'r1', band: '5', node: 'east' },
    ],
    devices: [
      {},
      { node: 'east', radio: 'r0' },
      { node: 'east', radio: 'r1' },
      { node: 'east' },
      { radio: 'missing' },
    ].map((link, i) => ({ mac: '02:00:00:00:00:0' + i, link: { type: 'wifi', band: '5', ...link } })),
  })
  const grouped = groupRadios(data.radios, data.devices)
  assert.deepEqual(
    branches(data).map((group) => group.devices.length),
    [2, 3],
  )
  assert.deepEqual(
    grouped
      .get(null)
      ?.byId.get('r0')
      ?.map((d) => d.mac),
    ['02:00:00:00:00:00'],
  )
  assert.deepEqual(
    grouped
      .get('east')
      ?.byId.get('r0')
      ?.map((d) => d.mac),
    ['02:00:00:00:00:01'],
  )
  assert.deepEqual(
    grouped
      .get('east')
      ?.byId.get('r1')
      ?.map((d) => d.mac),
    ['02:00:00:00:00:02'],
  )
})
test('service detail uses the selected group’s samples and only known process fields', () => {
  const data = {
    v: 1,
    groups: [
      {
        id: 'wifi',
        top: [
          { pid: 7, name: 'hostapd', cpu_pct: 0, mem_bytes: 345, args: 'excluded' },
          { pid: 7, name: 'duplicate' },
          { pid: 0, name: 'invalid' },
        ],
      },
    ],
    hist: { h: { sec: 60, t: [60, 180], cpu: [200, 400], mem: [0, 0], g: { wifi: [5, 0] } } },
  }
  assert.deepEqual(services(data)[0].top, [{ pid: 7, name: 'hostapd', cpu: 0, memory: 345 }])
  assert.deepEqual(resourceHistory(data, 'h', 100, 'wifi')?.cpu.slice(-3), [0.5, null, 0])
  assert.equal(resourceHistory(data, 'h', 100, 'missing'), null)
})
