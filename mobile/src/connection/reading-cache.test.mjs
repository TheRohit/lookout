import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { transformFileSync } from '@babel/core'
import { demoState } from '../model/demo.ts'

const require = createRequire(import.meta.url)
const { code } = transformFileSync(fileURLToPath(new URL('./reading-cache.ts', import.meta.url)), {
  presets: [require.resolve('babel-preset-expo')],
  caller: { name: 'metro', platform: 'ios', supportsStaticESM: false },
})

// Exercise the native storage boundary with an in-memory filesystem and Web Crypto.
function fixture() {
  const files = new Map()
  class File {
    constructor(_, name) {
      this.name = name
    }
    get exists() {
      return files.has(this.name)
    }
    get size() {
      return files.get(this.name).length
    }
    bytes() {
      return Promise.resolve(files.get(this.name))
    }
    writeSync(data) {
      files.set(this.name, data)
    }
    delete() {
      files.delete(this.name)
    }
  }
  const key = crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  const modules = {
    'expo-file-system': { File, Paths: { cache: 'memory' } },
    'expo-secure-store': { getItemAsync: async () => 'stored' },
    'expo-crypto': {
      AESEncryptionKey: { import: async () => key },
      AESSealedData: { fromCombined: (data) => data },
      async aesEncryptAsync(bytes, k, { additionalData }) {
        const iv = crypto.getRandomValues(new Uint8Array(12))
        const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, k, bytes)
        return { combined: async () => Buffer.concat([iv, Buffer.from(encrypted)]) }
      },
      async aesDecryptAsync(data, k, { additionalData }) {
        return crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: data.subarray(0, 12), additionalData },
          k,
          data.subarray(12),
        )
      },
    },
  }
  const exports = {}
  new Function('require', 'exports', code)((name) => modules[name] ?? require(name), exports)
  return { ...exports, files }
}

test('encrypted readings round-trip with the same profile only and omit detailed activity', async () => {
  const { readingCache, files } = fixture()
  const d = demoState()
  await readingCache('home').save(d)
  const bytes = files.get('lookout-reading-home')
  assert.ok(bytes && !bytes.includes(d.devices[0].name))
  const restored = await readingCache('home').load()
  assert.equal(restored.ts, d.ts)
  assert.deepEqual(restored.spark, d.spark)
  assert.equal(restored.devices[0].name, d.devices[0].name)
  assert.deepEqual(restored.devices[0].connections, [])
  assert.deepEqual(restored.events, [])
  assert.deepEqual(restored.flows, [])
  files.set('lookout-reading-work', bytes)
  assert.equal(await readingCache('work').load(), undefined)
  bytes[24] ^= 1
  assert.equal(await readingCache('home').load(), undefined)
})

test('expired and oversized previews are removed and a late save cannot undo an erase or edit', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1700000000000 })
  const { readingCache, files } = fixture()
  const cache = readingCache('home')
  const d = demoState()
  await cache.save(d)
  t.mock.timers.tick(86400000)
  assert.equal(await cache.load(), undefined)
  assert.equal(files.size, 0)
  await cache.save({ ...d, isp: 'x'.repeat(524288) })
  assert.equal(files.size, 0)
  const writing = cache.save(d)
  cache.clear()
  await writing
  assert.equal(files.size, 0)
  await cache.save(d)
  const loading = cache.load()
  cache.retire()
  assert.equal(await loading, undefined)
  await cache.save(d)
  assert.equal(files.size, 0)
})
