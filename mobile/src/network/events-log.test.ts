/// <reference types="node" />
import test from 'node:test'
import assert from 'node:assert/strict'
import { inFilter, mergeLog, type LogEvent } from './events-log.ts'

const ev = (ts: number, who = 'router', kind = 'join', text = 'e' + ts): LogEvent => ({ ts, who, kind, text })
// newest first, as the model hands events over
const span = (from: number, to: number) => {
  const list: LogEvent[] = []
  for (let ts = to; ts >= from; ts--) list.push(ev(ts))
  return list
}
const times = (list: readonly LogEvent[]) => list.map((e) => e.ts)

test('a log shorter than the router window is shown as the router has it', () => {
  const current = span(5, 6)
  assert.equal(mergeLog(span(1, 4), current, undefined, 4), current)
  assert.deepEqual(mergeLog(span(1, 9), [], undefined, 4), [])
})

test('entries that left a full window stay, without repeats, newest first', () => {
  assert.deepEqual(times(mergeLog(span(1, 4), span(3, 6), undefined, 4)), [6, 5, 4, 3, 2, 1])
  // nothing in common: the app was away while the window moved on
  assert.deepEqual(times(mergeLog(span(1, 4), span(9, 12), undefined, 4)), [12, 11, 10, 9, 4, 3, 2, 1])
  const current = span(3, 6)
  assert.equal(mergeLog(current, current, undefined, 4), current)
})

test('an entry the router removed inside its window is not brought back', () => {
  const kept = [ev(6), ev(5, 'aa:bb:cc:dd:ee:ff'), ev(4), ev(3), ev(2), ev(1)]
  const current = [ev(8), ev(7), ev(6), ev(4)]
  assert.deepEqual(times(mergeLog(kept, current, undefined, 4)), [8, 7, 6, 4, 3, 2, 1])
})

test('events in the same second as the oldest one are kept once each', () => {
  const kept = [ev(4), ev(3, 'router', 'join', 'a'), ev(3, 'router', 'join', 'b'), ev(2)]
  const current = [ev(6), ev(5), ev(4), ev(3, 'router', 'join', 'b')]
  assert.deepEqual(
    mergeLog(kept, current, undefined, 4).map((e) => e.ts + e.text),
    ['6e6', '5e5', '4e4', '3b', '3a', '2e2'],
  )
})

test('older entries of a device made private are dropped, and the log is capped', () => {
  const mac = 'aa:bb:cc:dd:ee:ff'
  const kept = [ev(4), ev(3), ev(2, mac), ev(1)]
  assert.deepEqual(times(mergeLog(kept, span(5, 8), (who) => who === mac, 4)), [8, 7, 6, 5, 4, 3, 1])
  assert.deepEqual(times(mergeLog(span(1, 4), span(5, 8), undefined, 4, 6)), [8, 7, 6, 5, 4, 3])
})

test('filters follow the dashboard: a crash is not a router event', () => {
  const crash = ev(1, 'router', 'crash'),
    warn = ev(2, 'router', 'warn'),
    roam = ev(3, 'aa:bb:cc:dd:ee:ff', 'roam')
  const pick = (filter: string) => [crash, warn, roam].filter((e) => inFilter(filter, e)).map((e) => e.kind)
  assert.deepEqual(pick('All'), ['crash', 'warn', 'roam'])
  assert.deepEqual(pick('Router'), ['warn'])
  assert.deepEqual(pick('Crashes'), ['crash'])
  assert.deepEqual(pick('Warnings'), ['warn'])
  assert.deepEqual(pick('Devices'), ['roam'])
})
