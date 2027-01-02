import test from 'node:test'
import assert from 'node:assert/strict'
import { captureBytes, captureMime, captureTarget } from './capture.ts'
import { createTransport } from './index.ts'

const mac = '02:00:00:00:00:01'
const bytes = new Uint8Array(44)
bytes.set([0xd4, 0xc3, 0xb2, 0xa1, 2, 0, 4, 0])
bytes[32] = 4
bytes[36] = 4
const packet = (body: Uint8Array<ArrayBuffer>, contentType = captureMime) =>
  new Response(body, { headers: { 'content-type': contentType } })

test('PCAP rejects redirects, HTML, truncated and oversized packet records', async () => {
  const bad = bytes.slice()
  bad[33] = 2
  for (const r of [
    Response.redirect('https://invalid.example'),
    packet(bytes, 'text/html'),
    packet(bytes.slice(0, 43)),
    packet(bad),
    packet(new Uint8Array(24)),
  ]) {
    await assert.rejects(captureBytes(r, () => {}))
  }
  await assert.rejects(
    captureBytes(packet(bytes), () => {
      throw Error('route changed')
    }),
  )
})

test('capture and download require an administrator on the confirmed route', async () => {
  for (const paired of [false, true]) {
    const actions: string[] = []
    const client = createTransport(
      { key: 'test', local: '192.168.1.1', paired },
      {
        fetch: async (url, init) => {
          const params = new URL(url).searchParams
          const op = params.get('op')!
          if (op === 'state') return Response.json({ schema: 2, router: {}, ts: 1234 })
          actions.push(op)
          if (op === 'capture') {
            assert.equal(init.method, 'POST')
            assert.deepEqual(JSON.parse(init.body!), { mac })
            return Response.json({ ok: true, ready_in: 31 })
          }
          assert.equal(params.get('mac'), mac)
          assert.equal(init.redirect, 'manual')
          return packet(bytes, captureMime.toUpperCase() + '; charset=binary')
        },
      },
    )
    await client.state({ wifi: true, allowHttp: true })
    const capture = { op: 'capture', body: { mac }, via: 'local' } as const
    const download = () => client.query('local', 'pcap', { mac }, new AbortController().signal)
    await assert.rejects(client.command('local', { ...capture, via: 'tailscale' }))
    if (paired) {
      await assert.rejects(client.command('local', capture))
      await assert.rejects(download())
      assert.deepEqual(actions, [])
    } else {
      await client.command('local', capture)
      assert.deepEqual(await download(), bytes)
      assert.deepEqual(actions, ['capture', 'pcap'])
    }
  }
})

test('IPv6-only clients use the MAC-only capture API', () => {
  assert.deepEqual(captureTarget(mac, '2001:db8::1'), { mac })
  assert.deepEqual(captureTarget(mac, null), { mac })
  assert.deepEqual(captureTarget(mac, '192.168.1.8'), { mac, ip: '192.168.1.8' })
})

test('a failed capture download distinguishes expiry, a missing capture and malformed data', async () => {
  for (const [status, reason] of [
    [401, /Sign in/],
    [404, /No capture/],
    [200, /invalid/],
  ] as const) {
    const c = createTransport(
      { key: 'test', local: '192.168.1.1' },
      {
        fetch: async (url) =>
          url.includes('op=state')
            ? Response.json({ schema: 2, router: {}, ts: 1234 })
            : Response.json({}, { status }),
      },
    )
    await c.state({ wifi: true, allowHttp: true })
    await assert.rejects(c.query('local', 'pcap', { mac }, new AbortController().signal), reason)
  }
})
