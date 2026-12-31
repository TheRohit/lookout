import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demoState } from '../model/index.ts'
import { distribution } from './distribution.ts'

const device = demoState().devices[0]

test('distribution measures both directions and excludes private, absent and idle rates', () => {
  const visible = { ...device, downMbps: 40, upMbps: 10 }
  const uploadOnly = { ...device, mac: '02', downMbps: null, upMbps: 25 }
  const { total, shares } = distribution([
    { ...visible, private: true },
    { ...visible, online: false },
    visible,
    uploadOnly,
    { ...visible, downMbps: null, upMbps: null },
    { ...visible, downMbps: 0, upMbps: 0 },
  ])
  assert.equal(total, 75)
  assert.deepEqual(
    shares.map((g) => g.devices),
    [[visible], [uploadOnly]],
  )
  assert.equal(shares[0].fraction, 2 / 3)
  assert.equal(shares[1].fraction, 1 / 3)
})

test('small contributors stay selectable together and their share is never mistaken for zero', () => {
  const rows = [998, 1, 0.8, 0.2].map((downMbps, i) => ({ ...device, mac: '0' + i, downMbps, upMbps: 0 }))
  const { shares } = distribution(rows)
  assert.equal(shares.length, 3)
  assert.equal(shares[2].name, '2 others')
  assert.deepEqual(shares[2].devices, rows.slice(2))
  assert.equal(shares[2].fraction, 0.001)
  assert.deepEqual(
    shares.map((g) => g.percent),
    ['>99%', '<1%', '<1%'],
  )
  assert.equal(distribution(rows.slice(0, 3)).shares[2].id, rows[2].mac)
})

test('empty, quiet and single-device snapshots have well-defined proportions', () => {
  assert.deepEqual(distribution([]), { total: 0, shares: [] })
  assert.deepEqual(distribution([{ ...device, downMbps: 0, upMbps: 0 }]), { total: 0, shares: [] })
  const { shares } = distribution([device])
  assert.equal(shares.length, 1)
  assert.equal(shares[0].percent, '100%')
})

test('display percentages round to one whole breakdown with no change to chart proportions', () => {
  const { shares } = distribution(demoState().devices)
  assert.deepEqual(
    shares.map((s) => s.percent),
    ['59%', '25%', '16%'],
  )
  assert.ok(shares[0].fraction > 0.595)
})
