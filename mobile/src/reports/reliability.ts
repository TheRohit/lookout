import { num, obj } from './parse.ts'

type Interruption = { start: number; end: number; cause: string; ongoing: boolean }
const causes: Record<string, string> = {
  drop: 'Internet offline',
  power: 'Power cut',
  restart: 'Remote restart',
  reboot: 'Restart',
  crash: 'Crash',
}

// Count actual answers and timeouts. Missing hours never count as healthy,
// and a bridge with no internet probe has no latency or packet loss result.
export function reliability(input: unknown, from: string, now: number, through?: string) {
  const raw = obj(input)
  let replies = 0,
    lost = 0,
    ms = 0,
    timed = 0,
    observed = 0,
    lossSamples = 0
  for (const value of Object.values(obj(raw.days))) {
    const { p, pn, pl } = obj(value)
    let measured = false
    for (let h = 0; h < 24; h++) {
      const ok = Array.isArray(pn) ? num(pn[h]) : null
      const miss = Array.isArray(pl) ? num(pl[h]) : null
      const delay = Array.isArray(p) ? num(p[h]) : null
      if (ok != null && ok > 0) {
        replies += ok
        measured = true
        if (delay != null && delay >= 0) {
          timed += ok
          ms += delay
        }
      }
      if (ok != null && ok >= 0 && miss != null && miss >= 0) {
        if (miss > 0) measured = true
        lost += miss
        lossSamples += ok + miss
      }
    }
    if (measured) observed++
  }
  // The report gives Unix timestamps and calendar dates but no router time
  // zone. Use the displayed local calendar for both ends, including DST days.
  const startAt = new Date(from + 'T00:00:00').getTime() / 1000
  let endAt = now
  if (through) {
    const end = new Date(through + 'T00:00:00')
    end.setDate(end.getDate() + 1)
    endAt = Math.min(now, end.getTime() / 1000)
  }
  const outages: Interruption[] = []
  function add(rawStart: unknown, rawEnd: unknown, kind: unknown, why: unknown, ongoing = false) {
    const start = num(rawStart),
      end = num(rawEnd)
    if (start == null || end == null || typeof kind !== 'string' || !Object.hasOwn(causes, kind)) return
    const a = Math.max(startAt, start),
      b = Math.min(endAt, end)
    if (b <= a) return
    const cause = why === 'uplink' ? 'Main router offline' : causes[kind]
    outages.push({ start: a, end: b, cause, ongoing: ongoing && b === now })
  }
  if (Array.isArray(raw.out))
    for (const row of raw.out) {
      if (Array.isArray(row)) add(row[0], row[1], row[2], row[3])
    }
  if (Array.isArray(raw.down) && raw.down[2] !== 'boot') {
    add(raw.down[0], now, raw.down[1], raw.down[2], true)
  }
  outages.sort((a, b) => b.start - a.start)
  return {
    replies,
    lost,
    observed,
    ms: timed ? ms / timed : null,
    loss: lossSamples ? (100 * lost) / lossSamples : null,
    outages,
  }
}

type Cell = string | number | null
export function csv(rows: Cell[][]) {
  // Names and labels can come from untrusted devices. A quoted formula
  // can still execute in spreadsheet software, so prefix those cells too.
  return (
    rows
      .map((row) =>
        row
          .map((value) => {
            if (value == null) return ''
            if (typeof value === 'number') return Number.isFinite(value) ? String(value) : ''
            const safe = /^[\s\u0000-\u001f]*[=+@-]/.test(value) ? "'" + value : value
            return '"' + safe.replaceAll('"', '""') + '"'
          })
          .join(','),
      )
      .join('\r\n') + '\r\n'
  )
}
