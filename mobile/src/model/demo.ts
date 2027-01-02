import { parseState, type Snapshot } from './index.ts'
import { periods } from './volume.ts'

// Synthetic network. Build the wire format so the demo also exercises the production parser.
type Identity = string | { model?: string; maker?: string; services?: string[] }
const clients: [name: string, identity: Identity, down: number, up: number, app: string, signal?: number][] =
  [
    ['Studio laptop', { model: 'Mac16,12' }, 82.4, 6.1, 'iCloud', -54],
    ['Living room TV', { model: '55C6K', services: ['androidtv'] }, 36.2, 0.7, 'Netflix'],
    ['Mira’s phone', { model: 'SM-S921B' }, 12.6, 3.2, 'Instagram', -46],
    ['Reading tablet', 'tablet', 4.8, 0.4, 'Books', -62],
    ['Front door', 'camera', 0.08, 1.9, 'Home', -68],
    ['Kitchen speaker', { maker: 'Sonos', services: ['raop'] }, 0.32, 0.01, 'Spotify', -53],
    ['Hallway lights', 'plug', 0, 0, '', -64],
    ['Office printer', 'printer', 0, 0, ''],
  ]

// Shares per thousand of the same household total. Each device's app
// accounts for a subset of its traffic. Round at boundaries to keep the
// sum exact even in the first interval after midnight.
const shares = [
  [330, 290, 539],
  [440, 410, 406],
  [120, 96, 804],
  [50, 14, 163],
  [35, 12, 300],
  [25, 17, 282],
] as const
export function demoUsage(total: number, fraction = 1) {
  let cumulative = 0
  const allocate = (n: number, weight: number) => Math.floor((n * weight) / 1000)
  return shares.map(([weight, appWeight, queries], i) => {
    const start = cumulative
    cumulative += weight
    const part = (n: number) => allocate(n, cumulative) - allocate(n, start)
    const b = part(total)
    const app = clients[i][4]
    return {
      mac: '02:00:5e:00:00:1' + i,
      name: app,
      b,
      q: part(Math.round(18704 * fraction)),
      blk: part(Math.round(762 * fraction)),
      lookups: Math.round(queries * fraction),
      bytes: Math.min(b, allocate(total, appWeight)),
    }
  })
}

const office = '1a2b3c4d'
const pattern = [
  8, 7, 9, 13, 12, 25, 34, 32, 26, 28, 23, 20, 11, 14, 12, 13, 9, 12, 19, 33, 46, 43, 53, 72, 69, 74, 64, 66,
  59, 55, 36, 30, 27, 25, 32, 38, 35, 45, 31, 27, 23, 32, 51, 49, 64, 68, 73, 85, 79, 91, 87, 82, 83, 74, 82,
  97, 98, 94, 99, 100,
]
// The same household across every range. Overnight backups, morning work
// and evening video have different download and upload profiles.
function history(now: number, range: keyof typeof periods) {
  const { seconds, count } = periods[range]
  const end = Math.floor(now / seconds) * seconds
  const d: number[] = [],
    u: number[] = []
  let rx = 0,
    tx = 0
  for (let i = 0; i < count; i++) {
    const start = end - (count - i) * seconds
    const samples = Math.max(1, seconds / 3600)
    let down = 0,
      up = 0
    for (let j = 0; j < samples; j++) {
      const time = start + ((j + 0.5) * seconds) / samples
      const date = new Date(time * 1000)
      const hour = date.getHours() + date.getMinutes() / 60
      const peak = (at: number, width: number) => Math.exp(-(((hour - at) / width) ** 2))
      const day = Math.floor(time / 86400)
      const variation =
        1 + 0.26 * Math.sin(day * 1.2) + 0.18 * Math.cos(time / 1917) + 0.1 * Math.sin(time / 240)
      down += (0.35 + 4 * peak(9, 2) + 3 * peak(14, 2.8) + 9 * peak(20, 2.4)) * variation
      up += (0.12 + 1.3 * peak(3, 1) + 0.95 * peak(11, 3.8) + 0.2 * peak(20, 2)) * variation
    }
    d.push(Math.round((10 * down) / samples) / 10)
    u.push(Math.round((10 * up) / samples) / 10)
    rx += (down * 125000 * seconds) / samples
    tx += (up * 125000 * seconds) / samples
  }
  return { d, u, total: { rx_bytes: Math.round(rx), tx_bytes: Math.round(tx), span_s: seconds * count } }
}

export function demoDocument(ts: number) {
  const spark = (speed: number) => pattern.map((point) => (speed * point) / 100)
  const h1 = history(ts, 'h1'),
    d1 = history(ts, 'd1'),
    w1 = history(ts, 'w1'),
    m1 = history(ts, 'm1')
  // Use the same completed intervals as Insights. Prefer the minute history
  // just after local midnight, when ten-minute readings can span two dates.
  const midnight = new Date(ts * 1000).setHours(0, 0, 0, 0) / 1000
  const recent = ts - midnight < 3600
  const series = recent ? h1 : d1
  const seconds = recent ? periods.h1.seconds : periods.d1.seconds
  const end = Math.floor(ts / seconds) * seconds
  const sinceMidnight = (values: number[], total: number) =>
    Math.min(
      total,
      Math.round(
        values.reduce((sum, value, i) => {
          const stop = end - (values.length - i - 1) * seconds
          return sum + Math.max(0, Math.min(seconds, stop - midnight)) * value * 125000
        }, 0),
      ),
    )
  const todayDown = sinceMidnight(series.d, series.total.rx_bytes)
  const todayUp = sinceMidnight(series.u, series.total.tx_bytes)
  const measured = todayDown + todayUp
  const fraction = Math.min(1, (ts - midnight) / 86400)
  const dailyCount = (n: number) => Math.round(n * fraction)
  const usage = demoUsage(measured, fraction)
  // The last move is also shown in Activity. Only today's retained moves
  // contribute to the total, including when the app opens just after midnight.
  const tabletMoves = [645, 1590, 2420, 3850, 5200]
    .map((age, i) => [ts - age, i % 2 ? office : 'self', i % 2 ? 'self' : office, '5'] as const)
    .filter(([time]) => time >= midnight)
  const devices = clients.map(([name, identity, down, up, app, signal], i) => {
    const upstairs = i === 0 || i === 3
    const radio = upstairs ? office + ':phy0' : i > 3 ? 'radio1' : 'radio0'
    return {
      name,
      vpn: i === 0 || i === 3 ? { via: 'office' } : undefined,
      ...(typeof identity === 'string' ? { device_type: identity } : { mdns: identity }),
      ip4: '192.168.1.' + (11 + i),
      mac: '02:00:5e:00:00:1' + i,
      roams: i === 3 ? tabletMoves : [],
      link: signal
        ? {
            type: 'wifi',
            ssid: 'Home',
            radio,
            node: upstairs ? office : null,
            signal_dbm: signal,
            tx_rate_bps: 540000000,
            rx_rate_bps: 365000000,
            retry_pct: 2.5 + i,
            band: radio === 'radio1' ? '2.4' : '5',
            channel: upstairs ? 149 : radio === 'radio1' ? 6 : 36,
            connected_s: i === 2 ? 123 : 6580 + i * 618,
            latency_ms: 1.2 + i / 2,
          }
        : { type: 'wired', port: i === 1 ? 'lan1' : 'lan2', latency_ms: 0.8 },
      down_bps: down * 1e6,
      up_bps: up * 1e6,
      rate_src: upstairs ? 'ap' : signal ? 'station' : 'port',
      spark_down_mbps: spark(down),
      flows: app
        ? [
            ['media-' + i + '.example.net', 'tcp', 443, Math.round(down * 1e6), app],
            ['sync-' + i + '.example.net', 'udp', 443, Math.round(up * 1e6), app],
          ]
        : [],
      using: {
        apps: app ? [[app, 2, ts, 0]] : [],
        rates: app ? [[app, 'app', down * 850000, up * 600000]] : [],
      },
      sig_hist: signal
        ? Array.from({ length: 96 }, (_, k) => signal + Math.round(3 * Math.sin(k / 6) + 2 * Math.cos(k)))
        : [],
      act: app
        ? Array.from({ length: 96 }, (_, k) => ((down + up) * pattern[(k + i) % pattern.length]) / 100)
        : [],
      dns: app ? { apps: [[app, usage[i].lookups]], blocked_today: usage[i].blk } : undefined,
      fwd: i === 0 ? [{ proto: 'tcp', port: 8080 }] : undefined,
    }
  })
  const down = devices.reduce((sum, d) => sum + d.down_bps, 0)
  return {
    schema: 2,
    ts,
    interval_s: 2,
    you: { mac: devices[2].mac },
    adblock: {
      on: true,
      managed: true,
      busy: false,
      count: 84310,
      updated: ts - 7230,
      blocked_today: dailyCount(762),
      top: [
        ['ads.example.com', dailyCount(312)],
        ['tracker.example.org', dailyCount(94)],
      ],
      deny: ['ads.example.org'],
      allow: ['music.example.org'],
    },
    features: { performance: true, per_device_domains: false, update_check: true },
    caps: { vpn: { ok: true }, block: { ok: true }, adblock: { ok: true, managed: true, src: 'hosts' } },
    feed: [
      [ts - 52, devices[5].ip4, 'radio.example.org', 'tcp', 443, 5_000_000],
      [ts - 38, devices[2].ip4, 'photos.example.net', 'udp', 443, 8_690_100],
      [ts - 22, devices[4].ip4, 'home.example.org', 'tcp', 8443, 88_200],
      [ts - 13, devices[1].ip4, 'stream.example.net', 'udp', 443, 91_242_200],
      [ts - 5, devices[0].ip4, 'drive.example.org', 'tcp', 443, 21_100_000],
      [ts - 1, devices[3].ip4, 'library.example.org', 'tcp', 443, 60_500],
    ],
    vpn: {
      conns: [
        {
          id: 'office',
          kind: 'wireguard',
          owned: true,
          dns: false,
          dns4: ['10.0.0.1'],
          name: 'Office VPN',
          server: 'studio.example.net',
          state: 'up',
          ip4: '10.8.0.2',
          devices: 2,
          since: ts - 86500,
          down: 'block',
          handshake: ts - 88,
          down_bps: 87_200_000,
          up_bps: 6_500_000,
          rx_bytes: 8_200_000_000,
          tx_bytes: 420_000_000,
        },
      ],
    },
    roaming: { since: midnight, moves: tabletMoves.length },
    router: {
      cpu_hist: spark(13),
      mem_hist: pattern.map((n) => 25 + n * 0.22),
      mem_avail_bytes: 265_000_000,
      mem_total_bytes: 500_000_000,
      load1: 0.4,
      conntrack: { count: 820, max: 16000 },
      storage: [
        { role: 'data', mode: 'flash', history_days: 31, path: '/data', total_bytes: 8e9, free_bytes: 5.1e9 },
      ],
      hostname: 'Home',
      model: 'AX6000',
      uptime_s: 830740,
      cpu_pct: 13,
      temp_c: 46,
    },
    wan: {
      up: true,
      isp: 'Fiber',
      home_cc: 'IN',
      down_bps: down,
      up_bps: devices.reduce((sum, d) => sum + d.up_bps, 0),
      spark_down_mbps: spark(down / 1e6),
      spark_up_mbps: spark(devices.reduce((sum, d) => sum + d.up_bps, 0) / 1e6).map((v, i) =>
        i === pattern.length - 1 ? v : v * (0.9 + Math.sin(i / 2) * 0.32),
      ),
      latency_ms: { google: 9, cloudflare: 8, isp: 3 },
      today_rx_bytes: todayDown,
      today_tx_bytes: todayUp,
    },
    history: { h1, d1, w1, m1, totals: { h1: h1.total, d1: d1.total, w1: w1.total, m1: m1.total } },
    devices,
    offline: [{ mac: '02:00:5e:00:00:20', name: 'Guest phone', device_type: 'phone', last_seen: ts - 1234 }],
    nodes: [
      { id: 'self', name: 'Living room', state: 'ok', ip4: '192.168.1.1' },
      {
        id: office,
        ap_id: office,
        source: 'ubus',
        name: 'Studio',
        model: 'AX3000',
        latency_ms: 1.2,
        last_ok: ts - 4,
        uptime_s: 585934,
        ports: [
          { name: 'LAN 1', up: true, uplink: true, speed_mbps: 1000 },
          { name: 'LAN 2', up: false },
        ],
        state: 'ok',
        ip4: '192.168.1.2',
      },
    ],
    radios: [
      {
        id: 'radio0',
        band: '5',
        channel: 36,
        busy_pct: 28,
        noise_dbm: -94,
        standard: 'ax',
        width_mhz: 80,
        bss: [{ ssid: 'Home', stations: 1 }],
      },
      {
        id: 'radio1',
        band: '2.4',
        channel: 6,
        busy_pct: 53,
        noise_dbm: -87,
        standard: 'n',
        width_mhz: 20,
        bss: [{ ssid: 'Home', stations: 3 }],
      },
      {
        id: office + ':phy0',
        node: office,
        band: '5',
        channel: 149,
        width_mhz: 80,
        busy_pct: 19,
        bss: [{ ssid: 'Home', stations: 2 }],
      },
    ],
    dns: {
      upstream: { provider: 'isp', editable: true },
      logging: true,
      today: { queries: dailyCount(18704), blocked: dailyCount(762) },
      apps: usage
        .slice()
        .sort((a, b) => b.lookups - a.lookups)
        .map((u) => [u.name, u.lookups]),
    },
    app_bytes: usage
      .slice()
      .sort((a, b) => b.bytes - a.bytes)
      .map((u) => [u.name, u.bytes]),
    events: [
      [ts - 1234, '02:00:5e:00:00:20', 'leave', 'Disconnected from Wi-Fi.'],
      [ts - 645, devices[3].mac, 'roam', 'Moved from Living room to Studio.'],
      [ts - 123, devices[2].mac, 'join', 'Connected to Home on 5 GHz.'],
    ],
  }
}

export function demoState(nowSeconds = Math.floor(Date.now() / 1000)): Snapshot {
  return parseState(demoDocument(nowSeconds))
}
