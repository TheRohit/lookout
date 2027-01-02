import test from 'node:test'
import assert from 'node:assert/strict'
import { newerBuild } from './app-version.ts'
import worker from '../../ota/worker.mjs'

test('native updates accept only a newer numeric version, never a download URL', () => {
  assert.equal(newerBuild('0.10.1', '0.9.9'), true)
  assert.equal(newerBuild('0.9.8', '0.9.9'), false)
  assert.equal(newerBuild('0.9.9', '0.9.9'), false)
  for (const input of ['../2.2.2', 'https://example.org', '1.2.3?file', '1.2.3-alpha', '1.2'])
    assert.throws(() => newerBuild(input, '0.1.0'))
})

test('updates select only the requested platform and runtime, no update on the same build', async () => {
  const origin = 'https://lookout.rohitm.dev/mobile/updates'
  const headers = {
    'expo-platform': 'ios',
    'expo-runtime-version': 'ios-0.1.0',
    'expo-protocol-version': '1',
  }
  let record
  const env = {
    UPDATES: {
      get: async (key) => {
        assert.equal(key, 'channels/ios-0.1.0.json')
        return record && { json: async () => record }
      },
    },
  }
  const get = (extra = {}, url = origin) =>
    worker.fetch(new Request(url, { headers: { ...headers, ...extra } }), env)
  assert.equal((await get()).status, 204)
  assert.equal((await get({ 'expo-platform': 'android' })).status, 400)
  assert.equal((await get({ 'expo-runtime-version': 'ios-../file' })).status, 400)
  assert.equal((await get({ 'expo-protocol-version': '0' })).status, 406)
  assert.equal((await get({}, origin + '/assets/anything')).status, 404)
  assert.equal((await get({}, origin + '/latest/macos')).status, 404)
  const manifest = JSON.stringify({ id: 'abc', runtimeVersion: 'ios-0.1.0' })
  record = { manifest }
  assert.equal((await get()).status, 503)
  record.signature = 'example'
  assert.equal((await get({ 'expo-current-update-id': 'ABC' })).status, 204)
  const res = await get()
  assert.equal(await res.text(), manifest)
  assert.match(res.headers.get('expo-signature'), /sig="example"/)
  assert.match(res.headers.get('cache-control'), /no-store/)
  record.manifest = JSON.stringify({ id: 'abc', runtimeVersion: 'android-0.1.0' })
  assert.equal((await get()).status, 503)
})
