import test from 'node:test'
import assert from 'node:assert/strict'
import { parseUpdate } from './reports.ts'
import { updateProgress } from './update-watch.ts'

const watch = { target: '2.1.0', started: 0 }
const job = { id: 'u1', from: '2.0.0', to: watch.target }
const report = { status: 'ok', current: watch.target, newer: false }

test('a new version alone cannot override a running or failed health check', () => {
  const running = parseUpdate({ ...report, install: { job: { ...job, done: false } } })
  assert.deepEqual(updateProgress(running, undefined, 0), { watch })
  const failed = parseUpdate({
    ...report,
    install: { job: { ...job, done: true, ok: false, error: 'start' } },
  })
  assert.equal(failed.status, 'Installation failed')
  assert.deepEqual(updateProgress(failed, watch, 10000), {})
  const done = parseUpdate({ ...report, install: { job: { ...job, done: true, ok: true } } })
  assert.match(updateProgress(done, watch, 11000).message!, /2\.1\.0 is installed/)
})

test('lost install acknowledgement waits for the router, then verifies even after job cleanup', () => {
  const old = parseUpdate({ ...report, current: job.from })
  assert.deepEqual(updateProgress(old, watch, 2000), { watch })
  assert.match(updateProgress(parseUpdate(report), watch, 15000).message!, /installed/)
  assert.match(updateProgress(old, watch, 61000).message!, /Couldn’t verify/)
})
