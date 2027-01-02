import assert from 'node:assert/strict'
import test from 'node:test'
import { createTransport, normalizeOrigin, retryDelay, TransportError } from './index.ts'

const network = {
  local: '192.168.1.1',
  tailscale: 'https://router.home.ts.net',
  cloudflare: 'https://home.example.org',
  key: 'abc%=;def',
}
const home = { wifi: true, allowHttp: true }
const mobile = { wifi: false }
const doc = { schema: 2, ts: 1200, router: {}, events: [{ text: 'Online' }] }
const ok = () => Response.json(doc)
const fails = (code: TransportError['code']) => (cause: unknown) =>
  cause instanceof TransportError && cause.code === code

test('only explicit dashboard origins, HTTPS remotely and private IPs for cleartext', () => {
  assert.equal(normalizeOrigin('local', '192.168.1.1'), 'http://192.168.1.1:8080')
  assert.equal(normalizeOrigin('local', '[fd00::f]:8111'), 'http://[fd00::f]:8111')
  assert.equal(normalizeOrigin('tailscale', ' ROUTER.HOME.TS.NET/ '), network.tailscale)
  assert.equal(normalizeOrigin('cloudflare', 'home.example.org:443'), network.cloudflare)
  assert.equal(normalizeOrigin('local', 'http://10.10.2.1:80'), 'http://10.10.2.1')
  for (const url of [
    'http://8.8.8.8',
    'http://172.32.0.1',
    'http://device.local',
    'http://[fe80::55]',
    'http://192.168.1.1:0',
    'http://192.168.01.02',
    'http://192.168.1.1@bad.example',
    'https://device.lan/#credential',
    'https://bad.example?key=abc',
    'https://a.example:99999',
    'https://ok.example/dashboard',
    'https://bad.example\\@ok.example',
    'ftp://192.168.1.1',
  ]) {
    assert.throws(() => normalizeOrigin('local', url), fails('address'), url)
  }
  assert.throws(() => normalizeOrigin('tailscale', 'http://router.home.ts.net'), fails('address'))
  assert.throws(() => normalizeOrigin('tailscale', 'router.home.ts.net.evil.com'), fails('address'))
  assert.throws(() => normalizeOrigin('cloudflare', 'http://home.example.org'), fails('address'))
  assert.throws(() => normalizeOrigin('cloudflare', 'demo.trycloudflare.com'), fails('address'))
  assert.throws(() => normalizeOrigin('cloudflare', 'home.example.org:8080'), fails('address'))
})

test('plain HTTP needs both Wi-Fi and explicit consent, including after app resume', async () => {
  let requests = 0
  const client = createTransport(
    { local: network.local, key: network.key },
    {
      fetch: async () => {
        requests++
        return ok()
      },
    },
  )
  await assert.rejects(client.state({ wifi: true }), fails('confirm'))
  await assert.rejects(client.state({ wifi: false, allowHttp: true }), fails('offline'))
  assert.equal((await client.state(home)).via, 'local')
  client.reset()
  await assert.rejects(client.state({ wifi: true }), fails('confirm'))
  assert.equal(requests, 1)
})

test('route failover is sticky until reset, credentials never enter a URL or shared cookie jar', async () => {
  const hosts: string[] = []
  const client = createTransport(network, {
    getAccessToken: async (origin) => {
      assert.equal(origin, network.cloudflare)
      return 'oauth:example'
    },
    fetch: async (url, { headers, credentials, redirect }) => {
      const origin = new URL(url).origin
      hosts.push(origin)
      assert.equal(credentials, 'omit')
      assert.equal(redirect, 'manual')
      assert.equal(headers.Cookie, 'lookout_key=abc%25%3D%3Bdef')
      assert.equal(headers.Authorization, origin === network.cloudflare ? 'Bearer oauth:example' : undefined)
      assert.doesNotMatch(url, /abc|oauth:/)
      if (origin === network.tailscale) throw Error('VPN unavailable')
      return ok()
    },
  })
  assert.equal((await client.state({ wifi: true })).via, 'cloudflare')
  assert.equal((await client.state(mobile)).via, 'cloudflare')
  client.reset()
  assert.equal((await client.state(home)).via, 'local')
  assert.deepEqual(hosts, [
    network.tailscale,
    network.cloudflare,
    network.cloudflare,
    'http://192.168.1.1:8080',
  ])
})

test('first fast snapshot, unchanged 204, slim events, force reload and endpoint switch', async () => {
  const queries: string[] = []
  const replies = [
    Response.json(doc, { headers: { ETag: 'W/"t:1"', 'X-Lookout-Ev': 'a', 'X-Lookout-Stale': '1' } }),
    new Response(null, { status: 204 }),
    Response.json({ schema: 2, ts: 1201, router: {} }, { headers: { ETag: '"b"', 'X-Lookout-Ev': 'a' } }),
    Response.json(doc, { headers: { ETag: '"c"' } }),
    ok(),
  ]
  const client = createTransport(network, {
    fetch: async (url) => {
      queries.push(new URL(url).search)
      return replies.shift()!
    },
  })
  const first = await client.state(home)
  assert.equal(first.stale, true)
  assert.equal(first.delayMs, 1200)
  const unchanged = await client.state(home)
  assert.equal(unchanged.raw, null)
  assert.equal(unchanged.stale, true)
  const awake = await client.state(home)
  assert.equal(awake.stale, false)
  assert.deepEqual(awake.raw?.events, doc.events)
  await client.state({ ...home, force: true })
  await client.state(mobile)
  assert.deepEqual(queries, [
    '?op=state&fast=1',
    '?op=state&rev=t%3A1&ev=a',
    '?op=state&rev=t%3A1&ev=a',
    '?op=state',
    '?op=state&fast=1',
  ])
})

test('distinguish expired remote identity, router key, setup and paired access point', async () => {
  const profile = { cloudflare: network.cloudflare, key: network.key }
  const cases = [
    [
      new Response(null, { status: 401, headers: { 'WWW-Authenticate': 'Bearer resource_metadata="..."' } }),
      'access',
    ],
    [Response.redirect('https://other.example/', 302), 'access'],
    [Object.defineProperty(ok(), 'redirected', { value: true }), 'access'],
    [Object.defineProperty(ok(), 'type', { value: 'opaqueredirect' }), 'access'],
    [new Response('Gateway error', { status: 502, headers: { 'Content-Type': 'Text/HTML' } }), 'offline'],
    [new Response('<html>Login</html>', { headers: { 'Content-Type': 'text/html' } }), 'access'],
    [Response.json({ error: 'key' }, { status: 401 }), 'key'],
    [Response.json({ error: 'feeder', main: 'other.example' }, { status: 403 }), 'feeder'],
    [Response.json({ error: 'setup' }, { status: 403 }), 'setup'],
    [Response.json({ error: 'collector not running' }, { status: 503 }), 'offline'],
    [new Response('{'), 'invalid'],
    [new Response(null, { status: 204 }), 'invalid'],
    [Response.json({ schema: 1 }), 'invalid'],
  ] as const
  for (const [response, code] of cases) {
    const client = createTransport(profile, {
      getAccessToken: async () => 'token',
      fetch: async () => response,
    })
    await assert.rejects(client.state(mobile), fails(code))
  }
  let called = false
  const client = createTransport(profile, {
    getAccessToken: async () => null,
    fetch: async () => {
      called = true
      return ok()
    },
  })
  await assert.rejects(client.state(mobile), fails('access'))
  assert.equal(called, false)
})

test('cancel a pending token refresh without sending the key or trying another route', async () => {
  const token = Promise.withResolvers<string>()
  let calls = 0
  const client = createTransport(
    { key: network.key, cloudflare: network.cloudflare },
    {
      getAccessToken: () => token.promise,
      fetch: async () => {
        calls++
        return ok()
      },
    },
  )
  const first = client.state(mobile)
  client.reset()
  token.resolve('expired')
  await assert.rejects(first, fails('aborted'))
  assert.equal(calls, 0)
})

test('abort while fetching, timeout and retry backoff', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const client = createTransport(network, {
    fetch: (_, { signal }) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(Error('aborted')))),
  })
  const controller = new AbortController()
  const pending = client.state({ ...home, signal: controller.signal })
  controller.abort()
  await assert.rejects(pending, fails('aborted'))
  const single = createTransport(
    { local: network.local, key: network.key },
    {
      fetch: (_, { signal }) =>
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(Error('timeout')))),
    },
  )
  const timeout = single.state(home)
  t.mock.timers.tick(10000)
  await assert.rejects(timeout, fails('timeout'))
  assert.deepEqual([1, 2, 3, 4, 5].map(retryDelay), [2000, 4000, 8000, 15000, 15000])
})

test('paired credentials are scoped to each approved origin during failover', async () => {
  const lan = 'http://192.168.1.1:8080'
  const credentials: Record<string, string> = { [lan]: 'first', [network.tailscale]: 'second' }
  const client = createTransport(
    { ...network, key: 'never-shared', pairedKeys: credentials },
    {
      fetch: async (url, init) => {
        const origin = new URL(url).origin
        assert.equal(init.headers.Cookie, 'lookout_key=' + credentials[origin])
        return origin === lan ? new Response(null, { status: 502 }) : ok()
      },
    },
  )
  assert.equal((await client.state(home)).via, 'tailscale')
  const missing = createTransport(
    { key: 'never-shared', pairedKeys: {}, tailscale: network.tailscale },
    {
      fetch: async () => assert.fail('missing token must prevent request'),
    },
  )
  await assert.rejects(missing.state(mobile), fails('key'))
})
