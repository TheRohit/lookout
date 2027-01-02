import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as drain } from 'node:timers/promises'
import { createTransport } from '../transport/index.ts'
import { deviceImages } from './device-images.ts'
import { Session } from './session.ts'

const mac = '02:00:5e:00:00:01'
// The same 48 × 48 image as the router's API test.
const png =
  'iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAAZElEQVR4nO3PMQ0AIADAMCQhC_0YABEcDcmO_d2Ya5-fGxrQgAY0oAENaEADGtCABjSgAQ1oQAMa0IAGNKABDWhAAxrQgAY0oAENaEADGtCABjSgAQ1oQAMa0IAGNKABDWjAaxeV0NJLd7ddhAAAAABJRU5ErkJggg=='
const uri = 'data:image/png;base64,' + Buffer.from(png, 'base64url').toString('base64')
const profile = { tailscale: 'https://home.tail.ts.net', key: 'dashboard' }
const state = { schema: 2, router: {}, wan: {}, interval_s: 2, ts: 123 }

test('mounted rows share one read on the active route outside the live feed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const reads: string[] = []
  const client = createTransport(profile, {
    fetch: async (url, init) => {
      if (url.includes('op=state')) return Response.json(state)
      reads.push([init.method ?? 'GET', url, init.credentials, init.redirect].join(' '))
      return Response.json({ icons: { [mac.toUpperCase()]: png } })
    },
  })
  const session = new Session(client, () => {})
  t.after(() => session.pause())
  let updates = 0
  session.images!.subscribe(() => updates++)
  session.images!.subscribe(() => updates++)
  assert.equal(reads.length, 0)
  session.resume(false, true)
  await drain()
  t.mock.timers.tick(2000)
  await drain()
  assert.deepEqual(reads, ['GET https://home.tail.ts.net/api/x?op=device_icons omit manual'])
  assert.equal(updates, 2)
  assert.equal(session.images!.get(mac), uri)
  session.pause()
  assert.equal(session.images!.get(mac), undefined)
})

test('read-only profiles cannot request dashboard images', async () => {
  for (const access of [
    { pairedKeys: { [profile.tailscale]: 'paired' } },
    { paired: true },
    { key: 'm.' + 'a'.repeat(32) + '.' + 'f'.repeat(64) },
  ]) {
    const requests: string[] = []
    const client = createTransport(
      { ...profile, ...access },
      {
        fetch: async (url) => {
          requests.push(url)
          return Response.json(state)
        },
      },
    )
    assert.equal(new Session(client, () => {}).images, undefined)
    await client.state({ wifi: false })
    await assert.rejects(client.query('tailscale', 'device_icons', {}, new AbortController().signal))
    assert.equal(requests.length, 1)
  }
})

test('icons wait for local consent and a fresh reading, then clear on revocation', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let states = 0
  let reads = 0
  const client = createTransport(
    { local: '192.168.1.1', key: 'dashboard' },
    {
      fetch: async (url) => {
        if (url.includes('op=state')) {
          states++
          if (states === 1) return Response.json(state, { headers: { 'X-Lookout-Stale': '1' } })
          if (states === 2) return Response.json(state)
          if (states === 3) return Response.json({ ...state, ts: state.ts + 2 })
          return Response.json({ error: 'key' }, { status: 401 })
        }
        reads++
        return Response.json({ icons: { [mac]: png } })
      },
    },
  )
  const session = new Session(client, () => {})
  t.after(() => session.pause())
  session.images!.subscribe(() => {})
  session.resume(true, true)
  await drain()
  assert.equal(states + reads, 0)
  session.refresh(true)
  await drain()
  assert.equal(states, 1)
  assert.equal(reads, 0)
  t.mock.timers.tick(1200)
  await drain()
  assert.equal(reads, 0, 'the same timestamp is still warming up')
  t.mock.timers.tick(1200)
  await drain()
  assert.equal(reads, 1)
  assert.equal(session.images!.get(mac), uri)
  t.mock.timers.tick(2000)
  await drain()
  assert.equal(states, 4)
  assert.equal(session.images!.get(mac), undefined)
})

test('empty, unavailable or malformed icons keep automatic icons without repaints or poll retries', async () => {
  for (const data of [
    null,
    { icons: {} },
    { icons: { invalid: png } },
    { icons: { [mac]: 'https://example.com/icon.png' } },
    { icons: { [mac]: png.replace('ADAAAAAw', 'ABAAAAAQ') } },
    { icons: { [mac]: png.slice(0, -4) + '!!!!' } },
    { icons: { [mac]: png.slice(0, -2) + 'a'.repeat(13312) + '==' } },
  ]) {
    let calls = 0
    let updates = 0
    const images = deviceImages(async () => {
      calls++
      if (!data) throw Error('unavailable')
      return data
    })
    images.connect('local')
    assert.equal(calls, 0)
    const leave = images.subscribe(() => updates++)
    await drain()
    leave()
    images.subscribe(() => updates++)
    images.connect('local')
    await drain()
    assert.equal(calls, 1)
    assert.equal(updates, 0)
    assert.equal(images.get(mac), undefined)
  }
})

test('route changes and last unmount abort and ignore late image responses', async () => {
  const signals: AbortSignal[] = []
  const pending: Array<() => void> = []
  const images = deviceImages(async (_via, _op, _params, signal) => {
    signals.push(signal)
    await new Promise<void>((resolve) => pending.push(resolve))
    return { icons: { [mac]: png } }
  })
  let updates = 0
  const leave = images.subscribe(() => updates++)
  images.connect('local')
  images.connect('tailscale')
  assert.equal(signals[0].aborted, true)
  pending[0]()
  await drain()
  assert.equal(images.get(mac), undefined)
  leave()
  assert.equal(signals[1].aborted, true)
  pending[1]()
  await drain()
  assert.equal(updates, 0)
  assert.equal(images.get(mac), undefined)
})

test('live rows refresh icons about once a minute, notifying only on changes', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1 })
  let reads = 0,
    changes = 0
  const icons = deviceImages(async () => ({ icons: ++reads <= 2 ? { [mac]: png } : {} }))
  const leave = icons.subscribe(() => changes++)
  icons.connect('local')
  await drain()
  for (const step of [59999, 1, 60000]) {
    t.mock.timers.tick(step)
    icons.connect('local')
    await drain()
  }
  assert.equal(changes, 2)
  assert.equal(icons.get(mac), undefined)
  leave()
  t.mock.timers.tick(60000)
  icons.connect('local')
  assert.equal(reads, 3)
})

test('a failed same-route image refresh keeps the last good icon', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1 })
  let reads = 0
  const icons = deviceImages(async () => {
    if (++reads === 2) throw Error('timeout')
    return { icons: { [mac]: png } }
  })
  icons.subscribe(() => {})
  icons.connect('local')
  await drain()
  t.mock.timers.tick(60001)
  icons.connect('local')
  await drain()
  assert.equal(reads, 2)
  assert.equal(icons.get(mac), uri)
  icons.connect(undefined)
  assert.equal(icons.get(mac), undefined)
})
