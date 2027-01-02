import { num, obj, str } from '../reports/parse.ts'

export type Connection = {
  destination: string
  ip: string
  app: string
  protocol: string
  port: number | null
  bytes: number | null
  ts: number | null
}

function port(value: unknown) {
  const n = num(value)
  return n != null && Number.isInteger(n) && n > 0 && n <= 65535 ? n : null
}

export function openConnections(tuples: unknown[], measured: boolean) {
  const items: Connection[] = []
  for (const row of tuples) {
    if (!Array.isArray(row) || !str(row[0]) || !str(row[1])) continue
    const bytes = measured ? num(row[3]) : null
    items.push({
      destination: row[0],
      ip: '',
      protocol: row[1].toUpperCase(),
      port: port(row[2]),
      bytes: bytes != null && bytes >= 0 ? bytes : null,
      app: str(row[4]),
      ts: null,
    })
  }
  return items
}

export function savedConnections(raw: unknown, mac: string) {
  const device = obj(obj(obj(raw).dev)[mac])
  const items: Connection[] = []
  if (!Array.isArray(device.flw)) return items
  for (const row of device.flw.slice(-150)) {
    if (!Array.isArray(row) || row.length < 8 || !str(row[4])) continue
    const ts = num(row[0]),
      rx = num(row[6]),
      tx = num(row[7])
    // Older dst2 records store the client's own address in this column.
    const ip = device.dst2 && !device.remote_flows ? '' : str(row[3])
    const destination = str(row[2]) || ip
    if (!destination || ts == null || ts <= 0 || ts > 8640000000000) continue
    items.push({
      destination,
      ip,
      protocol: row[4].toUpperCase(),
      port: port(row[5]),
      bytes: rx != null && tx != null && rx >= 0 && tx >= 0 ? rx + tx : null,
      app: str(row[1]),
      ts,
    })
  }
  return items.sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0))
}

export function filterConnections(rows: Connection[], query: string) {
  const text = query.trim().toLowerCase()
  return !text ? rows : rows.filter((row) => matchesConnection(row, text))
}

export function matchesConnection(row: Connection, text: string) {
  return [row.destination, row.ip, row.app, row.protocol, String(row.port ?? '')].some((part) =>
    part.toLowerCase().includes(text),
  )
}
