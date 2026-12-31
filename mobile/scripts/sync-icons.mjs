// Reuse the dashboard's bundled artwork (including CC0 Simple Icons) offline.
// Run this on the developer machine only. No dashboard JS or SVG markup is evaluated in the app.
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import assert from 'node:assert/strict'

const root = process.env.LOOKOUT_ROOT ?? fileURLToPath(new URL('../../', import.meta.url))
const source = (name) => readFileSync(resolve(root, 'router/www', name), 'utf8')
const output = (name, data) => {
  const path = new URL('../src/icons/' + name, import.meta.url)
  if (process.argv.includes('--check')) {
    assert.ok(readFileSync(path).equals(Buffer.from(data)), 'Stale icons: ' + name)
  } else writeFileSync(path, data)
}
const window = {}
runInNewContext(source('icons.js'), { window })
const extract = (file, variable) => {
  const body = source(file).match(new RegExp('const ' + variable + ' = (\\{[\\s\\S]*?\\n\\});'))
  assert.ok(body, 'Cannot find ' + variable)
  return runInNewContext('(' + body[1] + ')')
}
const icons = extract('app.js', 'ICON')
const nav = /<button data-view="(\w+)"[^>]*><svg [^>]*>(.*?)<\/svg>/g
for (const [, key, contents] of source('index.html').matchAll(nav)) icons[key] = contents
for (const key of ['gw', 'unknown', 'clients', 'dash', 'radios', 'ins', 'settings', 'flows', 'logs'])
  assert.ok(icons[key])
const glyphs = {}
for (const [key, svg] of Object.entries(icons)) {
  const elements = [...svg.matchAll(/<(path|circle|rect|ellipse) ([^>]+)\/>/g)]
  assert.equal(elements.map((m) => m[0]).join(''), svg, 'Unsupported shape in ' + key)
  glyphs[key] = elements.map(([, tag, attrs]) => [
    tag,
    Object.fromEntries(
      [...attrs.matchAll(/([\w-]+)="([^"]+)"/g)].map(([, k, v]) => [k, k === 'd' ? v : Number(v)]),
    ),
  ])
}
const google = [...window.LOOKOUT_GOOGLE_G.matchAll(/style="fill:(#[\da-f]+)" d="([^"]+)"/gi)].map(
  ([, fill, d]) => ({ fill, d }),
)
assert.equal(google.length, 4)
const catalog = {
  glyphs,
  google,
  sync: extract('sync.js', 'SMARK'),
  apps: window.LOOKOUT_APPS,
  brands: window.LOOKOUT_BRAND,
}
for (const item of [...Object.values(catalog.apps), ...Object.values(catalog.brands)]) {
  assert.ok(item.g || item.p || item.img?.startsWith('data:image/png;base64,'))
}
output('catalog.json', JSON.stringify(catalog) + '\n')

// Native tab bars take template images. Keep the rasterizer out of mobile dependencies.
if (process.argv.includes('--tabs')) {
  const sharp = createRequire(resolve(root, 'docs-site/package.json'))('sharp')
  // Match the other tab strokes. The dashboard's concentric radio glyph
  // represents a channel on the phone, while this tab covers Wi-Fi as a whole.
  const wifi = '<path d="M2 8.3Q12 .6 22 8.3M5.3 12Q12 6.8 18.7 12M8.6 15.6Q12 12.9 15.4 15.6"/><circle cx="12" cy="19" r="1.25" fill="black" stroke="none"/>'
  for (const key of ['dash', 'clients', 'radios', 'ins']) {
    for (const scale of [1, 2, 3]) {
      const width = 26 * scale
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${width}" viewBox="0 0 24 24" stroke="black" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round" fill="none">${key === 'radios' ? wifi : icons[key]}</svg>`
      output(
        'tabs/' + key + (scale === 1 ? '' : '@' + scale + 'x') + '.png',
        await sharp(Buffer.from(svg)).png().toBuffer(),
      )
    }
  }
}
