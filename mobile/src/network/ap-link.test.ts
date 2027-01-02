import assert from 'node:assert/strict'
import test from 'node:test'
import { protectReply } from './ap-link.ts'

test('an Android confirmation blur precedes submission, later focus or connection loss hides the reply', () => {
  let generation = 0
  let active = true
  const replies: unknown[] = []
  const guard = protectReply(
    () => generation,
    () => active,
    (reply) => replies.push(reply),
  )
  generation++
  guard.onStart()
  guard.onSuccess('show')
  guard.onStart()
  generation++
  guard.onSuccess('expired')
  guard.onStart()
  active = false
  guard.onSuccess('background')
  assert.deepEqual(replies, ['show'])
})
