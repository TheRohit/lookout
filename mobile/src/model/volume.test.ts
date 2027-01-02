import assert from 'node:assert/strict'
import { test } from 'node:test'
import { demoState } from './demo.ts'
import { type Traffic, type Range } from './index.ts'
import { periods, volumeSeries } from './volume.ts'

const end = 1781191793
const sample: Traffic = {
  downMbps: [1, 0, null],
  upMbps: [0.5, 0, 1],
  downBytes: 42e9,
  upBytes: 8e9,
  spanSeconds: 195,
}

test('minute estimates preserve gaps, observed zero and the current incomplete bucket', () => {
  const series = volumeSeries(sample, 'h1', end)
  assert.equal(series.partialSpan, 195)
  assert.equal(series.last, Math.floor(end / 60) * 60)
  assert.deepEqual(
    series.bars.map((b) => b.bytes),
    [{ down: 7500000, up: 3750000 }, { down: 0, up: 0 }, null],
  )
  assert.equal(series.first, series.last - 180)
  assert.equal(sample.downBytes, 42e9)
})

test('the oldest partial hour has proportional width and missing samples leave a whole gap', () => {
  const history = { ...sample, downMbps: Array(37).fill(1), upMbps: Array(37).fill(2) }
  history.upMbps[2] = null
  const { bars } = volumeSeries(history, 'd1', end)
  assert.equal(bars.length, 7)
  assert.equal(bars[0].end - bars[0].start, 600)
  assert.equal(bars[1].bytes, null)
  assert.deepEqual(bars[6].bytes, { down: 450e6, up: 900e6 })
})

test('an empty history never fabricates bars', () => {
  assert.deepEqual(volumeSeries({ ...sample, downMbps: [], upMbps: [] }, 'w1', end).bars, [])
})

test('demo ranges follow the same cadence and rounding as the router', () => {
  const { history } = demoState(end)
  for (const range of Object.keys(periods) as Range[]) {
    const { seconds, count, group } = periods[range]
    const h = history[range]
    const series = volumeSeries(h, range, end)
    assert.equal(series.partialSpan, null)
    assert.equal(series.bars.length, count / group)
    assert.equal(series.last - series.first, seconds * count)
    for (const k of ['down', 'up'] as const) {
      const estimate = series.bars.reduce((acc, b) => acc + b.bytes![k], 0)
      const actual = h[k === 'down' ? 'downBytes' : 'upBytes']!
      assert.ok(Math.abs(estimate - actual) <= seconds * count * 125000 * 0.05 + 1)
    }
  }
})

test('demo midnight resets daily usage, app totals and DNS counters together', () => {
  const start = new Date(2026, 11, 19, 0, 0, 0).getTime() / 1000
  const midnight = demoState(start)
  assert.equal(midnight.todayDownBytes, 0)
  assert.equal(midnight.todayUpBytes, 0)
  assert.equal(midnight.blocked, 0)
  for (const minute of [0, 30, 120, 1013]) {
    const d = demoState(start + minute * 60)
    const today = d.todayDownBytes! + d.todayUpBytes!
    const period = minute < 60 ? d.history.h1 : d.history.d1
    assert.ok(today <= period.downBytes! + period.upBytes!)
    assert.ok(d.appBytes.reduce((n, a) => n + a.bytes, 0) <= today)
  }
})
