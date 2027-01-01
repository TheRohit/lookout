import { strict as assert } from 'node:assert'
import { createHash, randomBytes } from 'node:crypto'
import test from 'node:test'
import { callback, createAccess, SetupRequired } from './oauth.ts'

const origin = 'https://router.example.com'
const metadata = origin + '/.well-known/cloudflare-access-protected-resource/'
const team = 'https://example.cloudflareaccess.com'
const oauth = team + '/cdn-cgi/access/oauth/'
const tokens = {
  token_type: 'Bearer',
  access_token: 'oauth:original',
  refresh_token: 'refresh',
  expires_in: 600,
}
const digest = (text) => createHash('sha256').update(text).digest('base64url')

function flow() {
  const store = new Map()
  const calls = []
  const options = {
    metadata,
    resource: { resource: origin, authorization_servers: [team] },
    server: {
      issuer: new URL(team).hostname,
      token_endpoint: oauth + 'token',
      authorization_endpoint: oauth + 'authorization',
      registration_endpoint: oauth + 'registration',
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
    },
    reply: (state) => callback + '?code=valid&state=' + state,
    tokens,
    refresh: () => Response.json({ ...tokens, access_token: 'oauth:renewed', refresh_token: 'next' }),
  }
  let opened
  const platform = {
    random: async () => randomBytes(32).toString('hex'),
    sha256Base64: async (text) => createHash('sha256').update(text).digest('base64'),
    read: async (key) => store.get(key) ?? null,
    write: async (key, data) => store.set(key, data),
    remove: async (key) => store.delete(key),
    async openBrowser(url, redirect) {
      opened = new URL(url)
      assert.equal(redirect, callback)
      return options.reply(opened.searchParams.get('state'))
    },
    async request(url, init) {
      calls.push({ url, ...init })
      switch (url) {
        case origin + '/':
          return Response.json(
            {},
            {
              status: options.status ?? 401,
              headers: {
                'www-authenticate': 'Bearer realm="OAuth", resource_metadata="' + options.metadata + '"',
              },
            },
          )
        case metadata:
          return Response.json(options.resource)
        case team + '/.well-known/oauth-authorization-server':
          return Response.json(options.server)
        case oauth + 'registration':
          if (options.registrationError)
            return Response.json({ error: options.registrationError }, { status: 400 })
          return Response.json({ client_id: 'public' })
        case oauth + 'token':
          return init.body.includes('grant_type=refresh_token')
            ? options.refresh()
            : Response.json(options.tokens)
        default:
          throw new Error('Unexpected request')
      }
    },
  }
  return { ...createAccess(platform), calls, store, platform, options, opened: () => opened }
}

test('interactive sign-in uses the system browser, a public client, resource, state and S256', async () => {
  const app = flow()
  assert.equal(await app.accessToken(origin), null)
  assert.equal(app.calls.length, 0)
  await app.signIn(origin)
  for (const request of app.calls) {
    assert.equal(request.credentials, 'omit')
    assert.equal(request.redirect, 'manual')
    assert.deepEqual(
      Object.keys(request.headers).sort(),
      request.body ? ['Accept', 'Content-Type'] : ['Accept'],
    )
  }
  const registration = JSON.parse(app.calls[3].body)
  assert.equal(registration.resource, origin)
  assert.equal(registration.token_endpoint_auth_method, 'none')
  assert.deepEqual(registration.redirect_uris, [callback])
  const authorization = app.opened()
  assert.equal(authorization.origin + authorization.pathname, oauth + 'authorization')
  assert.equal(authorization.searchParams.get('redirect_uri'), callback)
  assert.equal(authorization.searchParams.get('resource'), origin)
  assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256')
  assert.ok(authorization.searchParams.get('state'))
  assert.ok(!authorization.searchParams.has('code_verifier'))
  const exchange = new URLSearchParams(app.calls[4].body)
  assert.equal(exchange.get('resource'), origin)
  assert.equal(exchange.get('code'), 'valid')
  assert.equal(exchange.get('client_id'), 'public')
  assert.equal(digest(exchange.get('code_verifier')), authorization.searchParams.get('code_challenge'))
  assert.equal(await app.accessToken(origin + '/'), tokens.access_token)
  assert.equal(await createAccess(app.platform).accessToken(origin), tokens.access_token)
  assert.equal(await app.accessToken('https://other.example.com'), null)
  await app.signOut(origin)
  assert.equal(app.store.size, 0)
  assert.equal(await app.accessToken(origin), null)
  assert.equal(app.calls.length, 5)
})

test('never registers with an untrusted provider or weakened PKCE configuration', async () => {
  for (const change of [
    (opts) => {
      opts.metadata = 'https://phishing.example/.well-known/resource'
    },
    (opts) => {
      opts.resource.resource = 'https://other.example.com'
    },
    (opts) => {
      opts.resource.authorization_servers = ['https://example.cloudflareaccess.com.bad.com']
    },
    (opts) => {
      opts.server.issuer = 'someone-else.cloudflareaccess.com'
    },
    (opts) => {
      opts.server.token_endpoint = 'https://phishing.example/token'
    },
    (opts) => {
      opts.server.code_challenge_methods_supported = ['plain']
    },
  ]) {
    const app = flow()
    change(app.options)
    await assert.rejects(app.signIn(origin), /Managed OAuth/)
    assert.ok(app.calls.length <= 3)
    assert.ok(!app.opened())
  }
  for (const input of ['http://router.example.com', origin + '/path', 'https://user@example.com']) {
    const app = flow()
    await assert.rejects(app.signIn(input))
    assert.equal(app.calls.length, 0)
  }
})

test('cancellation and invalid callbacks never send an authorization code', async () => {
  for (const reply of [
    () => null,
    () => callback + '?state=wrong&code=stolen',
    (state) => callback + '-extra?state=' + state + '&code=stolen',
    (state) => callback + '?state=' + state + '&state=other&code=stolen',
    (state) => callback + '?state=' + state + '&error=access_denied',
  ]) {
    const app = flow()
    app.options.reply = reply
    await assert.rejects(app.signIn(origin))
    assert.equal(app.calls.length, 4)
    assert.equal(app.store.size, 0)
  }
})

test('a token issued for another resource is never stored', async () => {
  const app = flow()
  app.options.tokens = { ...tokens, resource: 'https://elsewhere.example.com/' }
  await assert.rejects(app.signIn(origin), /Could not sign in/)
  assert.equal(app.store.size, 0)
})

test('concurrent readers share a token refresh, rotate the grant and respect sign-out', async () => {
  const app = flow()
  app.options.tokens = { ...tokens, expires_in: 1 }
  await app.signIn(origin)
  const [a, b] = await Promise.all([app.accessToken(origin), app.accessToken(origin)])
  assert.equal(a, 'oauth:renewed')
  assert.equal(a, b)
  assert.equal(app.calls.length, 6)
  assert.equal(JSON.parse([...app.store.values()][0]).refresh, 'next')
  assert.equal(new URLSearchParams(app.calls[5].body).get('refresh_token'), tokens.refresh_token)
  await app.signIn(origin)
  await Promise.all([app.accessToken(origin), app.signOut(origin)])
  assert.equal(app.store.size, 0)
})

test('transient errors keep the grant, invalid_grant clears it without opening the browser', async () => {
  const app = flow()
  app.options.tokens = { ...tokens, expires_in: 1 }
  await app.signIn(origin)
  app.options.refresh = () => {
    throw new Error('sensitive transport error')
  }
  await assert.rejects(app.accessToken(origin), /Could not reach the sign-in service/)
  assert.equal(app.store.size, 1)
  app.options.refresh = () => Response.json({ error: 'invalid_grant' }, { status: 400 })
  assert.equal(await app.accessToken(origin), null)
  assert.equal(app.store.size, 0)
  assert.equal(app.calls.length, 7)
})

test('offer setup only for an expected tunnel challenge or missing client configuration', async () => {
  for (const [status, metadataUrl, offer] of [
    [302, metadata, true],
    [302, 'https://other.example.org/', false],
    [403, metadata, false],
  ]) {
    const f = flow()
    Object.assign(f.options, { status, metadata: metadataUrl })
    await assert.rejects(f.signIn(origin), (e) => e instanceof SetupRequired === offer)
    assert.equal(f.calls.length, 1)
  }
  const f = flow()
  delete f.options.server.registration_endpoint
  await assert.rejects(f.signIn(origin), SetupRequired)
  assert.equal(f.calls.length, 3)
  const g = flow()
  g.options.registrationError = 'invalid_redirect_uri'
  await assert.rejects(g.signIn(origin), SetupRequired)
  assert.equal(g.calls.length, 4)
  assert.equal(g.opened(), undefined)
})
