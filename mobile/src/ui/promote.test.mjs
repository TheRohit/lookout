import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { promote } from '../../ota/promote.mjs'
import { checkedConfig } from '../../scripts/check-version.mjs'
import worker from '../../ota/worker.mjs'

const { version, updates } = checkedConfig()
const base = 'https://github.com/TheRohit/lookout/releases/download/mobile-v' + version + '/'
const bytes = 'reviewed mobile artifact'
const digest = createHash('sha256').update(bytes).digest('hex')
const args = ['android', version, '--approve', digest]
const line = digest + '  Lookout.apk'
const request = (sums = line, binary = bytes) => async (url, options) => {
  assert.equal(options.redirect, 'manual')
  assert.equal(options.credentials, 'omit')
  if (url === base + 'SHA256SUMS') return new Response(sums)
  assert.equal(url, base + 'Lookout.apk')
  return new Response(binary)
}

test('promotion verifies public bytes before switching only the approved platform', async () => {
  const keys = new Map([['latest/ios', '0.0.1']])
  const env = { UPDATES: { get: async (key) => keys.has(key) ? new Response(keys.get(key)) : null } }
  const latest = (platform) => worker.fetch(new Request(updates.url + '/latest/' + platform), env)
  assert.equal((await latest('android')).status, 404)
  await promote(args, request(), (key, value) => keys.set(key, value))
  assert.equal(await (await latest('ios')).text(), '0.0.1')
  assert.equal(await (await latest('android')).text(), version)
  assert.equal(keys.size, 2)
  keys.set('latest/ios', 'https://example.org')
  assert.equal((await latest('ios')).status, 503)
})

test('an approved IPA can be promoted independently through a release asset redirect', async () => {
  const cdn = 'https://release-assets.githubusercontent.com/download'
  const writes = []
  await promote(['ios', version, '--approve', digest], async (url, options) => {
    if (url === base + 'SHA256SUMS') return new Response(line + '\n' + digest + '  Lookout.ipa\n')
    if (url === base + 'Lookout.ipa') return Response.redirect(cdn)
    assert.equal(url, cdn)
    assert.equal(options.redirect, 'error')
    return new Response(bytes)
  }, (...write) => writes.push(write))
  assert.deepEqual(writes, [['latest/ios', version]])
})

test('missing approval, public asset or matching checksum leaves all pointers untouched', async () => {
  const writes = []
  const put = (...write) => writes.push(write)
  for (const invalid of [
    ['android', version],
    ['ios', version, '--approve', digest],
    ['android', version, '--approve', '0'.repeat(64)],
    ['android', '0.0.0', '--approve', digest],
    ['../android', version, '--approve', digest],
  ]) await assert.rejects(promote(invalid, request(), put))
  for (const invalid of [
    request('', bytes),
    request(line + '\n' + line),
    request(digest + '  Lookout.ipa'),
    request(line, ''),
    request(line, 'tampered'),
    async () => new Response(null, { status: 404 }),
    async () => Response.redirect('https://example.org'),
  ]) await assert.rejects(promote(args, invalid, put))
  assert.deepEqual(writes, [])
})
