import { createHash, randomUUID, sign, verify, X509Certificate } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs'
import { basename, join, resolve, sep } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'

const types = { png: 'image/png', xml: 'application/xml', ttf: 'font/ttf', js: 'application/javascript' }
const config = JSON.parse(readFileSync(new URL('../app.json', import.meta.url))).expo

export function pack(input, output, privateKey, certificate) {
  const cert = new X509Certificate(certificate)
  if (Date.parse(cert.validFrom) > Date.now() || Date.parse(cert.validTo) <= Date.now())
    throw Error('Update certificate is outside its validity period')
  const root = realpathSync(input)
  const { fileMetadata } = JSON.parse(readFileSync(join(root, 'metadata.json')))
  for (const folder of ['assets', 'channels']) mkdirSync(join(output, folder), { recursive: true })
  const index = {}
  function asset(path, ext) {
    if (!Object.hasOwn(types, ext)) throw Error('Unknown file type: ' + ext)
    const source = realpathSync(join(root, path))
    if (!source.startsWith(root + sep)) throw Error('Unexpected asset path')
    const data = readFileSync(source)
    const hash = createHash('sha256').update(data).digest()
    const object = 'assets/' + hash.toString('hex')
    index[object] = types[ext]
    writeFileSync(join(output, object), data)
    return {
      key: ext === 'js' ? hash.toString('hex') : basename(path),
      hash: hash.toString('base64url'),
      contentType: types[ext],
      ...(ext === 'js' ? {} : { fileExtension: '.' + ext }),
      url: config.updates.url + '/' + object,
    }
  }

  for (const platform of ['android', 'ios']) {
    const runtimeVersion = config[platform].runtimeVersion
    if (runtimeVersion !== platform + '-' + config.version) throw Error('Bump both native runtimes')
    const { bundle, assets } = fileMetadata[platform]
    if (!bundle.startsWith('_expo/static/js/' + platform + '/')) throw Error('Unexpected bundle platform')
    const manifest = JSON.stringify({
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      runtimeVersion,
      launchAsset: asset(bundle, 'js'),
      assets: assets.map(({ path, ext }) => asset(path, ext)),
      metadata: {},
      extra: { expoClient: { name: config.name, slug: config.slug, version: config.version } },
    })
    const bytes = Buffer.from(manifest)
    const signature = sign('RSA-SHA256', bytes, privateKey)
    if (!verify('RSA-SHA256', bytes, cert.publicKey, signature)) throw Error('Wrong update signing key')
    writeFileSync(
      join(output, 'channels', runtimeVersion + '.json'),
      JSON.stringify({ manifest, signature: signature.toString('base64') }),
      { flag: 'wx' },
    )
  }
  writeFileSync(join(output, 'types.json'), JSON.stringify(index))
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const key = process.env.LOOKOUT_OTA_KEY || join(homedir(), '.config/lookout/ota/private-key.pem')
  pack('dist/export', 'dist/signed', readFileSync(key), readFileSync(config.updates.codeSigningCertificate))
}
