// Serve only on the three dedicated routes. Never forward an authorization
// response, interpolate request data, set cookies or run client-side code.
const host = 'lookout.rohitm.dev'
const path = '/oauth/cloudflare/callback'
const app = 'dev.rohitm.lookout'
const headers = {
  'Strict-Transport-Security': 'max-age=31536000',
  'Cache-Control': 'no-store',
  'Content-Security-Policy':
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
}

export default {
  fetch(request, env) {
    const url = new URL(request.url)
    if (url.origin === 'https://' + host && request.method === 'GET') {
      if (url.pathname === path) {
        // Successful app links complete on-device. A request here means the OS
        // didn't deliver the link. Never relay the code to a custom URI scheme.
        return new Response(null, {
          status: 303,
          headers: { ...headers, Location: path + '/closed' },
        })
      }
      if (url.pathname === path + '/closed' && !url.search) {
        return new Response('Setup could not return to Lookout. Close this page and use Tunnel setup.', {
          headers,
        })
      }
      if (
        url.pathname === '/.well-known/apple-app-site-association' &&
        /^[A-Z0-9]{10}$/.test(env.APPLE_TEAM_ID ?? '')
      ) {
        const id = env.APPLE_TEAM_ID + '.' + app
        return Response.json(
          {
            webcredentials: { apps: [id] },
          },
          { headers },
        )
      }
      if (
        url.pathname === '/.well-known/assetlinks.json' &&
        /^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(env.ANDROID_CERT_SHA256 ?? '')
      ) {
        return Response.json(
          [
            {
              relation: ['delegate_permission/common.handle_all_urls'],
              target: {
                namespace: 'android_app',
                package_name: app,
                sha256_cert_fingerprints: [env.ANDROID_CERT_SHA256],
              },
            },
          ],
          { headers },
        )
      }
    }
    return new Response(null, { status: 404, headers })
  },
}
