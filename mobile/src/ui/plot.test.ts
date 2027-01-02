import assert from 'node:assert/strict'
import { test } from 'node:test'
import { indexAt, scaleFor, series, uploadTrace, xAt, yAt } from './plot.ts'

test('both directions get a readable scale including peaks below 1 Mbps', () => {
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

test('the upload window begins at its own first reading and retains missed samples', () => {
  assert.deepEqual(uploadTrace([null, null, 4]), [4])
  assert.deepEqual(uploadTrace([null, 0, null, 4]), [0, null, 4])
  assert.deepEqual(uploadTrace([null, null]), [])
  assert.deepEqual(uploadTrace(), [])
})

test('upload drawing can join one missed tick without supplying a value or hiding a longer gap', () => {
  const readings = [0, null, 4, null, null, 8]
  const path = series(readings, 6, 512, 8, 120, true)
  assert.equal(path.line, 'M6 110.0L206 60.0M506 10.0h0.1')
  assert.equal(path.area.split('Z').length - 1, 2)
  assert.equal(readings[1], null)
  assert.equal(series([null, 8, null], 3, 312, 8, 120, true).line, 'M156 10.0h0.1')
})
