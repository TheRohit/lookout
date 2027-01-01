import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  androidDeviceStop,
  canSplit,
  columnWidth,
  pageInset,
  columnGap,
  showRail,
  sheetStops,
} from './adaptive.ts'

test('window chrome and content adapt independently, with room for large text', () => {
  assert.equal(showRail(900, 410, 1), false)
  assert.equal(showRail(1000, 760, 1), true)
  assert.equal(showRail(1024, 768, 1.6), false)
  assert.equal(canSplit(390, 1), false)
  assert.equal(canSplit(840 - 96, 1), true)
  assert.equal(canSplit(691, 1), false)
  assert.equal(canSplit(692, 1), true)
  assert.equal(canSplit(744, 1), true)
  assert.equal(canSplit(753, 1), true)
  assert.equal(canSplit(768, 1), true)
  assert.equal(canSplit(820, 1.1), true)
  assert.equal(canSplit(744, 1.25), false)
  assert.equal(canSplit(1024 - 96, 1), true)
  assert.equal(canSplit(1024, 1.5), false)
})

test('short windows and large type use one full-height device stop', () => {
  assert.deepEqual(sheetStops(1), [1])
  assert.deepEqual(sheetStops(undefined), [1])
  assert.deepEqual(sheetStops(0.68), [0.68, 1])
})

test('Android detail keeps the overview above the navigation inset on tall phones', () => {
  for (const height of [740, 915, 980]) {
    for (const inset of [24, 48]) {
      assert.equal(Math.round(androidDeviceStop(height, 1, inset) * height) - inset, 434)
    }
  }
  assert.deepEqual(sheetStops(androidDeviceStop(680, 1, 24)), [1])
  assert.deepEqual(sheetStops(androidDeviceStop(915, 1.3, 24)), [1])
})

test('a tablet chart cannot displace the neighboring pane after rotation', () => {
  for (const width of [744, 753, 768, 820, 1024, 1194, 1366]) {
    assert.ok(columnWidth(width) >= 320)
    assert.equal(columnWidth(width) * 2 + pageInset * 2 + columnGap, Math.min(width, 1240))
  }
})
