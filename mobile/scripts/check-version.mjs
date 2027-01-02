import { updateOrigin, versionPattern } from '../ota/native.mjs'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const read = (file) => JSON.parse(readFileSync(new URL('../' + file, import.meta.url)))
export function checkVersion({ version, android, ios }, packageVersion) {
  if (!versionPattern.test(version) || version !== packageVersion)
    throw Error('Set matching mobile versions in app.json and package.json')
  if (android.runtimeVersion !== 'android-' + version || ios.runtimeVersion !== 'ios-' + version)
    throw Error('Update both platform runtimes for mobile ' + version)
  if (
    !Number.isSafeInteger(android.versionCode) ||
    android.versionCode < 1 ||
    ios.buildNumber !== String(android.versionCode)
  )
    throw Error('Set matching positive Android and iOS build numbers')
}

export function checkedConfig() {
  const { expo } = read('app.json')
  if (expo.updates.url !== updateOrigin) throw Error('Unexpected mobile update origin')
  checkVersion(expo, read('package.json').version)
  return expo
}

if (process.argv[1] === fileURLToPath(import.meta.url)) checkedConfig()
