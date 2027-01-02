import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { setImmediate as drain } from 'node:timers/promises'
import { createTransport } from '../transport/index.ts'
import { Session, type Reading } from '../connection/session.ts'
import { blockerAddress, blockerStatus, credentialIssue, historyStorage } from './settings-command.ts'

const origins = JSON.parse(
  readFileSync(new URL('../../../tests/fixtures/adguard-origins.json', import.meta.url), 'utf8'),
)
test('external blocker addresses match the router and dashboard validation fixtures', () => {
  for (const url of origins.valid) assert.equal(blockerAddress(url), true, url)
  for (const url of origins.invalid) assert.equal(blockerAddress(url), false, url)
  const local = 'http://127.0.0.1:3000'
  assert.equal(credentialIssue(local, '', ''), '')
  assert.equal(credentialIssue('https://dns.lan', 'admin', 'password'), '')
  assert.ok(credentialIssue('https://dns.lan', '', ''))
  assert.ok(credentialIssue(local, 'admin', ''))
  assert.ok(credentialIssue(local, 'admin:', 'secret'))
  assert.ok(credentialIssue(local, 'admin', 'secret\n'))
  assert.ok(credentialIssue(local, 'λ'.repeat(65), 'secret'))
  assert.ok(credentialIssue(local, 'admin', 'x'.repeat(513)))
})

test('external blocker responses keep only safe summary fields and known errors', () => {
  assert.throws(() => blockerStatus({ ok: true, state: 'unexpected' }))
  assert.throws(() => blockerStatus({ ok: false, state: 'connected' }))
  const result = blockerStatus({
    ok: true,
    state: 'connected',
    url: 'https://user:secret@dns.lan',
    user: 'secret',
    password: 'secret',
    version: 'secret',
    detail: 'secret',
    reason: 'secret',
    lists: 0,
    rules: -1,
    protection: false,
    filtering: 'yes',
  })
  assert.equal(result.rules, null)
  assert.equal(result.lists, 0)
  assert.equal(result.filtering, null)
  assert.equal(result.protection, false)
  assert.ok(!JSON.stringify(result).includes('secret'))
  const expired = blockerStatus({ ok: true, state: 'unavailable', reason: 'adguard_auth' })
  assert.equal(expired.authPaused, true)
  assert.match(expired.reason, /password/)
})

test('history storage uses the data drive, handles missing disks and USB fallback', () => {
  const history = { role: 'data', tier: 'usb', total_bytes: 100, free_bytes: 0, history_days: 365 }
  assert.equal(historyStorage([{ role: 'system' }]), null)
  assert.deepEqual(historyStorage([{ role: 'system' }, history]), {
    medium: 'USB drive',
    days: 365,
    free: 0,
    fallback: false,
  })
  assert.deepEqual(historyStorage([{ ...history, fallback: true, history_days: 7 }]), {
    medium: 'Memory',
    days: 7,
    free: null,
    fallback: true,
  })
  assert.equal(historyStorage([{ ...history, free_bytes: 200 }])?.free, null)
})

const snapshot = {
  schema: 2,
  ts: 100,
  interval_s: 2,
  wan: {},
  router: {},
  events: [[1, 'router', 'warn', 'Old event']],
}
const profile = { key: 'test', tailscale: 'https://home.tail.ts.net', local: '192.168.1.1' }
const login = { action: 'connect', user: 'demo', password: 'secret', url: 'https://dns.home.arpa' } as const
test('blocker login stays on the chosen HTTPS route, is only in POST body and is never echoed on rejection', async () => {
  let posts = 0
  const client = createTransport(profile, {
    fetch: async (url, init) => {
      if (init.method !== 'POST') return Response.json(snapshot)
      posts++
      assert.equal(url, profile.tailscale + '/api/x?op=adguard_connection')
      assert.deepEqual(JSON.parse(init.body!), login)
      return Response.json({ error: 'adguard_auth', detail: 'secret' }, { status: 400 })
    },
  })
  const command = { op: 'adguard_connection', via: 'tailscale', body: login } as const
  await client.state({ wifi: true, allowHttp: true })
  await assert.rejects(client.command('local', { ...command, via: 'local' }), /HTTPS/)
  await client.state({ wifi: false })
  await assert.rejects(client.command('tailscale', { ...command, via: 'local' }), /HTTPS/)
  assert.equal(posts, 0)
  await assert.rejects(client.command('tailscale', command), (error: Error) => {
    assert.doesNotMatch(error.message, /secret/)
    return /Sign-in failed/.test(error.message)
  })
  assert.equal(posts, 1)
})

test('resetting all local history clears old readings and events even on partial failure', async () => {
  for (const failed of [false, true]) {
    const updates: Reading[] = []
    let reset = false
    const client = createTransport(profile, {
      fetch: async (url, init) => {
        if (init.method === 'POST') {
          assert.equal(url, profile.tailscale + '/api/x?op=reset_all')
          assert.deepEqual(JSON.parse(init.body!), {})
          reset = true
          return failed
            ? Response.json(
                { error: 'Some history could not be erased. Check storage and try again.' },
                { status: 400 },
              )
            : Response.json({ ok: true })
        }
        if (reset) throw Error('restarting')
        return Response.json(snapshot)
      },
    })
    const session = new Session(client, (value) => updates.push(value))
    try {
      session.resume(false, true)
      await drain()
      assert.equal(updates.at(-1)?.activity?.length, 1)
      const result = session.command({ op: 'reset_all', body: {} })
      if (failed) await assert.rejects(result, /couldn’t be erased/)
      else await result
      await drain()
      assert.equal(updates.at(-1)?.snapshot, undefined)
      assert.equal(updates.at(-1)?.activity, undefined)
    } finally {
      session.pause()
    }
  }
})

test('a backgrounded reset drops the old snapshot even if the reply never arrives', async () => {
  const updates: Reading[] = []
  let posted = false
  const client = createTransport(profile, {
    fetch: async (_url, init) => {
      if (init.method !== 'POST') return Response.json(snapshot)
      posted = true
      return new Promise((_resolve, reject) =>
        init.signal.addEventListener('abort', () => reject(new Error('cancelled'))),
      )
    },
  })
  const session = new Session(client, (value) => updates.push(value))
  session.resume(false, true)
  await drain()
  assert.equal(updates.at(-1)?.activity?.length, 1)
  const result = session.command({ op: 'reset_all', body: {} })
  await drain()
  assert.ok(posted)
  session.pause()
  await assert.rejects(result)
  assert.equal(updates.at(-1)?.snapshot, undefined)
  assert.equal(updates.at(-1)?.activity, undefined)
})

test('slow reset pauses polling, drains an existing state read and defers refresh until completion', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1700000000000 })
  for (const inFlight of [false, true]) {
    const events: string[] = []
    const replies: Reading[] = []
    let erasing = false
    const client = createTransport(profile, {
      fetch: async (url, init) => {
        const op = new URL(url).searchParams.get('op')
        events.push(op!)
        if (op === 'reset_all') {
          erasing = true
          await new Promise((resolve) => setTimeout(resolve, 3000))
          erasing = false
          return Response.json({ ok: true })
        }
        if (erasing) return new Response(null, { status: 503 })
        if (inFlight && events.length === 2) await new Promise((resolve) => setTimeout(resolve, 100))
        return Response.json({ ...snapshot, ts: snapshot.ts + events.length })
      },
    })
    const session = new Session(client, (next) => replies.push(next))
    try {
      session.resume(false, true)
      await drain()
      t.mock.timers.tick(inFlight ? 2000 : 300)
      await drain()
      const reset = session.command({ op: 'reset_all', body: {} })
      await drain()
      const before = inFlight ? ['state', 'state'] : ['state']
      if (inFlight) {
        assert.deepEqual(events, before)
        t.mock.timers.tick(100)
        await drain()
      }
      t.mock.timers.tick(2100)
      await drain()
      session.refresh()
      await drain()
      assert.deepEqual(events, [...before, 'reset_all'])
      t.mock.timers.tick(900)
      assert.deepEqual(await reset, { ok: true })
      await drain()
      assert.deepEqual(events, [...before, 'reset_all', 'state'])
      assert.ok(replies.at(-1)?.snapshot)
      assert.equal(replies.at(-1)?.error, undefined)
    } finally {
      session.pause()
    }
  }
})

test('reset reports busy sync and missing device list from the router', async () => {
  for (const [error, expected] of [
    ['Cloud sync is sending. Try again in a moment.', /sync is sending/],
    ['Wait for a fresh device list and try again.', /fresh device list/],
  ] as const) {
    const client = createTransport(profile, {
      fetch: async (_url, init) =>
        init.method === 'POST' ? Response.json({ error }, { status: 400 }) : Response.json(snapshot),
    })
    await client.state({ wifi: false })
    await assert.rejects(client.command('tailscale', { op: 'reset_all', body: {} }), expected)
  }
})

test('a lifecycle change while draining a read prevents any reset on the new connection', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1700000000000 })
  const events: string[] = []
  const updates: Reading[] = []
  const client = createTransport(profile, {
    fetch: async (url) => {
      events.push(new URL(url).searchParams.get('op')!)
      if (events.length === 2) await new Promise((resolve) => setTimeout(resolve, 500))
      return Response.json({ ...snapshot, ts: snapshot.ts + events.length })
    },
  })
  const session = new Session(client, (next) => updates.push(next))
  try {
    session.resume(false, true)
    await drain()
    t.mock.timers.tick(2000)
    await drain()
    assert.equal(events.length, 2)
    const reset = assert.rejects(session.command({ op: 'reset_all', body: {} }), /fresh reading/)
    session.pause()
    session.resume(false, true)
    await drain()
    t.mock.timers.tick(500)
    await reset
    assert.deepEqual(events, ['state', 'state', 'state'])
    assert.equal(updates.at(-1)?.snapshot?.ts, snapshot.ts + 3)
    t.mock.timers.tick(2000)
    await drain()
    assert.deepEqual(events, ['state', 'state', 'state', 'state'])
  } finally {
    session.pause()
  }
})
