// Schema 2 uses [name, kind, down bps, up bps] tuples for measured flows.
// A lookup with zero open connections is not an active app. A missing rate
// might be below the collector's threshold, not necessarily zero.
type Fields = Record<string, unknown>
const rows = (v: unknown) => (Array.isArray(v) ? v.slice(0, 32).filter(Array.isArray) : [])
const count = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0
const named = (n: unknown): n is string => typeof n === 'string' && n.length > 0 && n.length <= 255
const speed = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0

interface Rate {
  down: number
  up: number
}

type Service = { name: string; kind: 'app' | 'site'; open: number; rate?: Rate }

export function usingNow(using: Fields, measured: boolean) {
  const rates = new Map<string, Rate>()
  if (measured) {
    for (const [name, kind, down, up] of rows(using.rates)) {
      if (named(name) && (kind === 'site' || kind === 'app') && speed(down) && speed(up))
        rates.set(kind + ':' + name, { down: down / 1e6, up: up / 1e6 })
    }
  }
  const active: Service[] = []
  const recent: string[] = []
  for (const kind of ['app', 'site'] as const) {
    for (const [name, open] of rows(kind === 'app' ? using.apps : using.sites)) {
      if (!named(name) || !count(open)) continue
      if (open) active.push({ name, kind, open, rate: rates.get(kind + ':' + name) })
      else if (kind === 'app') recent.push(name)
    }
  }
  const total = (s: Service) => (s.rate ? s.rate.down + s.rate.up : 0)
  active.sort((a, b) => total(b) - total(a) || b.open - a.open)
  return { active, recent, unnamed: count(using.ips) ? using.ips : 0 }
}

function totals(values: unknown) {
  return rows(values).flatMap(([name, value]) =>
    named(name) && count(value) && value > 0 ? [{ name, count: value }] : [],
  )
}
export function dnsSummary(dns: Fields, domains: boolean, blocked: boolean) {
  return {
    apps: totals(dns.apps),
    sites: domains ? totals(dns.domains) : [],
    blocked: blocked && count(dns.blocked_today) ? dns.blocked_today : null,
  }
}

// A missing port means all ports. Reject malformed values rather than
// treating those rules as exposing every port.
export function forwardRules(raw: unknown) {
  if (!Array.isArray(raw)) return []
  const labels: string[] = []
  for (const f of raw.slice(0, 8)) {
    if (!f || !['tcp', 'udp', 'both'].includes(f.proto)) continue
    const { port, last } = f
    if (port != null && !(count(port) && port >= 1 && port <= 65535)) continue
    const range = count(last) && port != null && last > port && last <= 65535 ? '–' + last : ''
    const protocol = f.proto === 'both' ? 'TCP/UDP' : f.proto.toUpperCase()
    labels.push(protocol + ' ' + (port == null ? 'all ports' : String(port) + range))
  }
  return [...new Set(labels)]
}

export function retryHistogram(raw: Fields) {
  const histogram: Record<string, number[]> = {}
  // The seven bins count stations from >=35% retries down to <5%.
  for (const band of ['2.4', '5', '6']) {
    const bins = raw[band]
    if (Array.isArray(bins) && bins.length === 7 && bins.every(count)) histogram[band] = bins
  }
  return histogram
}

// History is a rolling series of quarter-hour averages. Zero signal means
// there was no measurement, whereas zero Mbps is a real quiet interval.
export function historySamples(raw: unknown[], signal: boolean) {
  return raw.slice(-96).map((v) => {
    if (signal) return typeof v === 'number' && v >= -127 && v < 0 ? v : null
    return speed(v) ? v : null
  })
}
