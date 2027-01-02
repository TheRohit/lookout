import assert from 'node:assert/strict'
import test from 'node:test'
import { demoChannels } from '../fixtures/channel-plan.ts'
import { dashboard } from '../transport/admin.ts'
import { channelErrors, type ChannelCommand } from './channel-command.ts'
import { progress, type ChannelDoc } from './channel-plan.ts'
import { channelRecovery, channelTimers, channelView, returnChoice } from './channel-recovery.ts'

const now = 1_800_000_000
const move = { band: '5', ch: 149, width: 80 } as const
const two = { band: '2.4', ch: 11 } as const

// Exercise the real POST and error classification. Script only the wire.
function router(reply: () => Promise<Response>) {
  const posts: unknown[] = []
  const api = dashboard(
    {
      fetch: async (url, init) => {
        posts.push([url, init.method, JSON.parse(init.body!)])
        return reply()
      },
    },
    false,
    () => 'http://home',
    () => 'key',
  )
  return { posts, command: (action: ChannelCommand) => api.command('local', action) }
}

function survey(seconds: number, five = 36, low = 6): ChannelDoc {
  const doc = demoChannels(now + seconds)
  doc.radios[0].channel = five
  doc.radios[1].channel = low
  if (!five) doc.radios.shift()
  return doc
}

test('a lost POST reply keeps the restarting radio across reopen and never replays the change', async () => {
  let disconnect!: () => void
  const session = router(
    () =>
      new Promise((_, reject) => {
        disconnect = () => reject(Error('Wi-Fi disconnected'))
      }),
  )
  const profile = {}
  const first = channelRecovery(profile)
  const changing = first.apply(session, survey(0), move, now)
  const reopened = channelRecovery(profile)
  assert.equal(reopened.get().pending, true)
  assert.equal(channelRecovery({}).get().sent, undefined)
  await assert.rejects(reopened.apply(session, survey(1), two, now + 1), { message: channelErrors.busy })
  reopened.read(survey(5, 0), now + 5)
  disconnect()
  await changing
  const { pending, uncertain, last, back } = reopened.get()
  assert.equal(pending, false)
  assert.equal(uncertain, true)
  assert.equal(last?.radios.find((r) => r.band === '5')?.gone, true)
  const offline = channelView(reopened.get(), undefined, now + 10)
  assert.equal(offline.locked, true)
  assert.equal(progress(offline.doc!, '5', now + 10), 'switching')
  assert.equal(back['5']?.ch, 36)
  assert.equal(back['5']?.until, now + 120)
  assert.equal(back['2.4'], undefined)
  reopened.read(survey(35, 153), now + 35)
  assert.equal(reopened.get().uncertain, false)
  assert.equal(reopened.get().back['5']?.ch, 36)
  await assert.rejects(reopened.apply(session, survey(80, 153), two, now + 80))
  assert.deepEqual(session.posts, [['http://home/api/x?op=chan_set', 'POST', move]])
})

test('an unconfirmed switch that never moved clears only on a settled survey', async () => {
  const session = router(async () => {
    throw Error('Lost connection')
  })
  const recovery = channelRecovery({})
  await recovery.apply(session, survey(0), move, now)
  const stale = survey(10)
  recovery.read(stale, now + 140)
  assert.equal(channelView(recovery.get(), stale, now + 140).locked, true)
  assert.equal(recovery.get().uncertain, true)
  const fresh = survey(141)
  recovery.read(fresh, now + 141)
  const view = channelView(recovery.get(), fresh, now + 141)
  assert.equal(view.locked, false)
  assert.equal(view.doc?.change, null)
  assert.equal(recovery.get().back['5'], undefined)
  assert.equal(session.posts.length, 1)
})

test('a newer change reported by the router supersedes a late reply', async () => {
  let complete!: (reply: Response) => void
  const session = router(
    () =>
      new Promise((resolve) => {
        complete = resolve
      }),
  )
  const recovery = channelRecovery({})
  const job = recovery.apply(session, survey(0), move, now)
  const reading = survey(10)
  reading.change = { at: now + 5, band: '5', ch: 52, width: 80, eta: 90, restore: false }
  recovery.read(reading, now + 10)
  complete(Response.json({ ok: true, ch: 149, eta_s: 30 }))
  await job
  assert.equal(recovery.get().sent?.ch, 52)
  assert.equal(channelView(recovery.get(), undefined, now + 150).active, true)
})

test('only a fresh settled reading clears the previous choice, including a different primary in the same block', async () => {
  const session = router(async () => Response.json({ ok: true, ch: 149, width: 80, eta_s: 60 }))
  const recovery = channelRecovery({})
  await recovery.apply(session, survey(0, 44), move, now)
  assert.equal(recovery.get().back['5']?.until, now + 150)
  recovery.read(survey(149), now + 149)
  recovery.read(survey(-5), now + 160)
  recovery.read(survey(161, 0), now + 161)
  assert.equal(recovery.get().back['5']?.ch, 36)
  recovery.read(survey(162, 40), now + 162)
  assert.equal(recovery.get().back['5'], undefined)
})

test('return choices belong to the profile, band and radio, and require another explicit command', async () => {
  const session = router(async () => Response.json({ ok: true }))
  const home = {}
  const recovery = channelRecovery(home)
  await recovery.apply(session, survey(0), move, now)
  await recovery.apply(session, survey(121, 149), two, now + 121)
  recovery.read(survey(250, 149, 11), now + 250)
  assert.equal(channelRecovery(home).get().back['2.4']?.ch, 6)
  assert.equal(channelRecovery(home).get().back['5']?.ch, 36)
  assert.deepEqual(channelRecovery({}).get().back, {})
  const current = survey(250, 149, 11)
  const high = returnChoice(recovery.get(), current.radios[0])!
  const low = returnChoice(recovery.get(), current.radios[1])!
  assert.deepEqual(high.body, { band: '5', ch: 36, width: 80 })
  assert.deepEqual(low.body, { band: '2.4', ch: 6 })
  assert.equal(session.posts.length, 2)
  await recovery.apply(session, current, low.body, now + 250)
  assert.deepEqual(session.posts.at(-1), ['http://home/api/x?op=chan_set', 'POST', low.body])
  const replaced = survey(260, 149, 11)
  replaced.radios[0].id = 'other'
  recovery.read(replaced, now + 260)
  assert.equal(recovery.get().back['5'], undefined)
  assert.equal(recovery.get().back['2.4']?.ch, 11)
})

test('a refusal has no pending change or undo, and a restore follows the actual target returned', async () => {
  const recovery = channelRecovery({})
  const refused = router(async () => Response.json({ error: 'radar' }, { status: 400 }))
  const before = recovery.get()
  await assert.rejects(recovery.apply(refused, survey(0), move, now), { message: channelErrors.radar })
  assert.equal(recovery.get(), before)
  const session = router(async () => Response.json({ ok: true, ch: 40, width: 80, eta_s: 35 }))
  await recovery.apply(session, survey(0), { band: '5', restore: true }, now)
  assert.deepEqual(recovery.get().back, {})
  assert.equal(recovery.get().sent?.ch, 40)
  assert.equal(recovery.get().sent?.eta, 35)
})

test('clock and polling stop while hidden and never interrupt a slow report', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  let ticks = 0,
    reads = 0
  const run = (visible: boolean, active: boolean, poll: boolean) =>
    channelTimers(
      visible,
      active,
      poll,
      () => ticks++,
      () => reads++,
    )
  const close = run(true, true, true)!
  t.mock.timers.tick(7999)
  assert.equal(reads, 0)
  assert.ok(ticks > 1)
  t.mock.timers.tick(1)
  assert.equal(reads, 1)
  close()
  const before = ticks
  assert.equal(run(false, true, true), undefined)
  t.mock.timers.tick(60000)
  assert.equal(ticks, before)
  assert.equal(reads, 1)
  const inFlight = run(true, true, false)!
  t.mock.timers.tick(60000)
  inFlight()
  assert.equal(reads, 1)
  const idle = run(true, false, true)!
  t.mock.timers.tick(29999)
  assert.equal(reads, 1)
  t.mock.timers.tick(1)
  idle()
  assert.equal(reads, 2)
})
