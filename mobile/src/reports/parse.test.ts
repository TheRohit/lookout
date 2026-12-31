import { test } from 'node:test'
import assert from 'node:assert/strict'
import { coverage, days, median, radios } from './parse.ts'

test('daily summaries keep missing totals distinct from zero and weight latency by readings', () => {
  const result = days({
    days: {
      summary: {},
      '2026-06-05': { rx: 34 },
      '2026-06-04': {
        rx: 0,
        tx: 0,
        p: [30, 10],
        pn: [4, 1],
        dev: { a: { h: [-3, 13, 86] }, b: { h: [60, 19] } },
      },
    },
  })
  assert.deepEqual(
    result.map((d) => [d.date, d.total, d.ms]),
    [
      ['2026-06-04', 0, 8],
      ['2026-06-05', null, null],
    ],
  )
  assert.deepEqual(
    result[0].devices.map((d) => [d.id, d.hours.length, d.minutes]),
    [
      ['b', 24, 79],
      ['a', 24, 73],
    ],
  )
})

test('partial coverage and channel reports preserve missing signal readings', () => {
  assert.equal(median([]), null)
  assert.equal(median([-47, -53, -49, -50, -56, -48, -41, -47, -51, -60]), -49.5)
  const report = coverage({ rooms: [{ n: 'Desk', r: { '5': { sig: -54 }, '2.4': {} } }] })
  assert.equal(report.sig, null)
  assert.deepEqual(
    report.rooms[0].readings.map((r) => r.sig),
    [-54, null],
  )
  const [radio] = radios({
    radios: [{ id: 'r0', busy: { 1: 105, 6: null }, nets: [{}, { signal_dbm: -52 }] }],
  })
  assert.deepEqual(radio.busy, [{ ch: 1, value: 100 }])
  assert.deepEqual(
    radio.nets.map((n) => n.sig),
    [-52, null],
  )
})
