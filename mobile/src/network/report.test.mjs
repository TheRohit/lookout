import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { transformFileSync } from '@babel/core'

const require = createRequire(import.meta.url)

// Drive the actual hook a render at a time, so a route change can be checked
// before new effects run, while a previous request or confirmation is pending.
test('reports invalidate results and pending confirmations across routes, retries and resets', async () => {
  const { code } = transformFileSync(fileURLToPath(new URL('./report.ts', import.meta.url)), {
    presets: [require.resolve('babel-preset-expo')],
    caller: { name: 'metro', platform: 'ios', supportsStaticESM: false },
  })
  const state = [],
    effects = [],
    pending = []
  let i, memo, last
  const hooks = {
    useState(initial) {
      const slot = i++
      if (!(slot in state)) state[slot] = initial
      return [
        state[slot],
        (v) => {
          state[slot] = typeof v === 'function' ? v(state[slot]) : v
        },
      ]
    },
    useCallback: (fn) => fn,
    useMemo(fn, deps) {
      if (!memo || deps.some((d, n) => memo.deps[n] !== d)) memo = { deps, value: fn() }
      return memo.value
    },
    useEffect(fn) {
      effects.push(fn)
    },
  }
  let reading = { via: 'local', snapshot: {}, scope: 1 }
  const source = {
    get: () => reading,
    session: { query: () => new Promise((resolve) => pending.push(resolve)) },
  }
  const modules = {
    react: hooks,
    'react-native': { AppState: { currentState: 'active' } },
    'expo-router': { useIsFocused: () => true },
    '@/transport': await import('../transport/index.ts'),
    '@/connection/provider': { useReading: () => reading, useLibrary: () => ({ source }) },
  }
  const api = {}
  new Function('require', 'exports', code)((name) => modules[name] ?? require(name), api)
  const render = () => {
    i = effects.length = 0
    return api.useRouterReport('sync', api.rawReport)
  }
  function start() {
    last?.()
    last = effects.at(-1)()
  }
  assert.equal(render().data, undefined)
  start()
  pending.shift()('old destination')
  await Promise.resolve()
  const old = render()
  assert.equal(old.data, 'old destination')
  old.assertCurrent()
  reading = { ...reading, via: 'tailscale', scope: 2 }
  assert.equal(render().data, undefined)
  assert.throws(old.assertCurrent, /connection changed/)
  start()
  const late = pending.shift()
  reading = { ...reading, via: 'local', scope: 3 }
  assert.equal(render().data, undefined)
  start()
  assert.throws(old.assertCurrent, /connection changed/)
  late('wrong route')
  await Promise.resolve()
  assert.equal(render().data, undefined)
  pending.shift()('new destination')
  await Promise.resolve()
  const fresh = render()
  assert.equal(fresh.data, 'new destination')
  fresh.reload()
  assert.equal(render().data, undefined)
  start()
  reading = {}
  assert.equal(render().ready, false)
  start()
  pending.shift()('before reset')
  await Promise.resolve()
  reading = { via: 'local', snapshot: {}, scope: 4 }
  assert.equal(render().data, undefined)
})
