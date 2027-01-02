// Expo generates a debug signing config even for release builds. The release
// keystore stays in a separate job with no checkout or build scripts.
import { readFileSync, writeFileSync } from 'node:fs'
const path = 'android/app/build.gradle'
const source = readFileSync(path, 'utf8')
const start = source.indexOf('release {', source.indexOf('buildTypes {'))
const line = 'signingConfig signingConfigs.debug'
const at = source.indexOf(line, start)
if (start < 0 || at < 0 || source.slice(start, at).includes('}')) throw Error('Unexpected Android template')
writeFileSync(path, source.slice(0, at) + 'signingConfig null' + source.slice(at + line.length))
