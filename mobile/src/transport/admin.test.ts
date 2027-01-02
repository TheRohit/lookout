import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as drain } from 'node:timers/promises'
import { createTransport, type Command } from './index.ts'
const profile = { local: '192.168.1.1', cloudflare: 'https://house.example.net', key: 'private%=;value' }
const state = { schema: 2, router: {}, ts: 1234 }
const home = { wifi: true, allowHttp: true }
const command: Command = { op: 'rename', body: { mac: '00:11:22:33:44:55', name: 'Den' } }
const signal = new AbortController().signal
test('writes stay on the authenticated route and a queued action posts once', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let posts = 0,
    gets = 0
  const client = createTransport(profile, {
    getAccessToken: async () => 'bearer-token',
    fetch: async (url, init) => {
      assert.equal(init.headers.Cookie, 'lookout_key=private%25%3D%3Bvalue')
      assert.equal(init.headers.Authorization, 'Bearer bearer-token')
      assert.equal(init.credentials, 'omit')
      assert.equal(init.redirect, 'manual')
      assert.equal(new URL(url).origin, profile.cloudflare)
      const op = new URL(url).searchParams.get('op')
      if (op === 'state') return Response.json(state)
      if (op === 'rename') {
        posts++
        assert.equal(init.method, 'POST')
        assert.equal(init.headers['X-Lookout'], '1')
        assert.deepEqual(JSON.parse(init.body!), command.body)
        return Response.json({ queued: '1-1-test' }, { status: 202 })
      }
      assert.equal(op, 'result')
      assert.equal(init.body, undefined)
      assert.equal(init.method, 'GET')
      assert.ok(url.endsWith('id=1-1-test'))
      gets++
      return Response.json({ ok: true })
    },
  })
  await assert.rejects(client.command('cloudflare', command))
  await client.state({ wifi: false })
  await assert.rejects(client.command('local', command))
  const pending = client.command('cloudflare', command)
  await assert.rejects(client.command('cloudflare', command))
  await drain()
  t.mock.timers.tick(1500)
  assert.deepEqual(await pending, { ok: true })
  assert.equal(posts, 1)
  assert.equal(gets, 1)
})
test('paired, stale, reset and aborted connections cannot access admin operations', async () => {
  for (const mode of ['paired', 'stale', 'reset']) {
    let calls = 0
    const client = createTransport(
      {
        ...profile,
        pairedKeys: mode === 'paired' ? { 'http://192.168.1.1:8080': 'paired-token' } : undefined,
      },
      {
        fetch: async () => {
          calls++
          return Response.json(state, { headers: { 'X-Lookout-Stale': mode === 'stale' ? '1' : '0' } })
        },
      },
    )
    await client.state(home)
    if (mode === 'reset') client.reset()
    await assert.rejects(client.command('local', command))
    await assert.rejects(client.query('local', 'sync', {}, signal))
    assert.equal(calls, 1)
  }
})
test('a failed POST is never retried, redirected, or copied into errors', async () => {
  for (const fail of [
    () => {
      throw Error(profile.key)
    },
    () => Response.redirect(profile.cloudflare),
    () => Response.json({ error: profile.key }, { status: 400 }),
  ]) {
    let calls = 0
    const client = createTransport(profile, {
      fetch: async () => (++calls === 1 ? Response.json(state) : fail()),
    })
    await client.state(home)
    await assert.rejects(client.query('local', 'doctor', { op: 'block' }, signal))
    await assert.rejects(client.query('local', 'doctor', {}, AbortSignal.abort()))
    await assert.rejects(client.command('local', command), (err: Error) => !err.message.includes(profile.key))
    assert.equal(calls, 2)
  }
})
test('route changes cancel dashboard requests and optional empty measurements are omitted', async () => {
  const client = createTransport(profile, {
    fetch: async (url, init) => {
      if (url.includes('op=state')) return Response.json(state)
      if (url.includes('op=wifi_save')) {
        assert.deepEqual(JSON.parse(init.body!), { room: 'Den', band: '5', sig: -42, dev: command.body.mac })
        return Response.json({ rooms: [] })
      }
      return new Promise<Response>((_, reject) =>
        init.signal.addEventListener('abort', () => reject(Error('cancelled'))),
      )
    },
  })
  await client.state(home)
  assert.deepEqual(
    await client.command('local', {
      op: 'wifi_save',
      body: { room: 'Den', band: '5', sig: -42, dev: command.body.mac, link: null, rt: null },
    }),
    { rooms: [] },
  )
  const pending = client.query('local', 'doctor', {}, signal)
  client.reset()
  await assert.rejects(pending)
})

test('VPN assignment sends a tunnel id and clearing sends just the device address', async () => {
  const mac = command.body.mac
  const changes: unknown[] = []
  const client = createTransport(profile, {
    fetch: async (url, init) => {
      if (url.includes('op=state')) return Response.json(state)
      assert.ok(url.endsWith('op=vpn_device'))
      assert.equal(init.method, 'POST')
      changes.push(JSON.parse(init.body!))
      return Response.json({ ok: true })
    },
  })
  await client.state(home)
  await client.command('local', { op: 'vpn_device', body: { mac, via: 'studio' } })
  await client.command('local', { op: 'vpn_device', body: { mac } })
  assert.deepEqual(changes, [{ mac, via: 'studio' }, { mac }])
})

const available = { current: '2.0.0', status: 'ok', newer: true, latest: '2.0.1', install: { can: true } }
const install: Command = { op: 'update_install', version: available.latest, body: {} }
const check: Command = { op: 'update_check', body: {} }

test('manual checks accept a queued report and surface a failed check with its last known version', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const failed = { ...available, status: 'error', error: 'unreachable' }
  const requests: string[] = []
  const client = createTransport(profile, {
    fetch: async (url, init) => {
      const op = new URL(url).searchParams.get('op')
      if (op === 'state') return Response.json(state)
      requests.push((init.method ?? 'GET') + ' ' + op)
      if (op === 'update_check') {
        assert.equal(init.body, '{}')
        return Response.json({ queued: 'u-1' }, { status: 202 })
      }
      return Response.json(failed)
    },
  })
  await client.state(home)
  const pending = client.command('local', check)
  await drain()
  t.mock.timers.tick(1500)
  assert.deepEqual(await pending, failed)
  assert.deepEqual(await client.query('local', 'update', {}, signal), failed)
  assert.deepEqual(requests, ['POST update_check', 'GET result', 'GET update'])
})

test('an install is bound to the confirmed release, current route and administrative access', async () => {
  for (const report of [
    { ...available, latest: '2.0.2' },
    { ...available, status: 'error', error: 'unreachable' },
    { ...available, newer: false },
    { ...available, install: { can: false } },
    { ...available, install: { can: true, job: { done: false } } },
    { ...available, install: { can: true, why: 'running' } },
    { ...available, current: available.latest },
    { ok: true },
  ]) {
    let posts = 0
    const client = createTransport(profile, {
      fetch: async (url, init) => {
        if (init.method === 'POST') posts++
        return Response.json(url.includes('op=state') ? state : report)
      },
    })
    await client.state(home)
    await assert.rejects(client.command('local', install), /Check for updates again|Version unavailable/)
    assert.equal(posts, 0)
  }
  let calls = 0
  const paired = createTransport(
    { ...profile, paired: true },
    {
      fetch: async () => {
        calls++
        return Response.json(state)
      },
    },
  )
  await paired.state(home)
  await assert.rejects(paired.command('local', check), /dashboard key/)
  await assert.rejects(paired.command('local', install), /dashboard key/)
  assert.equal(calls, 1)
})

test('a lost update acknowledgement or installer refusal never causes a second install request', async () => {
  for (const [reply, reason] of [
    [() => Promise.reject(Error(profile.key)), /confirm the change/],
    [() => Response.json({ ok: true }), /confirm the change/],
    [() => Response.json({ error: 'update_running' }, { status: 409 }), /already in progress/],
  ] as const) {
    const requests: string[] = []
    const client = createTransport(profile, {
      fetch: async (url, init) => {
        const op = new URL(url).searchParams.get('op')
        if (op === 'state') return Response.json(state)
        requests.push((init.method ?? 'GET') + ' ' + op)
        if (op === 'update') return Response.json(available)
        return reply()
      },
    })
    await client.state(home)
    await assert.rejects(client.command('local', install), reason)
    assert.deepEqual(requests, ['GET update', 'POST update_install'])
  }
})

test('changing networks while verifying a release cancels the install before the POST', async () => {
  let resolve!: (response: Response) => void
  const report = new Promise<Response>((finish) => {
    resolve = finish
  })
  let posts = 0
  const client = createTransport(profile, {
    getAccessToken: async () => 'test-token',
    fetch: async (url, init) => {
      if (init.method === 'POST') posts++
      if (url.includes('op=state')) return Response.json(state)
      return report
    },
  })
  await client.state(home)
  const pending = client.command('local', install)
  await client.state({ wifi: false })
  resolve(Response.json(available))
  await assert.rejects(pending, /current reading/)
  assert.equal(posts, 0)
})

test('phone invites accept only a one-time code and never forward extra fields', async () => {
  const code = 'a'.repeat(32)
  let request = 0
  const client = createTransport(profile, {
    fetch: async (url, init) => {
      if (!init.method) return Response.json(state)
      assert.equal(new URL(url).searchParams.get('op'), 'mobile_invite')
      assert.equal(init.method, 'POST')
      return Response.json({ code: request++ ? 'bad' : code, key: 'ignored' })
    },
  })
  await client.state(home)
  const invite = { op: 'mobile_invite', body: {} } as const
  assert.deepEqual(await client.command('local', invite), { code })
  await assert.rejects(client.command('local', invite), /confirm/)
  assert.equal(request, 2)
})

test('router jobs post once and only report success for the acknowledged job', async () => {
  for (const outcome of ['success', 'wrong', 'failure']) {
    const calls: string[] = []
    const client = createTransport(profile, {
      fetch: async (url, init) => {
        const path = new URL(url)
        if (path.searchParams.get('op') === 'state') return Response.json(state)
        calls.push((init.method ?? 'GET') + ' ' + path.pathname + path.search)
        if (init.method === 'POST') return Response.json({ job: 'job-1' }, { status: 202 })
        assert.equal(init.body, undefined)
        return Response.json({
          id: outcome === 'wrong' ? 'job-2' : 'job-1',
          done: true,
          ok: outcome === 'success',
          error: outcome === 'failure' ? 'private diagnostic' : undefined,
        })
      },
    })
    await client.state(home)
    const result = client.command('local', { op: 'vpn_job', body: { verb: 'restart', id: 'c1' } })
    if (outcome === 'success') assert.deepEqual(await result, { ok: true })
    else await assert.rejects(result, outcome === 'wrong' ? /confirm/ : /VPN change/)
    assert.deepEqual(calls, ['POST /api/x?op=vpn_job', 'GET /api/remote/job?id=job-1'])
  }
})
test('a protected remote connection cannot be used to modify the access service', async () => {
  let calls = 0
  const client = createTransport(profile, {
    getAccessToken: async () => 'token',
    fetch: async () => {
      calls++
      return Response.json(state)
    },
  })
  await client.state({ wifi: false })
  await assert.rejects(
    client.command('cloudflare', { op: 'remote_disconnect', body: { kind: 'cloudflare' } }),
    /locally/,
  )
  assert.equal(calls, 1)
})
test('destination consent and test failures are not successful saves or echoed server errors', async () => {
  const client = createTransport(profile, {
    fetch: async (url, init) => {
      if (!init.method) return Response.json(state)
      const op = new URL(url).searchParams.get('op')
      if (op === 'sync_test') return Response.json({ ok: false, status: 401 })
      if (op === 'sync_apply') return Response.json({ ok: false, need_consent: 'sync_migrate' })
      return Response.json({ ok: false, detail: 'sensitive destination details' }, { status: 400 })
    },
  })
  await client.state(home)
  const sink = { id: 'db', type: 'libsql', level: 'devices', enabled: true, label: 'Home' } as const
  assert.deepEqual(await client.command('local', { op: 'sync_test', body: { sink } }), {
    ok: false,
    status: 401,
  })
  assert.deepEqual(await client.command('local', { op: 'sync_apply', body: { sink } }), {
    ok: false,
    need_consent: 'sync_migrate',
  })
  await assert.rejects(
    client.command('local', { op: 'sync_remove', body: { id: 'db', forget_queue: true } }),
    /declined the destination settings/,
  )
})

test('a job may appear late, but a lost job is never re-submitted', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let gets = 0,
    posts = 0
  const client = createTransport(profile, {
    fetch: async (url, init) => {
      if (new URL(url).searchParams.get('op') === 'state') return Response.json(state)
      if (init.method === 'POST') {
        assert.equal(new URL(url).pathname, '/api/remote/verify')
        posts++
        return Response.json({ job: 'j1' }, { status: 202 })
      }
      gets++
      if (gets === 2) return Response.json({ id: 'j1', done: false })
      return Response.json({ error: 'job' }, { status: 404 })
    },
  })
  await client.state(home)
  const checked = assert.rejects(
    client.command('local', { op: 'remote_verify', body: { kind: 'cloudflare' } }),
    /confirm/,
  )
  await drain()
  for (let i = 0; i < 2; i++) {
    t.mock.timers.tick(1500)
    await drain()
  }
  await checked
  assert.equal(gets, 3)
  assert.equal(posts, 1)
})
