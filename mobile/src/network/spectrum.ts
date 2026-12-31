// The 5 GHz blocks match the dashboard's channel planner. Each channel number
// is a 5 MHz step. Outside a known block show the primary 20 MHz channel only.
const groups = [
  [36, 40, 44, 48, 52, 56, 60, 64],
  [100, 104, 108, 112, 116, 120, 124, 128],
  [132, 136, 140, 144],
  [149, 153, 157, 161, 165],
]
const guides: Record<string, number[]> = {
  '2.4': [1, 3, 6, 9, 11, 13],
  '5': [36, 64, 100, 132, 149, 165],
  '6': [1, 45, 93, 141, 189, 233],
}

export function footprint(band: string, ch: number, width: number | null) {
  if (band === '5' && width && [40, 80, 160].includes(width)) {
    const group = groups.find((g) => g.includes(ch))
    if (group) {
      const n = width / 20
      const first = Math.floor(group.indexOf(ch) / n) * n
      if (first + n <= group.length) return [group[first] - 2, group[first + n - 1] + 2]
    }
  }
  // Channel 14 sits 12 MHz above 13 rather than another 5.
  const centre = band === '2.4' && ch === 14 ? 15.4 : ch
  return [centre - 2, centre + 2]
}

export function channelAxis(
  band: string,
  own: number[],
  observed: number[],
  width: number,
  bounds: number[] = [],
) {
  const ticks = guides[band] ?? []
  const values = [...new Set([...own, ...ticks, ...observed])]
  const centre = (ch: number) => (band === '2.4' && ch === 14 ? 15.4 : ch)
  const min = Math.min(...values.map(centre), ...bounds) - 2
  const max = Math.max(...values.map(centre), ...bounds) + 2
  const project = (v: number) => 16 + ((v - min) * (width - 32)) / (max - min)
  const x = (ch: number) => project(centre(ch))
  // Prefer our own labels even where an axis guide would collide with one.
  const labels: number[] = []
  for (const ch of values) if (labels.every((other) => Math.abs(x(ch) - x(other)) > 40)) labels.push(ch)
  return { labels, x, project }
}

export const bandName = (band: string | null) => (band ? band + ' GHz' : 'Unknown band')
