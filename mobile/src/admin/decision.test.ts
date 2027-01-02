import test from 'node:test'
import assert from 'node:assert/strict'
import { onceWhile, decide, type Proposal } from './decision.ts'

test('approval is single-use, including when the original scope expired', () => {
  let writes = 0,
    scope = 1
  let expired = 0
  const open = () => {
    const id = scope
    return onceWhile(
      () => scope === id,
      () => {
        writes++
      },
      () => {
        expired++
      },
    )
  }
  const old = open()
  scope++
  old()
  scope++
  old()
  assert.equal(writes, 0)
  const current = open()
  current()
  current()
  assert.equal(writes, 1)
  assert.equal(expired, 1)
})

test('a migration requires fresh consent and a lost write reloads without replay', async () => {
  const sent: unknown[] = [],
    messages: string[] = []
  let reloads = 0
  const reload = () => {
    reloads++
  }
  const save: Proposal = {
    command: { op: 'sync_apply', body: { sink: { id: 'db', enabled: false } } },
    title: 'Save?',
    detail: 'Review',
    confirm: 'Save',
    success: 'Saved',
  }
  const next = await decide(
    { ...save, onResult: () => ({ ...save, title: 'Upgrade?' }) },
    async (command) => {
      sent.push(command)
      return { need_consent: true }
    },
    (m) => messages.push(m),
    reload,
  )
  assert.equal(sent.length, 1)
  assert.equal(reloads, 0)
  assert.ok(next && next.title === 'Upgrade?')
  await assert.rejects(
    decide(
      next,
      async (command) => {
        sent.push(command)
        throw Error('unconfirmed')
      },
      (m) => messages.push(m),
      reload,
    ),
    /unconfirmed/,
  )
  assert.equal(sent.length, 2)
  assert.equal(reloads, 1)
  assert.deepEqual(messages, [])
})
