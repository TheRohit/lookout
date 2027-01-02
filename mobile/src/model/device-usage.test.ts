import test from 'node:test'
import assert from 'node:assert/strict'
import { parseState } from './index.ts'
import { forwardRules, historySamples, retryHistogram, usingNow } from './device-usage.ts'

const device = {
  mac: '12:34:56:78:9a:bc',
  link: { type: 'wifi', retry_pct: 11.5, tx_rate_bps: 500000000, rx_rate_bps: 220000000 },
  using: {
    apps: [
      ['Books', 1],
      ['Mail', 0, 1234, 1],
      ['Video', 3],
    ],
    sites: [['Video', 2]],
    rates: [
      ['Video', 'site', 2000000, 0],
      ['Video', 'app', 3500000, 500000],
    ],
    ips: 2,
  },
  dns: { apps: [['Mail', 10]], domains: [['example.com', 2]], blocked_today: 3 },
  sig_hist: [-60, 0, -40],
  act: [1, 2, 3],
  fwd: [{ proto: 'tcp', port: 8000 }],
}
const raw = { schema: 2, ts: 1700000000, interval_s: 2, wan: {}, router: {}, devices: [device] }

test('matches rates by kind and name, distinguishes lookups and ranks measured traffic', () => {
  const state = parseState({ ...raw, caps: { capture: { ok: true } } })
  const item = state.devices[0]
  assert.equal(state.canCapture, true)
  assert.deepEqual(item.using?.recent, ['Mail'])
  assert.equal(item.using?.unnamed, 2)
  assert.deepEqual(item.using?.active, [
    { name: 'Video', kind: 'app', open: 3, rate: { down: 3.5, up: 0.5 } },
    { name: 'Video', kind: 'site', open: 2, rate: { down: 2, up: 0 } },
    { name: 'Books', kind: 'app', open: 1, rate: undefined },
  ])
  assert.deepEqual(item.dns, {
    apps: [{ name: 'Mail', count: 10 }],
    sites: [{ name: 'example.com', count: 2 }],
    blocked: 3,
  })
  assert.equal(item.retryPct, 11.5)
  assert.equal(item.txMbps, 500)
  assert.equal(item.rxMbps, 220)
  assert.deepEqual(item.forwards, ['TCP 8000'])
})

test('no capture by default and no unsupported or unrecorded metrics', () => {
  const state = parseState({
    ...raw,
    features: { per_device_domains: false },
    caps: { wifi_retries: { ok: false }, flow_bytes: { ok: false }, dns_blocked: { ok: false } },
  })
  assert.equal(state.canCapture, false)
  const item = state.devices[0]
  assert.equal(item.retryPct, null)
  assert.ok(item.using?.active.every((s) => s.rate == null))
  assert.deepEqual(item.dns?.sites, [])
  assert.equal(item.dns?.blocked, null)
  assert.equal(parseState({ ...raw, dns: { logging: false } }).devices[0].dns, undefined)
  assert.equal(parseState({ ...raw, caps: { flows: { ok: false } } }).devices[0].using, undefined)
})

test('privacy and offline state remove stale device telemetry', () => {
  const snapshot = parseState({
    ...raw,
    devices: [{ ...device, private: true }],
    offline: [{ ...device, mac: '12:34:56:78:9a:bd' }],
  })
  assert.deepEqual(snapshot.devices[0].forwards, [])
  for (const item of [...snapshot.devices, ...snapshot.offline]) {
    assert.equal(item.using, undefined)
    assert.equal(item.dns, undefined)
    assert.deepEqual(item.signalHistory, [])
    assert.deepEqual(item.activityHistory, [])
    assert.equal(item.txMbps, null)
    assert.equal(item.retryPct, null)
  }
})

test('malformed usage, invalid port forwards and missing measurements do not invent data', () => {
  assert.deepEqual(
    usingNow({ apps: [['App', -1], ['App', '2'], null], sites: {}, rates: [['App', 'app', 1, 2]] }, true),
    { active: [], recent: [], unnamed: 0 },
  )
  assert.deepEqual(
    forwardRules([
      { proto: 'tcp', port: 0 },
      { proto: 'tcp', port: 'bad' },
      { proto: 'UDP', port: 23 },
      { proto: 'udp', port: 500, last: 510 },
      { proto: 'both' },
    ]),
    ['UDP 500–510', 'TCP/UDP all ports'],
  )
  assert.deepEqual(historySamples([-70, 0, null, -60], true), [-70, null, null, -60])
  assert.deepEqual(historySamples([0, -1, 2, null], false), [0, null, 2, null])
  assert.equal(historySamples(Array(300).fill(5), false).length, 96)
  const bins = [1, 0, 0, 0, 0, 0, 2]
  assert.deepEqual(retryHistogram({ '5': bins, '2.4': [1, 2], '6': [...bins.slice(0, 6), -1] }), {
    '5': bins,
  })
})

test('access point radios can report retries independently of the main router', () => {
  const state = parseState({
    ...raw,
    caps: { wifi_retries: { ok: false } },
    devices: [{ ...device, link: { ...device.link, node: 'hall' } }],
  })
  assert.equal(state.devices[0].retryPct, 11.5)
})
