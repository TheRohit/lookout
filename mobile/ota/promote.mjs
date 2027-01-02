// Promote one reviewed native download. Never touch signed runtime channels.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { checkedConfig } from '../scripts/check-version.mjs'
import { nativeDownload, updateOrigin } from './native.mjs'

async function published(url, request) {
  const options = { credentials: 'omit', redirect: 'manual', signal: AbortSignal.timeout(180000) }
  let response = await request(url, options)
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    const target = new URL(response.headers.get('location'))
    if (!['https://release-assets.githubusercontent.com', 'https://objects.githubusercontent.com'].includes(target.origin))
      throw Error('Unexpected release download origin')
    response = await request(target.href, { ...options, redirect: 'error' })
  }
  if (response.status !== 200 || !response.body) throw Error('Missing public release asset: ' + url)
  return response
}

export async function promote(args, request, put) {
  const [platform, version, approval, digest] = args
  if (args.length !== 4 || approval !== '--approve' || !/^[a-f0-9]{64}$/.test(digest))
    throw Error('Specify platform, version and --approve followed by the reviewed SHA-256 digest')
  if (checkedConfig().version !== version) throw Error('Use the reviewed checkout for mobile ' + version)
  const { file, url, sums } = nativeDownload(platform, version)
  const checksums = await published(sums, request)
  const entries = (await checksums.text()).split(/\r?\n/).filter((line) => line.endsWith(file))
  if (entries.length !== 1 || entries[0] !== digest + '  ' + file)
    throw Error('Expected exactly one approved checksum for ' + file)

  const asset = await published(url, request)
  const hash = createHash('sha256')
  let size = 0
  for await (const chunk of asset.body) {
    size += chunk.length
    hash.update(chunk)
  }
  if (!size || hash.digest('hex') !== digest) throw Error('Invalid published ' + file)
  await put('latest/' + platform, version)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await promote(process.argv.slice(2), fetch, async (key, version) => {
    execFileSync('wrangler', [
      'r2', 'object', 'put', 'lookout-mobile-updates/' + key,
      '--remote', '--pipe', '--content-type', 'text/plain',
    ], { input: version, stdio: ['pipe', 'inherit', 'inherit'] })
    const response = await fetch(updateOrigin + '/' + key, {
      redirect: 'error', signal: AbortSignal.timeout(10000),
    })
    if (response.status !== 200 || (await response.text()).trim() !== version)
      throw Error('Version written but not confirmed. Check ' + key)
    console.log(key, version, 'confirmed')
  })
}
