import type { Via } from './profile.ts'

type Request = {
  headers: Record<string, string>
  method?: 'GET' | 'POST'
  body?: string
  signal: AbortSignal
  credentials: 'omit'
  redirect: 'manual'
}
type Reply = Pick<Response, 'status' | 'headers' | 'json'> &
  Partial<Pick<Response, 'body' | 'redirected' | 'type'>>
export type ClientOptions = {
  fetch: (url: string, init: Request) => Promise<Reply>
  getAccessToken?: (origin: string) => Promise<string | null>
}
type Route = {
  via: Via
  origin: string
  signal?: AbortSignal
  reset?: AbortSignal
  timeout: number
  current?: () => boolean
  binary?: string
}
type Authority =
  | { client: ClientOptions; cookie: string }
  | { request: ClientOptions['fetch']; token?: string | null }

export class ExchangeError extends Error {
  readonly code: 'aborted' | 'timeout' | 'access' | 'invalid' | 'offline'
  constructor(code: ExchangeError['code']) {
    super(code)
    this.code = code
  }
}

// An access gateway may answer with a sign-in page, a redirect or a challenge.
// A server-side HTML failure is an outage, not an invitation to sign in.
function checkResponse(via: Via, response: Reply) {
  const { status, headers } = response
  const html = headers.get('content-type')?.toLowerCase().includes('text/html')
  if (html && status >= 500) throw new ExchangeError('offline')
  const redirect =
    response.redirected || response.type === 'opaqueredirect' || (status >= 300 && status < 400)
  const challenge = via === 'cloudflare' && status === 401 && headers.get('www-authenticate')
  if (redirect || html || challenge) throw new ExchangeError(via === 'cloudflare' ? 'access' : 'invalid')
}

type Exchange = {
  send: (path: string, body?: string) => Promise<{ response: Reply; data: Record<string, unknown> | null }>
  check: () => void
  pause: (ms: number) => Promise<void>
}

// One origin and one set of credentials. Callers own retry policy
// and the interpretation of router errors (e.g. 401 key vs expired invite).
export async function exchange<T>(route: Route & Authority, run: (io: Exchange) => Promise<T>): Promise<T> {
  const { origin, via, signal, reset, binary } = route
  const cancelled = () => signal?.aborted || reset?.aborted
  if (cancelled()) throw new ExchangeError('aborted')
  const controller = new AbortController()
  const cancel = () => controller.abort()
  const failure = () => new ExchangeError(cancelled() ? 'aborted' : 'timeout')
  signal?.addEventListener('abort', cancel)
  reset?.addEventListener('abort', cancel)
  // Shared sign-in may need a refresh. Bound it independently so it cannot
  // consume a short fallback route's entire time budget before the first GET.
  const refreshing = via === 'cloudflare' && 'client' in route
  let deadline = setTimeout(cancel, refreshing ? 10000 : route.timeout)
  let delay: ReturnType<typeof setTimeout> | undefined
  function check() {
    if (controller.signal.aborted) throw failure()
    if (route.current && !route.current()) throw new ExchangeError('aborted')
  }
  async function start() {
    const headers: Record<string, string> = {
      Accept: binary ?? 'application/json',
      'Cache-Control': 'no-store',
    }
    const fetch = 'client' in route ? route.client.fetch : route.request
    if ('client' in route) headers.Cookie = route.cookie
    if (via === 'cloudflare') {
      const token = 'client' in route ? await route.client.getAccessToken?.(origin) : route.token
      check()
      if (!token || /[^\x21-\x7e]/.test(token)) throw new ExchangeError('access')
      headers.Authorization = 'Bearer ' + token
      if (refreshing) {
        clearTimeout(deadline)
        deadline = setTimeout(cancel, route.timeout)
      }
    }
    let first = true
    async function send(path: string, body?: string) {
      check()
      const init: Request = { headers, signal: controller.signal, credentials: 'omit', redirect: 'manual' }
      if (body !== undefined) {
        if (!first) throw new ExchangeError('invalid')
        init.method = 'POST'
        init.body = body
        init.headers = { ...headers, 'Content-Type': 'application/json' }
        if ('client' in route) init.headers['X-Lookout'] = '1'
      } else if (!first) init.method = 'GET'
      first = false
      const response = await fetch(origin + path, init)
      check()
      checkResponse(via, response)
      const raw: unknown = binary || response.status === 204 ? null : await response.json().catch(() => null)
      check()
      const data = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
      return { response, data }
    }
    function pause(ms: number) {
      return new Promise<void>((resolve) => {
        delay = setTimeout(resolve, ms)
      })
    }
    return run({ send, check, pause })
  }
  // A shared token refresh or a native fetch may settle well after cancellation.
  // Stop waiting immediately and check again before any subsequent I/O.
  let stop!: () => void
  const aborted = new Promise<never>((_, reject) => {
    stop = () => reject(failure())
  })
  controller.signal.addEventListener('abort', stop)
  try {
    const result = await Promise.race([aborted, start()])
    check()
    return result
  } finally {
    controller.signal.removeEventListener('abort', stop)
    clearTimeout(deadline)
    clearTimeout(delay)
    signal?.removeEventListener('abort', cancel)
    reset?.removeEventListener('abort', cancel)
  }
}
