// Managed OAuth for a self-hosted dashboard. The browser handles identity-provider
// cookies. No Lookout credentials or tunnel tokens enter this flow.
export const callback = 'dev.rohitm.lookout://oauth/callback'

type RequestOptions = {
  method: 'GET' | 'POST'
  body?: string
  headers: Record<string, string>
  signal: AbortSignal
  credentials: 'omit'
  redirect: 'manual'
}

export type Platform = {
  request: (
    url: string,
    options: RequestOptions,
  ) => Promise<{
    status: number
    headers: { get(name: string): string | null }
    json(): Promise<unknown>
  }>
  random: () => Promise<string>
  sha256Base64: (text: string) => Promise<string>
  openBrowser: (url: string, redirect: string) => Promise<string | null>
  read: (key: string) => Promise<string | null>
  write: (key: string, data: string) => Promise<void>
  remove: (key: string) => Promise<void>
}

type Grant = {
  resource: string
  tokenEndpoint: string
  clientId: string
  access: string
  refresh?: string
  expires: number
}

export class SetupRequired extends Error {
  constructor() {
    super('Browser sign-in needs to be set up for this dashboard. Ask the account owner or use Tunnel setup.')
  }
}

const configure = 'Enable Managed OAuth on the protected hostname and allow the Lookout callback.'
const failed = 'Could not sign in. Check the remote address and try again.'
const cancelled = 'Sign-in cancelled.'

function originOf(input: string): string {
  if (!/^https:\/\/[a-z0-9.-]+\.[a-z][a-z0-9-]*\/?$/i.test(input)) {
    throw new Error('Enter an HTTPS hostname without a path.')
  }
  return new URL(input).origin
}

function teamOrigin(value: unknown) {
  if (typeof value !== 'string' || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com\/?$/i.test(value)) {
    throw new Error(configure)
  }
  return new URL(value).origin
}

function matchesResource(value: unknown, origin: string): value is string {
  return value === origin || value === origin + '/'
}

export function callbackCode(url: string | null, state: string, redirect = callback) {
  if (!url) throw new Error(cancelled)
  if (!url.startsWith(redirect + '?') || url.includes('#')) throw new Error(failed)
  const params = new URLSearchParams(url.slice(redirect.length + 1))
  const code = params.get('code')
  if (
    params.getAll('state').length !== 1 ||
    params.get('state') !== state ||
    params.has('error') ||
    !code ||
    params.getAll('code').length !== 1
  )
    throw new Error(failed)
  return code
}

export function createAccess(platform: Platform) {
  // A browser flow, a refresh and a local sign-out can overlap on app resume.
  // Serialize per host so a late response cannot restore a deleted grant.
  const pending = new Map<string, Promise<unknown>>()
  const grants = new Map<string, Grant | null>()

  async function run<T>(input: string, action: (origin: string, key: string) => Promise<T>) {
    const origin = originOf(input)
    const key = 'lookout.access.' + new URL(origin).hostname
    const next = (pending.get(key) ?? Promise.resolve()).catch(() => {}).then(() => action(origin, key))
    pending.set(key, next)
    try {
      return await next
    } finally {
      if (pending.get(key) === next) pending.delete(key)
    }
  }

  async function request(url: string, body?: string, type = 'application/json') {
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), 10000)
    try {
      const response = await platform.request(url, {
        method: body ? 'POST' : 'GET',
        credentials: 'omit',
        redirect: 'manual',
        signal: abort.signal,
        headers: { Accept: 'application/json', ...(body && { 'Content-Type': type }) },
        body,
      })
      const raw = await response.json().catch(() => null)
      const data = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
      const challenge = response.headers.get('www-authenticate') ?? ''
      return { data, challenge, status: response.status, ok: response.status >= 200 && response.status < 300 }
    } catch {
      throw new Error('Could not reach the sign-in service. Try again.')
    } finally {
      clearTimeout(timer)
    }
  }

  async function discover(origin: string) {
    const probe = await request(origin + '/')
    const metadata =
      /\bresource_metadata="([^"]+)"/i.exec(probe.challenge)?.[1] ?? probe.data.resource_metadata
    const expected = origin + '/.well-known/cloudflare-access-protected-resource'
    if (probe.status === 302 && matchesResource(metadata, expected)) throw new SetupRequired()
    if (probe.status !== 401 || !matchesResource(metadata, expected)) {
      throw new Error(configure)
    }
    const { ok, data: resource } = await request(metadata)
    if (!ok || !matchesResource(resource.resource, origin) || !Array.isArray(resource.authorization_servers))
      throw new Error(configure)

    const team = teamOrigin(resource.authorization_servers[0])
    const server = await request(team + '/.well-known/oauth-authorization-server')
    const info = server.data
    if (
      !server.ok ||
      ![team, team + '/', new URL(team).hostname].includes(String(info.issuer)) ||
      !Array.isArray(info.code_challenge_methods_supported) ||
      !info.code_challenge_methods_supported.includes('S256') ||
      !Array.isArray(info.token_endpoint_auth_methods_supported) ||
      !info.token_endpoint_auth_methods_supported.includes('none') ||
      !Array.isArray(info.grant_types_supported) ||
      !info.grant_types_supported.includes('authorization_code')
    ) {
      throw new Error(configure)
    }
    function endpoint(url: unknown) {
      if (
        typeof url !== 'string' ||
        !url.startsWith(team + '/cdn-cgi/access/oauth/') ||
        !/^\/cdn-cgi\/access\/oauth\/[a-z-]+$/.test(new URL(url).pathname) ||
        /[?#]/.test(url)
      )
        throw new Error(configure)
      return url
    }
    if (!info.registration_endpoint) throw new SetupRequired()
    return {
      resource: resource.resource,
      register: endpoint(info.registration_endpoint),
      authorize: endpoint(info.authorization_endpoint),
      tokenEndpoint: endpoint(info.token_endpoint),
    }
  }

  async function clear(key: string) {
    grants.delete(key)
    await platform.remove(key)
    grants.set(key, null)
  }

  async function exchange(
    key: string,
    client: Pick<Grant, 'resource' | 'clientId' | 'tokenEndpoint'>,
    params: Record<string, string>,
  ) {
    const { resource, clientId, tokenEndpoint } = client
    const body = new URLSearchParams({ ...params, client_id: clientId, resource }).toString()
    const { ok, data, status } = await request(tokenEndpoint, body, 'application/x-www-form-urlencoded')
    if (
      !ok &&
      params.grant_type === 'refresh_token' &&
      (status === 400 || status === 401) &&
      (data.error === 'invalid_grant' || data.error === 'invalid_client')
    ) {
      await clear(key)
      return null
    }
    if (
      !ok ||
      (data.resource !== undefined && !matchesResource(data.resource, originOf(resource))) ||
      typeof data.access_token !== 'string' ||
      !/^\S+$/.test(data.access_token) ||
      String(data.token_type).toLowerCase() !== 'bearer' ||
      typeof data.expires_in !== 'number' ||
      !(data.expires_in > 0)
    )
      throw new Error(failed)
    const grant: Grant = {
      resource,
      clientId,
      tokenEndpoint,
      access: data.access_token,
      refresh: typeof data.refresh_token === 'string' ? data.refresh_token : params.refresh_token,
      expires: Date.now() + data.expires_in * 1000,
    }
    await platform.write(key, JSON.stringify(grant))
    grants.set(key, grant)
    return grant.access
  }

  function signIn(input: string) {
    return run(input, async (origin, key) => {
      const { resource, tokenEndpoint, register, authorize } = await discover(origin)
      const { ok, data } = await request(
        register,
        JSON.stringify({
          client_name: 'Lookout',
          redirect_uris: [callback],
          token_endpoint_auth_method: 'none',
          grant_types: ['authorization_code'],
          response_types: ['code'],
          resource,
        }),
      )
      if (!ok && data.error === 'invalid_redirect_uri') throw new SetupRequired()
      const clientId = data.client_id
      if (!ok || typeof clientId !== 'string' || !clientId) throw new Error(configure)

      const state = await platform.random()
      let verifier, challenge
      do {
        verifier = await platform.random()
        challenge = (await platform.sha256Base64(verifier))
          .replace(/\+/g, '-')
          .replace(/\//g, '_')
          .replace(/=+$/, '')
        // The provider requires an alphanumeric leading character.
      } while (/^[-_]/.test(challenge))
      const query = new URLSearchParams({
        response_type: 'code',
        client_id: clientId,
        redirect_uri: callback,
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        resource,
      })
      const url = await platform.openBrowser(authorize + '?' + query.toString(), callback)
      const code = callbackCode(url, state)
      await exchange(
        key,
        { resource, tokenEndpoint, clientId },
        {
          grant_type: 'authorization_code',
          code,
          redirect_uri: callback,
          code_verifier: verifier,
        },
      )
    })
  }

  function accessToken(input: string) {
    return run(input, async (origin, key) => {
      if (!grants.has(key)) {
        const saved = await platform.read(key)
        grants.set(key, saved ? JSON.parse(saved) : null)
      }
      const grant = grants.get(key)
      if (!grant || originOf(grant.resource) !== origin) return null
      if (grant.expires > Date.now() + 30000) return grant.access
      if (!grant.refresh) {
        await clear(key)
        return null
      }
      return exchange(key, grant, { grant_type: 'refresh_token', refresh_token: grant.refresh })
    })
  }

  return { signIn, accessToken, signOut: (input: string) => run(input, (_, key) => clear(key)) }
}
