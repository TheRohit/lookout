import { test } from 'node:test'
import assert from 'node:assert/strict'
import { swipeTarget } from './page-swipe.ts'

test('horizontal swipes move one section, respecting edges and reading direction', () => {
  assert.equal(swipeTarget(0, 3, -280, 20, false), 1)
  assert.equal(swipeTarget(2, 3, -140, 21, false), 2)
  assert.equal(swipeTarget(0, 3, 120, 1, false), 0)
  assert.equal(swipeTarget(1, 3, 90, -5, false), 0)
  assert.equal(swipeTarget(0, 3, 90, -5, true), 1)
})

test('short drags and mostly vertical scrolling stay on the same section', () => {
  assert.equal(swipeTarget(1, 3, 32, 4, false), 1)
  assert.equal(swipeTarget(1, 3, 90, 110, false), 1)
  assert.equal(swipeTarget(1, 3, -72, -53, false), 1)
})
