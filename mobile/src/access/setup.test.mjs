import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomBytes, createHash } from 'node:crypto'
import { callback, SetupRequired } from './oauth.ts'
import { associated, createSetup, returnUrl, SetupWarning, signInAfterSetup, supported } from './setup.ts'
import worker from '../../callback/worker.mjs'

const host = 'router.example.org'
const origin = 'https://' + host
const auth = 'https://dash.cloudflare.com/oauth2/'
const accounts = 'https://api.cloudflare.com/client/v4/accounts'
const account = 'a'.repeat(32)
const id = '11111111-1111-1111-1111-111111111111'
const apps = accounts + '/' + account + '/access/apps'
const app = apps + '/' + id
const digest = (v) => createHash('sha256').update(v).digest('base64url')
const result = (value) => Response.json({ success: true, result: value, result_info: { total_count: 1 } })
const expected = {
  enabled: true,
  dynamic_client_registration: {
    enabled: true,
    allowed_uris: [callback],
    allow_any_on_localhost: false,
    allow_any_on_loopback: false,
  },
}

function fixture() {
  const record = {
    type: 'self_hosted',
    id,
    domain: host,
    self_hosted_domains: [host],
    destinations: [{ type: 'public', uri: host }],
    updated_at: 'old',
    policies: [
      {
        id: '22222222-2222-2222-2222-222222222222',
        precedence: 1,
        reusable: true,
        decision: 'allow',
        include: [{ email: { email: 'test@example.org' } }],
        exclude: [],
        require: [],
      },
    ],
    name: 'Dashboard',
  }
  const options = {
    reply: (state) => returnUrl + '?state=' + state + '&code=one-time',
    grant: { access_token: 'temporary', token_type: 'Bearer' },
    override: () => undefined,
  }
  const abort = new AbortController()
  const calls = []
  let browser
  const setup = createSetup({
    async random() {
      return randomBytes(32).toString('hex')
    },
    async sha256Base64(v) {
      return createHash('sha256').update(v).digest('base64')
    },
    async openBrowser(url, redirect) {
      browser = new URL(url)
      assert.equal(redirect, returnUrl)
      return options.reply(browser.searchParams.get('state'))
    },
    async request(url, init) {
      calls.push({ url, ...init })
      const reply = options.override(url, init)
      if (reply) return reply
      if (url === auth + 'token') return Response.json(options.grant)
      if (url === auth + 'revoke') return new Response(null, { status: 200 })
      if (url === accounts) return result([{ id: account }])
      if (url === apps + '?exact=true&domain=' + host) return result([record])
      if (url === app) {
        if (init.method === 'PUT') {
          const { policies, ...update } = JSON.parse(init.body)
          assert.deepEqual(
            policies,
            record.policies.map(({ id, precedence }) => ({ id, precedence })),
          )
          assert.ok(!('id' in update || 'updated_at' in update))
          Object.assign(record, update, { updated_at: 'new' })
        }
        return result(record)
      }
      throw Error('unexpected request')
    },
  })
  return {
    calls,
    record,
    options,
    abort,
    browser: () => browser,
    run: (target = origin) => setup(target, abort.signal),
  }
}

test('management PKCE is isolated, exact-host-only and revoked before returning', async () => {
  const f = fixture()
  const original = structuredClone(f.record)
  await f.run()
  const browser = f.browser()
  assert.equal(browser.origin + browser.pathname, auth + 'auth')
  const params = browser.searchParams
  assert.equal(params.get('scope'), 'account-settings.read access-app.read access-app.write')
  assert.equal(params.get('redirect_uri'), returnUrl)
  assert.equal(params.get('code_challenge_method'), 'S256')
  assert.equal(params.get('response_type'), 'code')
  assert.ok(!browser.href.includes(host))
  const exchange = new URLSearchParams(f.calls[0].body)
  assert.equal(exchange.get('redirect_uri'), returnUrl)
  assert.equal(exchange.get('code'), 'one-time')
  assert.equal(exchange.get('client_id'), params.get('client_id'))
  assert.equal(digest(exchange.get('code_verifier')), params.get('code_challenge'))
  assert.equal(f.calls.filter((c) => c.method === 'PUT').length, 1)
  assert.deepEqual(f.record, { ...original, oauth_configuration: expected, updated_at: 'new' })
  for (const call of f.calls) {
    assert.equal(call.redirect, 'error')
    assert.equal(call.credentials, 'omit')
    if (call.url.startsWith(accounts)) assert.equal(call.headers.Authorization, 'Bearer temporary')
    else assert.equal(call.headers.Authorization, undefined)
  }
  assert.equal(f.calls.at(-1).url, auth + 'revoke')
  assert.equal(new URLSearchParams(f.calls.at(-1).body).get('token'), 'temporary')
})

test('no exchange after cancellation, replay, ambiguous or wrong callback', async () => {
  for (const reply of [
    () => null,
    () => returnUrl + '?code=x&state=wrong',
    (s) => callback + '?code=x&state=' + s,
    (s) => returnUrl + '?code=x&state=' + s + '&state=' + s,
    (s) => returnUrl + '?code=x&code=y&state=' + s,
    (s) => returnUrl + '?code=x&state=' + s + '#fragment',
    (s) => returnUrl + '?code=x&state=' + s + '&error=denied',
  ]) {
    const f = fixture()
    f.options.reply = reply
    await assert.rejects(f.run())
    assert.equal(f.calls.length, 0)
  }
  const f = fixture()
  for (const target of ['http://router.example.org', origin + '/path', 'https://user@router.example.org']) {
    await assert.rejects(f.run(target))
    assert.equal(f.browser(), undefined)
  }
  const pending = f.run()
  await assert.rejects(f.run(), /current setup/)
  f.abort.abort()
  await assert.rejects(pending)
  assert.equal(f.calls.length, 0)
})

test('reject shared, bypassed, mismatched, incomplete and conflicting applications without a write', async () => {
  for (const change of [
    { domain: 'other.example.org' },
    { domain: '*.example.org' },
    { domain: host + '/private' },
    { scim_config: { secret: 'redacted' } },
    { unknown_setting: 'preserve' },
    { oauth_configuration: { unknown_setting: true } },
    { type: 'saas' },
    { id: '../../x' },
    { policies: [] },
    { policies: [{ decision: 'allow' }, { decision: 'bypass' }] },
    { self_hosted_domains: [host, 'other'] },
    { destinations: [{ type: 'public', uri: host + '/path' }] },
    { oauth_configuration: { dynamic_client_registration: { allowed_uris: ['https://other.example.org'] } } },
    { oauth_configuration: { dynamic_client_registration: { allow_any_on_loopback: true } } },
  ]) {
    const f = fixture()
    Object.assign(f.record, change)
    await assert.rejects(f.run())
    assert.ok(!f.calls.some((c) => c.method === 'PUT'))
    assert.equal(f.calls.at(-1).url, auth + 'revoke')
  }
})

test('reject pagination, redirects, concurrent edits and unexpected grants, revoke on every exit', async () => {
  for (const mode of ['account', 'app', 'redirect', 'edit', 'abort', 'extra', 'refresh']) {
    const f = fixture()
    let reads = 0
    if (mode === 'refresh') f.options.grant.refresh_token = 'unexpected'
    if (mode === 'extra') f.options.grant.scope = 'offline_access'
    f.options.override = (url, init) => {
      if ((mode === 'account' && url === accounts) || (mode === 'app' && url.startsWith(apps + '?')))
        return Response.json({
          success: true,
          result: [mode === 'app' ? f.record : { id: account }],
          result_info: { total_count: 2 },
        })
      if (url === app && init.method === 'GET') {
        reads++
        if (mode === 'redirect') return new Response(null, { status: 302 })
        if (mode === 'edit' && reads === 2) f.record.updated_at = 'different'
        if (mode === 'abort') f.abort.abort()
      }
    }
    await assert.rejects(f.run())
    assert.ok(!f.calls.some((c) => c.method === 'PUT'))
    assert.equal(f.calls.at(-1).url, auth + 'revoke')
    assert.equal(f.calls.filter((c) => c.url === auth + 'revoke').length, mode === 'refresh' ? 2 : 1)
  }
})

test('already configured is a no-op and an unverified write is never retried', async () => {
  const f = fixture()
  f.record.oauth_configuration = expected
  await f.run()
  assert.ok(!f.calls.some((c) => c.method === 'PUT'))
  assert.equal(f.calls.at(-1).url, auth + 'revoke')
  const stale = fixture()
  stale.options.override = (_, init) => (init.method === 'PUT' ? result(stale.record) : undefined)
  await assert.rejects(stale.run(), /verified/)
  assert.equal(stale.calls.filter((c) => c.method === 'PUT').length, 1)
  assert.equal(stale.calls.at(-1).url, auth + 'revoke')
})

test('failed cleanup warns the user, never surfaces raw credentials or response errors', async () => {
  const f = fixture()
  f.options.override = (url) => {
    if (url === auth + 'revoke') throw Error('secret')
  }
  await assert.rejects(f.run(), (e) => /revoke/.test(e.message) && !e.message.includes('secret'))
})

test('callback host only serves release associations and never relays authorization codes', async () => {
  const request = async (path, env = {}) => worker.fetch(new Request(new URL(path, returnUrl)), env)
  const apple = '/.well-known/apple-app-site-association'
  const android = '/.well-known/assetlinks.json'
  assert.equal((await request(apple)).status, 404)
  assert.equal((await request(android)).status, 404)
  const aasa = await (await request(apple, { APPLE_TEAM_ID: 'ABC1234567' })).json()
  assert.deepEqual(aasa.webcredentials.apps, ['ABC1234567.dev.rohitm.lookout'])
  assert.equal(associated(true, aasa), true)
  assert.equal(associated(true, { webcredentials: { apps: ['ABC1234567.other'] } }), false)
  const links = await (await request(android, { ANDROID_CERT_SHA256: Array(32).fill('AA').join(':') })).json()
  assert.equal(links[0].target.package_name, 'dev.rohitm.lookout')
  assert.equal(associated(false, links), true)
  links[0].target.sha256_cert_fingerprints = []
  assert.equal(associated(false, links), false)
  const res = await request(returnUrl + '?code=secret&state=value')
  assert.equal(res.status, 303)
  assert.equal(res.headers.get('location'), new URL(returnUrl).pathname + '/closed')
  const closed = await request(res.headers.get('location'))
  assert.equal(closed.status, 200)
  assert.doesNotMatch(await closed.text(), /secret|value/)
  assert.equal(closed.headers.get('location'), null)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer')
  assert.doesNotMatch(await res.text(), /secret|value/)
})

test('unsupported OS versions and missing associations fail closed', () => {
  for (const [os, version, allowed] of [
    ['ios', '17.3.1', false],
    ['ios', '17.4', true],
    ['ios', '17.10', true],
    ['ios', 'unknown', false],
    ['android', 30, false],
    ['android', 31, true],
    ['android', NaN, false],
    ['web', 99, false],
  ])
    assert.equal(supported(os, version), allowed)
  for (const ios of [true, false])
    for (const data of [null, {}, [], [{}]]) assert.equal(associated(ios, data), false)
})

test('refuse legacy or open policies and verify the original policy rules after writing', async () => {
  for (const change of [
    { reusable: false },
    { include: [{ everyone: {} }] },
    { precedence: 2 },
    { require: undefined },
  ]) {
    const f = fixture()
    Object.assign(f.record.policies[0], change)
    await assert.rejects(f.run(), /policy/)
    assert.ok(!f.calls.some((c) => c.method === 'PUT'))
  }
  for (const field of ['require', 'updated_at']) {
    const f = fixture()
    f.options.override = (url, init) => {
      if (init.method === 'PUT')
        f.record.policies[0][field] = field === 'require' ? [{ everyone: {} }] : 'new'
    }
    if (field === 'require') await assert.rejects(f.run(), SetupWarning)
    else await f.run()
    assert.equal(f.calls.at(-1).url, auth + 'revoke')
  }
})

test('reject an expired browser session before exchanging its code', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const f = fixture()
  f.options.reply = (state) => {
    t.mock.timers.tick(300000)
    return returnUrl + '?code=old&state=' + state
  }
  await assert.rejects(f.run(), /expired/)
  assert.equal(f.calls.length, 0)
})

test('lost exchanges warn, rejected exchanges stop, malformed grants are revoked', async () => {
  for (const status of [400, 502, 200]) {
    const f = fixture()
    f.options.override = (url) =>
      url === auth + 'token' ? Response.json({ error: 'secret' }, { status }) : undefined
    await assert.rejects(
      f.run(),
      (e) => e instanceof SetupWarning === (status !== 400) && !e.message.includes('secret'),
    )
    assert.equal(f.calls.length, 1)
  }
  const f = fixture()
  f.options.grant.token_type = 'Basic'
  await assert.rejects(f.run())
  assert.deepEqual(
    f.calls.map((c) => c.url),
    [auth + 'token', auth + 'revoke'],
  )
})

test('failed writes and cleanup are reported separately, only revocation retries', async () => {
  for (const status of [403, 502, 200]) {
    const f = fixture()
    f.options.override = (url, init) => {
      if (init.method === 'PUT' && status !== 200) return new Response(null, { status })
      if (url === auth + 'revoke') throw Error('offline')
    }
    await assert.rejects(
      f.run(),
      (e) =>
        e instanceof SetupWarning &&
        /revoke/.test(e.message) &&
        e.message.includes(status === 403 ? 'rejected' : status === 502 ? 'verified' : 'ready'),
    )
    assert.equal(f.calls.filter((c) => c.method === 'PUT').length, 1)
    assert.equal(f.calls.filter((c) => c.url === auth + 'revoke').length, 2)
  }
})

test('retry only setup propagation, never cancelled sign-in or an aborted screen', async () => {
  for (const outcome of ['propagating', 'cancelled', 'left']) {
    const abort = new AbortController()
    let calls = 0
    const run = signInAfterSetup(
      origin,
      abort.signal,
      async (address) => {
        assert.equal(address, origin)
        calls++
        if (outcome === 'cancelled') throw Error('cancelled')
        if (calls === 1) throw new SetupRequired()
      },
      async () => {
        if (outcome === 'left') abort.abort()
      },
    )
    if (outcome === 'cancelled') await assert.rejects(run, /cancelled/)
    else await run
    assert.equal(calls, outcome === 'left' ? 0 : outcome === 'cancelled' ? 1 : 2)
  }
})

test('native configuration, callback handler and OAuth client agree on the same HTTPS return path', async () => {
  const { readFile } = await import('node:fs/promises')
  const read = async (path) => JSON.parse(await readFile(new URL('../../' + path, import.meta.url), 'utf8'))
  const { expo } = await read('app.json')
  const { hostname, pathname, protocol } = new URL(returnUrl)
  assert.equal(protocol, 'https:')
  assert.deepEqual(expo.ios.associatedDomains, ['webcredentials:' + hostname])
  assert.equal(expo.ios.bundleIdentifier, expo.android.package)
  assert.equal(expo.scheme, expo.android.package)
  assert.equal(callback, expo.scheme + '://oauth/callback')
  const [intent] = expo.android.intentFilters
  assert.equal(intent.autoVerify, true)
  assert.deepEqual(intent.data, [{ scheme: 'https', host: hostname, path: pathname }])
  const config = await read('callback/wrangler.jsonc')
  assert.equal(config.workers_dev, false)
  assert.equal(config.preview_urls, false)
  assert.equal(config.observability.enabled, false)
  assert.deepEqual(config.routes, [
    hostname + '/.well-known/apple-app-site-association',
    hostname + '/.well-known/assetlinks.json',
    hostname + pathname + '*',
  ])
  for (const url of [
    returnUrl.replace('https:', 'http:'),
    returnUrl.replace(hostname, 'other.example.org'),
    returnUrl + '/other',
    returnUrl + '/closed?code=unexpected',
  ]) {
    const res = await worker.fetch(new Request(url), {})
    assert.equal(res.status, 404)
    assert.equal(res.headers.get('location'), null)
  }
})
