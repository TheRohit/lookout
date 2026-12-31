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

async function loadProfiles(selected, networks) {
  const index = { ids: networks.map((n) => n.id), selected }
  const storage = {
    getItemAsync: async (key) =>
      JSON.stringify(
        key === 'lookout.networks.1' ? index : networks.find((n) => key === 'lookout.network.' + n.id),
      ),
  }
  const load = (name) => {
    if (name === 'expo-secure-store') return storage
    if (name.startsWith('@/') || name === 'expo-crypto') return {}
    return require(name)
  }
  const profiles = {}
  new Function('require', 'exports', code)(load, profiles)
  return profiles.load()
}

test('retired sample selection restores a saved network or returns to setup without writing to storage', async () => {
  const items = [
    { id: 'one', name: 'Home' },
    { id: 'two', name: 'Office' },
  ]
  assert.deepEqual(await loadProfiles('demo', items), { items, selected: 'one' })
  assert.deepEqual(await loadProfiles('demo', []), { items: [], selected: undefined })
  assert.deepEqual(await loadProfiles('two', items), { items, selected: 'two' })
})
