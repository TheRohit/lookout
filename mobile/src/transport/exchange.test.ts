import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as drain } from 'node:timers/promises'
import { redeem } from '../pairing/pair.ts'
import { createTransport } from './index.ts'

const cloudflare = 'https://router.example.org'
const profile = { cloudflare, key: 'dashboard-key' }
const options = { wifi: false, signal: new AbortController().signal }
const invite = { lookout: 1, via: 'cloudflare', origin: cloudflare, code: 'a'.repeat(32) } as const
const command = { op: 'mobile_revoke', body: {} } as const
const state = () => Response.json({ schema: 2, router: {}, ts: 1234 })

test('invalid bearer tokens never reach the router through state, commands or pairing', async () => {
  for (const token of [null, '', 'has spaces', 'two\nlines', 'nul\0byte', 'tab\t', 'del\x7f']) {
    let calls = 0
    const request = async () => {
      calls++
      return state()
    }
    const client = createTransport(profile, { fetch: request, getAccessToken: async () => token })
    await assert.rejects(client.state(options), { code: 'access' })
    await assert.rejects(redeem(invite, { ...options, token, request }), { code: 'access' })
    assert.equal(calls, 0)
    const admin = createTransport(profile, {
      fetch: request,
      getAccessToken: async () => (calls ? token : 'valid'),
    })
    await admin.state(options)
    await assert.rejects(admin.command('cloudflare', command), /Sign in/)
    assert.equal(calls, 1)
  }
})

test('redirects, mixed-case HTML and remote challenges cannot masquerade as router JSON', async () => {
  const key = 'm.' + invite.code + '.' + 'b'.repeat(64)
  for (const [status, headers] of [
    [307, { Location: 'https://other.example.org' }],
    [200, { 'Content-Type': 'TeXt/HTmL; charset=utf-8' }],
    [401, { 'WWW-Authenticate': 'Bearer' }],
  ] as const) {
    let calls = 0
    const request = async () => {
      calls++
      return Response.json(
        { schema: 2, router: {}, ts: 1234, ok: true, key, error: status === 401 ? 'code' : undefined },
        { status, headers },
      )
    }
    let ready = false
    const client = createTransport(profile, {
      getAccessToken: async () => 'valid',
      fetch: async () => (ready ? state() : request()),
    })
    await assert.rejects(client.state(options), { code: 'access' })
    ready = true
    await client.state(options)
    ready = false
    await assert.rejects(client.command('cloudflare', command), /Sign in/)
    await assert.rejects(client.query('cloudflare', 'pcap', {}, options.signal), /Sign in/)
    await assert.rejects(redeem(invite, { ...options, request, token: 'valid' }), { code: 'access' })
    assert.equal(calls, 4)
  }
})

test('a stalled token refresh has its own deadline and late completion cannot send a request', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const token = Promise.withResolvers<string>()
  let calls = 0
  const client = createTransport(profile, {
    getAccessToken: () => token.promise,
    fetch: async () => {
      calls++
      return state()
    },
  })
  const pending = client.state(options)
  t.mock.timers.tick(10000)
  await assert.rejects(pending, { code: 'timeout' })
  token.resolve('late')
  await drain()
  assert.equal(calls, 0)
})

test('reset during a queued write stops polling immediately without resubmitting the change', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const requests: string[] = []
  const client = createTransport(profile, {
    getAccessToken: async () => 'valid',
    fetch: async (url, init) => {
      if (url.includes('op=state')) return state()
      requests.push(init.method ?? 'GET')
      return Response.json({ queued: 'job-1' }, { status: 202 })
    },
  })
  await client.state(options)
  const pending = client.command('cloudflare', command)
  await drain()
  client.reset()
  await assert.rejects(pending, /confirm the change/)
  t.mock.timers.tick(90000)
  await drain()
  assert.deepEqual(requests, ['POST'])
})

test('pairing stops at its deadline even when the response body ignores cancellation', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const body = Promise.withResolvers<unknown>()
  let attempts = 0
  const result = redeem(invite, {
    ...options,
    token: 'valid',
    request: async () => {
      attempts++
      return { status: 200, headers: new Headers(), json: () => body.promise }
    },
  })
  await drain()
  t.mock.timers.tick(12000)
  await assert.rejects(result, { code: 'connection' })
  body.resolve({ key: 'm.' + invite.code + '.' + 'b'.repeat(64) })
  await drain()
  assert.equal(attempts, 1)
})

test('a slow sign-in leaves the full router read budget available', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const client = createTransport(profile, {
    getAccessToken: async () => {
      await new Promise((resolve) => setTimeout(resolve, 9000))
      return 'fresh'
    },
    fetch: async () => {
      await new Promise((resolve) => setTimeout(resolve, 3000))
      return state()
    },
  })
  const pending = client.state(options)
  t.mock.timers.tick(9000)
  await drain()
  t.mock.timers.tick(3000)
  assert.equal((await pending).via, 'cloudflare')
})
