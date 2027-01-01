// End-to-end packaging check using the same HTTP handler as production and a
// read-only directory in place of R2. No network or private signing key.
import assert from 'node:assert/strict'
import { createHash, verify, X509Certificate } from 'node:crypto'
import { readFileSync } from 'node:fs'
import worker from './worker.mjs'

const { expo } = JSON.parse(readFileSync('app.json'))
const certificate = new X509Certificate(readFileSync(expo.updates.codeSigningCertificate))
const types = JSON.parse(readFileSync('dist/signed/types.json'))
const env = { UPDATES: { async get(key) {
  const body = readFileSync('dist/signed/' + key)
  return {body, httpMetadata:{ contentType: types[key] }, json:()=>JSON.parse(body)}
}}}
for(const os of ['android','ios']) {
  const runtime = expo[os].runtimeVersion
  const headers = {'expo-platform':os, 'expo-runtime-version':runtime,'expo-protocol-version':'1'}
  const response = await worker.fetch(new Request(expo.updates.url,{headers}), env)
  assert.equal(response.status,200)
  const data = Buffer.from(await response.arrayBuffer())
  const signature=Buffer.from(response.headers.get('expo-signature').match(/sig="([^"]+)"/)[1],'base64')
  assert.ok(verify('RSA-SHA256',data,certificate.publicKey,signature))
  const manifest=JSON.parse(data)
  assert.equal(manifest.runtimeVersion,runtime)
  for(const asset of [manifest.launchAsset,...manifest.assets]) {
    const file=await worker.fetch(new Request(asset.url),env)
    assert.equal(file.status,200)
    assert.equal(file.headers.get('content-type'),asset.contentType)
    assert.equal(createHash('sha256').update(Buffer.from(await file.arrayBuffer())).digest('base64url'),asset.hash)
  }
  const same = new Request(expo.updates.url,{headers:{...headers,'expo-current-update-id':manifest.id}})
  assert.equal((await worker.fetch(same,env)).status,204)
  console.log(runtime, 'signature, bundle and',manifest.assets.length,'assets verified')
}
