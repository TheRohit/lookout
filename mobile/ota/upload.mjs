// Upload assets first. The last write atomically selects one signed manifest.
// Run separately for each platform and only after testing the exported app.
import { execFileSync } from 'node:child_process'
import { createHash, verify, X509Certificate } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const platform = process.argv[2]
if (!['ios', 'android'].includes(platform)) throw Error('Specify ios or android')
const { expo } = JSON.parse(readFileSync('app.json'))
const dir = 'dist/signed'
const runtime = expo[platform].runtimeVersion
const channel = 'channels/' + runtime + '.json'
const { manifest, signature } = JSON.parse(readFileSync(join(dir, channel)))
const cert = new X509Certificate(readFileSync(expo.updates.codeSigningCertificate))
if (!verify('RSA-SHA256', Buffer.from(manifest), cert.publicKey, Buffer.from(signature, 'base64')))
  throw Error('Unsigned or modified manifest')
const update = JSON.parse(manifest)
if (update.runtimeVersion !== runtime) throw Error('Wrong platform or version')
const put = (key, contentType) =>
  execFileSync(
    'wrangler',
    [
      'r2',
      'object',
      'put',
      'lookout-mobile-updates/' + key,
      '--remote',
      '--file',
      join(dir, key),
      '--content-type',
      contentType,
    ],
    { stdio: 'inherit' },
  )
const files = new Map()
for (const asset of [update.launchAsset, ...update.assets]) {
  const key = 'assets/' + Buffer.from(asset.hash, 'base64url').toString('hex')
  if (
    asset.url !== expo.updates.url + '/' + key ||
    createHash('sha256')
      .update(readFileSync(join(dir, key)))
      .digest('base64url') !== asset.hash
  )
    throw Error('Bad asset: ' + key)
  files.set(key, asset.contentType)
}
for (const [key, type] of files) put(key, type)
put(channel, 'application/json')
