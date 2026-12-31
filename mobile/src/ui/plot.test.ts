import assert from 'node:assert/strict'
import { test } from 'node:test'
import { indexAt, scaleFor, series, xAt, yAt } from './plot.ts'

test('both directions share a readable scale including peaks below 1 Mbps', () => {
  assert.equal(scaleFor(136), 150)
  assert.equal(scaleFor(0.08), 0.08)
  assert.equal(scaleFor(0), 1)
  assert.equal(yAt(0, 150, 116), 106)
  assert.equal(yAt(150, 150, 116), 10)
})
test('scrubbing lands on each sample and clamps to the plot edges', () => {
  for (const count of [1, 2, 60, 360])
    for (let i = 0; i < count; i++) assert.equal(indexAt(xAt(i, count, 327), count, 327), i)
  assert.equal(indexAt(-40, 60, 327), 0)
  assert.equal(indexAt(355, 60, 327), 59)
})
test('live paths preserve holes and zero readings', () => {
  const points = [0, null, 4, 8]
  assert.equal(series(points, 4, 312, 8, 120).line, 'M6 110.0h0.1M206 60.0L306 10.0')
  assert.equal(series([null], 1, 312, 8, 120).line, '')
})
