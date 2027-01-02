import assert from 'node:assert/strict'
import test from 'node:test'
import { pairedNetwork, PairingError, parsePairing, redeem, withPairing } from './pair.ts'

const code = '1234567890abcdef'.repeat(2)
const key = 'm.' + code + '.' + 'b'.repeat(64)
const local = { lookout: 1, via: 'local', origin: 'http://192.168.1.1:8080', code } as const
const remote = { ...local, via: 'cloudflare', origin: 'https://router.example.org' } as const
const options = { wifi: true, signal: new AbortController().signal }
const fails = (code: PairingError['code']) => (error: unknown) =>
  error instanceof PairingError && error.code === code && !error.message.includes(local.code)

test('pair again updates only the identified paired profile and preserves alternate routes', () => {
  const old = {
    id: 'one',
    credential: { access: 'readonly' as const, tokens: { [local.origin]: 'old', [remote.origin]: 'other' } },
    name: 'Office',
    local: local.origin,
    cloudflare: remote.origin,
  }
  const manual = { ...old, id: 'two', credential: { access: 'admin' as const, key: 'admin' } }
  const library = { items: [manual, old], selected: manual.id }
  const previous = pairedNetwork(library, local)
  assert.ok(previous)
  const next = withPairing(previous, local, key)
  assert.deepEqual(next, {
    ...old,
    credential: { access: 'readonly', tokens: { [local.origin]: key, [remote.origin]: 'other' } },
  })
  assert.equal(old.credential.tokens[local.origin], 'old')
  assert.equal(pairedNetwork({ items: [manual] }, local), undefined)
  const other = { items: [...library.items, { ...next, id: 'another' }], selected: 'another' }
  assert.equal(other.items.length, 3)
  assert.equal(pairedNetwork(other, local)?.id, 'another')
  assert.equal(pairedNetwork({ items: other.items }, local), undefined)
})

test('accept only Lookout invitations with one canonical dashboard origin and a single-use code', () => {
  for (const data of [local, remote, { ...local, via: 'tailscale', origin: 'https://router.tail.ts.net' }]) {
    assert.deepEqual(parsePairing(JSON.stringify(data)), data)
  }
  for (const changes of [
    { code: code.toUpperCase() },
    { code: code + '\n' },
    { code: code.slice(1) },
    { code: key },
    { lookout: 2 },
    { via: 'other' },
    { via: 'cloudflare' },
    { key },
    { origin: '192.168.1.1:8080' },
    { origin: 'http://1.1.1.1' },
    { origin: 'https://router.example.org/?leak' },
    { origin: 'https://private@router.example.org' },
    { origin: 'https://router.example.org/path' },
    { origin: 'http://router.lan:8080' },
    { origin: 'javascript:void(0)' },
    { origin: 'file:///data' },
  ]) {
    assert.throws(() => parsePairing(JSON.stringify({ ...local, ...changes })), fails('invalid'))
  }
  for (const text of ['null', '{', 'https://router.example.org', code.repeat(60)]) {
    assert.throws(() => parsePairing(text), fails('invalid'))
  }
})

test('only send the invitation to the approved host, never forward credentials', async () => {
  for (const invitation of [local, remote]) {
    let posted = 0
    const result = await redeem(invitation, {
      ...options,
      token: 'oauth:temporary',
      request: async (url, init) => {
        posted++
        assert.equal(url, invitation.origin + '/api/x?op=mobile_pair')
        assert.equal(init.method, 'POST')
        assert.deepEqual(JSON.parse(init.body!), { code })
        assert.equal(init.headers['Content-Type'], 'application/json')
        assert.equal(init.headers.Cookie, undefined)
        assert.equal(init.headers.Authorization, invitation === remote ? 'Bearer oauth:temporary' : undefined)
        assert.equal(init.credentials, 'omit')
        assert.equal(init.redirect, 'manual')
        return Response.json({ key })
      },
    })
    assert.equal(result, key)
    assert.equal(posted, 1)
  }
})

test('missing Wi-Fi, missing authorization and cancellation never spend the code', async () => {
  let sent = false
  const input = {
    ...options,
    request: async () => {
      sent = true
      return Response.json({ key })
    },
  }
  await assert.rejects(redeem(local, { ...input, wifi: false }), fails('wifi'))
  await assert.rejects(redeem(remote, input), fails('access'))
  await assert.rejects(redeem(local, { ...input, signal: AbortSignal.abort() }), fails('cancelled'))
  assert.equal(sent, false)
})

test('handle expiration, authentication, storage, network failures and malformed credentials without replay', async () => {
  const responses = [
    [Response.json({ error: 'code' }, { status: 401 }), 'expired'],
    [Response.json({ error: 'storage' }, { status: 503 }), 'storage'],
    [new Response(null, { status: 401 }), 'access'],
    [Response.redirect('https://other.example.org/'), 'access'],
    [new Response('Login', { headers: { 'content-type': 'text/html' } }), 'access'],
    [Response.json({ key: 'regular-dashboard-key' }), 'connection'],
    [Response.json({ key: key + 'abc' }), 'connection'],
    [Response.json({ key }, { status: 500 }), 'connection'],
    [null, 'connection'],
  ] as const
  for (const [response, reason] of responses) {
    let attempts = 0
    await assert.rejects(
      redeem(remote, {
        ...options,
        token: 'oauth:temporary',
        request: async () => {
          attempts++
          if (!response) throw Error('request failed ' + code)
          return response
        },
      }),
      fails(reason),
    )
    assert.equal(attempts, 1)
  }
})

test('a response arriving after dismissal cannot become a saved credential', async () => {
  const abort = new AbortController()
  const result = redeem(local, {
    ...options,
    signal: abort.signal,
    request: async () => {
      abort.abort()
      return Response.json({ key })
    },
  })
  await assert.rejects(result, fails('cancelled'))
})
