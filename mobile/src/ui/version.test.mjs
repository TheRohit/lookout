import test from 'node:test'
import assert from 'node:assert/strict'
import { checkedConfig, checkVersion } from '../../scripts/check-version.mjs'

test('native builds and updates use consistent versions', () => {
  const c = checkedConfig()
  assert.throws(() => checkVersion(c, '0.0.0'), /matching mobile/)
  for (const platform of ['android', 'ios']) {
    assert.throws(
      () => checkVersion({ ...c, [platform]: { ...c[platform], runtimeVersion: 'old' } }, c.version),
      /runtimes/,
    )
  }
  assert.throws(() => checkVersion({ ...c, ios: { ...c.ios, buildNumber: '0' } }, c.version), /build numbers/)
})
