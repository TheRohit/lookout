import { calendarDay, num, obj, type days } from './parse.ts'
import { reliability, csv } from './reliability.ts'

type Device = { name: string; private: boolean }
type Days = ReturnType<typeof days>

function count(value: unknown) {
  const n = num(value)
  return n != null && n >= 0 && Number.isSafeInteger(n) ? n : null
}

function ranks(value: unknown) {
  return Object.entries(obj(value))
    .flatMap(([name, raw]) => {
      const value = count(raw)
      return name && value ? [{ name, value }] : []
    })
    .sort((a, b) => b.value - a.value)
    .slice(0, 5)
}

// Saved days can contain devices that are now private or no longer known.
// Discard connection tuples, unknown devices and opt-out site lists on read.
export function usageForDate(raw: unknown, date: string, known: Map<string, Device>, sites: boolean) {
  const doc = obj(raw)
  if (!calendarDay(date) || doc.day !== date || !doc.dev || typeof doc.dev !== 'object')
    throw Error('Invalid day')
  return Object.entries(obj(doc.dev))
    .flatMap(([mac, value]) => {
      const id = mac.toLowerCase()
      const device = known.get(id)
      if (!device || device.private) return []
      const d = obj(value)
      const bytes = count(d.b)
      const queries = count(d.q)
      const blocked = count(d.blk)
      const apps = ranks(d.ab)
      const lookups = ranks(d.app)
      const domains = sites ? ranks(d.dom) : []
      if (!bytes && !queries && !blocked && !apps.length && !lookups.length && !domains.length) return []
      return [{ id, bytes, queries, blocked, apps, lookups, domains }]
    })
    .sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0) || (b.queries ?? 0) - (a.queries ?? 0))
}

export function usageCsv(date: string, rows: ReturnType<typeof usageForDate>, known: Map<string, Device>) {
  return csv([
    ['Date', 'Device', 'Data (bytes)', 'DNS lookups', 'Blocked lookups'],
    ...rows.flatMap((row) => {
      const d = known.get(row.id)
      return d && !d.private ? [[date, d.name, row.bytes, row.queries, row.blocked]] : []
    }),
  ])
}

export function highAndLow(rows: Days, metric: 'total' | 'ms') {
  let high: Days[number] | undefined
  let low: Days[number] | undefined
  for (const day of rows) {
    const value = day[metric]
    if (value == null || value < 0 || !Number.isFinite(value)) continue
    if (!high || value > high[metric]!) high = day
    if (!low || value < low[metric]!) low = day
  }
  if (!high || !low || high[metric] === low[metric]) return null
  return { high, low }
}

// Export the raw hourly checks and network totals for this period only.
// Never include router identity, device identifiers, sites, or addresses.
export function periodJson(input: unknown, from: string, through: string, now: number) {
  const days: Record<string, unknown> = {}
  for (const [date, value] of Object.entries(obj(obj(input).days))) {
    if (!calendarDay(date) || date < from || date > through) continue
    const { rx, tx, p, pn, pl } = obj(value)
    const series = (items: unknown) => (Array.isArray(items) ? items.slice(0, 24).map(num) : undefined)
    days[date] = { rx: num(rx), tx: num(tx), p: series(p), pn: series(pn), pl: series(pl) }
  }
  return JSON.stringify({ from, through, days, outages: reliability(input, from, now, through).outages })
}
