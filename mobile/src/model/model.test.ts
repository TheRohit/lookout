/// <reference types="node" />
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { demoState } from './demo.ts'
import { parseState } from './index.ts'

const base = { schema: 2, ts: 1728424800, interval_s: 2, router: {}, wan: {} }

test('reads recorded router snapshots and keeps units and sort order', () => {
  for (const profile of ['airtel-real', 'airtel-v2']) {
    for (const path of ['oneshot/stdout.json', 'loop/run/state.json']) {
      const file = new URL(`../../../tests/golden/${profile}/${path}`, import.meta.url)
      const json = JSON.parse(readFileSync(file, 'utf8'))
      const s = parseState(json)
      assert.equal(s.ts, json.ts)
      assert.equal(s.devices.length, json.devices.length)
      assert.equal(s.downMbps, json.wan.down_bps == null ? null : json.wan.down_bps / 1e6)
      assert.equal(s.todayDownBytes, json.wan.today_rx_bytes ?? null)
      assert.deepEqual(s.history.h1.downMbps, json.history.h1.d)
      const rates = s.devices.map((d) => (d.downMbps ?? 0) + (d.upMbps ?? 0))
      assert.deepEqual(
        rates,
        [...rates].sort((a, b) => b - a),
      )
    }
  }
})

test('rejects partial documents and future schemas', () => {
  for (const invalid of [null, {}, '<html>', { ...base, ts: NaN }, { ...base, schema: 3 }]) {
    assert.throws(() => parseState(invalid))
  }
})

test('accepts empty Lua tables, preserves chart gaps, zero readings and missing probes', () => {
  const s = parseState({
    ...base,
    devices: {},
    radios: {},
    nodes: {},
    events: {},
    wan: { down_bps: 0, spark_down_mbps: [1.5, null, 0, -1, 'oops', 4] },
    caps: { dns: { ok: false }, flow_bytes: { ok: false } },
    dns: { today: { queries: 0, blocked: 0 } },
    app_bytes: [['Hidden', 90]],
  })
  assert.deepEqual(s.spark, [1.5, null, 0, null, null, 4])
  assert.equal(s.downMbps, 0)
  assert.equal(s.upMbps, null)
  assert.equal(s.queries, null)
  assert.equal(s.blocked, null)
  assert.deepEqual(s.appBytes, [])
  assert.deepEqual(s.devices, [])
  assert.equal(s.online, null)
  assert.equal(s.history.h1.downBytes, null)
})

test('gateway replies alone do not imply internet access on an access point', () => {
  const setup = { topology: 'ap' }
  const wan = { latency_ms: { isp: 3 } }
  assert.equal(parseState({ ...base, setup, wan }).latencyMs, null)
  assert.equal(parseState({ ...base, setup, wan }).online, null)
  assert.equal(parseState({ ...base, wan: { up: false } }).online, false)
})

test('does not attribute stale rates or activity to private or disconnected clients', () => {
  const client = {
    mac: '02:00:5e:00:00:aa',
    link: { type: 'wifi', held: true, signal_dbm: -60 },
    rate_src: 'ap',
    down_bps: 100,
    private: true,
    spark_down_mbps: [4],
    using: { apps: [['Mail']] },
  }
  const s = parseState({ ...base, devices: [client], offline: [{ ...client, mac: '02:00:5e:00:00:bb' }] })
  for (const d of [...s.devices, ...s.offline]) {
    assert.equal(d.downMbps, null)
    assert.equal(d.signalDbm, null)
    assert.deepEqual(d.apps, [])
    assert.deepEqual(d.spark, [])
  }
})

test('demo has matching devices, nodes, radios, events and changing history per range', () => {
  const s = demoState(base.ts)
  assert.equal(s.ts, base.ts)
  assert.equal(s.latencyMs, 8)
  assert.equal(s.devices.filter((d) => d.me).length, 1)
  assert.ok(s.events[0].ts > s.events[1].ts)
  assert.ok(s.history.d1.downMbps.length)
  assert.notDeepEqual(s.history.d1.downMbps, s.history.w1.downMbps)
  for (const radio of s.radios) {
    assert.equal(radio.stations, s.devices.filter((d) => d.radio === radio.id).length)
    assert.ok(!radio.node || s.nodes.some((n) => n.id === radio.node))
  }
})

test('demo roaming totals match the saved moves since local midnight', () => {
  const midnight = new Date(2026, 11, 18).getTime() / 1000
  for (const [seconds, count] of [
    [60, 0],
    [900, 1],
    [7200, 5],
  ] as const) {
    const snapshot = demoState(midnight + seconds)
    assert.equal(snapshot.moves, count)
    assert.equal(snapshot.roaming.length, count)
    assert.ok(snapshot.roaming.every((move) => move.ts >= midnight && move.ts <= snapshot.ts))
  }
})

test('manual types override names and hostnames take priority over weak names', () => {
  const devices = [
    { name: 'Family TV', device_type: 'laptop' },
    { host: 'living-room-tv' },
    { host: 'watch-speaker', name: 'Phone' },
    { mdns: { services: ['printer'] } },
    { private: true, name: 'Family laptop' },
    { name: 'spare', using: { apps: [['Game console']] } },
  ].map((entry, i) => ({ mac: '02:00:5e:00:00:0' + i, ...entry }))
  const s = parseState({ ...base, devices })
  assert.deepEqual(
    s.devices.map((d) => d.glyph),
    ['laptop', 'tv', 'speaker', 'printer', 'unknown', 'unknown'],
  )
})

test('matches dashboard glyphs on the shared device recognition fixtures', () => {
  const file = new URL('../../../tests/fixtures/device-types.json', import.meta.url)
  for (const [entry, glyph] of JSON.parse(readFileSync(file, 'utf8'))) {
    const device = { mac: '02:00:5e:00:00:aa', ...entry, using: { apps: entry.apps } }
    const s = parseState({ ...base, devices: [device] })
    assert.equal(s.devices[0].glyph, glyph, JSON.stringify(entry))
  }
})

test('manual and private rows suppress marks, and apps alone never establish brands', () => {
  const entry = { mac: '90:47:48:00:00:01', host: 'PS5-123' }
  const devices = [
    entry,
    { ...entry, mac: '90:47:48:00:00:02', device_type: 'pc' },
    { ...entry, mac: '90:47:48:00:00:03', private: true },
    { mac: '02:00:5e:00:00:04', using: { apps: [['PlayStation']] } },
    { mac: '02:00:5e:00:00:05', host: 32, mdns: { maker: {}, model: 4, services: [null, {}] } },
  ]
  for (const group of ['devices', 'offline'] as const) {
    const s = parseState({ ...base, [group]: devices })
    assert.deepEqual(
      s[group].map((d) => [d.glyph, d.brand]),
      [
        ['console', 'playstation'],
        ['pc', null],
        ['unknown', null],
        ['unknown', null],
        ['unknown', null],
      ],
    )
  }
})

test('demo combines advertised brands with manually chosen device icons', () => {
  const devices = demoState(base.ts).devices
  const brand = (name: string) => devices.find((d) => d.name === name)?.brand
  assert.equal(brand('Studio laptop'), 'apple')
  assert.equal(brand('Living room TV'), 'tcl')
  assert.equal(brand('Mira’s phone'), 'samsung')
  assert.equal(brand('Kitchen speaker'), 'sonos')
  assert.equal(brand('Front door'), null)
})

test('roaming uses the router day and keeps rapid moves even with no Activity entries', () => {
  const since = base.ts - 1000
  const mac = '00:11:22:33:44:55'
  const other = '00:11:22:33:44:66'
  const move = [since, 'self', 'hall', '5', -57, -69]
  const d = parseState({
    ...base,
    roaming: { since, moves: 4 },
    devices: [
      {
        mac,
        roams: [
          null,
          {},
          [since - 1, 'a', 'b'],
          move,
          [since + 1, 'hall', 'self', '2.4'],
          [base.ts + 3, 'a', 'b'],
        ],
      },
      { mac: '00:11:22:33:44:77', private: true, roams: [move] },
    ],
    offline: [{ mac: other, roams: [move] }],
  })
  assert.deepEqual(d.roaming, [
    { ts: since, mac, from: 'self', to: 'hall', band: '5' },
    { ts: since + 1, mac, from: 'hall', to: 'self', band: '2.4' },
    { ts: since, mac: other, from: 'self', to: 'hall', band: '5' },
  ])
  assert.deepEqual(parseState(base).roaming, [])
})
