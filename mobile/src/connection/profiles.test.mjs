import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { transformFileSync } from '@babel/core'

const require = createRequire(import.meta.url)
const { code } = transformFileSync(fileURLToPath(new URL('./profiles.ts', import.meta.url)), {
  presets: [require.resolve('babel-preset-expo')],
  caller: { name: 'metro', platform: 'ios', supportsStaticESM: false },
})

const index = 'lookout.networks.1'
function fixture() {
  const data = new Map()
  let at = 0,
    fail = 0
  function write() {
    if (++at === fail) throw Error('injected fault')
  }
  const storage = {
    getItemAsync: async (key) => data.get(key),
    setItemAsync: async (key, value) => {
      write()
      data.set(key, value)
    },
    deleteItemAsync: async (key) => {
      write()
      data.delete(key)
    },
  }
  const profiles = {}
  new Function('require', 'exports', code)((name) => {
    if (name === './reading-cache')
      return {
        readingCache: (ref) => ({
          ref,
          retire() {
            this.retired = true
          },
        }),
        removeReading() {},
      }
    if (name === 'expo-secure-store') return storage
    if (name === 'expo-crypto') return require('node:crypto')
    if (name === '@/transport') return require('../transport/index.ts')
    if (name === '@/access') return { signOut: async () => write() }
    return require(name)
  }, profiles)
  return {
    ...profiles,
    storage,
    data,
    failAt(n) {
      at = 0
      fail = n
    },
  }
}

function loadProfiles(selected, networks) {
  const store = fixture()
  store.data.set(index, JSON.stringify({ ids: networks.map((n) => n.id), selected }))
  for (const item of networks) store.data.set('lookout.network.' + item.id, JSON.stringify(item))
  store.failAt(1)
  return store.load()
}

test('retired sample selection restores a saved network or returns to setup without writing to storage', async () => {
  const items = [
    { id: 'one', name: 'Home', credential: { access: 'admin', key: 'home' } },
    { id: 'two', name: 'Office', credential: { access: 'admin', key: 'office' } },
  ]
  assert.deepEqual(await loadProfiles('demo', items), { items, selected: 'one' })
  assert.deepEqual(await loadProfiles('demo', []), { items: [], selected: undefined })
  assert.deepEqual(await loadProfiles('two', items), { items, selected: 'two' })
})

const home = { name: 'Home', key: 'initial', cloudflare: 'https://home.example.org' }
const token = 'm.' + 'a'.repeat(32) + '.' + 'b'.repeat(64)
test('legacy credentials, manual tokens and upgrades share one access contract', async () => {
  const f = fixture()
  const item = f.prepare({ ...home, key: token })
  assert.equal(item.credential.access, 'readonly')
  assert.deepEqual(item.credential.tokens, { [home.cloudflare]: token })
  for (const old of [
    { key: token },
    { key: 'old', paired: true },
    { key: 'old', pairedKeys: { [home.cloudflare]: token } },
  ]) {
    const { items } = await loadProfiles('a', [{ ...home, ...old, id: 'a' }])
    assert.equal(items[0].credential.access, 'readonly')
    assert.deepEqual(f.prepare({ ...home, key: '' }, items[0]), items[0])
    assert.throws(() => f.prepare({ ...home, key: token }, items[0]), /dashboard key/)
    assert.equal(f.prepare(home, items[0]).credential.access, 'admin')
  }
  assert.throws(() => f.prepare({ ...home, local: '192.168.1.1', key: token }), /one address/)
})
test('failed journal, record and index writes preserve the last complete library', async () => {
  for (const step of [1, 2, 3]) {
    const f = fixture(),
      item = f.prepare(home)
    const old = await f.save(await f.load(), { put: item })
    f.failAt(step)
    await assert.rejects(f.save(old, { put: f.prepare({ ...home, key: 'replacement' }, item) }))
    assert.deepEqual(await f.load(), old)
    assert.equal(f.data.size, 2)
  }
})
test('post-commit cleanup failures never restore removed networks or corrupt subsequent selections', async () => {
  for (const step of [2, 3, 4, 5]) {
    const f = fixture(),
      a = f.prepare(home),
      b = f.prepare({ name: 'Work', key: 'office', local: '192.168.1.1' })
    const first = await f.save(await f.load(), { put: a })
    const both = await f.save(first, { put: b })
    const old = await f.save(both, { select: a.id })
    f.failAt(step)
    const next = await f.save(old, { remove: a.id })
    assert.equal(next.selected, b.id)
    await f.save(next, { select: b.id })
    assert.deepEqual(await f.load(), { items: [b], selected: b.id })
    assert.equal(f.data.size, 2)
  }
})

test('old network callbacks cannot replace a same-length edit or selection', async () => {
  const f = fixture(),
    a = f.prepare(home),
    b = f.prepare({ ...home, name: 'Work' })
  const first = await f.save(await f.load(), { put: a })
  const both = await f.save(first, { put: b })
  const renamed = await f.save(both, { put: { ...a, name: 'New home' } })
  await assert.rejects(f.save(both, { select: b.id }), /Networks changed/)
  await assert.rejects(f.save(both, { put: a }), /Networks changed/)
  const selected = await f.save(renamed, { select: b.id })
  await assert.rejects(f.save(renamed, { remove: b.id }), /Networks changed/)
  assert.deepEqual(await f.load(), selected)
  assert.equal(selected.items[0].name, 'New home')
  const last = await f.save(selected, { remove: b.id })
  assert.deepEqual(await f.save(last, { remove: a.id }), { items: [], selected: undefined })
})

test('a superseded read cannot delete a staged record after the new index commits', async () => {
  const f = fixture()
  const ready = Promise.withResolvers()
  const key = 'lookout.network.live'
  f.data.set(index, JSON.stringify({ ids: [], garbage: [key], signOut: [home.cloudflare] }))
  const read = f.storage.getItemAsync
  f.storage.getItemAsync = async (name) => {
    const snapshot = await read(name)
    await ready.promise
    return snapshot
  }
  const late = f.load()
  f.storage.getItemAsync = read
  const network = f.prepare(home)
  f.data.set(key, JSON.stringify(network))
  f.data.set(index, JSON.stringify({ ids: ['live'], selected: network.id, revision: 'committed' }))
  const next = await f.load()
  ready.resolve()
  await late
  assert.equal(f.data.has(key), true)
  assert.deepEqual(await f.load(), next)
})

test('a selection preserves its cache but editing or removing the profile retires that generation', async () => {
  const f = fixture()
  const a = f.prepare(home)
  const b = f.prepare({ ...home, name: 'Other' })
  const first = await f.save(await f.load(), { put: a })
  const original = f.cacheFor(a)
  const both = await f.save(first, { put: b })
  assert.notEqual(f.cacheFor(b).ref, original.ref)
  const back = await f.save(both, { select: a.id })
  assert.equal(f.cacheFor(a), original)
  const replacement = f.prepare({ ...home, key: 'new' }, a)
  const edited = await f.save(back, { put: replacement })
  assert.equal(original.retired, true)
  const current = f.cacheFor(replacement)
  assert.notEqual(current.ref, original.ref)
  assert.equal(f.cacheFor((await f.load()).items[0]).ref, current.ref)
  await f.save(edited, { remove: a.id })
  assert.equal(current.retired, true)
})
