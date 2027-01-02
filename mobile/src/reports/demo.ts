import { demoUsage } from '../model/demo.ts'
import { coverage, radios } from './parse.ts'

function localDay(date: Date) {
  return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())).toISOString().slice(0, 10)
}

export function exampleDays(down?: number | null, up?: number | null, ts?: number) {
  const date = ts == null ? new Date() : new Date(ts * 1000)
  const output: Record<string, unknown> = {}
  for (let i = 0; i < 30; i++) {
    const sample = new Date(date)
    sample.setDate(date.getDate() - i)
    output[localDay(sample)] = {
      rx: i === 0 ? (down ?? 0) : Math.round((15 + Math.cos(i * 2) * 7 + Math.sin(i / 3) * 4) * 1e9),
      tx: i === 0 ? (up ?? 0) : (1 + (i % 6)) * 1e9,
      p: [800 + (i % 4) * 65],
      pn: [100],
      dev: Object.fromEntries(
        [0, 1, 2, 3, 4, 5].map((n) => [
          '02:00:5e:00:00:1' + n,
          {
            h: Array.from({ length: 24 }, (_, h) =>
              h < 6 || h > (i === 0 ? date.getHours() : 23)
                ? 0
                : Math.min(
                    i === 0 && h === date.getHours() ? date.getMinutes() : 60,
                    Math.round(10 + 20 * Math.abs(Math.sin((h + n + i) * 0.43))),
                  ),
            ),
          },
        ]),
      ),
    }
  }
  return { days: output }
}
export function exampleRadios() {
  return radios({
    radios: [
      {
        id: 'radio0',
        band: '5',
        ssid: 'Home',
        channel: 36,
        width_mhz: 80,
        busy: { 36: 13, 40: 11, 44: 8, 48: 20, 52: 34, 56: 23, 60: 18, 64: 14, 149: 32, 153: 52 },
        nets: [
          { ssid: 'Loft', ch: 153, width_mhz: 80, signal_dbm: -58 },
          { ssid: 'Guest', ch: 52, width_mhz: 40, signal_dbm: -71 },
        ],
      },
      {
        id: 'radio1',
        band: '2.4',
        ssid: 'Home',
        channel: 6,
        width_mhz: 20,
        busy: Object.fromEntries([32, 29, 24, 20, 17, 13, 16, 12, 23, 43, 65].map((v, i) => [i + 1, v])),
        nets: [{ ssid: 'Garden', ch: 11, width_mhz: 20, signal_dbm: -67 }],
      },
    ],
  })
}
export function exampleCoverage() {
  return coverage({
    mac: '02:00:5e:00:00:12',
    sta: { sig: -46, band: '5', link: 866, ssid: 'Home' },
    rooms: [
      { n: 'Living room', r: { '5': { sig: -46, link: 866 }, '2.4': { sig: -42, link: 144 } } },
      { n: 'Studio', r: { '5': { sig: -64, link: 360 } } },
      { n: 'Hallway', r: { '5': { sig: -72, link: 173 } } },
    ],
  })
}

export function exampleUsage(day: string, total: number, ts: number) {
  const date = new Date(ts * 1000)
  const fraction = localDay(date) === day
    ? Math.min(1, (ts - date.setHours(0, 0, 0, 0) / 1000) / 86400)
    : 1
  return {
    day,
    dev: Object.fromEntries(
      demoUsage(total, fraction).map(({ mac, name, b, q, blk, lookups, bytes }) => [
        mac, { b, q, blk, app: { [name]: lookups }, ab: { [name]: bytes } },
      ]),
    ),
  }
}
