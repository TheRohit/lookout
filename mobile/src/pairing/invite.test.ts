import assert from 'node:assert/strict'
import { test } from 'node:test'
import { invitationGraphic } from './invite.ts'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { parsePairing } from './pair.ts'

test('pairing QR round-trips with the dashboard decoder without encoding any credentials', () => {
  const code = 'b'.repeat(32)
  const origin = 'https://router.example.org'
  const { size, path } = invitationGraphic('cloudflare', origin, { code, key: 'must stay out' })
  const side = size * 4
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255)
  for (const [, left, top, length] of path.matchAll(/M(\d+) (\d+)h(\d+)v1H\d+Z/g)) {
    for (let y = +top * 4; y < (+top + 1) * 4; y++) {
      for (let x = +left * 4; x < (+left + +length) * 4; x++)
        pixels.fill(0, (y * side + x) * 4, (y * side + x) * 4 + 3)
    }
  }
  const exports = { exports: {} }
  runInNewContext(readFileSync(new URL('../../../router/www/jsqr-1.4.0.min.js', import.meta.url), 'utf8'), {
    module: exports,
    exports: exports.exports,
    Uint8ClampedArray,
  })
  const decode = exports.exports as (pixels: Uint8ClampedArray, w: number, h: number) => { data: string }
  const output = decode(pixels, side, side)
  assert.deepEqual(parsePairing(output.data), { lookout: 1, via: 'cloudflare', origin, code })
  assert.throws(() => invitationGraphic('local', 'https://router.example.org/path', { code }))
  assert.throws(() => invitationGraphic('cloudflare', origin, { code: 'bad' }))
})
