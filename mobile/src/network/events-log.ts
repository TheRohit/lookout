// The router's event log is the `events` array of its state document: the newest
// 400 entries, and nothing older can be asked for (op=events is the live stream of
// state changes, not a log). Entries that scroll out of that window while the app
// is open are kept here, in memory, so Activity can keep showing them.
export type LogEvent = { ts: number; who: string; kind: string; text: string }

// The router's window (analytics/events.lua). A shorter list is the whole log.
export const routerWindow = 400
export const logLimit = 2000

const key = (e: LogEvent) => e.ts + '|' + e.who + '|' + e.kind + '|' + e.text

// Both lists are newest first. The router's list is the authority for the time it
// covers: an entry missing from that span was removed there (a device made private,
// erased history), so only entries older than its oldest one are kept.
export function mergeLog(
  kept: readonly LogEvent[],
  current: readonly LogEvent[],
  hidden: (who: string) => boolean = () => false,
  window = routerWindow,
  limit = logLimit,
): readonly LogEvent[] {
  if (current.length < window || !kept.length) return current
  const oldest = current[current.length - 1].ts
  const edge = new Set<string>()
  for (let i = current.length - 1; i >= 0 && current[i].ts === oldest; i--) edge.add(key(current[i]))
  const older = kept.filter(
    (e) => !hidden(e.who) && (e.ts < oldest || (e.ts === oldest && !edge.has(key(e)))),
  )
  return older.length ? [...current, ...older].slice(0, limit) : current
}

export const eventFilters = ['All', 'Devices', 'Router', 'Warnings', 'Crashes'] as const
export type EventFilter = (typeof eventFilters)[number]

// The same groups as the dashboard's Events page: a crash is listed under Crashes,
// not under the router's own events.
export function inFilter(filter: string, e: LogEvent) {
  switch (filter) {
    case 'Devices':
      return ['join', 'leave', 'ip', 'roam'].includes(e.kind)
    case 'Router':
      return e.who === 'router' && e.kind !== 'crash'
    case 'Warnings':
      return e.kind === 'warn'
    case 'Crashes':
      return e.kind === 'crash'
    default:
      return true
  }
}
