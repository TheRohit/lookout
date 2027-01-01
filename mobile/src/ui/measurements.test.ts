import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatMbps, keepUnits, rateDirection, signalQuality, combinedRate, dbm } from './measurements.ts'

test('keep network measurements together without modifying names or addresses', () => {
  assert.equal(keepUnits('Joined Home on 5 GHz.'), 'Joined Home on 5\u00a0GHz.')
  assert.equal(keepUnits('2.4 GHz · −70 dBm'), '2.4\u00a0GHz · −70\u00a0dBm')
  assert.equal(keepUnits('192.168.1.1 Home 5'), '192.168.1.1 Home 5')
})

test('idle and unknown rates have no direction', () => {
  assert.deepEqual(rateDirection(null, null), { rate: null, upload: false, prefix: '' })
  assert.equal(rateDirection(0, 0).prefix, '')
  assert.equal(rateDirection(null, 0).prefix, '')
  assert.equal(rateDirection(5, 1).prefix, '↓ ')
  assert.equal(rateDirection(2, 3).prefix, '↑ ')
})

test('rates displayed in the device breakdown exclude hidden and missing readings', () => {
  const d = { private: false, online: true, downMbps: 82.4, upMbps: 6.1 }
  assert.equal(combinedRate(d), 88.5)
  assert.equal(combinedRate({ ...d, private: true }), null)
  assert.equal(combinedRate({ ...d, online: false }), null)
  assert.equal(combinedRate({ ...d, upMbps: null, downMbps: null }), null)
  assert.equal(combinedRate({ ...d, upMbps: 0, downMbps: null }), 0)
})
test('signal indicators match the coverage thresholds', () => {
  assert.deepEqual([-55, -67, -68, -75, -76].map(signalQuality), [
    'Excellent',
    'Good',
    'Weak',
    'Weak',
    'Poor',
  ])
  assert.equal(dbm(-68), '−68\u00a0dBm')
  assert.equal(dbm(0), '0\u00a0dBm')
})

test('tiny transfers stay distinct from idle rates', () => {
  assert.equal(formatMbps(0), '0')
  assert.equal(formatMbps(0.001), '<0.01')
  assert.equal(formatMbps(0.009), '<0.01')
  assert.equal(formatMbps(0.01), '0.01')
  assert.equal(formatMbps(82.4), '82.4')
})
