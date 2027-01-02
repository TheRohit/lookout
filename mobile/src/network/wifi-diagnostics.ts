import type { Radio, Snapshot } from '../model/index.ts'
import { coverage, num, obj, rows, str } from '../reports/parse.ts'

type Coverage = ReturnType<typeof coverage>
type Reading = Coverage['rooms'][number]['readings'][number] & {
  retryPct?: number | null
  node?: string
}
export type Room = { name: string; readings: Reading[] }

// Keep the optional saved measurements alongside the report's signal and link speed.
export function roomReport(raw: unknown): Omit<Coverage, 'rooms'> & { rooms: Room[] } {
  const report = coverage(raw)
  const saved = new Map(rows(obj(raw).rooms).map((room) => [str(room.n), obj(room.r)]))
  for (const room of report.rooms) {
    const bands = saved.get(room.name)
    room.readings = room.readings.map((reading) => {
      const details = obj(bands?.[reading.band])
      const retry = num(details.rt)
      return {
        ...reading,
        retryPct: retry != null && retry >= 0 && retry <= 100 ? retry : null,
        node: str(details.node),
      }
    })
  }
  return report
}

type Counters = Pick<Coverage, 'txp' | 'txr'>
export function measuredRetries(first: Counters, last: Counters) {
  if (first.txp == null || last.txp == null || first.txr == null || last.txr == null) return null
  const packets = last.txp - first.txp
  const retries = last.txr - first.txr
  if (packets <= 20 || retries < 0) return null
  return Math.min(100, Math.round((retries * 1000) / packets) / 10)
}

export function roomAdvice(readings: Pick<Reading, 'band' | 'sig' | 'retryPct'>[]) {
  const valid = readings.filter(
    (r): r is typeof r & { sig: number } =>
      ['2.4', '5', '6'].includes(r.band) && r.sig != null && r.sig >= -100 && r.sig <= -10,
  )
  const [best, next] = valid.sort((a, b) => b.sig - a.sig)
  if (!best) return null
  const band = best.band + ' GHz'
  if (best.sig < -67) {
    if (!valid.some((r) => r.band === '2.4'))
      return 'Try measuring on 2.4 GHz if available. It usually reaches farther.'
    return 'Signal is weak here. Try moving the router or an access point closer.'
  }
  if (best.retryPct != null && best.retryPct >= 15)
    return 'Frequent retries despite a good ' + band + ' signal may mean interference. Compare channels.'
  if (!next) {
    if (best.band === '2.4') return 'Measure on a faster band too, if available, to compare coverage.'
    if (best.band === '6') return 'Use 6 GHz here for devices that support it.'
    return null
  }
  if (best.sig === next.sig) return 'The strongest bands are tied. Compare their speeds here.'
  if (best.band === '2.4') return '2.4 GHz reaches this room best.'
  const close = valid.some((r) => r.band === '2.4' && r.sig >= best.sig - 6 && r.sig >= -67)
  if (close) return 'Try ' + band + ' for speed. The 2.4 GHz signal is nearly as strong.'
  return band + ' has the strongest signal here.'
}

// devices.lua counts devices in descending retry buckets, not successive time samples.
// The router reports one distribution per band, even with multiple radios or access points.
export function retryDistribution(radios: Radio[], history?: Record<string, number[]>) {
  const band = radios.find((radio) => !radio.node && radio.band)?.band
  if (!band) return null
  const bins = history?.[band]
  if (!bins || bins.length !== 7) return null
  const total = bins.reduce((sum, n) => sum + n, 0)
  if (!total) return null
  return { band, counts: [...bins].reverse(), total, high: total - bins[5] - bins[6] }
}

export type RetryTrend = { ts: number; counts: number[] }
export function recordRetries(previous: RetryTrend, ts: number, interval: number, high: number) {
  if (ts === previous.ts) return previous
  // Remote polling can take six seconds even when the router samples every two.
  const consecutive = ts > previous.ts && ts - previous.ts <= Math.max(8, interval * 2)
  return { ts, counts: consecutive ? [...previous.counts.slice(-29), high] : [high] }
}

export function busiestRadio(radios: Radio[]) {
  let busiest: Radio | undefined
  for (const r of radios) {
    const busy = r.busyPercent
    if (busy != null && busy >= 0 && busy <= 100 && busy > (busiest?.busyPercent ?? -1)) busiest = r
  }
  return busiest
}

export function routerHealth({ router, performance }: Pick<Snapshot, 'router' | 'performance'>) {
  const { cpuPercent, temperatureC } = router
  const { used, total } = performance
  return [
    cpuPercent != null ? Math.round(cpuPercent) + '% CPU' : null,
    used != null && total ? Math.round((100 * used) / total) + '% RAM' : null,
    temperatureC != null ? Math.round(temperatureC) + ' °C' : null,
  ]
    .filter(Boolean)
    .slice(0, 2)
    .join(' · ')
}
