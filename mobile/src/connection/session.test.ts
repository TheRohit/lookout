import { parseState } from '../model/index.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as drain } from 'node:timers/promises'
import { Session, type Reading } from './session.ts'
import { createTransport } from '../transport/index.ts'

const snapshot = { schema: 2, router: {}, wan: {}, interval_s: 2, ts: 123 }
const fresh = () => Response.json(snapshot, { headers: { ETag: '"one"' } })
const vpn = 'https://home.tail.ts.net'

test('a previous network cannot publish a late reading or keep polling in the background', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const reads: Reading[] = []
  let calls = 0
  let release!: (value: Response) => void
  const slow = new Promise<Response>((resolve) => {
    release = resolve
  })
  const transport = createTransport(
    { key: 'test', local: 'https://home.local', tailscale: vpn },
    {
      fetch: async (url) => {
        calls++
        return url.startsWith(vpn) ? fresh() : slow
      },
    },
  )
  const session = new Session(transport, (value) => reads.push(value))
  session.resume(true, true)
  session.resume(false, true)
  await drain()
  release(Response.json({ ...snapshot, ts: 2 }))
  await drain()
  assert.equal(reads.length, 1)
  assert.equal(reads[0].via, 'tailscale')
  assert.equal(reads[0].snapshot?.ts, 123)
  session.pause()
  t.mock.timers.tick(60000)
  await drain()
  assert.equal(calls, 2)
})

test('unchanged polls cause no publish, offline keeps last state, revocation clears it', async (t) => {
  // The transport bases its polling interval on wall-clock request latency.
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 })
  let calls = 0
  const reads: Reading[] = []
  const transport = createTransport(
    { key: 'test', tailscale: vpn },
    {
      fetch: async (url) => {
        calls++
        if (calls === 1) return fresh()
        if (calls === 2) {
          assert.match(url, /rev=one/)
          return new Response(null, { status: 204 })
        }
        return Response.json({ error: 'key' }, { status: 401 })
      },
    },
  )
  const session = new Session(transport, (reading) => reads.push(reading))
  session.resume(false, true)
  await drain()
  t.mock.timers.tick(2000)
  await drain()
  assert.equal(calls, 2)
  assert.equal(reads.length, 1)
  session.resume(false, false)
  assert.equal(reads.at(-1)?.snapshot?.ts, 123)
  assert.equal(reads.at(-1)?.error?.code, 'offline')
  session.resume(false, true)
  await drain()
  assert.equal(reads.at(-1)?.snapshot, undefined)
  assert.equal(reads.at(-1)?.error?.code, 'key')
  t.mock.timers.tick(60000)
  assert.equal(calls, 3)
  session.pause()
})

test('cleartext consent expires after leaving the foreground or changing networks', async () => {
  let sends = 0
  const transport = createTransport(
    { key: 'test', local: '192.168.1.1' },
    {
      fetch: async () => {
        sends++
        return fresh()
      },
    },
  )
  const session = new Session(transport, () => {})
  session.resume(true, true)
  await drain()
  assert.equal(sends, 0)
  session.refresh(true)
  await drain()
  assert.equal(sends, 1)
  session.pause()
  session.resume(true, true)
  await drain()
  assert.equal(sends, 1)
  session.pause()
})

test('software updates keep the active route ready for immediate status reads', async () => {
  const release = { current: '2.0.0', status: 'ok', latest: '2.0.1', newer: true, install: { can: true } }
  const requests: string[] = []
  const transport = createTransport(
    { key: 'test', tailscale: vpn },
    {
      fetch: async (url, init) => {
        const op = new URL(url).searchParams.get('op')
        requests.push((init.method ?? 'GET') + ' ' + op)
        if (op === 'state') return fresh()
        if (op === 'update_install') {
          assert.equal(init.body, '{}')
          assert.equal(init.headers['X-Lookout'], '1')
          return Response.json({ ok: true, id: 'u1' })
        }
        return Response.json(release)
      },
    },
  )
  const session = new Session(transport, () => {})
  session.resume(false, true)
  try {
    await drain()
    assert.deepEqual(await session.command({ op: 'update_check', body: {} }), release)
    assert.deepEqual(await session.command({ op: 'update_install', version: release.latest, body: {} }), {
      ok: true,
      id: 'u1',
    })
    assert.deepEqual(await session.query('update', {}, new AbortController().signal), release)
    assert.deepEqual(requests, [
      'GET state',
      'POST update_check',
      'GET update',
      'POST update_install',
      'GET update',
    ])
  } finally {
    session.pause()
  }
})

test('the session keeps overflow events between readings and clears them after an erase', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1700000000000 })
  const updates: Reading[] = []
  let turn = 0
  const client = createTransport(
    { key: 'test', tailscale: vpn },
    {
      fetch: async (url, init) => {
        if (init.method === 'POST') return Response.json({ ok: true })
        const from = turn++ * 50
        const events = Array.from({ length: 400 }, (_, i) => [
          1 + from + i,
          'router',
          'warn',
          'Network event',
        ])
        return Response.json({ ...snapshot, ts: snapshot.ts + turn, events })
      },
    },
  )
  const session = new Session(client, (reading) => updates.push(reading))
  try {
    session.resume(false, true)
    await drain()
    assert.equal(updates.at(-1)?.activity?.length, 400)
    t.mock.timers.tick(3000)
    await drain()
    assert.equal(updates.at(-1)?.activity?.length, 450)
    await session.command({ op: 'erase_history', body: { mac: '02:00:00:00:00:01' } })
    await drain()
    assert.equal(updates.at(-1)?.activity?.length, 400)
  } finally {
    session.pause()
  }
})

test('late reports are discarded across a return to the same route, pause, refresh and erase', async () => {
  for (const event of ['return', 'pause', 'refresh', 'erase']) {
    let reading: Reading = {}
    const pending = Promise.withResolvers<unknown>()
    const transport = createTransport(
      { key: 'test', local: 'https://home.local', tailscale: vpn },
      {
        fetch: async () => fresh(),
      },
    )
    // This client deliberately ignores cancellation and resolves after reconnect.
    const session = new Session(
      { ...transport, query: async () => pending.promise, command: async () => ({ ok: true }) },
      (value) => {
        reading = value
      },
    )
    try {
      session.resume(true, true)
      await drain()
      const first = reading.scope
      assert.ok(first)
      const result = session.query('day', { date: '2026-12-31' }, new AbortController().signal)
      if (event === 'return') {
        session.resume(false, true)
        await drain()
        assert.equal(reading.via, 'tailscale')
        session.resume(true, true)
      } else if (event === 'pause') {
        session.pause()
        assert.equal(reading.scope, undefined)
        session.resume(true, true)
      } else if (event === 'refresh') session.refresh()
      else await session.command({ op: 'erase_history', body: { mac: '02:00:00:00:00:01' } })
      await drain()
      assert.equal(reading.via, 'local')
      assert.ok(reading.scope)
      assert.notEqual(reading.scope, first)
      pending.resolve('old reply')
      await assert.rejects(result, /connection changed/)
    } finally {
      session.pause()
    }
  }
})

test('an uncertain edit refreshes the reading without repeating the command', async () => {
  let reading: Reading = {}
  let writes = 0
  let reads = 0
  const client = createTransport(
    { key: 'test', tailscale: vpn },
    {
      fetch: async (_, init) => {
        if (init.method === 'POST') {
          writes++
          throw Error('Lost reply')
        }
        reads++
        return fresh()
      },
    },
  )
  const session = new Session(client, (next) => {
    reading = next
  })
  try {
    session.resume(false, true)
    await drain()
    const original = reading.scope
    assert.ok(original)
    await assert.rejects(session.command({ op: 'block', body: { mac: '02:00:00:00:00:01' } }), /confirm/)
    await drain()
    assert.equal(writes, 1)
    assert.equal(reads, 2)
    assert.ok(reading.scope)
    assert.notEqual(reading.scope, original)
  } finally {
    session.pause()
  }
})

test('a restored reading has no route or authority and survives Wi-Fi consent until a fresh reply', async () => {
  let value: Reading = {}
  const cache = {
    load: async () => parseState({ ...snapshot, ts: 10 }),
    save: async () => {},
    clear: () => assert.fail('cleared'),
  }
  const client = createTransport({ key: 'test', local: '192.168.1.1' }, { fetch: async () => fresh() })
  const session = new Session(
    client,
    (next) => {
      value = next
    },
    cache,
  )
  try {
    session.resume(true, true)
    await drain()
    assert.equal(value.error?.code, 'confirm')
    assert.equal(value.snapshot?.ts, 10)
    assert.equal(value.preview, true)
    assert.equal(value.via, undefined)
    assert.equal(value.scope, undefined)
    await assert.rejects(
      session.command({ op: 'erase_history', body: { mac: '02:00:00:00:00:01' } }),
      /fresh reading/,
    )
    session.refresh(true)
    await drain()
    assert.equal(value.preview, false)
    assert.equal(value.snapshot?.ts, 123)
    assert.ok(value.scope)
    session.pause()
    session.resume(true, true)
    await drain()
    assert.equal(value.snapshot?.ts, 123)
    assert.equal(value.scope, undefined)
  } finally {
    session.pause()
  }
})

test('a slow preview cannot replace a live reading or return after access is revoked', async () => {
  for (const denied of [false, true]) {
    let restore!: (s: ReturnType<typeof parseState>) => void
    let cleared = 0
    const cache = {
      load: () =>
        new Promise<ReturnType<typeof parseState>>((resolve) => {
          restore = resolve
        }),
      save: async () => {},
      clear: () => {
        cleared++
      },
    }
    const client = createTransport(
      { key: 'test', tailscale: vpn },
      { fetch: async () => (denied ? Response.json({ error: 'key' }, { status: 401 }) : fresh()) },
    )
    let value: Reading = {}
    const session = new Session(
      client,
      (next) => {
        value = next
      },
      cache,
    )
    try {
      session.resume(false, true)
      await drain()
      restore(parseState({ ...snapshot, ts: 1 }))
      await drain()
      assert.equal(value.snapshot?.ts, denied ? undefined : 123)
      assert.equal(cleared, denied ? 1 : 0)
    } finally {
      session.pause()
    }
  }
})

test('an offline cold start restores only a preview and a history erase clears persistence before POST', async () => {
  let cleared = false
  let writes = 0
  const cache = {
    load: async () => parseState({ ...snapshot, ts: 7 }),
    save: async () => {
      writes++
    },
    clear: () => {
      cleared = true
    },
  }
  const client = createTransport(
    { key: 'test', tailscale: vpn },
    {
      fetch: async (_, init) => {
        if (init.method === 'POST') {
          assert.ok(cleared)
          return Response.json({ ok: true })
        }
        return fresh()
      },
    },
  )
  let value: Reading = {}
  const session = new Session(
    client,
    (next) => {
      value = next
    },
    cache,
  )
  try {
    session.resume(false, false)
    await drain()
    assert.equal(value.error?.code, 'offline')
    assert.equal(value.snapshot?.ts, 7)
    assert.equal(writes, 0)
    session.resume(false, true)
    await drain()
    assert.equal(writes, 1)
    session.refresh()
    assert.equal(value.stale, true)
    assert.equal(value.scope, undefined)
    await drain()
    assert.equal(writes, 1)
    await session.command({ op: 'erase_history', body: { mac: '02:00:00:00:00:01' } })
    assert.ok(cleared)
  } finally {
    session.pause()
  }
})
