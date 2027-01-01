import { dashboard, type ClientOptions } from './admin.ts'
import { applyDelta, refreshAfter, stateId } from './delta.ts'
export type { Command, Query } from './admin.ts'
// One instance per router. State reads never pick a host from a response or follow
// a redirect. A change of profile must create a new instance with its own key.
const priority = ['local', 'tailscale', 'cloudflare'] as const
export type Via = (typeof priority)[number]
export type Profile = Partial<Record<Via, string>> & {
  key: string
  paired?: boolean
  pairedKeys?: Record<string, string>
}

const messages = {
  address: 'Check the router address. Use a private IP for HTTP or a secure HTTPS address.',
  confirm: 'Confirm that you’re on your own Wi-Fi before using this unencrypted connection.',
  access: 'Sign in again to reach your remote dashboard.',
  key: 'Check the access key for this router.',
  setup: 'Finish setting up Lookout on your router first.',
  feeder: 'This access point shares its data with the main router. Connect to that router instead.',
  offline: 'Can’t reach this router.',
  timeout: 'The router took too long to respond.',
  invalid: 'This address didn’t return a Lookout dashboard. Check the address and router version.',
  aborted: 'Connection cancelled.',
}

export class TransportError extends Error {
  readonly code: keyof typeof messages
  constructor(code: keyof typeof messages) {
    super(messages[code])
    this.name = 'TransportError'
    this.code = code
  }
}

function privateAddress(host: string) {
  if (host === '[::1]' || /^\[f[cd][\da-f]{2}:/i.test(host)) return true
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) return false
  const [a, b] = host.split('.').map(Number)
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

/** Only accept dashboard origins. No credentials, paths, query, fragments or URL tricks. */
export function normalizeOrigin(via: Via, input: string): string {
  const parts = /^(?:(https?):\/\/)?(\[[0-9a-f:]+\]|[a-z0-9.-]+)(?::(\d{1,5}))?\/?$/i.exec(
    input.trim().toLowerCase(),
  )
  if (!parts || parts[3] === '0') throw new TransportError('address')
  const [, protocol, host, port] = parts
  const scheme = protocol ?? (via === 'local' && privateAddress(host) ? 'http' : 'https')
  const urlPort = port ?? (!protocol && scheme === 'http' ? '8080' : '')
  let url: URL
  try {
    url = new URL(`${scheme}://${host}${urlPort ? ':' + urlPort : ''}`)
  } catch {
    throw new TransportError('address')
  }
  if (url.port === '0' || (!host.startsWith('[') && url.hostname !== host))
    throw new TransportError('address')
  if (
    !host.startsWith('[') &&
    host.split('.').some((label) => !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  ) {
    throw new TransportError('address')
  }
  if (scheme === 'http' && (via !== 'local' || !privateAddress(url.hostname)))
    throw new TransportError('address')
  if (via === 'tailscale' && !host.endsWith('.ts.net')) throw new TransportError('address')
  if (
    via === 'cloudflare' &&
    (url.port || !/\.[a-z][a-z0-9-]+$/.test(host) || host.endsWith('.trycloudflare.com'))
  ) {
    throw new TransportError('address')
  }
  return url.origin
}

export function retryDelay(failureCount: number) {
  return Math.min(15000, 2000 * 2 ** Math.max(0, failureCount - 1))
}

export type StateOptions = {
  signal?: AbortSignal
  wifi: boolean
  /** Explicit consent for THIS foreground Wi-Fi session only. Never persist. */
  allowHttp?: boolean
  force?: boolean
}

type Snapshot = {
  via: Via
  raw: Record<string, unknown> | null
  stale: boolean
  delayMs: number
}

type Cache = {
  via: Via
  rev?: string
  raw: Record<string, unknown>
  refreshAt: number
  ev?: string
  changedAt: number
}

type Route = { via: Via; origin: string; retryAt: number }

function check(signal: AbortSignal) {
  if (signal.aborted) throw new TransportError('aborted')
}

export function createTransport(profile: Profile, options: ClientOptions) {
  const routes: Route[] = []
  for (const via of priority) {
    const address = profile[via]?.trim()
    if (address) routes.push({ via, origin: normalizeOrigin(via, address), retryAt: 0 })
  }
  if (!routes.length) throw new TransportError('address')
  const key = profile.key.replace(/\s/g, '')
  if (!key) throw new TransportError('key')
  // Mirrors edge.lua's percent-encoded cookie. Use one request, with no
  // op=login or Set-Cookie. Keep it out of URLs, persisted caches and errors.
  function cookie(origin: string) {
    // Each paired address owns a separate read-only token. A handoff must
    // never forward a token to a different endpoint, even on the same profile.
    const credential = profile.pairedKeys ? profile.pairedKeys[origin] : key
    if (!credential) throw new TransportError('key')
    return `lookout_key=${encodeURIComponent(credential)}`
  }
  let cache: Cache | undefined
  let active: Via | undefined
  const paired = !!profile.paired || !!profile.pairedKeys || /^m\.[a-f0-9]{32}\.[a-f0-9]{64}$/i.test(key)
  const actions = dashboard(
    options,
    paired,
    (via) =>
      active === via && cache && Date.now() - cache.changedAt <= 30000
        ? routes.find((r) => r.via === via)?.origin
        : undefined,
    cookie,
  )

  let latency = 0
  let pending: AbortController | undefined

  function reset() {
    active = undefined
    actions.reset()
    pending?.abort()
    cache = undefined
    latency = 0
    for (const route of routes) route.retryAt = 0
  }

  async function read(
    route: Route,
    signal: AbortSignal,
    force: boolean,
    fallback: boolean,
  ): Promise<Snapshot> {
    const { via, origin } = route
    const previous = cache?.via === via ? cache : undefined
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Cache-Control': 'no-store',
      Cookie: cookie(origin),
    }
    if (via === 'cloudflare') {
      // Refreshes may be shared, so cancel the read, not the token refresh.
      const token = await options.getAccessToken?.(origin)
      check(signal)
      if (!token || /[\r\n]/.test(token)) throw new TransportError('access')
      headers.Authorization = `Bearer ${token}`
    }

    const params = new URLSearchParams({ op: 'state' })
    if (!previous) params.set('fast', '1')
    if (previous && !force) {
      if (previous.rev) params.set('rev', previous.rev)
      if (Array.isArray(previous.raw.events) && previous.ev) params.set('ev', previous.ev)
      const since = Date.now() < previous.refreshAt && stateId(previous.raw)
      if (since) params.set('since', since)
    }
    const start = Date.now()
    const request = new AbortController()
    const cancel = () => request.abort()
    signal.addEventListener('abort', cancel)
    // Don't hold a first paint hostage to an unavailable LAN or inactive VPN.
    // The collector may take 2.5s to warm up on non-fast reads.
    const timeout = fallback ? (via === 'local' && !previous ? 1600 : 3800) : 10000
    const timer = setTimeout(cancel, timeout)
    async function get(query: URLSearchParams) {
      check(request.signal)
      const response = await options.fetch(`${origin}/api/x?${query}`, {
        headers,
        signal: request.signal,
        redirect: 'manual',
        credentials: 'omit',
      })
      const { status, headers: h } = response
      const access = via === 'cloudflare'
      const redirected = status >= 300 && status < 400
      const html = h.get('content-type')?.toLowerCase().includes('text/html')
      if (redirected || (html && status < 500) || (access && status === 401 && h.get('www-authenticate'))) {
        throw new TransportError(access ? 'access' : 'invalid')
      }
      if (status >= 500 || status === 429) throw new TransportError('offline')
      if (status === 204) {
        if (!query.has('rev') && !query.has('since')) throw new TransportError('invalid')
        return { raw: null, h, ev: undefined, incremental: false }
      }
      const data = await response.json().catch(() => null)
      check(request.signal)
      if (status === 401 && (!access || data?.error === 'key')) throw new TransportError('key')
      if (status === 403 && data?.error === 'setup') throw new TransportError('setup')
      if (status === 403 && data?.error === 'feeder') throw new TransportError('feeder')
      if (access && (status === 401 || status === 403)) throw new TransportError('access')
      if (status !== 200) throw new TransportError('invalid')
      if (data?.delta != null || h.get('x-lookout-delta') === '1') {
        if (!previous || !query.has('since')) throw new TransportError('invalid')
        const raw = applyDelta(previous.raw, data)
        if (!raw || raw.schema !== 2) return null
        return { raw, h, ev: typeof data.ev === 'string' ? data.ev : undefined, incremental: true }
      }
      if (data?.schema !== 2 || !Number.isFinite(data.ts) || !data.router) throw new TransportError('invalid')
      const ev = h.get('x-lookout-ev') ?? undefined
      if (!('events' in data) && ev && query.get('ev') === ev) data.events = previous?.raw.events
      return { raw: data as Record<string, unknown>, h, ev, incremental: false }
    }

    try {
      let result = await get(params)
      if (!result) {
        // A mismatched patch must never advance the revision. Recover once
        // on the same route, within the original request's time budget.
        check(request.signal)
        cache = undefined
        result = await get(new URLSearchParams({ op: 'state' }))
        if (!result) throw new TransportError('invalid')
      }
      check(request.signal)
      const { raw, h, ev, incremental } = result
      const now = Date.now()
      if (raw) {
        cache = {
          via,
          raw,
          rev: h.get('etag')?.replace(/^W\//, '').replace(/^"|"$/g, ''),
          ev,
          refreshAt: incremental && previous ? previous.refreshAt : now + refreshAfter(raw),
          changedAt: previous && previous.raw.ts === raw.ts ? previous.changedAt : now,
        }
      }
      const fastStale = h.get('x-lookout-stale') === '1'
      const stale = fastStale || now - (cache?.changedAt ?? now) > 30000
      latency = previous ? latency * 0.7 + (now - start) * 0.3 : now - start
      const delayMs = fastStale ? 1200 : latency >= 450 ? 6000 : latency >= 150 ? 4000 : 2000
      return { raw, via, stale, delayMs }
    } catch (error) {
      check(signal)
      if (request.signal.aborted) throw new TransportError('timeout')
      throw error
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
    }
  }

  async function state({ signal, wifi, allowHttp, force = false }: StateOptions): Promise<Snapshot> {
    pending?.abort()
    const current = (pending = new AbortController())
    const cancel = () => current.abort()
    if (signal?.aborted) cancel()
    signal?.addEventListener('abort', cancel)
    try {
      check(current.signal)
      const allowed = routes.filter(
        ({ via, origin }) => via !== 'local' || (wifi && (allowHttp || origin.startsWith('https://'))),
      )
      if (!allowed.length) throw new TransportError(wifi ? 'confirm' : 'offline')
      const now = Date.now()
      // Preserve priority within each group. Failed routes remain available
      // immediately if the active one also fails.
      const candidates = allowed.sort((a, b) => Number(a.retryAt > now) - Number(b.retryAt > now))
      let failure: TransportError | undefined
      for (const [index, route] of candidates.entries()) {
        try {
          const result = await read(route, current.signal, force, index + 1 < candidates.length)
          check(current.signal)
          active = result.stale ? undefined : route.via
          route.retryAt = 0
          return result
        } catch (error) {
          check(current.signal)
          const reason = error instanceof TransportError ? error : new TransportError('offline')
          if (['key', 'setup', 'feeder'].includes(reason.code)) throw reason
          if (!failure || reason.code === 'access') failure = reason
          route.retryAt = Date.now() + 60000
        }
      }
      throw failure
    } catch (error) {
      if (pending === current) {
        active = undefined
        cache = undefined
      }
      throw error
    } finally {
      signal?.removeEventListener('abort', cancel)
      if (pending === current) pending = undefined
    }
  }

  return { state, reset, paired, command: actions.command, query: actions.query }
}
