import type { Range, Traffic } from './index.ts'

// State v2 exposes closed samples as average Mbps, rounded to one decimal.
// Range totals also include the open sample. Never distribute that difference
// among the closed samples, or infer missing samples from adjacent ones.
export const periods = {
  h1: { seconds: 60, count: 60, group: 3 },
  d1: { seconds: 600, count: 144, group: 6 },
  w1: { seconds: 3600, count: 168, group: 6 },
  m1: { seconds: 21600, count: 120, group: 4 },
}

export function volumeSeries(history: Traffic, range: Range, end: number) {
  const { seconds, count, group } = periods[range]
  const length = Math.max(history.downMbps.length, history.upMbps.length)
  const last = Math.floor(end / seconds) * seconds
  const first = last - length * seconds
  // Give short histories the finest resolution that fits the plot. Start
  // grouping from the right so the newest bar always spans a complete group.
  const step = length <= 30 ? 1 : group
  const bars = []
  for (let stop = length; stop > 0; stop -= step) {
    const start = Math.max(0, stop - step)
    let down = 0,
      up = 0,
      complete = true
    for (let i = start; i < stop; i++) {
      const d = history.downMbps[i],
        u = history.upMbps[i]
      if (d == null || u == null) {
        complete = false
        break
      }
      down += d * seconds * 125000
      up += u * seconds * 125000
    }
    bars.push({
      start: first + start * seconds,
      end: first + stop * seconds,
      bytes: complete ? { down, up } : null,
    })
  }
  const span = history.spanSeconds ?? length * seconds
  return {
    bars: bars.reverse(),
    first,
    last,
    interval: step * seconds,
    partialSpan: span < count * seconds ? span : null,
  }
}
