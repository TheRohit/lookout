import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseState } from '../model/index.ts'
import { withUploads } from './samples.ts'

function reading(ts: number, up: number, step = 2) {
  return parseState({
    schema: 2,
    ts,
    router: {},
    interval_s: step,
    wan: { spark_down_mbps: [4, 5, 6, 7], up_bps: up * 1e6 },
  })
}

test('live upload samples follow router time, leaving gaps over missed polls', () => {
  const first = withUploads(reading(100, 2))
  assert.deepEqual(first.sparkUp, [null, null, null, 2])
  const second = withUploads(reading(102, 3), first)
  assert.deepEqual(second.sparkUp, [null, null, 2, 3])
  assert.deepEqual(withUploads(reading(106, 4), second).sparkUp, [2, 3, null, 4])
  assert.deepEqual(withUploads(reading(102, 5), second).sparkUp, [null, null, 2, 5])
  assert.deepEqual(withUploads(reading(90, 6), second).sparkUp, [null, null, null, 6])
  assert.deepEqual(withUploads(reading(104, 7, 1), second).sparkUp, [null, null, null, 7])
  const supplied = { ...second, sparkUp: [1, 2, 3, 4] }
  assert.equal(withUploads(supplied, first), supplied)
})
