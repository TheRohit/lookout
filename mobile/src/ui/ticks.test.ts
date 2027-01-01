import { test } from 'node:test'
import assert from 'node:assert/strict'
import { meterTicks } from './ticks.ts'

test('empty, partial and complete meters stay distinct, even on small Wi-Fi rows', () => {
  for (const width of [76, 291.5, 550, 760]) {
    for (const compact of [true, false]) {
      const ticks = (value: number) => meterTicks(width, value, compact)
      const { count } = ticks(1)
      assert.equal(ticks(-1).active, '')
      assert.equal(ticks(NaN).active, '')
      assert.equal(ticks(0).active, '')
      assert.equal(ticks(0.001).filled, 1)
      assert.equal(ticks(0.5).filled, Math.round(count / 2))
      assert.equal(ticks(0.999).filled, count - 1)
      assert.equal(ticks(1).rest, '')
      assert.equal(ticks(1.1).rest, '')
      for (const ratio of [0, 0.041, 0.33, 0.96, 1]) {
        const { active, rest, filled } = ticks(ratio)
        assert.equal(active.split('v').length - 1, filled)
        assert.equal(rest.split('v').length - 1, count - filled)
      }
    }
  }
})

test('a very narrow traffic share still fits one rounded tick inside its target', () => {
  const one = meterTicks(1.5, 1, false)
  assert.equal(one.count, 1)
  assert.equal(one.stroke, 1.5)
  assert.equal(one.active, 'M0.75 0.75v15.5')
})

test('round end caps stay inside the native clip even after pixel rounding', () => {
  for (const width of [76, 291.5, 520.25, 760]) {
    for (const compact of [false, true]) {
      for (const ratio of [0, 0.041, 0.55, 0.99, 1]) {
        const { active, rest, stroke } = meterTicks(width, ratio, compact)
        const centers: number[] = []
        for (const path of [active, rest]) {
          let x = 0
          for (const [, command, value] of path.matchAll(/([Mm])([\d.]+)/g)) {
            x = command === 'M' ? Number(value) : x + Number(value)
            centers.push(x)
          }
        }
        assert.ok(centers[0] - stroke / 2 >= 0.99)
        assert.ok(centers.at(-1)! + stroke / 2 <= width - 0.99)
      }
    }
  }
})
