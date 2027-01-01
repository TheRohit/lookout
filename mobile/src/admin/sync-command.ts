// Cloud sync destinations: what the app reads from the router's `sync` report and the three
// writes it sends back. Tokens, shared secrets and extra header values only ever travel from the
// phone to the router. The report never contains them, and nothing here echoes a server's own
// error text.

export type SinkType = 'libsql' | 'webhook' | 'metrics'
export type Level = 'totals' | 'devices' | 'full'
type Sink = {
  id: string
  label: string
  type: SinkType
  level: Level
  enabled: boolean
  url?: string
  interval?: number
  header?: string
}
export type SyncCommand =
  | {
      op: 'sync_apply'
      body: {
        sink: Sink | { id: string; enabled: false }
        token?: string
        consents?: ['sync_migrate']
      }
    }
  | { op: 'sync_test'; body: { sink: Sink; token?: string } }
  | { op: 'sync_remove'; body: { id: string; forget_queue: true } }
export const syncWrites = {
  sync_apply: true,
  sync_test: true,
  sync_remove: true,
} as const

const gone = 'This destination was removed. Refresh the list.'
const address = 'Check the destination address.'
// Keyed by the router's `error` code, or by the fixed `detail` text of a declined save.
export const syncErrors: Record<string, string> = {
  secret_again: 'The address changed. Enter the token or shared secret again.',
  url: address,
  token: 'Check the token or shared secret for spaces or invalid characters.',
  sink: 'Check the destination settings.',
  type: 'Check the destination settings.',
  id: gone,
  'This destination no longer exists.': gone,
  'That destination no longer exists. Reload the page.': gone,
  'no such destination': gone,
  'Enter the database token.': 'Enter the database token.',
  'Enter the shared secret. The receiver uses it to check each batch.': 'Enter the shared secret.',
  'Couldn’t save the settings on the router.': 'The router couldn’t save this change. Check its free space.',
  "Couldn't save the settings on the router.": 'The router couldn’t save this change. Check its free space.',
  'Use https://. Plain http:// works only for addresses on your own network.':
    'Use https://. Plain http:// works only for addresses on your own network.',
  'Start the webhook URL with https://.': 'Start the webhook address with https://.',
  'Start the database URL with turso://, libsql:// or https://.':
    'Start the database address with turso://, libsql:// or https://.',
  'this destination comes from turso.env; move it to the settings first (lookout sync migrate)':
    'This destination uses an older setup. Save it once from the dashboard first.',
}

export const kinds: {
  type: SinkType
  name: string
  label: string
  about: string
}[] = [
  {
    type: 'libsql',
    name: 'Database',
    label: 'Database',
    about: 'Keeps a copy of your history in a database.',
  },
  {
    type: 'webhook',
    name: 'Webhook',
    label: 'Webhook',
    about: 'Sends signed JSON to an HTTPS address you run.',
  },
  {
    type: 'metrics',
    name: 'Prometheus',
    label: 'Prometheus metrics',
    about: 'Your Prometheus server reads the router’s figures. Whole-home totals only.',
  },
]
export const levels: { level: Level; name: string; about: string }[] = [
  {
    level: 'totals',
    name: 'Totals only',
    about: 'Router load, internet speed, outages and daily totals. No device names, addresses or sites.',
  },
  {
    level: 'devices',
    name: 'Per device',
    about: 'Adds device names, addresses, traffic and events. No sites.',
  },
  {
    level: 'full',
    name: 'Per device and sites',
    about: 'Also includes site lookups, connections and server locations for each device.',
  },
]
export const schedules = [
  { seconds: 300, name: 'Every 5 minutes' },
  { seconds: 900, name: 'Every 15 minutes' },
  { seconds: 3600, name: 'Every hour' },
  { seconds: 21600, name: 'Every 6 hours' },
]
export const kindOf = (type: SinkType) => kinds.find((k) => k.type === type)!
export const levelOf = (level: Level) => levels.find((l) => l.level === level)!
export function scheduleName(seconds: number) {
  const known = schedules.find((x) => x.seconds === seconds)
  if (known) return known.name
  return 'Every ' + (seconds % 60 ? seconds + ' s' : seconds / 60 + ' min')
}

export type Destination = {
  id: string
  label: string
  type: SinkType
  // Kept in memory to pre-fill the editor and to resume a paused destination. Never shown in lists.
  url: string
  level: Level
  interval: number | null
  enabled: boolean
  hasToken: boolean
  headerName: string
  legacy: boolean
  mark: 'prometheus' | 'turso' | null
  queued: number | null
  dropped: number | null
  last: number | null
  retry: number | null
  failures: number
  slow: boolean
  reason: string
}
export type SyncView = {
  destinations: Destination[]
  siteLists: boolean
  queueMb: number | null
}

const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
const text = (v: unknown) => (typeof v === 'string' ? v : '')
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
const idPattern = /^[A-Za-z0-9_]{1,24}$/

function parts(url: string) {
  const m = /^([a-z][a-z0-9+.-]*):\/\/([A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::(\d{1,5}))?(\/.*)?$/i.exec(url)
  if (!m) return null
  return { scheme: m[1].toLowerCase(), host: m[2].toLowerCase(), port: m[3] }
}
// Scheme, host and port. A saved token, secret or header is only used at the address it was saved for.
export function origin(url: string) {
  const u = parts(url)
  if (!u) return ''
  const scheme = u.scheme === 'libsql' || u.scheme === 'turso' ? 'https' : u.scheme
  return scheme + '://' + u.host + ':' + (u.port ?? (scheme === 'https' ? '443' : '80'))
}

// Why deliveries fail, from the router's last error ("<unix time> HTTP 503"). Only the status
// code is used; the rest of the text may come from the destination's server.
function reason(type: SinkType, error: string) {
  const e = error.replace(/^\d+\s*/, '').trim()
  const code = Number(/\b([1-5]\d\d)\b/.exec(e)?.[1] ?? 0)
  const secret = type === 'webhook' ? 'shared secret' : 'token'
  if (!e) return ''
  if (/HTTPS client unavailable|No HTTPS client|is unavailable/.test(e))
    return 'The router has no working HTTPS client. Choose one on the dashboard.'
  if (e === 'tls_verify')
    return 'The router couldn’t verify the destination’s certificate. Check the address and the router’s clock.'
  if (/no token file/.test(e)) return 'The saved ' + secret + ' is missing. Enter it again.'
  if (code === 401 || code === 403) return 'The destination refused the ' + secret + '.'
  if (code === 404) return 'Nothing answers at that address.'
  if (code === 408 || code === 429) return 'The destination asked the router to slow down.'
  if (code >= 500) return 'The destination had a server error.'
  if (code >= 400) return 'The destination refused the data.'
  return 'The router couldn’t reach the destination.'
}

export function parseSync(raw: unknown): SyncView {
  const data = record(raw)
  // Empty Lua arrays can be encoded as {}.
  const list = Array.isArray(data.sinks)
    ? data.sinks
    : data.sinks && typeof data.sinks === 'object' && !Object.keys(data.sinks).length
      ? []
      : null
  if (!list) throw Error('Report unavailable')
  const destinations: Destination[] = []
  for (const item of list) {
    const sink = record(item)
    const id = text(sink.id)
    const type = kinds.find((k) => k.type === sink.type)?.type
    if (!idPattern.test(id) || !type) continue
    const status = record(sink.status)
    const url = type === 'metrics' ? '' : text(sink.url)
    const host = parts(url)?.host ?? (id === 'turso' ? 'turso.io' : '')
    const failures = count(status.fails) ?? 0
    destinations.push({
      id,
      type,
      url,
      label: text(sink.label).slice(0, 80) || kindOf(type).label,
      level: levels.find((l) => l.level === sink.level)?.level ?? 'totals',
      interval: count(sink.interval),
      enabled: sink.enabled === true,
      hasToken: sink.has_token === true,
      headerName: /^[A-Za-z0-9-]{1,64}$/.test(text(sink.header_name)) ? text(sink.header_name) : '',
      legacy: sink.legacy === true,
      mark:
        type === 'metrics'
          ? 'prometheus'
          : type === 'libsql' && /(^|\.)turso\.(io|tech)$/.test(host)
            ? 'turso'
            : null,
      queued: count(status.queued_rows),
      dropped: count(status.dropped),
      last: count(status.last_ok),
      retry: count(status.next_retry),
      failures,
      slow: status.held === true || (typeof status.held === 'number' && status.held > 0),
      reason: failures ? reason(type, text(status.err)) : '',
    })
  }
  return {
    destinations,
    siteLists: data.per_device_domains === true,
    queueMb: count(data.queue_mb),
  }
}

export function status(d: Destination): {
  tone: 'off' | 'ok' | 'warn'
  text: string
} {
  if (!d.enabled) return { tone: 'off', text: 'Paused' }
  if (d.type === 'metrics') return { tone: 'ok', text: 'Ready to read' }
  if (d.failures) return { tone: 'warn', text: 'Last delivery failed' }
  if (d.slow) return { tone: 'warn', text: 'Delivering slowly' }
  return {
    tone: 'ok',
    text: d.last ? 'Delivering' : 'Waiting for the first delivery',
  }
}

export type Draft = {
  type: SinkType
  label: string
  url: string
  token: string
  header: string
  level: Level
  interval: number
}
export function draftOf(d?: Destination): Draft {
  return {
    type: d?.type ?? 'libsql',
    label: d?.label ?? '',
    url: d?.url ?? '',
    token: '',
    header: '',
    level: d?.level ?? 'totals',
    interval: d?.interval ?? 3600,
  }
}
export const moved = (draft: Draft, saved?: Destination) =>
  !!saved &&
  saved.type !== 'metrics' &&
  draft.type !== 'metrics' &&
  origin(draft.url.trim()) !== origin(saved.url)
// The "Per device and sites" level needs site lists; a destination that already has it may keep it.
export const levelAllowed = (level: Level, view: SyncView, saved?: Destination, ap = false) =>
  level !== 'full' || saved?.level === 'full' || (view.siteLists && !ap)

function slug(label: string, taken: string[]) {
  const base =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 20) || 'sink'
  let id = base
  for (let n = 2; taken.includes(id); n++) id = base + '_' + n
  return id
}

function urlProblem(type: SinkType, url: string) {
  if (!url) return 'Enter the address.'
  if (url.length > 300 || /[\s\x00-\x1f\x7f'"\\`$]/.test(url))
    return 'Remove the spaces and quotes from the address.'
  const u = parts(url)
  if (!u || (u.port && (+u.port < 1 || +u.port > 65535))) return address
  if (type === 'webhook' && u.scheme !== 'https' && u.scheme !== 'http')
    return syncErrors['Start the webhook URL with https://.']
  if (type === 'libsql' && !['turso', 'libsql', 'https', 'http'].includes(u.scheme))
    return syncErrors['Start the database URL with turso://, libsql:// or https://.']
  return null
}

// The router's own checks, so a save is only declined for something the phone cannot know.
export function draftProblem(draft: Draft, view: SyncView, saved?: Destination, ap = false) {
  const label = draft.label.trim()
  if (new TextEncoder().encode(label).length > 40 || /[\x00-\x1f\x7f'"\\]/.test(label))
    return 'Use a name of up to 40 characters, without quotes.'
  if (draft.type === 'metrics') return null
  const url = urlProblem(draft.type, draft.url.trim())
  if (url) return url
  const secret = draft.type === 'webhook' ? 'shared secret' : 'database token'
  if (draft.token) {
    if (draft.token.length > 4096 || /[\s\x00-\x1f\x7f]/.test(draft.token))
      return 'Remove the spaces from the ' + secret + '.'
  } else if (!saved?.hasToken) return 'Enter the ' + secret + '.'
  else if (moved(draft, saved)) return 'The address changed. Enter the ' + secret + ' again.'
  if (draft.type === 'webhook' && draft.header) {
    const name = /^([A-Za-z0-9-]+):\s*[^\x00-\x1f\x7f]+$/.exec(draft.header)?.[1].toLowerCase()
    if (!name || draft.header.length > 300) return 'Write the extra header as Name: value.'
    if (name === 'host' || name === 'content-length' || name.startsWith('x-lookout'))
      return 'Lookout sets that header itself. Choose another one.'
  }
  if (!levelAllowed(draft.level, view, saved, ap))
    return 'Turn on per-device site lists in Settings to include sites.'
  if (draft.interval < 60 || draft.interval > 86400) return 'Choose a schedule between 1 minute and 24 hours.'
  return null
}

export function unchanged(draft: Draft, saved: Destination) {
  const metrics = saved.type === 'metrics'
  return (
    !draft.token &&
    !draft.header &&
    draft.label.trim() === saved.label &&
    (metrics ||
      (draft.url.trim() === saved.url &&
        draft.level === saved.level &&
        draft.interval === (saved.interval ?? 3600)))
  )
}

function sinkOf(draft: Draft, id: string, enabled: boolean): Sink {
  const label = draft.label.trim() || kindOf(draft.type).label
  if (draft.type === 'metrics') return { id, label, type: 'metrics', level: 'totals', enabled }
  const sink: Sink = {
    id,
    label,
    type: draft.type,
    level: draft.level,
    enabled,
    url: draft.url.trim(),
    interval: draft.interval,
  }
  if (draft.type === 'webhook' && draft.header) sink.header = draft.header
  return sink
}

// A new destination starts enabled. An edit keeps the destination paused or running as it was.
export function saveCommand(
  draft: Draft,
  view: SyncView,
  saved?: Destination,
  ap = false,
): Extract<SyncCommand, { op: 'sync_apply' }> | undefined {
  if (
    draftProblem(draft, view, saved, ap) ||
    (saved && (draft.type !== saved.type || unchanged(draft, saved)))
  )
    return
  const id =
    saved?.id ??
    slug(
      draft.label.trim() || kindOf(draft.type).label,
      view.destinations.map((d) => d.id),
    )
  const body: Extract<SyncCommand, { op: 'sync_apply' }>['body'] = {
    sink: sinkOf(draft, id, saved ? saved.enabled : true),
  }
  if (draft.type !== 'metrics' && draft.token) body.token = draft.token
  return { op: 'sync_apply', body }
}
// Pausing sends just the id, so the router keeps every saved field and secret untouched.
export const pauseCommand = (d: Destination): SyncCommand => ({
  op: 'sync_apply',
  body: { sink: { id: d.id, enabled: false } },
})
export const resumeCommand = (d: Destination): Extract<SyncCommand, { op: 'sync_apply' }> => ({
  op: 'sync_apply',
  body: { sink: sinkOf(draftOf(d), d.id, true) },
})
// Tests the saved settings with the saved secret.
export const testCommand = (d: Destination): SyncCommand => ({
  op: 'sync_test',
  body: { sink: sinkOf(draftOf(d), d.id, d.enabled) },
})
export const removeCommand = (d: Destination): SyncCommand => ({
  op: 'sync_remove',
  body: { id: d.id, forget_queue: true },
})
export const withConsent = (
  command: Extract<SyncCommand, { op: 'sync_apply' }>,
): Extract<SyncCommand, { op: 'sync_apply' }> => ({
  op: 'sync_apply',
  body: { ...command.body, consents: ['sync_migrate'] },
})

// A save can ask for one more confirmation (rebuilding an older database's tables), and a new
// Prometheus destination returns the bearer token the router generated, once.
export function saveOutcome(raw: unknown): { state: 'saved'; token?: string } | { state: 'consent' } | null {
  const r = record(raw)
  if (r.ok !== true) return r.need_consent === 'sync_migrate' ? { state: 'consent' } : null
  const token = text(r.token)
  return /^[0-9a-f]{16,64}$/.test(token) ? { state: 'saved', token } : { state: 'saved' }
}

export function testOutcome(type: SinkType, raw: unknown): { ok: boolean; text: string; scrape?: string } {
  const r = record(raw)
  if (type === 'metrics') {
    const scrape = text(r.scrape)
    return r.ok === true && scrape && scrape.length <= 800 && !/[\x00-\x09\x0b-\x1f\x7f]/.test(scrape)
      ? {
          ok: true,
          text: 'Add this to prometheus.yml on your Prometheus server.',
          scrape,
        }
      : { ok: false, text: 'The router couldn’t provide the scrape config.' }
  }
  if (r.ok === true)
    return {
      ok: true,
      text:
        type === 'webhook'
          ? 'Connected. The receiver accepted a signed test.'
          : r.layout === 'old'
            ? 'Connected. This database uses an older table layout.'
            : 'Connected.',
    }
  const detail = text(r.detail)
  const code = count(r.status) ?? Number(/\bHTTP (\d{3})\b/.exec(detail)?.[1] ?? 0)
  const secret = type === 'webhook' ? 'shared secret' : 'token'
  if (/^Enter the /.test(detail))
    return {
      ok: false,
      text: 'Enter the ' + secret + ' in Edit settings first.',
    }
  if (code === 401 || code === 403) return { ok: false, text: 'The destination refused the ' + secret + '.' }
  if (code === 404) return { ok: false, text: 'Nothing answers at that address.' }
  if (code >= 500) return { ok: false, text: 'The destination had a server error.' }
  if (code >= 400) return { ok: false, text: 'The destination refused the test.' }
  if (/^Connected, but/.test(detail))
    return {
      ok: false,
      text: 'Connected, but the token can’t read the database.',
    }
  return {
    ok: false,
    text: 'Couldn’t connect. Check the address and the ' + secret + '.',
  }
}

// Apply a write to the in-memory example only.
export function editDemoSync(
  view: SyncView,
  command: SyncCommand,
  now = Math.floor(Date.now() / 1000),
): SyncView {
  if (command.op === 'sync_test') return view
  if (command.op === 'sync_remove')
    return {
      ...view,
      destinations: view.destinations.filter((d) => d.id !== command.body.id),
    }
  const { sink } = command.body
  const saved = view.destinations.find((d) => d.id === sink.id)
  if (!('type' in sink))
    return {
      ...view,
      destinations: view.destinations.map((d) => (d === saved ? { ...d, enabled: false } : d)),
    }
  const next: Destination = {
    ...(saved ?? {
      hasToken: true,
      headerName: '',
      legacy: false,
      queued: 0,
      dropped: 0,
      last: null,
      retry: null,
      failures: 0,
      slow: false,
      reason: '',
    }),
    id: sink.id,
    label: sink.label,
    type: sink.type,
    url: sink.url ?? '',
    level: sink.level,
    interval: sink.interval ?? null,
    enabled: sink.enabled,
    headerName: sink.header ? sink.header.split(':')[0] : (saved?.headerName ?? ''),
    mark: sink.type === 'metrics' ? 'prometheus' : (saved?.mark ?? null),
    last: saved?.last ?? (sink.type === 'metrics' ? null : now),
  }
  return {
    ...view,
    destinations: saved
      ? view.destinations.map((d) => (d === saved ? next : d))
      : [...view.destinations, next],
  }
}

export function demoSyncView(): SyncView {
  return parseSync({
    per_device_domains: true,
    queue_mb: 4,
    sinks: [
      {
        id: 'home',
        label: 'Home archive',
        type: 'libsql',
        url: 'libsql://home-archive.example.com',
        level: 'totals',
        enabled: true,
        interval: 900,
        has_token: true,
        status: {
          queued_rows: 0,
          dropped: 0,
          last_ok: Math.floor(Date.now() / 1000) - 120,
        },
      },
    ],
  })
}
