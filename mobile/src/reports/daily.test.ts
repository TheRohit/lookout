import test from 'node:test'
import assert from 'node:assert/strict'
import { exampleDays, exampleUsage } from './demo.ts'
import { demoDocument } from '../model/demo.ts'
import { days } from './parse.ts'
import { highAndLow, periodJson, usageForDate, usageCsv } from './daily.ts'
import { readArchive } from './archive.ts'
import { destinations } from '../network/reports.ts'
import { carrierTotals } from './carriers.ts'

const date = '2026-09-24'
const devices = new Map([
  ['aa', { name: '=phone', private: false }],
  ['bb', { name: 'Private', private: true }],
  ['cc', { name: 'Laptop', private: false }],
])
const day = {
  day: date,
  dev: {
    AA: {
      b: 750,
      q: 121,
      blk: 3,
      ab: { News: 33, Music: 380 },
      app: { News: 5 },
      dom: { 'a.test': 9 },
      flw: [[0, 'sensitive']],
    },
    BB: { b: 991, dom: { 'private.test': 1 } },
    CC: { b: 800, q: 0, blk: 0, ab: [], dom: [] },
    DD: { b: 1123, dom: { 'old.test': 2 } },
  },
}

test('daily usage never retains flows, private or unknown device history, or disabled domains', () => {
  const rows = usageForDate(day, date, devices, false)
  assert.deepEqual(
    rows.map((row) => row.id),
    ['cc', 'aa'],
  )
  assert.equal(rows[0].blocked, 0)
  assert.deepEqual(rows[1], {
    id: 'aa',
    bytes: 750,
    queries: 121,
    blocked: 3,
    apps: [
      { name: 'Music', value: 380 },
      { name: 'News', value: 33 },
    ],
    lookups: [{ name: 'News', value: 5 }],
    domains: [],
  })
  assert.deepEqual(usageForDate(day, date, devices, true)[1].domains, [{ name: 'a.test', value: 9 }])
  assert.match(usageCsv(date, rows, devices), /"'=phone",750,121,3/)
  assert.doesNotMatch(
    usageCsv(date, rows, new Map([['aa', { name: '=phone', private: true }]])),
    /phone|Laptop/,
  )
  assert.throws(() => usageForDate(day, '2026-09-23', devices, true))
  assert.deepEqual(usageForDate({ day: date, dev: [] }, date, devices, true), [])
})

test('daily extremes preserve zeros, skip missing values and suppress ties', () => {
  const rows = days({
    days: {
      '2026-09-21': { rx: 0, tx: 0, p: [12], pn: [2] },
      '2026-09-22': { tx: 2, p: [null, 120], pn: [13, 0] },
      '2026-09-23': { rx: 5, tx: 8, p: [10], pn: [10] },
      [date]: { rx: 0, tx: 0 },
    },
  })
  assert.equal(highAndLow(rows, 'total')?.low.total, 0)
  assert.equal(highAndLow(rows, 'total')?.high.total, 13)
  assert.equal(highAndLow(rows, 'ms')?.low.date, '2026-09-23')
  assert.equal(highAndLow(rows, 'ms')?.high.ms, 6)
  assert.equal(highAndLow([rows[0], rows[3]], 'total'), null)
})

test('raw export contains only selected totals, hourly checks, and in-range interruptions', () => {
  const start = new Date(date + 'T00:00:00').getTime() / 1000
  const raw = periodJson(
    {
      key: 'secret',
      out: [
        [start - 1800, start - 100, 'power'],
        [start - 200, start + 40, 'restart', 'secret'],
      ],
      days: {
        '2026-09-21': { rx: 100 },
        [date]: { rx: 1, tx: 0, p: [0, 80], pn: [0, 5], pl: [1, 0], dev: day.dev, geo: { key: 'secret' } },
      },
    },
    date,
    date,
    start + 3600,
  )
  assert.deepEqual(JSON.parse(raw), {
    from: date,
    through: date,
    days: { [date]: { rx: 1, tx: 0, p: [0, 80], pn: [0, 5], pl: [1, 0] } },
    outages: [{ start, end: start + 40, cause: 'Remote restart', ongoing: false }],
  })
})

test('provider bytes survive the archive, unknown foreign routes are counted abroad only once', async () => {
  const archive = await readArchive(
    async () => ({ days: { [date]: { geo: { v: 2, ai: 35, c: { GB: 70, FR: 20, '?A': 4, '?M': 6 } } } } }),
    new AbortController().signal,
    date,
    date,
    true,
    false,
    true,
  )
  const report = destinations(archive, 7)
  assert.equal(report.total, 100)
  assert.deepEqual(carrierTotals(report, 'GB'), { provider: 35, other: 35, foreign: 24, unknown: 6 })
  assert.deepEqual(carrierTotals(report, 'FR'), { provider: 20, other: 0, foreign: 74, unknown: 6 })
  const current = destinations({ now: { c: { DE: 3, GB: 15 }, ai: 3 } }, 0)
  assert.deepEqual(carrierTotals(current, 'GB'), { provider: 3, other: 12, foreign: 3, unknown: 0 })
})

test('demo usage matches every daily total and today’s device apps, DNS and app traffic', () => {
  for (const hour of [0, 1, 13, 23]) {
    const ts = new Date(2026, 0, 1, hour, 4).getTime() / 1000
    const live = demoDocument(ts)
    const series = days(exampleDays(live.wan.today_rx_bytes, live.wan.today_tx_bytes, ts))
    assert.equal(series.at(-1)?.date, '2026-01-01')
    for (const row of series) {
      const { dev } = exampleUsage(row.date, row.total!, ts)
      const rows = Object.values(dev)
      assert.equal(rows.reduce((sum, d) => sum + d.b, 0), row.total)
      if (row !== series.at(-1)) continue
      assert.ok(row.devices.every((d) => d.hours[hour] <= 4 && !d.hours.slice(hour + 1).some(Boolean)))
      assert.equal(rows.reduce((sum, d) => sum + d.q, 0), live.dns.today.queries)
      assert.equal(rows.reduce((sum, d) => sum + d.blk, 0), live.dns.today.blocked)
      for (const device of live.devices) {
        if (!device.dns) continue
        const app = String(device.using.apps[0][0])
        assert.equal(dev[device.mac].ab[app], live.app_bytes.find(([name]) => name === app)?.[1])
        assert.equal(dev[device.mac].app[app], device.dns.apps[0][1])
        assert.equal(dev[device.mac].blk, device.dns.blocked_today)
      }
    }
  }
})
