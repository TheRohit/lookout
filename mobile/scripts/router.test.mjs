import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseSync, pauseCommand, resumeCommand, testCommand } from '../src/admin/sync-command.ts'
import { parseState } from '../src/model/index.ts'
import { parsePairing, redeem } from '../src/pairing/pair.ts'
import { createTransport } from '../src/transport/index.ts'

const fixture = (name) => JSON.parse(readFileSync(new URL('../../tests/' + name, import.meta.url), 'utf8'))

// Compare the phone's actual wire traffic with the router and mock recordings.
// Only generated values vary. Keep extra fields visible to the comparison.
function recordPairing() {
  const calls = []
  async function request(url, init) {
    const response = await fetch(url, init)
    const { search, pathname } = new URL(url)
    if (search.startsWith('?op=mobile_')) {
      calls.push({
        request: {
          method: init.method,
          query: search.slice(1),
          body: JSON.parse(init.body),
          ...(init.headers.Cookie
            ? { auth: init.headers.Cookie === 'lookout_key=devkey' ? 'key' : 'other' }
            : {}),
        },
        reply: { status: response.status, body: await response.clone().json() },
        pathname,
        cookie: response.headers.get('set-cookie'),
      })
    }
    return response
  }
  function check(code, key) {
    const expected = fixture('contract/mobile.json').examples.filter(
      (ex) => ex.reply.status === 200 || ex.given?.spent,
    )
    assert.equal(calls.length, expected.length)
    for (const [i, { request, reply, pathname, cookie }] of calls.entries()) {
      assert.equal(pathname, '/api/x')
      assert.equal(cookie, null)
      if (request.body.code === code) request.body.code = '<invite>'
      if (reply.body.code === code) reply.body.code = '<string>'
      if (reply.body.key === key) reply.body.key = '<string>'
      assert.deepEqual(request, expected[i].request)
      assert.deepEqual(reply, expected[i].reply)
    }
  }
  return { request, check }
}

// Keep writes confined to a fresh, in-memory fixture. Ask the OS for a port
// so a parallel test or an existing development server can't receive them.
async function startMock(t) {
  const script = `
import mock
mock.configure(['--showcase', '--vpn=up', '--device=generic'])
with mock.ThreadingHTTPServer(('127.0.0.1', 0), mock.H) as server:
    print(server.server_port, flush=True)
    server.serve_forever()
`
  const server = spawn('python3', ['-c', script], {
    cwd: new URL('../../dev/', import.meta.url),
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(() => {
    server.kill()
  })
  const output = createInterface({ input: server.stdout })
  const [port] = await Promise.race([
    once(output, 'line'),
    once(server, 'exit').then(() => {
      throw new Error('Mock router stopped during startup')
    }),
  ])
  assert.match(port, /^\d+$/)
  return 'http://127.0.0.1:' + port
}

test(
  'mobile pairing, revocation and administrator commands against the mock router',
  { timeout: 60000 },
  async (t) => {
    const local = await startMock(t)
    const recording = recordPairing()
    const client = createTransport({ local, key: 'devkey' }, { fetch: recording.request })
    const options = { wifi: true, allowHttp: true, force: true, signal: t.signal }
    const read = async () => parseState((await client.state(options)).raw)
    const run = async (command) => {
      await read()
      return client.command('local', command)
    }
    const initial = await read()
    const { code } = await run({ op: 'mobile_invite', body: {} })
    const invitation = parsePairing(JSON.stringify({ lookout: 1, via: 'local', origin: local, code }))
    const scan = () => redeem(invitation, { request: recording.request, wifi: true, signal: t.signal })
    const key = await scan()
    await assert.rejects(scan(), { code: 'expired' })
    const phone = createTransport({ local, key, paired: true }, { fetch })
    await phone.state(options)
    await assert.rejects(phone.command('local', { op: 'geo_update', body: {} }), /dashboard key/)
    await run({ op: 'mobile_revoke', body: {} })
    await assert.rejects(phone.state(options), { code: 'key' })
    recording.check(code, key)

    await run({ op: 'dns_provider', body: { provider: 'cloudflare' } })
    await run({ op: 'features', body: { performance: true } })
    await run({ op: 'geo_update', body: {} })
    await run({ op: 'ap_probe', body: { addr: '192.168.1.20' } })
    const sync = async () => parseSync(await client.query('local', 'sync', {}, t.signal)).destinations
    const destination = (await sync()).find((d) => d.enabled && !d.legacy && d.type !== 'metrics')
    assert.ok(destination)
    await run(testCommand(destination))
    await run(pauseCommand(destination))
    const current = async () => (await sync()).find((d) => d.id === destination.id)
    const paused = await current()
    assert.equal(paused.enabled, false)
    await run(resumeCommand(paused))
    assert.equal((await current()).enabled, true)

    const { id } = initial.vpn[0]
    await run({ op: 'vpn_conn', body: { id, name: 'Office' } })
    await run({ op: 'vpn_job', body: { id, verb: 'restart' } })
    await run({ op: 'remote_verify', body: { kind: 'cloudflare' } })
    await run({ op: 'erase_history', body: { mac: initial.devices[0].mac } })
  },
)

test('the scanner accepts and rejects the same pairing origins as the dashboard', () => {
  for (const [via, origin, valid] of fixture('fixtures/mobile-origins.json')) {
    const invitation = { lookout: 1, via, origin, code: 'a'.repeat(32) }
    const parse = () => parsePairing(JSON.stringify(invitation))
    if (valid) assert.deepEqual(parse(), invitation)
    else assert.throws(parse, { code: 'invalid' }, via + ' ' + origin)
  }
})
