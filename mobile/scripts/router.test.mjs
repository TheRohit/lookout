import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseSync, pauseCommand, resumeCommand, testCommand } from '../src/admin/sync-command.ts'
import { parseState } from '../src/model/index.ts'
import { parsePairing, redeem } from '../src/pairing/pair.ts'
import { createTransport } from '../src/transport/index.ts'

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
    const client = createTransport({ local, key: 'devkey' }, { fetch })
    const options = { wifi: true, allowHttp: true, force: true, signal: t.signal }
    const read = async () => parseState((await client.state(options)).raw)
    const run = async (command) => {
      await read()
      return client.command('local', command)
    }
    const initial = await read()
    const { code } = await run({ op: 'mobile_invite', body: {} })
    const invitation = parsePairing(JSON.stringify({ lookout: 1, via: 'local', origin: local, code }))
    const scan = () => redeem(invitation, { request: fetch, wifi: true, signal: t.signal })
    const key = await scan()
    await assert.rejects(scan(), { code: 'expired' })
    const phone = createTransport({ local, key, paired: true }, { fetch })
    await phone.state(options)
    await assert.rejects(phone.command('local', { op: 'geo_update', body: {} }), /dashboard key/)
    await run({ op: 'mobile_revoke', body: {} })
    await assert.rejects(phone.state(options), { code: 'key' })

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
