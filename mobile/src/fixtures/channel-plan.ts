import { parseChannels, type ChannelDoc } from '../network/channel-plan.ts'

export function demoChannels(now = Math.floor(Date.now() / 1000)): ChannelDoc {
  const five = [36, 40, 44, 48, 52, 56, 60, 64, 149, 153, 157, 161, 165]
  return parseChannels({
    v: 1,
    t: now,
    can_change: true,
    radios: [
      {
        id: 'radio0',
        band: '5',
        ssid: 'Home',
        channel: 36,
        width_mhz: 80,
        width_set_mhz: 80,
        widths_mhz: [20, 40, 80],
        allowed: five.map((ch) => ({ ch, dfs: ch >= 52 && ch <= 64 })),
        busy: {
          36: 43,
          40: 41,
          44: 38,
          48: 46,
          52: 34,
          56: 23,
          60: 18,
          64: 14,
          149: 12,
          153: 9,
          157: 11,
          161: 8,
        },
        nets: [
          {
            bssid: '02:00:5e:10:00:01',
            ssid: 'Loft',
            ch: 44,
            width_mhz: 80,
            signal_dbm: -58,
            gen: 6,
          },
          {
            bssid: '02:00:5e:10:00:02',
            ssid: 'Guest',
            ch: 52,
            width_mhz: 40,
            signal_dbm: -71,
            gen: 5,
          },
        ],
        scanned_at: now - 240,
      },
      {
        id: 'radio1',
        band: '2.4',
        ssid: 'Home',
        channel: 6,
        width_mhz: 20,
        allowed: Array.from({ length: 13 }, (_, i) => ({ ch: i + 1 })),
        busy: Object.fromEntries([32, 29, 24, 20, 17, 46, 16, 12, 23, 43, 21].map((v, i) => [i + 1, v])),
        nets: [
          {
            bssid: '02:00:5e:10:00:03',
            ssid: 'Garden',
            ch: 6,
            width_mhz: 20,
            signal_dbm: -67,
            gen: 4,
          },
          {
            bssid: '02:00:5e:10:00:04',
            ssid: 'Corner shop',
            ch: 1,
            width_mhz: 20,
            signal_dbm: -74,
            gen: 4,
          },
        ],
        scanned_at: now - 240,
      },
    ],
    radar_week: [],
  })
}
