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
test('release tabs and feeds render before and after the first router snapshot', async (t) => {
  const { createElement } = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const Empty = () => null
  const { demoState } = await import('../model/demo.ts')
  const sample = demoState()
  const { demoChannels } = await import('../fixtures/channel-plan.ts')
  const { parseSync } = await import('../admin/sync-command.ts')
  const reports = {
    channels: demoChannels(),
    sync: parseSync({ sinks: [{ id: 'home', type: 'turso', label: 'Home archive' }] }),
  }

  let snapshot, split, platform
  const modules = {
    '@/transport': await import('../transport/index.ts'),
    '@/onboarding/routes': await import('../onboarding/routes.ts'),
    '@/access/oauth': await import('../access/oauth.ts'),
    './primary': ({ title }) => title,
    './edit-sheet-field': { EditField: ({ accessibilityLabel }) => accessibilityLabel },
    '@/network/reports': await import('../network/reports.ts'),
    '@/network/graph': await import('../network/graph.ts'),
    '@/network/ap-link': await import('../network/ap-link.ts'),
    '@/network/channel-recovery': await import('../network/channel-recovery.ts'),
    '@/network/channel-plan': await import('../network/channel-plan.ts'),
    '@/admin/sync-command': await import('../admin/sync-command.ts'),
    '@/admin/vpn-command': await import('../admin/vpn-command.ts'),
    './events-log': await import('../network/events-log.ts'),
    '@/admin/distribution': await import('../admin/distribution.ts'),
    '@/admin/filter': await import('../admin/filter.ts'),
    '@/network/signal': await import('../network/signal.ts'),
    '@/network/spectrum': await import('../network/spectrum.ts'),
  }
  const library = {
    current: { id: 'saved', credential: { access: 'admin', key: 'test' } },
    source: { session: {} },
  }
  const views = new Proxy(
    {
      useLibrary: () => library,
      useReading: () => ({ snapshot, scope: snapshot ? 1 : undefined }),
      useConfirmation: () => (fn) => fn,
      useAdmin: () => ({ enabled: !!snapshot }),
      useSplit: () => split,
      useIsFocused: () => true,
      useRouterReport: () => ({ ready: !!snapshot }),
      useReport: (op) => ({
        data: snapshot && reports[op],
        enabled: !!snapshot,
      }),
      useWindowDimensions: () => ({ width: split ? 1024 : 390, height: 844, fontScale: 1 }),
      useStacked: () => false,
      useSafeAreaInsets: () => ({ top: 0, left: 0, right: 0, bottom: 0 }),
      option: { local: {}, tailscale: {}, cloudflare: {} },
      StackTitle: Empty,
      useLocalSearchParams: () => ({}),
      ScrollView: ({ children }) => children,
      View: ({ children }) => children,
      Platform: {
        get OS() {
          return platform
        },
      },
      usePalette: () => ({}),
      Stack: { SearchBar: Empty, Title: Empty, Screen: Empty },
      StyleSheet: { create: (styles) => styles },
      s: {},
    },
    { get: (target, key) => target[key] ?? Empty },
  )
  function load(name) {
    if (Object.hasOwn(modules, name)) return modules[name]
    if (
      name.startsWith('@/') ||
      [
        './layout',
        './core',
        'react-native',
        'react-native-svg',
        'react-native-safe-area-context',
        'expo-router',
      ].includes(name)
    )
      return views
    return require(name)
  }
  const tabs = readdirSync(src + 'app/(tabs)').filter((name) => !name.endsWith('.tsx'))
  function compile(file, overrides = {}) {
    const { code } = transformFileSync(src + file, {
      presets: [require.resolve('babel-preset-expo')],
      envName: 'production',
      caller: {
        name: 'metro',
        platform,
        isDev: false,
        supportsReactCompiler: true,
        supportsStaticESM: false,
      },
    })
    const exports = {}
    new Function('require', 'exports', code)((name) => overrides[name] ?? load(name), exports)
    return exports
  }
  const children = ({ children }) => children
  for (platform of ['ios', 'android']) {
    await t.test(
      platform + ' keeps a stale Home chart in place with a compact status and no live picker',
      () => {
        let reading = {}
        const provider = { useLibrary: () => library, useReading: () => reading }
        const core = { ...views, Label: children, AppIcon: Empty, Line: Empty, number: String, bytes: String }
        const native = {
          ...views,
          Pressable: children,
          ActivityIndicator: ({ accessibilityLabel }) => accessibilityLabel,
        }
        const common = { '@/connection/provider': provider, './core': core, 'react-native': native }
        const status = compile('ui/reading-status.tsx', common)
        const { Notice } = compile('ui/connection-state.tsx', {
          ...common,
          './panes': views,
          './adaptive': views,
          './access-button': views,
          './action': Empty,
          './reading-status': status,
          './reading-placeholder': { ReadingPlaceholder: ({ page }) => 'Loading ' + page },
        })
        const { Overview } = compile('ui/summary.tsx', {
          ...common,
          './panes': views,
          './reading-status': status,
          './chart-range': () => 'Live picker',
          './plot': views,
          './volume-chart': views,
          './traffic': { Rates: Empty, TrafficChart: ({ live }) => (live ? 'live plot' : 'saved plot') },
        })
        const notice = (home) => renderToStaticMarkup(createElement(Notice, { home }))
        const overview = () =>
          renderToStaticMarkup(
            createElement(Overview, {
              data: sample,
              stale: reading.stale,
              failed: !!reading.error,
            }),
          )
        assert.equal(notice(true), 'Loading Home')
        reading = { snapshot: sample, stale: true }
        assert.equal(notice(true), '')
        assert.match(notice(false), /Last reading/)
        assert.match(overview(), /Last reading.*Updating reading.*saved plot/)
        assert.doesNotMatch(overview(), /Live picker/)
        reading.error = { code: 'offline', message: 'offline' }
        assert.equal(notice(true), '')
        assert.match(overview(), /Can’t refresh.*Retry.*saved plot/)
        reading = { snapshot: sample, stale: false }
        assert.equal(notice(false), '')
        assert.match(overview(), /Live picker.*live plot/)
      },
    )
    // Exercise the real editor hook before a snapshot exists and the
    // embedded detail view when a tablet has a selected device.
    let topInset
    const tabbed = compile('ui/tabbed-page.tsx', {
      'react-native-screens/experimental': {
        SafeAreaView: ({ edges, children }) => {
          topInset = edges.top
          return children
        },
      },
      './panes': { PaneWidth: { Provider: children }, usePaneMeasurement: views.useWindowDimensions },
      './connection-state': { Page: children },
      './page-swipe': await import('./page-swipe.ts'),
    })
    modules['@/ui/device-detail'] = compile('ui/device-detail.tsx', { './tabbed-page': tabbed })
    modules['@/ui/tabbed-page'] = tabbed
    await t.test(platform + ' mounts only the initial device section', () => {
      const tabs = { Overview: 'live speeds', Activity: 'device history', Controls: 'block internet' }
      const initial = renderToStaticMarkup(
        createElement(tabbed.TabbedPage, { label: 'Device sections', tabs }),
      )
      assert.match(initial, /live speeds/)
      assert.doesNotMatch(initial, /device history|block internet/)
      assert.equal(topInset, false)
      for (const presentation of ['split', 'sheet']) {
        renderToStaticMarkup(
          createElement(tabbed.TabbedPage, { label: 'Device sections', tabs, presentation }),
        )
        assert.equal(topInset, platform === 'ios')
      }
    })
    await t.test(platform + ' explicit list requests and connection returns', () => {
      const actions = []
      const router = {
        navigate: (href) => actions.push(['navigate', href]),
        dismissTo: (href) => actions.push(['dismissTo', href]),
        canGoBack: () => true,
        back: () => actions.push(['back']),
        dismissAll: () => actions.push(['dismissAll']),
      }
      const { showAllDevices, finishConnection } = compile('ui/navigation.ts', {
        'expo-router': { router },
      })
      showAllDevices('home')
      showAllDevices('vpn')
      for (const [index, method] of ['navigate', 'dismissTo'].entries()) {
        const [action, href] = actions[index]
        assert.equal(action, method)
        assert.equal(href.pathname, '/devices')
        assert.ok(href.params.focusId)
      }
      finishConnection('saved', 'saved')
      finishConnection('saved', 'other')
      finishConnection(undefined, 'new')
      router.canGoBack = () => false
      finishConnection('saved', 'saved')
      assert.deepEqual(actions.slice(2), [['back'], ['dismissAll'], ['dismissAll'], ['dismissAll']])
    })

    await t.test(platform + ' More separates phone preferences from router administration', () => {
      const children = ({ children }) => children
      const links = []
      let query = ''
      const overrides = {
        react: { ...require('react'), useState: (initial) => [initial === '' ? query : initial, Empty] },
        '@/ui/core': {
          ...views,
          Surface: children,
          Section: children,
          Label: children,
          number: String,
          Fact: Empty,
          Line: Empty,
        },
        '@/ui/connection-state': { Page: children },
        '@/ui/panes': {
          Columns: ({ first, second }) => createElement(require('react').Fragment, null, first, second),
        },
        '@/ui/destination': {
          Destination: ({ href }) => {
            links.push(href)
            return null
          },
        },
        '@/admin/controls': { ...views, Row: ({ title }) => title, Permission: Empty },
        '@/ui/appearance': { AppearanceSetting: () => 'Appearance' },
        '@/ui/app-updates': { AppUpdates: () => 'App updates', appUpdatesEnabled: true },
        '@/admin/history-storage': { HistoryStorage: () => 'Local history' },
      }
      const More = compile('app/(tabs)/more/index.tsx', overrides).default
      const Settings = compile('app/settings.tsx', overrides).default
      const History = compile('app/history-storage.tsx', overrides).default
      function renderMore() {
        links.length = 0
        const markup = renderToStaticMarkup(createElement(More))
        assert.equal(markup.match(/Appearance/g)?.length, 1)
        assert.equal(markup.match(/App updates/g)?.length, 1)
        assert.equal(new Set(links).size, links.length)
      }
      snapshot = undefined
      renderMore()
      assert.deepEqual(links, [])
      snapshot = sample
      renderMore()
      const adminLinks = ['/settings', '/history-storage', '/update']
      for (const link of [...adminLinks, '/vpn', '/diagnostics', '/remote', '/protection', '/sync'])
        assert.ok(links.includes(link), link)
      for (const link of ['/locations', '/activity', '/history']) assert.ok(!links.includes(link))
      const settings = renderToStaticMarkup(createElement(Settings))
      const history = renderToStaticMarkup(createElement(History))
      assert.doesNotMatch(settings, /Appearance|App updates|Local history/)
      assert.doesNotMatch(settings, /Ad blocking|Remote access|Cloud sync|Diagnostics/)
      assert.match(history, /Local history/)
      assert.doesNotMatch(history, /Appearance|App updates|Edit network/)
      function search(text) {
        query = text
        links.length = 0
        const markup = renderToStaticMarkup(createElement(More))
        query = ''
        return markup
      }
      for (const label of ['Automatic update checks', 'Router settings']) {
        search(label)
        assert.deepEqual(links, ['/settings'])
      }
      search('DNS')
      assert.ok(links.includes('/settings') && !links.includes('/history-storage'))
      assert.match(search('updates'), /App updates/)
      assert.deepEqual(links, ['/update'])
      const original = library.current
      try {
        for (const credentials of [{ paired: true }, { pairedKeys: {} }]) {
          library.current = {
            ...original,
            credential: modules['@/transport'].credentialOf({ key: 'key', ...credentials }),
          }
          renderMore()
          assert.ok(!links.includes('/update'))
          assert.ok(links.includes('/history-storage'))
          assert.match(search('updates'), /App updates/)
          assert.ok(!links.includes('/update'))
        }
      } finally {
        library.current = original
      }
    })

    await t.test(
      platform + ' app update action shows the phone version and uses the platform channel',
      async () => {
        const { expo } = require('../../app.json')
        const requests = []
        const alerts = []
        const opened = []
        let row,
          updates = {},
          native = () => new Response(expo.version),
          available = false,
          fetched = 0,
          buttons
        const { AppUpdates } = compile('ui/app-updates.tsx', {
          'react-native': {
            Platform: { OS: platform },
            Alert: {
              alert: (message, _, actions) => {
                alerts.push(message)
                buttons = actions
              },
            },
            Linking: { openURL: async (url) => opened.push(url) },
          },
          'expo/fetch': {
            fetch: async (url, options) => {
              requests.push(url)
              assert.equal(options.redirect, 'error')
              assert.equal(options.credentials, 'omit')
              return native()
            },
          },
          'expo-updates': {
            isEnabled: true,
            useUpdates: () => updates,
            checkForUpdateAsync: async () => ({ isAvailable: available }),
            fetchUpdateAsync: async () => fetched++,
          },
          '../../ota/native.mjs': await import('../../ota/native.mjs'),
          './app-version': await import('./app-version.ts'),
          '../../app.json': { expo },
          '@/admin/controls': {
            Row: (props) => {
              row = props
              return null
            },
          },
        })
        renderToStaticMarkup(createElement(AppUpdates))
        assert.equal(row.value, expo.version)
        assert.equal(row.title, 'App updates')
        assert.deepEqual(requests, [])
        await row.onPress()
        assert.deepEqual(requests, [expo.updates.url + '/latest/' + platform])
        assert.deepEqual(alerts, ['The mobile app is up to date.'])

        for (const failure of [
          () => new Response(null, { status: 404 }),
          () => new Response('https://example.org'),
          () => Promise.reject(Error('Offline')),
        ]) {
          native = failure
          available = false
          await row.onPress()
          assert.match(alerts.at(-1), /Couldn’t check for a new app version/)
          const before = fetched
          available = true
          await row.onPress()
          assert.equal(fetched, before + 1)
        }
        native = () => new Response('999.0.0')
        await row.onPress()
        assert.match(alerts.at(-1), /Lookout 999.0.0 is available/)
        assert.deepEqual(opened, [])
        buttons[1].onPress()
        const file = platform === 'android' ? 'Lookout.apk' : 'Lookout.ipa'
        assert.deepEqual(opened, [
          'https://github.com/TheRohit/lookout/releases/download/mobile-v999.0.0/' + file,
        ])
        updates = { isDownloading: true }
        renderToStaticMarkup(createElement(AppUpdates))
        assert.ok(row.disabled)
        updates = { isUpdatePending: true }
        renderToStaticMarkup(createElement(AppUpdates))
        assert.match(row.detail, /reopen Lookout/)
      },
    )

    await t.test(platform + ' welcome and direct connection sheets', () => {
      const children = ({ children }) => children
      const art = compile('onboarding/network-art.tsx', {
        'react-native-svg': {
          __esModule: true,
          default: children,
          Path: ({ d }) => createElement('path', { d }),
        },
      })
      let window
      const Welcome = compile('ui/welcome.tsx', {
        '@/onboarding/network-art': art,
        '@/ui/core': { ...views, Label: children, Surface: children, Line: Empty, AppIcon: Empty },
        'react-native': { ...views, Pressable: children, useWindowDimensions: () => window },
      }).default
      for (const [width, height, fontScale] of [
        [360, 640, 1],
        [390, 844, 1.4],
        [1024, 768, 1],
      ]) {
        window = { width, height, fontScale }
        const welcome = renderToStaticMarkup(createElement(Welcome))
        assert.match(welcome, /Connect to Lookout/)
        assert.match(welcome, /Scan pairing code/)
        assert.match(welcome, /Home Wi-Fi.*Tailscale.*Cloudflare Tunnel/)
        assert.doesNotMatch(welcome, /NaN|Infinity/)
        // Keep the dot grid batched rather than adding a native view per dot.
        const paths = welcome.match(/<path /g) ?? []
        assert.ok(paths.length > 0 && paths.length <= 10)
      }
      const Form = compile('ui/network-form.tsx').default
      const initial = { name: '', key: '', local: '', tailscale: '', cloudflare: '' }
      const saved = {
        ...initial,
        name: 'Home',
        local: 'https://router.home.arpa',
        tailscale: 'https://router.example.ts.net',
      }
      const upgrade = renderToStaticMarkup(
        createElement(Form, {
          initial: saved,
          initialVia: 'tailscale',
          editing: true,
          upgrade: true,
        }),
      )
      assert.match(upgrade, /Dashboard access key.*Review network/)
      assert.doesNotMatch(upgrade, /Dashboard address|Network name|Other addresses|Keep existing key/)
      for (split of [false, true]) {
        for (const initialVia of modules['@/onboarding/routes'].routes) {
          const html = renderToStaticMarkup(createElement(Form, { initial, initialVia, guided: true }))
          assert.match(html, /Dashboard address/)
          assert.match(html, /Dashboard access key/)
          assert.match(html, initialVia === 'cloudflare' ? /Sign in and connect/ : /Connect/)
          assert.doesNotMatch(html, /Network name \(optional\)|Review network/)
        }
      }
    })
    for (const file of [
      ...tabs.map((name) => 'app/(tabs)/' + name + '/index.tsx'),
      'network/feed.tsx',
      ...[
        'settings',
        'performance',
        'protection',
        'remote',
        'access-points',
        'roaming',
        'channels',
        'sync',
        'vpn',
      ].map((name) => 'app/' + name + '.tsx'),
    ]) {
      await t.test(platform + ' ' + file, () => {
        const Screen = compile(file).default
        for (snapshot of [undefined, sample]) {
          for (split of [false, true]) {
            for (const live of [false, true]) renderToStaticMarkup(createElement(Screen, { live }))
          }
        }
      })
    }
  }
})
