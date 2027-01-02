import { calendarDay, num, obj } from './parse.ts'

type Records = Record<string, unknown>
type Insight = { days: Records; out: unknown[] }
type Query = (
  op: 'history' | 'ins_archive',
  params: { from: string },
  signal: AbortSignal,
) => Promise<unknown>

const DAY = 86400000
// Reports use calendar dates in the router's locale. Work with those labels as
// UTC midnights so a device crossing time zones or DST doesn't lose a day.
export function period(raw: unknown, length: number) {
  const end = Object.keys(obj(obj(raw).days))
    .filter(calendarDay)
    .sort()
    .at(-1)
  if (!end || !Number.isInteger(length) || length < 1 || length > 365) return
  const from = new Date(Date.parse(end) - (length - 1) * DAY).toISOString().slice(0, 10)
  return { from, end }
}

export function combine(recent: unknown, older: unknown, from: string, end: string) {
  const days: Records = {}
  const outages = new Map<string, unknown[]>()
  for (const raw of [obj(older), obj(recent)]) {
    for (const [key, value] of Object.entries(obj(raw.days))) {
      if (key >= from && key <= end && calendarDay(key)) days[key] = value
    }
    if (Array.isArray(raw.out)) {
      for (const item of raw.out) {
        if (Array.isArray(item) && num(item[0]) !== null && typeof item[2] === 'string')
          outages.set(item[0] + '|' + item[2], item)
      }
    }
  }
  return { ...obj(recent), days, out: [...outages.values()] }
}

// Keep only what's needed on this screen, especially on a year of device data.
function archiveRow(row: unknown, map: boolean) {
  const { geo, rx, tx, p, pn, pl, dev } = obj(row)
  if (map) {
    const { v, c, o, ai } = obj(geo)
    return { geo: { v, c, o, ...(num(ai) != null ? { ai } : {}) } }
  }
  return {
    rx,
    tx,
    p,
    pn,
    pl,
    dev: Object.fromEntries(Object.entries(obj(dev)).map(([mac, data]) => [mac, { h: obj(data).h }])),
  }
}

export async function readArchive(
  query: Query,
  signal: AbortSignal,
  from: string,
  end: string,
  usb: boolean,
  cloud: boolean,
  map: boolean,
) {
  const archive: Insight = { days: {}, out: [] }
  let incomplete = false
  // Older days in the router's configured database fill gaps. USB has
  // precedence, and combine() gives the latest on-router report the last word.
  for (const op of ['history', 'ins_archive'] as const) {
    if (op === 'history' ? !cloud : !usb) continue
    let cursor = from
    try {
      // The router supplies 31 days per archive page. Protect the collector
      // against non-advancing, invalid or unusually long cursor chains.
      for (let i = 0; i < 13; i++) {
        if (signal.aborted) throw Error('Cancelled')
        const page = obj(await query(op, { from: cursor }, signal))
        if (signal.aborted) throw Error('Cancelled')
        if (!page.days || typeof page.days !== 'object') throw Error('Missing archive')
        for (const [key, row] of Object.entries(obj(page.days))) {
          if (key >= cursor && key <= end && calendarDay(key)) archive.days[key] = archiveRow(row, map)
        }
        if (!map && Array.isArray(page.out)) archive.out.push(...page.out)
        const next = page.next
        if (op !== 'ins_archive' || next == null) break
        if (typeof next !== 'string' || !calendarDay(next) || next <= cursor || i === 12)
          throw Error('Invalid archive cursor')
        if (next > end) break
        cursor = next
      }
    } catch (err) {
      if (signal.aborted) throw err
      incomplete = true
    }
  }
  return { ...archive, incomplete }
}
