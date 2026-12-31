import assert from 'node:assert/strict'
import { test } from 'node:test'
import { demoState } from '../model/index.ts'
import { weakClients } from './signal.ts'
import { channelAxis, footprint } from './spectrum.ts'

test('the Wi-Fi warning and the focused list use the same threshold', () => {
  const weak = weakClients(demoState().devices)
  assert.deepEqual(
    weak.map((d) => d.name),
    ['Front door'],
  )
  const example = weak[0]
  assert.deepEqual(
    weakClients([
      { ...example, signalDbm: -67 },
      { ...example, signalDbm: null },
      { ...example, link: 'wired' },
    ]),
    [],
  )
  assert.deepEqual(weakClients([]), [])
})
test('bonded channels align to the same block as the dashboard', () => {
  assert.deepEqual(footprint('5', 36, 80), [34, 50])
  assert.deepEqual(footprint('5', 44, 80), [34, 50])
  assert.deepEqual(footprint('5', 153, 80), [147, 163])
  assert.deepEqual(footprint('5', 165, 80), [163, 167])
  assert.deepEqual(footprint('2.4', 6, null), [4, 8])
})
test('the axis prioritizes the router label when channels crowd together', () => {
  const { labels, x } = channelAxis('5', [40, 149], [36, 44, 153], 245)
  assert.ok(labels.includes(40) && labels.includes(149))
  assert.ok(!labels.includes(36))
  for (const ch of labels) {
    assert.ok(x(ch) >= 16 && x(ch) <= 229)
    for (const other of labels) if (other !== ch) assert.ok(Math.abs(x(other) - x(ch)) >= 40)
  }
})
