export function calendarDay(date: string) {
  return (
    /^\d{4}-\d\d-\d\d$/.test(date) &&
    Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date
  )
}
export const obj = (x: unknown): Record<string, unknown> =>
  x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {}
export const rows = (x: unknown) => (Array.isArray(x) ? x.map(obj) : [])
export const str = (x: unknown) => (typeof x === 'string' ? x : '')
export const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null)
const positive = (x: unknown) => Math.max(0, num(x) ?? 0)
const sum = (x: unknown) => (Array.isArray(x) ? x.reduce<number>((t, n) => t + positive(n), 0) : 0)
export function days(raw: unknown, includeDevices = true) {
  const input = obj(raw)
  return Object.entries(obj(input.days))
    .filter(([k]) => calendarDay(k))
    .map(([date, v]) => {
      const d = obj(v)
      let samples = 0,
        delay = 0
      if (Array.isArray(d.p) && Array.isArray(d.pn)) {
        for (let i = 0; i < 24; i++) {
          const elapsed = num(d.p[i]),
            n = num(d.pn[i])
          if (elapsed == null || elapsed < 0 || n == null || n <= 0) continue
          samples += n
          delay += elapsed
        }
      }
      const rx = num(d.rx),
        tx = num(d.tx)
      const devices = Object.entries(includeDevices ? obj(d.dev) : {})
        .map(([id, value]) => {
          const record = obj(value)
          const hours = Array.from({ length: 24 }, (_, i) =>
            Array.isArray(record.h) ? Math.min(60, positive(record.h[i])) : 0,
          )
          return { id: id.toLowerCase(), hours, minutes: sum(hours) }
        })
        .sort((a, b) => b.minutes - a.minutes)
      return {
        date,
        rx,
        tx,
        total: rx != null && tx != null ? rx + tx : null,
        ms: samples ? delay / samples : null,
        devices,
      }
    })
    .sort((a, b) => a.date.localeCompare(b.date))
}
export function radios(raw: unknown) {
  return rows(obj(raw).radios)
    .filter((r) => str(r.id))
    .map((r) => ({
      id: str(r.id),
      band: str(r.band) || String(num(r.band) ?? ''),
      ssid: str(r.ssid),
      channel: num(r.channel),
      width: num(r.width_mhz),
      time: num(r.scanned_at),
      busy: Object.entries(obj(r.busy))
        .filter(([k, v]) => /^\d+$/.test(k) && num(v) != null)
        .map(([k, v]) => ({ ch: +k, value: Math.min(100, positive(v)) })),
      nets: rows(r.nets)
        .map((n) => ({
          name: str(n.ssid) || 'Hidden network',
          ch: num(n.ch),
          sig: num(n.signal_dbm),
          width: num(n.width_mhz),
        }))
        .sort((a, b) => (b.sig ?? -200) - (a.sig ?? -200)),
    }))
}
export function coverage(raw: unknown) {
  const d = obj(raw),
    sta = obj(d.sta)
  return {
    mac: str(d.mac),
    node: str(sta.node),
    sig: num(sta.sig),
    link: num(sta.link),
    band: str(sta.band),
    ssid: str(sta.ssid),
    txp: num(sta.txp),
    txr: num(sta.txr),
    rooms: rows(d.rooms)
      .filter((r) => str(r.n))
      .map((r) => ({
        name: str(r.n),
        readings: Object.entries(obj(r.r)).map(([band, value]) => ({
          band,
          sig: num(obj(value).sig),
          link: num(obj(value).link),
        })),
      })),
  }
}
export function median(a: number[]) {
  const sorted = [...a].sort((x, y) => x - y)
  const i = Math.floor(sorted.length / 2)
  return sorted.length ? (sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2) : null
}
