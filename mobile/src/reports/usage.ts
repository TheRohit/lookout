import { days, obj } from './parse.ts'
import { csv, reliability } from './reliability.ts'

export function dailyCsv(rows: ReturnType<typeof days>, raw: unknown) {
  const all = obj(obj(raw).days)
  return csv([
    ['Date', 'Download (bytes)', 'Upload (bytes)', 'Latency (ms)', 'Packet loss (%)'],
    ...rows.map(({ date, rx, tx }) => {
      const { ms, loss } = reliability({ days: { [date]: all[date] } }, date, 0)
      return [date, rx, tx, ms, loss]
    }),
  ])
}

type UserDevice = { name: string; private: boolean }
export function dailyDevices(raw: unknown, date: string, byMac: Map<string, UserDevice>) {
  const day = days({ days: { [date]: obj(obj(raw).days)[date] } })[0]
  return day?.devices.filter((d) => !byMac.get(d.id)?.private && d.minutes > 0) ?? []
}

export function deviceCsv(
  date: string,
  rows: ReturnType<typeof dailyDevices>,
  byMac: Map<string, UserDevice>,
) {
  // Only include devices whose current privacy state we can establish.
  return csv([
    ['Date', 'Device', 'Total minutes', ...Array.from({ length: 24 }, (_, h) => 'Minutes at ' + h + ':00')],
    ...rows.flatMap((d) => {
      const device = byMac.get(d.id)
      return device && !device.private ? [[date, device.name, d.minutes, ...d.hours]] : []
    }),
  ])
}
