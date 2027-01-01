// The channel planner of the dashboard's Channels page (router/www/channels.js)
// over the op=channels document. Everything here is a plain function: reading
// the document changes nothing on the router and starts no scan.
import { channelErrors, type ChannelCommand } from './channel-command.ts'

export type Band = '2.4' | '5'
export type Net = {
  bssid: string
  name: string
  ch: number
  width: number
  below: boolean
  signal: number | null
  gen: number | null
}
export type ChannelRadio = {
  id: string
  band: Band
  ssid: string
  channel: number
  width: number
  widthSet: number
  channelSet: number | null
  widths: number[]
  allowed: { ch: number; dfs: boolean; barred: boolean }[]
  busy: Record<number, number>
  nets: Net[]
  scannedAt: number | null
  // Held from the reading before while the radio restarts for a change.
  gone?: boolean
}
export type Change = {
  at: number
  band: string
  ch: number | null
  width: number | null
  restore: boolean
  eta: number
}
export type ChannelDoc = {
  t: number | null
  unsupported: boolean
  error: string
  canChange: boolean
  change: Change | null
  radios: ChannelRadio[]
  radar: { at: number; radio: string }[]
}
export type Choice = {
  ch: number
  width: number
  channels: number[]
  busy: number | null
  overlap: number
  loudest: number | null
  dfs: boolean
  current: boolean
  // The width the owner set, on the channels in use, which the radio lost.
  setting: boolean
}

const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
// Lua writes an empty list as {}.
const list = (v: unknown) => (Array.isArray(v) ? v.map(record) : [])
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const text = (v: unknown) => (typeof v === 'string' ? v : '')

export function parseChannels(raw: unknown): ChannelDoc {
  const d = record(raw)
  const c = record(d.change)
  const radios: ChannelRadio[] = []
  for (const r of list(d.radios)) {
    const band = text(r.band)
    const channel = num(r.channel)
    const width = num(r.width_mhz)
    if (!text(r.id) || (band !== '5' && band !== '2.4') || channel == null || width == null) continue
    const busy: Record<number, number> = {}
    for (const [k, v] of Object.entries(record(r.busy)))
      if (/^\d+$/.test(k) && num(v) != null) busy[+k] = Math.max(0, Math.min(100, Math.round(num(v)!)))
    radios.push({
      id: text(r.id),
      band,
      ssid: text(r.ssid),
      channel,
      width,
      widthSet: num(r.width_set_mhz) ?? width,
      channelSet: num(r.channel_set),
      widths: Array.isArray(r.widths_mhz) ? r.widths_mhz.filter((w): w is number => num(w) != null) : [],
      allowed: list(r.allowed).flatMap((a) =>
        num(a.ch) == null
          ? []
          : [
              {
                ch: num(a.ch)!,
                dfs: a.dfs === true,
                barred: a.barred === true,
              },
            ],
      ),
      busy,
      nets: list(r.nets).flatMap((n) =>
        num(n.ch) == null
          ? []
          : [
              {
                bssid: text(n.bssid).toLowerCase(),
                name: text(n.ssid),
                ch: num(n.ch)!,
                width: num(n.width_mhz) ?? 20,
                below: n.below === true,
                signal: num(n.signal_dbm),
                gen: num(n.gen),
              },
            ],
      ),
      scannedAt: num(r.scanned_at),
    })
  }
  return {
    t: num(d.t),
    unsupported: d.unsupported === true,
    error: text(d.error),
    canChange: d.can_change === true,
    change:
      num(c.at) != null
        ? {
            at: num(c.at)!,
            band: text(c.band),
            ch: num(c.ch),
            width: num(c.width),
            restore: c.restore === true,
            eta: num(c.eta_s) ?? 30,
          }
        : null,
    radios,
    radar: list(d.radar_week).flatMap((e) =>
      num(e.at) != null && text(e.radio) ? [{ at: num(e.at)!, radio: text(e.radio) }] : [],
    ),
  }
}

/* ---------- radio maths ---------- */
const mhz = (band: Band, ch: number) => (band === '2.4' ? 2407 : 5000) + 5 * ch
const blocks = [
  [36, 40, 44, 48, 52, 56, 60, 64],
  [100, 104, 108, 112, 116, 120, 124, 128],
  [132, 136, 140, 144],
  [149, 153, 157, 161, 165],
]
// The 20 MHz channels a network covers.
export function span(band: Band, ch: number, width: number, below = false) {
  if (band === '2.4') return width >= 40 ? (below ? [ch - 4, ch] : [ch, ch + 4]) : [ch]
  const block = blocks.find((b) => b.includes(ch))
  if (!block || width <= 20) return [ch]
  const n = Math.min(block.length, width / 20)
  const first = Math.floor(block.indexOf(ch) / n) * n
  return block.slice(first, first + n)
}
function range(band: Band, ch: number, width: number, below = false) {
  const cs = span(band, ch, width, below)
  return [mhz(band, cs[0]) - 10, mhz(band, cs[cs.length - 1]) + 10]
}
// Touching edges do not overlap.
const crosses = (a: number[], b: number[]) => a[0] < b[1] && b[0] < a[1]
export const sharedWithRadar = (band: Band, channels: number[]) =>
  band === '5' && channels.some((c) => c >= 52 && c <= 144)

/* Neighbours: BSSIDs that differ only in their first or last byte, on the same
   channel and width at the same signal, are one router sending several names. */
export type Neighbour = Net & { key: string; extra: number; overlaps: boolean }
export function neighbours(r: ChannelRadio): Neighbour[] {
  const mine = range(r.band, r.channel, r.width)
  const out: (Neighbour & { names: string[] })[] = []
  for (const n of r.nets) {
    const key = [n.ch, n.width, n.signal, n.bssid.split(':').slice(1, 5).join(':')].join('|')
    const same = out.find((o) => o.key === key)
    if (same) {
      same.names.push(n.name)
      continue
    }
    out.push({
      ...n,
      key,
      names: [n.name],
      extra: 0,
      overlaps: crosses(mine, range(r.band, n.ch, n.width, n.below)),
    })
  }
  return out
    .map(({ names, ...n }) => {
      const named = names.filter(Boolean)
      return {
        ...n,
        name: named[0] ?? '',
        extra: names.length - (named.length ? 1 : 0),
      }
    })
    .sort((a, b) => +b.overlaps - +a.overlaps || (b.signal ?? -200) - (a.signal ?? -200))
}

/* The choices the router may use: on 5 GHz each 80 and 160 MHz block it is
   allowed all of, on 2.4 GHz channels 1, 6 and 11 (they do not overlap). */
export function choices(r: ChannelRadio): Choice[] {
  const usable = r.allowed.map((a) => a.ch)
  const nearby = neighbours(r)
  let candidates: [number, number][] = []
  if (r.band === '5') {
    const widths = r.widths.length ? [160, 80].filter((w) => r.widths.includes(w)) : [160, 80]
    if (!widths.length) widths.push(r.width || 40)
    for (const block of blocks)
      for (const w of widths)
        for (let i = 0; i + w / 20 <= block.length; i += w / 20) candidates.push([block[i], w])
  } else
    candidates = [
      [1, 20],
      [6, 20],
      [11, 20],
    ]
  const mine = span(r.band, r.channel, r.width)
  return candidates
    .filter(([ch, w]) => span(r.band, ch, w).every((c) => usable.includes(c)))
    .map(([ch, width]) => {
      const channels = span(r.band, ch, width)
      const area = range(r.band, ch, width)
      const hit = nearby.filter((n) => crosses(area, range(r.band, n.ch, n.width, n.below)))
      const readings = channels.flatMap((c) => (c in r.busy ? [r.busy[c]] : []))
      const signals = hit.flatMap((n) => (n.signal == null ? [] : [n.signal]))
      return {
        ch,
        width,
        channels,
        busy: readings.length ? Math.max(...readings) : null,
        overlap: hit.length,
        loudest: signals.length ? Math.max(...signals) : null,
        dfs: sharedWithRadar(r.band, channels),
        current: width === r.width && channels[0] === mine[0],
        setting: channels.includes(r.channel) && width === r.widthSet && r.widthSet !== r.width,
      }
    })
}

// Radar this radio heard in the last week, oldest first.
export const radarEvents = (d: ChannelDoc, r: ChannelRadio) =>
  d.radar.filter((e) => e.radio === r.id).sort((a, b) => a.at - b.at)
// Radar in the last 30 minutes keeps the radar channels shut until then (0: open).
export function radarUntil(d: ChannelDoc, r: ChannelRadio, now: number) {
  const last = radarEvents(d, r).at(-1)
  return r.band === '5' && last && now < last.at + 1800 ? last.at + 1800 : 0
}

/* The verdict: the widest choice no busier than the quietest plus 10 points;
   on 2.4 GHz move only for a 10 point gain. Radar three times in a week takes
   the radar choices out. With no busy reading for the channels in use there is
   nothing to compare against, so no move (unread). */
export function verdict(d: ChannelDoc, r: ChannelRadio) {
  const all = choices(r)
  const current = all.find((c) => c.current)
  const rated = all.filter((c) => c.busy != null) as (Choice & {
    busy: number
  })[]
  const noisy = r.band === '5' && radarEvents(d, r).length >= 3
  const usable = rated.filter((c) => !(noisy && c.dfs))
  if (current && current.busy == null) return { all, current, best: current, stay: true, unread: true }
  if (!usable.length) return { all, current, best: current, stay: true, unread: false }
  const quiet = Math.min(...usable.map((c) => c.busy))
  if (r.band === '5') {
    const best: Choice = usable
      .filter((c) => c.busy <= quiet + 10)
      .sort((a, b) => b.width - a.width || a.busy - b.busy)[0]
    return { all, current, best, stay: best === current, unread: false }
  }
  const best = usable.slice().sort((a, b) => a.busy - b.busy || a.overlap - b.overlap)[0]
  const move = !!current && current.busy != null && best.busy <= current.busy - 10
  return {
    all,
    current,
    best: move ? best : (current ?? best),
    stay: !move,
    unread: false,
  }
}

/* ---------- wording ---------- */
const spanName = (cs: number[]) => (cs.length > 1 ? cs[0] + '–' + cs.at(-1) : 'channel ' + cs[0])
export const choiceName = (band: Band, c: Pick<Choice, 'ch' | 'width' | 'channels'>) =>
  band === '5' ? spanName(c.channels) + ' at ' + c.width + ' MHz' : 'Channel ' + c.ch
export const inUse = (r: ChannelRadio) =>
  r.band === '5'
    ? spanName(span('5', r.channel, r.width)) + ' at ' + r.width + ' MHz'
    : 'channel ' + r.channel

/* ---------- a change: checked here as wifienv.plan checks it ---------- */
export type Target = {
  ch: number
  width: number | null
  channels: number[]
  restore: boolean
  dfs: boolean
}
export function target(r: ChannelRadio, body: ChannelCommand['body']): Target {
  const restore = body.restore === true
  const ch = restore ? (r.channelSet ?? r.channel) : (body.ch ?? r.channel)
  const width = restore ? r.widthSet : (body.width ?? (r.band === '5' ? r.widthSet : null))
  const channels = span(r.band, ch, width ?? 20)
  return {
    ch,
    width,
    channels,
    restore,
    dfs: sharedWithRadar(r.band, channels),
  }
}
export const targetName = (r: ChannelRadio, t: Target) =>
  t.restore
    ? (t.width ?? r.widthSet) + ' MHz'
    : r.band === '5'
      ? spanName(t.channels) + ' at ' + t.width + ' MHz'
      : 'channel ' + t.ch

export const SETTLE = 90
const STALE = 600
// Why the router would refuse this change, or null. The router checks again.
export function changeProblem(d: ChannelDoc, r: ChannelRadio, body: ChannelCommand['body'], now: number) {
  if (!d.canChange) return channelErrors.unsupported
  if (r.gone || (d.change && now - d.change.at < SETTLE)) return channelErrors.busy
  if (d.t != null && now - d.t > STALE) return channelErrors.stale
  const t = target(r, body)
  if (t.width != null) {
    const known = r.band === '5' ? [20, 40, 80, 160] : [20, 40]
    if (!known.includes(t.width) || (r.widths.length && !r.widths.includes(t.width)))
      return channelErrors.width
  }
  for (const c of t.channels) {
    const a = r.allowed.find((x) => x.ch === c)
    if (!a) return channelErrors.channel
    if (a.barred) return channelErrors.radar
  }
  if (t.dfs && radarUntil(d, r, now)) return channelErrors.radar
  return null
}

// What the owner reads before agreeing. count: devices on this radio's band;
// self: this device is one of them.
export function review(r: ChannelRadio, body: ChannelCommand['body'], count: number, self: boolean) {
  const t = target(r, body)
  const what = targetName(r, t)
  const lines = [
    'Now on ' + inUse(r) + '.',
    (count ? (count === 1 ? '1 device' : count + ' devices') : 'Devices') +
      ' on ' +
      r.band +
      ' GHz lose Wi-Fi for about ' +
      (t.dfs ? 'a minute and a half while the router listens for radar' : '30 seconds') +
      ', then reconnect by themselves.',
  ]
  if (self) lines.push('This device is one of them, so this page pauses too.')
  if (t.dfs)
    lines.push(
      'These channels are shared with radar. If the router hears radar, it ' +
        (t.width != null && t.width > 80 ? 'drops back to 80 MHz.' : 'leaves these channels.'),
    )
  if (!t.restore) lines.push('You can go back to ' + inUse(r) + ' from this page after the radio settles.')
  return {
    title: t.restore
      ? 'Restore ' + what + ' on ' + r.band + ' GHz?'
      : 'Switch ' + r.band + ' GHz to ' + what + '?',
    detail: lines.join('\n\n'),
    confirm: t.restore ? 'Restore' : 'Switch',
    eta: t.dfs ? 90 : 30,
  }
}

/* ---------- following a change ---------- */
export const settling = (c: Change, now: number) => now < c.at + c.eta + SETTLE
// The radio is where the change asked for.
export function landed(c: Change, r: ChannelRadio | undefined) {
  if (!r || r.gone || c.ch == null) return false
  if (r.band !== '5') return r.channel === c.ch
  return span('5', c.ch, c.width ?? r.width).includes(r.channel) && (c.width == null || r.width === c.width)
}
export type Progress = 'none' | 'switching' | 'done' | 'kept'
export function progress(d: ChannelDoc, band: Band, now: number): Progress {
  const c = d.change
  if (!c || c.band !== band) return 'none'
  if (
    landed(
      c,
      d.radios.find((r) => r.band === band),
    )
  )
    return 'done'
  return settling(c, now) ? 'switching' : 'kept'
}
export function wait(c: Change, now: number) {
  const left = Math.round(c.at + c.eta - now)
  return left <= 5
    ? 'any moment now'
    : 'in about ' + (left > 60 ? Math.round(left / 30) / 2 + ' min' : left + ' s')
}
/* The reading to draw. sent is the change this app just made: the router's own
   document reports it up to a minute later, and a newer one there wins. While
   the radio restarts it is missing from the document, so keep the one from the
   reading before (gone). */
export function follow(
  next: ChannelDoc | undefined,
  previous: ChannelDoc | undefined,
  sent: Change | null,
  now: number,
) {
  const base = next ?? previous
  if (!base) return undefined
  const change = base.change && (!sent || base.change.at >= sent.at) ? base.change : (sent ?? base.change)
  let radios = base.radios
  if (change && settling(change, now) && !radios.some((r) => r.band === change.band)) {
    const old = previous?.radios.find((r) => r.band === change.band)
    if (old) radios = [...radios, { ...old, gone: true }]
  }
  return { ...base, change, radios }
}

/* ---------- the example network ---------- */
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
// The example radio moves at once. Nothing leaves the phone.
export function changeDemo(d: ChannelDoc, body: ChannelCommand['body'], now: number): ChannelDoc {
  const r = d.radios.find((x) => x.band === body.band)
  if (!r || changeProblem({ ...d, change: null }, r, body, now)) return d
  const t = target(r, body)
  return {
    ...d,
    t: now,
    change: {
      at: now,
      band: r.band,
      ch: t.ch,
      width: t.width,
      restore: t.restore,
      eta: t.dfs ? 90 : 30,
    },
    radios: d.radios.map((x) =>
      x === r
        ? {
            ...x,
            channel: t.ch,
            channelSet: t.ch,
            width: t.width ?? x.width,
            widthSet: t.width ?? x.widthSet,
          }
        : x,
    ),
  }
}
