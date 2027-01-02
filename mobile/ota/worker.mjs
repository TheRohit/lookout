// Static content only. The bucket holds public artifacts and signed manifests,
// never signing keys. No account, cookies, device ID or router data required.
import { updateOrigin, versionPattern } from './native.mjs'
const { pathname: prefix, origin: host } = new URL(updateOrigin)
const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'expo-protocol-version': '1',
  'expo-sfv-version': '0',
  Vary: 'expo-platform, expo-runtime-version, expo-protocol-version',
}
const empty = (status) => new Response(null, { status, headers })

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.origin !== host || request.method !== 'GET' || url.search || !url.pathname.startsWith(prefix))
      return empty(404)
    const path = url.pathname.slice(prefix.length)
    if (/^\/assets\/[a-f0-9]{64}$/.test(path)) {
      const asset = await env.UPDATES.get(path.slice(1))
      if (!asset) return empty(404)
      return new Response(asset.body, {
        headers: {
          'Content-Type': asset.httpMetadata?.contentType ?? 'application/octet-stream',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'public,max-age=31536000,immutable',
        },
      })
    }
    if (/^\/latest\/(android|ios)$/.test(path)) {
      const latest = await env.UPDATES.get(path.slice(1))
      if (!latest) return empty(404)
      if (latest.size > 32) return empty(503)
      const version = (await latest.text()).trim()
      if (!versionPattern.test(version)) return empty(503)
      return new Response(version, { headers: { ...headers, 'Content-Type': 'text/plain' } })
    }
    if (path !== '') return empty(404)
    const platform = request.headers.get('expo-platform')
    const runtime = request.headers.get('expo-runtime-version')
    if (request.headers.get('expo-protocol-version') !== '1') return empty(406)
    if (
      !['ios', 'android'].includes(platform) ||
      !runtime?.startsWith(platform + '-') ||
      !/^(ios|android)-\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(runtime)
    )
      return empty(400)
    const current = await env.UPDATES.get('channels/' + runtime + '.json')
    if (!current) return empty(204)
    const { manifest, signature } = await current.json()
    const { id, runtimeVersion } = JSON.parse(manifest)
    if (!signature || runtimeVersion !== runtime || !id) return empty(503)
    if (request.headers.get('expo-current-update-id')?.toLowerCase() === id) return empty(204)
    return new Response(manifest, {
      headers: {
        ...headers,
        'Content-Type': 'application/expo+json',
        'expo-signature': `sig="${signature}", keyid="main", alg="rsa-v1_5-sha256"`,
      },
    })
  },
}
