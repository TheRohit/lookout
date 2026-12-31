import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { transformFileSync, traverse } from '@babel/core'

const require = createRequire(import.meta.url)
const src = fileURLToPath(new URL('../', import.meta.url))

// The compiler inserts Symbol.for calls even into components that have no
// explicit symbol usage. An imported icon named Symbol crashed the signed app
// on its very first render, despite type checks and Hermes export succeeding.
test('compiled views resolve the React memo sentinel through the global Symbol', () => {
  let checked = 0
  for (const file of readdirSync(src, { recursive: true }).filter((name) => name.endsWith('.tsx'))) {
    const { ast } = transformFileSync(src + file, {
      presets: [require.resolve('babel-preset-expo')],
      envName: 'production',
      caller: {
        name: 'metro',
        platform: 'ios',
        isDev: false,
        supportsReactCompiler: true,
        supportsStaticESM: false,
      },
      code: false,
      ast: true,
    })
    traverse(ast, {
      CallExpression(path) {
        if (path.node.arguments[0]?.value !== 'react.memo_cache_sentinel') return
        const callee = path.get('callee')
        assert.ok(callee.matchesPattern('Symbol.for') && !path.scope.getBinding('Symbol'), file)
        checked++
      },
    })
  }
  assert.ok(checked > 0, 'Expected the release compiler to insert memo cache checks')
})

// A real saved connection mounts the native tabs before the first response.
// Render the production output with real hooks. The compiler can read a value
// to memoize a callback even when FlatList has no rows and never invokes it.
test('release tabs and feeds render before the first router snapshot', async (t) => {
  const { createElement } = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const Empty = () => null
  const views = new Proxy(
    {
      useLibrary: () => ({ current: { id: 'saved' }, source: { session: {} } }),
      useReading: () => ({}),
      usePalette: () => ({}),
      Stack: { SearchBar: Empty },
      StyleSheet: { create: (styles) => styles },
      s: {},
    },
    { get: (target, key) => target[key] ?? Empty },
  )
  function load(name) {
    if (
      name.startsWith('@/') ||
      ['./layout', 'react-native', 'react-native-svg', 'expo-router'].includes(name)
    )
      return views
    return require(name)
  }
  const tabs = readdirSync(src + 'app/(tabs)').filter((name) => !name.endsWith('.tsx'))
  for (const file of [...tabs.map((name) => 'app/(tabs)/' + name + '/index.tsx'), 'network/feed.tsx']) {
    await t.test(file, () => {
      const { code } = transformFileSync(src + file, {
        presets: [require.resolve('babel-preset-expo')],
        envName: 'production',
        caller: {
          name: 'metro',
          platform: 'ios',
          isDev: false,
          supportsReactCompiler: true,
          supportsStaticESM: false,
        },
      })
      const exports = {}
      new Function('require', 'exports', code)(load, exports)
      for (const live of [false, true]) renderToStaticMarkup(createElement(exports.default, { live }))
    })
  }
})
