// One-shot account authorization. No router key, app storage or caller-provided
// API URLs are available to this module. Never log request/response data.
import { normalizeOrigin } from '../transport/index.ts'
import { callback, callbackCode, SetupRequired, type Platform } from './oauth.ts'

const client = '730524b567f0707ff71c81ddf38e5af9'
const auth = 'https://dash.cloudflare.com/oauth2/'
const api = 'https://api.cloudflare.com/client/v4/accounts'
const scopes = ['account-settings.read', 'access-app.read', 'access-app.write']
export const returnUrl = 'https://lookout.rohitm.dev/oauth/cloudflare/callback'
const setupFailed = 'Couldn’t set up browser sign-in. Check your account permissions or use Tunnel setup.'
const manual = 'Automatic setup needs one account and an exact hostname match. Use Tunnel setup.'
const revokeWarning =
  'Open Manage OAuth authorizations in your profile and revoke Lookout’s setup access. The phone couldn’t confirm removal.'
const verifyWarning = 'Check your tunnel settings before retrying. The change couldn’t be verified.'

type Data = Record<string, unknown>
type Setup = Pick<Platform, 'random' | 'sha256Base64' | 'openBrowser'> & {
  request: (url: string, init: RequestInit) => Promise<Pick<Response, 'status' | 'json'>>
}

class SetupError extends Error {}
class Rejected extends SetupError {}
export class SetupWarning extends Error {}

// The platform verifies the actual signing identity. Check that the release
// associations have been published before offering management authorization.
export function supported(os: string, version: string | number) {
  if (os === 'android') return Number.isInteger(version) && Number(version) >= 31
  if (os !== 'ios' || !/^\d+(?:\.\d+)*$/.test(String(version))) return false
  const [major, minor = 0] = String(version).split('.').map(Number)
  return major > 17 || (major === 17 && minor >= 4)
}

export function associated(ios: boolean, data: unknown) {
  try {
    if (ios) {
      const apps = object(object(data).webcredentials).apps
      return (
        Array.isArray(apps) &&
        apps.length === 1 &&
        typeof apps[0] === 'string' &&
        /^[A-Z0-9]{10}\.dev\.rohitm\.lookout$/.test(apps[0])
      )
    }
    return (
      Array.isArray(data) &&
      data.length === 1 &&
      data.some((entry) => {
        const { relation, target } = object(entry)
        const { namespace, package_name, sha256_cert_fingerprints } = object(target)
        return (
          equal(relation, ['delegate_permission/common.handle_all_urls']) &&
          namespace === 'android_app' &&
          package_name === 'dev.rohitm.lookout' &&
          Array.isArray(sha256_cert_fingerprints) &&
          sha256_cert_fingerprints.length > 0 &&
          sha256_cert_fingerprints.every(
            (hash) => typeof hash === 'string' && /^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(hash),
          )
        )
      })
    )
  } catch {
    return false
  }
}

function object(value: unknown): Data {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SetupError(manual)
  return value as Data
}
function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
    return false
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.prototype.hasOwnProperty.call(b, k) && equal((a as Data)[k], (b as Data)[k]))
  )
}

function only(response: Data) {
  const items = response.result
  if (!Array.isArray(items) || items.length !== 1 || object(response.result_info).total_count !== 1)
    throw new SetupError(manual)
  return object(items[0])
}

function checkApp(app: Data, host: string, id: string) {
  if (
    app.id !== id ||
    app.type !== 'self_hosted' ||
    app.domain !== host ||
    !equal(app.self_hosted_domains, [host]) ||
    !equal(app.destinations, [{ type: 'public', uri: host }]) ||
    !Array.isArray(app.policies) ||
    !app.policies.some((p) => object(p).decision === 'allow') ||
    app.policies.some((p) => !['allow', 'deny'].includes(String(object(p).decision)))
  )
    throw new SetupError(manual)
}

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
// A full PUT can wipe settings that are redacted on read. Only round-trip
// familiar non-secret fields. Do not migrate or inline legacy policies.
const readOnly = new Set(['aud', 'created_at', 'id', 'uid', 'updated_at'])
const writable = new Set([
  'allowed_idps',
  'app_launcher_visible',
  'auto_redirect_to_identity',
  'destinations',
  'domain',
  'eager_redirect_cookie_setting',
  'enable_binding_cookie',
  'http_only_cookie_attribute',
  'name',
  'options_preflight_bypass',
  'same_site_cookie_attribute',
  'self_hosted_domains',
  'session_duration',
  'tags',
  'type',
])
function updateBody(app: Data, oauth: Data) {
  const body: Data = {}
  for (const [key, value] of Object.entries(app)) {
    if (readOnly.has(key) || key === 'policies' || key === 'oauth_configuration') continue
    if (!writable.has(key)) throw new SetupError('This app needs manual setup. Use Tunnel setup.')
    body[key] = value
  }
  const seen = new Set<string>()
  const policies = (app.policies as Data[]).map((policy, index) => {
    const { id, precedence, reusable, include } = policy
    if (
      reusable !== true ||
      typeof id !== 'string' ||
      !uuid.test(id) ||
      seen.has(id) ||
      precedence !== index + 1 ||
      !Array.isArray(include) ||
      !include.length ||
      !Array.isArray(policy.exclude) ||
      !Array.isArray(policy.require) ||
      (policy.decision === 'allow' && include.some((rule) => 'everyone' in object(rule)))
    )
      throw new SetupError('Review the access policy and use Tunnel setup. Lookout left it unchanged.')
    seen.add(id)
    return { id, precedence }
  })
  return { ...body, policies, oauth_configuration: oauth }
}

function comparable(app: Data) {
  // All policy rules, identifiers and their order must survive. The service
  // may touch timestamps when reattaching existing policy references.
  return {
    ...app,
    updated_at: null,
    policies: (app.policies as Data[]).map((p) => ({ ...p, updated_at: null })),
  }
}

function configuration(app: Data) {
  const config = object(app.oauth_configuration ?? {})
  const registration = object(config.dynamic_client_registration ?? {})
  if (
    Object.keys(config).some((key) => !['enabled', 'dynamic_client_registration'].includes(key)) ||
    Object.keys(registration).some(
      (key) => !['enabled', 'allowed_uris', 'allow_any_on_loopback', 'allow_any_on_localhost'].includes(key),
    )
  )
    throw new SetupError(manual)
  const allowed = registration.allowed_uris ?? []
  if (
    !Array.isArray(allowed) ||
    !allowed.every((uri) => typeof uri === 'string') ||
    registration.allow_any_on_localhost ||
    registration.allow_any_on_loopback ||
    allowed.some((uri) => uri !== callback)
  )
    throw new SetupError('This tunnel has other return addresses. Review them in Tunnel setup.')
  return {
    ...config,
    enabled: true,
    dynamic_client_registration: {
      ...registration,
      enabled: true,
      allowed_uris: [callback],
      allow_any_on_loopback: false,
      allow_any_on_localhost: false,
    },
  }
}

// Timers cover the response body too. A screen closing must not abort a token
// exchange already sent, post-write verification or revocation.
async function send(platform: Setup, url: string, init: RequestInit, empty = false): Promise<Data> {
  const abort = new AbortController()
  const timeout = setTimeout(() => abort.abort(), 12000)
  try {
    const res = await platform.request(url, {
      ...init,
      headers: { ...init.headers, 'Cache-Control': 'no-store, no-cache' },
      signal: abort.signal,
      credentials: 'omit',
      redirect: 'error',
    })
    if (res.status >= 400 && res.status < 500) throw new Rejected(setupFailed)
    if (res.status < 200 || res.status >= 300) throw new SetupError(setupFailed)
    return empty ? {} : object(await res.json())
  } finally {
    clearTimeout(timeout)
  }
}

function form(fields: Record<string, string>) {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ ...fields, client_id: client }).toString(),
  }
}

async function configure(platform: Setup, token: string, host: string, check: () => void) {
  async function call(path: string, body?: Data) {
    const result = await send(platform, api + path, {
      method: body ? 'PUT' : 'GET',
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: body && JSON.stringify(body),
    })
    if (result.success !== true) throw new SetupError(setupFailed)
    return result
  }

  const account = only(await call('')).id
  if (typeof account !== 'string' || !/^[a-f0-9]{32}$/.test(account)) throw new SetupError(manual)
  check()
  const apps = '/' + account + '/access/apps'
  const match = only(await call(apps + '?exact=true&domain=' + encodeURIComponent(host)))
  const id = match.id
  if (typeof id !== 'string' || !uuid.test(id) || match.domain !== host || match.type !== 'self_hosted')
    throw new SetupError(manual)
  const path = apps + '/' + id
  const read = async () => object((await call(path)).result)
  check()
  const app = await read()
  checkApp(app, host, id)
  const oauth = configuration(app)
  if (equal(app.oauth_configuration, oauth)) return
  const update = updateBody(app, oauth)
  // Access uses a full PUT. Detect edits immediately before writing and do
  // not retry a write or overwrite a concurrent change with a stale rollback.
  check()
  if (!equal(app, await read())) throw new SetupError('Tunnel settings changed. Review them before retrying.')
  check()
  try {
    await call(path, update)
  } catch (error) {
    if (error instanceof Rejected)
      throw new SetupError('The update was rejected. Check your permissions or use Tunnel setup.')
    throw new SetupWarning(verifyWarning)
  }
  try {
    const after = await read()
    checkApp(after, host, id)
    if (!equal(comparable({ ...app, oauth_configuration: oauth }), comparable(after)))
      throw new SetupWarning(verifyWarning)
  } catch {
    throw new SetupWarning(verifyWarning)
  }
}

export function createSetup(platform: Setup) {
  let active = false
  return async function setup(origin: string, signal: AbortSignal) {
    if (active) throw new Error('Finish the current setup first.')
    active = true
    const deadline = Date.now() + 5 * 60_000
    function check() {
      if (signal.aborted || Date.now() >= deadline) throw new SetupError('Setup cancelled or expired.')
    }
    let exchangePending = false
    try {
      check()
      if (normalizeOrigin('cloudflare', origin) !== origin) throw new SetupError(manual)
      const host = new URL(origin).hostname
      const state = await platform.random()
      const verifier = await platform.random()
      const challenge = (await platform.sha256Base64(verifier))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '')
      const query = new URLSearchParams({
        client_id: client,
        response_type: 'code',
        redirect_uri: returnUrl,
        scope: scopes.join(' '),
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      })
      check()
      const result = await platform.openBrowser(auth + 'auth?' + query.toString(), returnUrl)
      check()
      if (!result) throw new SetupError('Setup cancelled.')
      const code = callbackCode(result, state, returnUrl)
      // A lost response can leave an issued token that the phone never saw.
      exchangePending = true
      const grant = await send(
        platform,
        auth + 'token',
        form({
          grant_type: 'authorization_code',
          code,
          code_verifier: verifier,
          redirect_uri: returnUrl,
        }),
      )
      const token = grant.access_token
      const refresh = grant.refresh_token
      exchangePending = typeof token !== 'string' || !token
      let outcome = 'Browser sign-in is ready.'
      try {
        check()
        if (
          typeof token !== 'string' ||
          !/^\S+$/.test(token) ||
          refresh !== undefined ||
          String(grant.token_type).toLowerCase() !== 'bearer'
        )
          throw new SetupError(setupFailed)
        if (grant.scope !== undefined) {
          const granted = String(grant.scope).split(' ')
          if (granted.length !== scopes.length || !scopes.every((scope) => granted.includes(scope)))
            throw new SetupError(setupFailed)
        }
        await configure(platform, token, host, check)
      } catch (error) {
        outcome = error instanceof SetupError || error instanceof SetupWarning ? error.message : setupFailed
        throw error
      } finally {
        let cleanupFailed = false
        for (const [hint, value] of [
          ['refresh_token', refresh],
          ['access_token', token],
        ] as const) {
          if (typeof value !== 'string' || !value) continue
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              await send(platform, auth + 'revoke', form({ token: value, token_type_hint: hint }), true)
              break
            } catch {
              if (attempt === 1) cleanupFailed = true
            }
          }
        }
        if (cleanupFailed) throw new SetupWarning(outcome + ' ' + revokeWarning)
      }
    } catch (error) {
      if (error instanceof SetupWarning) throw error
      if (exchangePending && !(error instanceof Rejected)) throw new SetupWarning(revokeWarning)
      throw new Error(error instanceof SetupError ? error.message : setupFailed)
    } finally {
      active = false
    }
  }
}

// Never start another management request while settings are propagating.
// Only retry discovery or rejected registration, never a browser interaction.
export async function signInAfterSetup(
  origin: string,
  signal: AbortSignal,
  signIn: (origin: string) => Promise<unknown>,
  wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
) {
  for (const delay of [700, 2000]) {
    await wait(delay)
    if (signal.aborted) return
    try {
      await signIn(origin)
      return
    } catch (error) {
      if (!(error instanceof SetupRequired)) throw error
    }
  }
  throw new Error('The change may take a moment. Try signing in again shortly.')
}
