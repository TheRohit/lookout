/// <reference types="node" />
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseState } from '../model/index.ts'
import {
  busiestRadio,
  measuredRetries,
  recordRetries,
  retryDistribution,
  roomAdvice,
  roomReport,
  routerHealth,
} from './wifi-diagnostics.ts'

const base = { schema: 2, ts: 100, interval_s: 2, router: {}, wan: {} }
const radio = { id: 'r0', band: '6' }
const ap = { ...radio, node: 'office' }

test('a band has one distribution across local radios, never one copy per access point', () => {
  const bins = [1, 2, 3, 4, 5, 6, 7]
  const raw = {
    ...base,
    radios: [ap, radio, { ...radio, id: 'r1' }],
    wifi_health: { retry_hist: { '6': bins, '5': [1, 0, 0, 0, 0, 0, 0] } },
  }
  const d = parseState(raw)
  assert.deepEqual(retryDistribution(d.radios, d.wifiRetries), {
    band: '6',
    counts: [7, 6, 5, 4, 3, 2, 1],
    total: 28,
    high: 15,
  })
  assert.deepEqual(bins, [1, 2, 3, 4, 5, 6, 7])
  assert.equal(retryDistribution([d.radios[0]], d.wifiRetries), null)
  assert.equal(retryDistribution(d.radios, { '6': Array(7).fill(0) }), null)
  assert.equal(retryDistribution(d.radios, { '6': [2] }), null)
  const disabled = parseState({ ...raw, caps: { wifi_retries: { ok: false } } })
  assert.equal(retryDistribution(disabled.radios, disabled.wifiRetries), null)
})

test('the trend records distinct observed readings, caps at 30 and breaks on gaps or clock changes', () => {
  let history = { ts: 100, counts: [3] }
  assert.equal(recordRetries(history, 100, 2, 5), history)
  history = recordRetries(history, 106, 2, 0)
  assert.deepEqual(history.counts, [3, 0])
  for (let i = 1; i <= 40; i++) history = recordRetries(history, history.ts + 2, 2, i)
  assert.deepEqual(
    history.counts,
    Array.from({ length: 30 }, (_, i) => i + 11),
  )
  assert.deepEqual(recordRetries(history, history.ts + 20, 2, 1).counts, [1])
  assert.deepEqual(recordRetries(history, 1, 2, 2).counts, [2])
})

test('room advice compares measured bands, distinguishes weak rooms and includes 6 GHz', () => {
  const six = { band: '6', sig: -51 }
  const five = { band: '5', sig: -57 }
  const low = { band: '2.4', sig: -63 }
  assert.match(roomAdvice([five, six, low])!, /6 GHz.*strongest/)
  assert.match(roomAdvice([five, low])!, /5 GHz.*2.4 GHz/)
  assert.match(roomAdvice([low, { ...six, sig: -79 }])!, /2.4 GHz reaches/)
  assert.match(roomAdvice([{ ...six, sig: -68 }])!, /2.4 GHz/)
  assert.match(
    roomAdvice([
      { ...low, sig: -73 },
      { ...five, sig: -70 },
    ])!,
    /weak/,
  )
  assert.match(roomAdvice([six])!, /6 GHz/)
  assert.equal(
    roomAdvice([
      { ...six, sig: null },
      { ...low, sig: 0 },
    ]),
    null,
  )
})

test('saved retries are specific to the room, band and measuring access point', () => {
  const { rooms } = roomReport({
    rooms: [
      { n: 'Office', r: { '6': { sig: -48, rt: 15.2, node: 'upstairs' }, '5': { sig: -60, rt: 0 } } },
      { n: 'Hall', r: { '6': { sig: -60, rt: 150 } } },
    ],
  })
  const office = rooms[0].readings
  assert.equal(office.find((r) => r.band === '6')?.node, 'upstairs')
  assert.equal(office.find((r) => r.band === '5')?.retryPct, 0)
  assert.match(roomAdvice(office)!, /interference/)
  assert.equal(rooms[1].readings[0].retryPct, null)
  assert.deepEqual(roomReport({ rooms: {} }).rooms, [])
})

test('coverage never invents a retry rate after missing or reset counters', () => {
  const first = { txp: 41, txr: 7 }
  assert.equal(measuredRetries(first, { txp: 61, txr: 11 }), null)
  assert.equal(measuredRetries(first, { txp: 71, txr: 6 }), null)
  assert.equal(measuredRetries({ txp: null, txr: 7 }, { txp: 71, txr: 12 }), null)
  assert.equal(measuredRetries(first, { txp: 71, txr: 7 }), 0)
  assert.equal(measuredRetries(first, { txp: 71, txr: 12 }), 16.7)
})

test('Home can show a quiet radio and zero usage without fabricating missing readings', () => {
  const d = parseState({
    ...base,
    router: { cpu_pct: 0, mem_total_bytes: 100, mem_avail_bytes: 60 },
    radios: [
      { ...radio, busy_pct: 0 },
      { ...ap, busy_pct: 101 },
    ],
  })
  assert.equal(busiestRadio(d.radios), d.radios[0])
  assert.equal(busiestRadio([]), undefined)
  assert.equal(routerHealth(d), '0% CPU · 40% RAM')
  assert.equal(routerHealth(parseState(base)), '')
})
