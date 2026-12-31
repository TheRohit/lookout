import type { Device } from '../model/index.ts'
import { combinedRate } from '../ui/measurements.ts'

export interface Share {
  id: string
  name: string
  devices: Device[]
  fraction: number
  percent: string
}

// Snapshot.devices already ranks by combined throughput. Only compare measured
// traffic between devices. A WAN rate can include clients we cannot identify.
export function distribution(ranked: Device[]) {
  const active: Device[] = []
  let total = 0
  for (const device of ranked) {
    const rate = combinedRate(device)
    if (rate == null || rate <= 0) continue
    total += rate
    active.push(device)
  }
  const shares: Share[] = []
  for (let i = 0; i < Math.min(active.length, 3); i++) {
    const devices = i === 2 ? active.slice(2) : [active[i]]
    const individual = devices.length === 1
    shares.push({
      id: individual ? devices[0].mac : 'others',
      name: individual ? devices[0].name : devices.length + ' others',
      devices,
      percent: '',
      fraction: devices.reduce((sum, d) => sum + (combinedRate(d) ?? 0), 0) / total,
    })
  }
  // Apportion whole percentages by largest remainder so a breakdown never
  // reads 101%. Keep very small nonzero shares visible as bounds.
  const units = shares.map((s) => 100 * s.fraction)
  const floors = units.map(Math.floor)
  const order = units
    .map((u, i) => ({ i, remainder: u - floors[i] }))
    .sort((a, b) => b.remainder - a.remainder)
  const left = 100 - floors.reduce((sum, f) => sum + f, 0)
  for (const { i } of order.slice(0, left)) floors[i]++
  shares.forEach((s, i) => {
    s.percent = units[i] < 1 ? '<1%' : units[i] > 99 && shares.length > 1 ? '>99%' : floors[i] + '%'
  })
  return { total, shares }
}
