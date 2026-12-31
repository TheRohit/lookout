type Row = Record<string, unknown>
const obj = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {})
const finite = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
const serviceNames: Record<string, string> = {
  net: 'Network traffic',
  wifi: 'Wi-Fi',
  sys: 'Router system',
  lookout: 'Lookout',
  ads: 'Ad blocker',
  dns: 'Addresses and names',
}
export function services(input: unknown) {
  const data = obj(input)
  const rows: {
    id: string
    name: string
    cpu: number | null
    memory: number | null
    count: number | null
  }[] = []
  if (data.v !== 1 || !Array.isArray(data.groups)) return rows
  for (const raw of data.groups) {
    const g = obj(raw)
    if (typeof g.id !== 'string') continue
    const name = Object.hasOwn(serviceNames, g.id)
      ? serviceNames[g.id]
      : typeof g.svc === 'string'
        ? g.svc
        : g.id.replace(/^svc:/, '')
    rows.push({ id: g.id, name, cpu: finite(g.cpu_pct), memory: finite(g.mem_bytes), count: finite(g.n) })
  }
  return rows
}
function sorted(map: Map<string, number>) {
  return Array.from(map, ([name, size]) => ({ name, size })).sort((a, b) => b.size - a.size)
}
export function destinations(input: unknown, days: number) {
  const source = obj(input)
  const countries = new Map<string, number>(),
    owners = new Map<string, number>()
  const totals = (target: Map<string, number>, entries: unknown, country = false) => {
    for (const [name, size] of Object.entries(obj(entries))) {
      if (!finite(size)) continue
      const key = country && !/^[A-Z]{2}$/.test(name) ? '--' : name
      target.set(key, (target.get(key) ?? 0) + Number(size))
    }
  }
  const dates = Object.entries(obj(source.days))
    .filter(([key]) => /^\d{4}-\d{2}-\d{2}$/.test(key))
    .sort(([a], [b]) => a.localeCompare(b))
  const last = dates.at(-1)?.[0]
  const start = last ? Date.parse(last) - (days - 1) * 86400000 : 0
  const records = days
    ? dates.filter(([date]) => Date.parse(date) >= start).map(([, value]) => obj(obj(value).geo))
    : [obj(source.now)]
  for (const record of records) {
    if (days && record.v !== 2) continue
    totals(countries, record.c, true)
    totals(owners, record.o)
  }
  return {
    countries: sorted(countries),
    owners: sorted(owners),
    date: days ? last : null,
    home: typeof source.home_cc === 'string' && /^[A-Z]{2}$/.test(source.home_cc) ? source.home_cc : null,
    total: Array.from(countries.values()).reduce((sum, n) => sum + n, 0),
  }
}

// Perf v1 uses tenths of a percent for CPU and KiB for memory. Put gaps
// back into their actual wall-clock buckets instead of joining across reboots.
export function resourceHistory(input: unknown, range: 'h' | 'd', memoryBytes: number | null) {
  const series = obj(obj(obj(input).hist)[range])
  const step = range === 'h' ? 60 : 300
  const length = range === 'h' ? 60 : 288
  if (
    series.sec !== step ||
    !Array.isArray(series.t) ||
    !Array.isArray(series.cpu) ||
    !Array.isArray(series.mem)
  )
    return null
  const end = finite(series.t.at(-1))
  if (!end) return null
  const cpu = Array<number | null>(length).fill(null)
  const memory = Array<number | null>(length).fill(null)
  for (let i = Math.max(0, series.t.length - length); i < series.t.length; i++) {
    const time = finite(series.t[i])
    if (!time) continue
    const at = length - 1 - (end - time) / step
    if (at < 0 || at >= length || !Number.isInteger(at)) continue
    const busy = finite(series.cpu[i]),
      used = finite(series.mem[i])
    if (busy !== null && busy <= 1000) cpu[at] = busy / 10
    if (used !== null && memoryBytes) memory[at] = Math.min(100, (100 * 1024 * used) / memoryBytes)
  }
  return { cpu, memory, end }
}
