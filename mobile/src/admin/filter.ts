import type { Device } from '../model/index.ts'
export const filters = ['All', 'Online', 'Offline', 'Blocked'] as const
export const sorts = ['Traffic', 'Name', 'Signal'] as const
export type Filter = (typeof filters)[number]
export type Sort = (typeof sorts)[number]
export type FilterProps = { value: Filter; change: (value: Filter) => void }
export function deviceList(rows: Device[], filter: Filter, sort: Sort, q: string) {
  const wanted = q.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const selected = rows.filter((d) => {
    if (
      (filter === 'Online' && !d.online) ||
      (filter === 'Offline' && d.online) ||
      (filter === 'Blocked' && !d.blocked)
    )
      return false
    if (!wanted.length) return true
    const haystack = [
      d.name,
      d.mac,
      d.private ? null : d.brand,
      d.ip,
      d.ssid,
      d.band,
      d.vpn,
      d.segment,
      d.link === 'wired' ? 'Ethernet' : d.link,
      ...(d.private ? [] : d.apps),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    return wanted.every((term) => haystack.includes(term))
  })
  if (sort === 'Name') selected.sort((a, b) => a.name.localeCompare(b.name))
  else if (sort === 'Signal') selected.sort((a, b) => (a.signalDbm ?? 1) - (b.signalDbm ?? 1))
  // The model already ranks online devices by traffic and puts offline devices last.
  return selected
}
