/// <reference types="node" />
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseState } from '../model/index.ts'
import { createTransport } from '../transport/index.ts'
import { apErrors, apProblem, validName } from './ap-command.ts'
import { parsePeers, peerCommand, peerText } from './peers.ts'

const id = '0123456789abcdef'
const addr = '192.168.1.2'
const url = 'http://' + addr + ':80/ui/'
const row = { id, mode: 'ap', name: "Tom's AP", url, model: 'Model 1', last_seen: 1200 }
const base = { schema: 2, ts: 1234, interval_s: 2, router: { lan_ip: '192.168.1.1' }, wan: {} }
const read = (patch: Record<string, unknown>) =>
  parsePeers({ ...base, lookouts: [{ ...row, ...patch }] }).peers

test('discovery follows the same name rules as the router and dashboard', () => {
  const names = JSON.parse(
    readFileSync(new URL('../../../tests/lib/peer-names.json', import.meta.url), 'utf8'),
  )
  for (const name of names.taken) assert.ok(peerText(name), name)
  for (const name of [...names.refused, null, 42, '\ud800']) {
    assert.equal(read({ name }).length, 0)
    assert.equal(read({ model: name })[0].model, null)
  }
  assert.equal(validName(row.name), false)
  assert.equal(read({ mode: 'gateway' }).length, 0)
  assert.equal(read({ id: '12345678' }).length, 0)
  assert.equal(read({ id: 'a'.repeat(33) }).length, 0)
})

test('menu links pin private IPv4, port and path exactly', () => {
  for (const host of [
    '192.168.001.2',
    '192.168.1.1',
    '192.168.1.256',
    '172.32.1.1',
    '127.0.0.1',
    'example.com',
    '10.0.0.1@127.0.0.1',
    '0x0a000001',
  ])
    assert.equal(read({ url: 'http://' + host + ':80/' }).length, 0, host)
  for (const tail of [
    '080/',
    '0/',
    '65536/',
    '80',
    '80//bad',
    '80/../bad',
    '80/a?b',
    '80/a#b',
    '80/%2e',
    '80/' + 'x'.repeat(64),
  ])
    assert.equal(read({ url: 'http://' + addr + ':' + tail }).length, 0, tail)
  assert.equal(read({ confirmed_addr: '8.8.8.8' }).length, 0)
  assert.equal(read({ url: 'http://172.31.1.1:65535/a.b-_~/' }).length, 1)
  assert.deepEqual(peerCommand(read({})[0]), { op: 'peer_confirm', body: { id, addr, on: true, url } })
})

test('missing and overflow rows remain actionable without confusing duplicate IDs or reassigned addresses', () => {
  const old = '10.0.0.12'
  const raw = {
    ...base,
    lookouts: [{ ...row, confirmed_addr: old }, row],
    lookouts_more: 1,
    lookouts_missing: [{ id, url: 'http://' + old + ':8080/', name: '\u202ereordered' }],
    lookouts_unlisted: [{ ...row, id: 'f'.repeat(16), url: 'http://10.1.1.1:80/' }],
  }
  const snapshot = parseState(raw)
  const [found, missing, overflow] = snapshot.neighbors!.peers
  assert.ok(found.sameId && missing.missing && missing.sameId && overflow.unlisted)
  assert.equal(missing.name, 'Unnamed Lookout')
  assert.deepEqual(peerCommand(missing).body, { id, addr: old, on: false })
  assert.deepEqual(peerCommand(read({ confirmed: true })[0]).body, { id, addr, on: false })
  const replace = peerCommand(found)
  assert.deepEqual(replace.body, { id, addr, on: true, url, replace: old })
  assert.equal(apProblem(snapshot, replace), null)
  assert.equal(apProblem(snapshot, peerCommand(read({})[0])), apErrors.moved)
  for (const patch of [{ url: url + 'other' }, { confirmed: true }, { id: 'f'.repeat(16) }])
    assert.equal(apProblem(parseState({ ...base, lookouts: [{ ...row, ...patch }] }), replace), apErrors.gone)
  assert.equal(apProblem(parseState(base), peerCommand(missing)), apErrors.gone)
})

test('access point specs use the managed ID, preserve zero and never infer a private link', () => {
  const n = {
    id,
    ap_id: '1234abcd',
    via: 'ubus',
    transport: 'ssh',
    live: 'on',
    load1: 0,
    mem_total_bytes: 200,
    mem_avail_bytes: 0,
    stations: 0,
    radios: 2,
    flash_avail_kb: 10,
    os_version: '25.12.1',
  }
  const spec = (patch: Record<string, unknown>) =>
    parsePeers({ nodes: [{ ...n, ...patch }] }).nodes.get(n.ap_id)!
  assert.deepEqual(spec({}), {
    load: 0,
    total: 200,
    available: 0,
    stations: 0,
    radios: 2,
    storage: 10240,
    os: '25.12.1',
    live: 'on',
    transport: 'ssh',
  })
  assert.equal(spec({ via: 'ping' }).transport, null)
  assert.equal(spec({ via: 'lookout' }).live, null)
  assert.equal(spec({ transport: 'http' }).transport, 'http')
  assert.equal(spec({ transport: 'https' }).transport, null)
  assert.equal(spec({ mem_avail_bytes: 201 }).available, null)
  assert.equal(spec({ flash_avail_kb: -1 }).storage, null)
})

test('peer confirmation posts only to the authenticated router and never via stale or paired access', async () => {
  for (const mode of ['paired', 'stale', 'reset', 'valid']) {
    const requests: string[] = []
    const client = createTransport(
      { local: '192.168.1.1', key: 'secret', paired: mode === 'paired' },
      {
        fetch: async (target, init) => {
          requests.push(target)
          if (target.includes('op=state'))
            return Response.json(base, { headers: { 'X-Lookout-Stale': mode === 'stale' ? '1' : '0' } })
          assert.equal(init.method, 'POST')
          assert.deepEqual(JSON.parse(init.body!), { id, addr, url, on: true })
          return Response.json({ ok: true, id, addr, confirmed: true, queued: true })
        },
      },
    )
    await client.state({ wifi: true, allowHttp: true })
    if (mode === 'reset') client.reset()
    const pending = client.command('local', peerCommand(read({})[0]))
    if (mode === 'valid') {
      await pending
      assert.equal(requests[1], 'http://192.168.1.1:8080/api/x?op=peer_confirm')
    } else {
      await assert.rejects(pending)
      assert.equal(requests.length, 1)
    }
  }
})
