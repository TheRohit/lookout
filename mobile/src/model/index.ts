import { parseVpnDetails, type VpnDetails } from '../admin/vpn-command.ts'
import { parseAdmin, type AdminState } from '../admin/state.ts'
import { demoDocument } from './demo.ts'
import { classify, deviceTypes } from './web-identity.js'
import { parsePeers } from '../network/peers.ts'
import { dnsSummary, forwardRules, retryHistogram, usingNow } from './device-usage.ts'

// State v2 uses Unix seconds, rates in bits/s, and compressed history in Mbps.
// Keep missing readings distinct from an observed zero, including chart gaps.
type Sample = number | null
export type Range = 'h1' | 'd1' | 'w1' | 'm1'
export interface Traffic {
  downMbps: Sample[]
  upMbps: Sample[]
  downBytes: Sample
  upBytes: Sample
  spanSeconds: Sample
}

export interface Device {
  mac: string
  name: string
  customName: string
  automaticName: string
  customType: string | null
  // Keep the wire tuples until this device is opened. Only the visible list needs decoding.
  connections: unknown[]
  ip: string | null
  glyph: string
  brand: string | null
  online: boolean
  me: boolean
  blocked: boolean
  upstream?: boolean
  vpnFallback?: 'block' | 'direct' | null
  private: boolean
  segment: string | null
  tunnelId: string | null
  link: 'wifi' | 'wired' | 'unknown'
  ssid: string | null
  band: string | null
  channel: Sample
  signalDbm: Sample
  retryPct?: Sample
  txMbps?: Sample
  rxMbps?: Sample
  using?: ReturnType<typeof usingNow>
  dns?: ReturnType<typeof dnsSummary>
  forwards?: string[]
  signalHistory?: unknown[]
  activityHistory?: unknown[]
  node: string | null
  radio: string | null
  latencyMs: Sample
  port: string | null
  downMbps: Sample
  upMbps: Sample
  apps: string[]
  spark: Sample[]
  lastSeen: Sample
  connectedSeconds: Sample
  vpn: string | null
}

export interface Radio {
  id: string
  node: string | null
  ssid: string | null
  band: string | null
  channel: Sample
  widthMHz: Sample
  busyPercent: Sample
  stations: Sample
  noise: Sample
  power: Sample
  standard: string | null
  networks: { ssid: string; count: Sample; segment: string | null }[]
}

export interface NodeInfo {
  apId?: string | null
  via?: 'ubus' | 'lookout' | 'ping' | null
  lastPoll?: Sample
  source?: string | null
  id: string
  name: string
  self: boolean
  state: string
  ip: string | null
  model: string | null
  firmware: string | null
  latencyMs: Sample
  lastOk: Sample
  uptimeSeconds: Sample
  parent: string | null
  parentPort: string | null
  ports: { name: string; up: boolean; speed: Sample; uplink: boolean; count: Sample }[]
}

export interface Flow {
  ts: number
  source: string
  destination: string
  protocol: string
  port: Sample
  bytes: Sample
}
export interface Tunnel extends VpnDetails {
  id: string
  name: string
  state: string
  server: string | null
  ip: string | null
  downMbps: Sample
  upMbps: Sample
  rxBytes: Sample
  txBytes: Sample
  count: Sample
  since: Sample
  handshake: Sample
  fallback: string | null
}
export interface Performance {
  cpu: Sample[]
  memory: Sample[]
  used: Sample
  total: Sample
  connections: Sample
  capacity: Sample
  load: Sample
  firmware: string | null
  chip: string | null
  kernel: string | null
  disks: { path: string; used: number; total: number }[]
}
export interface Snapshot {
  neighbors?: ReturnType<typeof parsePeers>
  canCapture?: boolean
  wifiRetries?: Record<string, number[]>
  admin: AdminState
  flows: Flow[]
  flowSupport: boolean
  flowBytes: boolean
  savedDays: string[]
  cloudHistory: boolean
  vpn: Tunnel[]
  performance: Performance
  homeCountry: string | null
  moves: Sample
  roaming: { ts: number; mac: string; from: string; to: string; band: string | null }[]
  ts: number
  intervalSeconds: number
  router: {
    name: string
    model: string | null
    uptimeSeconds: Sample
    cpuPercent: Sample
    temperatureC: Sample
    lanIp?: string | null
    ap: boolean
    bridge: boolean
  }
  isp: string | null
  online: boolean | null
  latencyMs: Sample
  downMbps: Sample
  upMbps: Sample
  todayDownBytes: Sample
  todayUpBytes: Sample
  spark: Sample[]
  sparkUp?: Sample[]
  history: Record<Range, Traffic>
  devices: Device[]
  offline: Device[]
  radios: Radio[]
  nodes: NodeInfo[]
  events: { ts: number; who: string; kind: string; text: string }[]
  apps: { name: string; count: number }[]
  appBytes: { name: string; bytes: number }[]
  queries: Sample
  blocked: Sample
  alerts: { level: 'info' | 'warn' | 'error'; text: string }[]
}

type Fields = Record<string, unknown>
const record = (v: unknown): v is Fields => !!v && typeof v === 'object' && !Array.isArray(v)
const fields = (v: unknown): Fields => (record(v) ? v : {})
// Lua may encode any empty list as {}.
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const text = (v: unknown) => (typeof v === 'string' && v.length > 0 ? v : null)
const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const positive = (v: unknown) => (typeof v === 'number' && v >= 0 && Number.isFinite(v) ? v : null)
const band = (v: unknown) => (v === '2.4' || v === '5' || v === '6' ? v : null)
function mbps(v: unknown) {
  const bps = positive(v)
  return bps === null ? null : bps / 1e6
}
const samples = (v: unknown): Sample[] => list(v).map(positive)

function traffic(history: Fields, range: Range): Traffic {
  const series = fields(history[range])
  const total = fields(fields(history.totals)[range])
  return {
    downMbps: samples(series.d),
    upMbps: samples(series.u),
    downBytes: positive(total.rx_bytes),
    upBytes: positive(total.tx_bytes),
    spanSeconds: positive(total.span_s),
  }
}

function radiosOf(raw: unknown): Radio[] {
  const radios: Radio[] = []
  for (const r of list(raw)) {
    if (!record(r)) continue
    const id = text(r.id)
    if (!id) continue
    const networks = list(r.bss).filter(record)
    const preferred = networks.find((b) => b.ssid && !b.hidden) ?? networks[0]
    let stations: Sample = networks.length ? 0 : null
    for (const network of networks) {
      const count = positive(network.stations)
      if (count === null || stations === null) {
        stations = null
        break
      }
      stations += count
    }
    radios.push({
      id,
      node: text(r.node),
      ssid: text(preferred?.ssid),
      band: band(r.band),
      channel: positive(r.channel),
      widthMHz: positive(r.width_mhz),
      busyPercent: positive(r.busy_pct),
      stations,
      noise: number(r.noise_dbm),
      power: number(r.txpower_dbm),
      standard: text(r.standard),
      networks: networks.map((n) => ({
        ssid: text(n.ssid) ?? 'Hidden network',
        count: positive(n.stations),
        segment: text(n.segment),
      })),
    })
  }
  return radios
}

function nodesOf(raw: unknown): NodeInfo[] {
  const nodes: NodeInfo[] = []
  for (const n of list(raw)) {
    if (!record(n)) continue
    // A discovered box that also shares its devices has two IDs. Clients refer to ap_id.
    const id = text(n.ap_id) ?? text(n.id)
    if (!id) continue
    nodes.push({
      apId:
        n.self !== true && n.id !== 'self' && typeof n.ap_id === 'string' && /^[a-f0-9]{8}$/i.test(n.ap_id)
          ? n.ap_id
          : null,
      via: n.via === 'ubus' || n.via === 'lookout' || n.via === 'ping' ? n.via : null,
      lastPoll: positive(n.last_poll),
      source: text(n.source),
      id,
      name: text(n.name) ?? text(n.model) ?? id,
      self: n.self === true || id === 'self',
      state: text(n.state) ?? 'unknown',
      ip: text(n.ip4),
      model: text(n.model),
      firmware: text(n.firmware),
      latencyMs: positive(n.latency_ms),
      lastOk: positive(n.last_ok),
      uptimeSeconds: positive(n.uptime_s),
      parent: text(fields(n.parent).node),
      parentPort: text(fields(n.parent).port),
      ports: list(n.ports)
        .filter(record)
        .map((port) => ({
          name: text(port.name) ?? 'Port',
          up: port.up === true,
          speed: positive(port.speed_mbps),
          uplink: port.uplink === true,
          count: positive(port.n),
        })),
    })
  }
  return nodes
}

function devicesOf(
  raw: unknown,
  online: boolean,
  you: Fields,
  tunnels: Fields[],
  roaming: Snapshot['roaming'],
  since: Sample,
  now: number,
  visible: {
    flows: boolean
    measured: boolean
    logging: boolean
    domains: boolean
    blocked: boolean
    retries: boolean
  },
): Device[] {
  const devices: Device[] = []
  const myMac = text(you.mac)?.toLowerCase()
  for (const d of list(raw)) {
    if (!record(d)) continue
    const mac = text(d.mac)?.toLowerCase()
    if (!mac || !/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/.test(mac)) continue
    const ip = text(d.ip4) ?? text(list(d.ip6).find((v) => typeof v === 'string' && !/^fe80:/i.test(v)))
    // The router counts every move but coalesces or suppresses rapid moves in Activity.
    // Its day boundary can differ from the phone's, especially on a remote connection.
    if (!d.private && since !== null && Array.isArray(d.roams)) {
      for (const move of d.roams) {
        if (!Array.isArray(move)) continue
        const ts = positive(move[0]),
          from = text(move[1]),
          to = text(move[2])
        if (ts !== null && ts >= since && ts <= now && from && to)
          roaming.push({ ts, mac, from, to, band: band(move[3]) })
      }
    }
    const k = fields(d.link),
      md = fields(d.mdns)
    const link = online && !k.held && (k.type === 'wired' || k.type === 'wifi') ? k.type : 'unknown'
    const wifi = link === 'wifi'
    const live = online && !d.private
    const using = live && visible.flows ? fields(d.using) : null
    const apps = using
      ? list(using.apps).filter((app): app is [string, ...unknown[]] => Array.isArray(app) && !!text(app[0]))
      : []
    const via = text(fields(d.vpn).via)
    const fallback = fields(d.vpn).down
    const measured = live && !!text(d.rate_src) && !(k.held && d.rate_src === 'ap')
    const retry = wifi && (visible.retries || text(k.node)) && live ? positive(k.retry_pct) : null
    // Only pass normalized local evidence. Private rows skip even MAC-based recognition.
    const identity = d.private
      ? null
      : classify({
          mac,
          host: text(d.host),
          name: text(d.name),
          device_type: text(d.device_type),
          apps,
          mdns: {
            name: text(md.name),
            model: text(md.model),
            maker: text(md.maker),
            category: number(md.category),
            services: list(md.services).filter((s) => typeof s === 'string'),
          },
        })
    const automaticName = text(md.name) ?? text(d.host)?.replace(/[-_]+/g, ' ') ?? ip ?? mac
    const customName = text(d.name) ?? ''
    const type = text(d.device_type)
    devices.push({
      mac,
      name: customName || automaticName,
      customName,
      automaticName,
      customType: !d.private && type && Object.hasOwn(deviceTypes, type) ? type : null,
      connections: using ? list(d.flows) : [],
      using: using ? usingNow(using, visible.measured) : undefined,
      dns: live && visible.logging ? dnsSummary(fields(d.dns), visible.domains, visible.blocked) : undefined,
      forwards: d.private ? [] : forwardRules(d.fwd),
      signalHistory: live && wifi ? list(d.sig_hist) : [],
      activityHistory: live ? list(d.act) : [],
      retryPct: retry != null && retry <= 100 ? retry : null,
      txMbps: wifi && live ? mbps(k.tx_rate_bps) : null,
      rxMbps: wifi && live ? mbps(k.rx_rate_bps) : null,
      ip,
      glyph: identity?.ic ?? 'unknown',
      brand: identity?.brand ?? null,
      online,
      me: online && (myMac ? mac === myMac : ip !== null && ip === you.ip),
      blocked: d.blocked === true,
      upstream: d.upstream === true,
      vpnFallback: fallback === 'direct' || fallback === 'block' ? fallback : null,
      private: d.private === true,
      segment: text(d.segment),
      tunnelId: via,
      link,
      ssid: wifi ? text(k.ssid) : null,
      band: wifi ? band(k.band) : null,
      channel: wifi ? positive(k.channel) : null,
      signalDbm: wifi ? number(k.signal_dbm) : null,
      node: link === 'unknown' ? null : text(k.node),
      radio: wifi ? text(k.radio) : null,
      latencyMs: online && !d.private ? (positive(k.latency_ms) ?? positive(d.latency_ms)) : null,
      port: link === 'wired' ? text(k.port) : null,
      downMbps: measured ? mbps(d.down_bps) : null,
      upMbps: measured ? mbps(d.up_bps) : null,
      apps: apps.map(([name]) => name),
      spark: online && !d.private ? samples(d.spark_down_mbps) : [],
      lastSeen: d.private ? null : positive(d.last_seen),
      connectedSeconds: wifi ? positive(k.connected_s) : null,
      vpn: via ? (text(tunnels.find((t) => t.id === via)?.name) ?? via) : null,
    })
  }
  return devices
}

function activity(d: Device) {
  return d.downMbps === null && d.upMbps === null ? -1 : (d.downMbps ?? 0) + (d.upMbps ?? 0)
}

function eventsOf(raw: unknown): Snapshot['events'] {
  const events: Snapshot['events'] = []
  for (const row of list(raw)) {
    if (!Array.isArray(row)) continue
    const ts = positive(row[0]),
      who = text(row[1]),
      kind = text(row[2]),
      message = text(row[3])
    if (ts !== null && who && kind && message)
      events.push({ ts, who: who.toLowerCase(), kind, text: message })
  }
  return events.reverse()
}

function alertsOf(raw: unknown): Snapshot['alerts'] {
  const alerts: Snapshot['alerts'] = []
  for (const alert of list(raw)) {
    if (!record(alert)) continue
    const level = alert.level
    if (level !== 'warn' && level !== 'error' && level !== 'info') continue
    const message = text(alert.text)
    if (message) alerts.push({ level, text: message })
  }
  return alerts
}

function appTotals(raw: unknown) {
  const apps: { name: string; count: number }[] = []
  for (const row of list(raw)) {
    if (!Array.isArray(row)) continue
    const name = text(row[0]),
      count = positive(row[1])
    if (name && count !== null) apps.push({ name, count })
  }
  return apps
}

function liveFlows(raw: unknown, allowBytes: boolean, clients: Device[]) {
  const hidden = new Set(clients.filter((d) => d.private).flatMap((d) => [d.mac, d.ip]))
  const rows: Flow[] = []
  for (const f of list(raw)) {
    if (!Array.isArray(f)) continue
    const ts = positive(f[0]),
      source = text(f[1]),
      destination = text(f[2]),
      protocol = text(f[3])
    if (ts === null || !source || !destination || !protocol || hidden.has(source.toLowerCase())) continue
    rows.push({
      ts,
      source,
      destination,
      protocol: protocol.toUpperCase(),
      port: positive(f[4]),
      bytes: allowBytes ? positive(f[5]) : null,
    })
  }
  return rows.reverse()
}
function vpnOf(connections: Fields[]) {
  const rows: Tunnel[] = []
  for (const tunnel of connections) {
    const id = text(tunnel.id)
    if (id)
      rows.push({
        id,
        ...parseVpnDetails(tunnel),
        name: text(tunnel.name) ?? id,
        state: text(tunnel.state) ?? 'unknown',
        server: text(tunnel.server),
        ip: text(tunnel.ip4),
        downMbps: mbps(tunnel.down_bps),
        upMbps: mbps(tunnel.up_bps),
        rxBytes: positive(tunnel.rx_bytes),
        txBytes: positive(tunnel.tx_bytes),
        count: positive(tunnel.devices),
        since: positive(tunnel.since),
        handshake: positive(tunnel.handshake),
        fallback: text(tunnel.down),
      })
  }
  return rows
}
function performanceOf(router: Fields, flows: boolean): Performance {
  const total = positive(router.mem_total_bytes),
    avail = positive(router.mem_avail_bytes),
    ct = fields(router.conntrack)
  const disks: Performance['disks'] = []
  for (const drive of list(router.storage).filter(record)) {
    const size = positive(drive.total_bytes),
      free = positive(drive.free_bytes)
    if (size && free !== null && free <= size)
      disks.push({ path: text(drive.path) ?? 'Storage', used: size - free, total: size })
  }
  return {
    total,
    used: total && avail !== null && avail <= total ? total - avail : null,
    cpu: samples(router.cpu_hist),
    memory: samples(router.mem_hist),
    connections: flows ? positive(ct.count) : null,
    capacity: flows ? positive(ct.max) : null,
    load: positive(router.load1),
    firmware: text(router.firmware),
    kernel: text(router.kernel),
    chip: text(router.soc),
    disks,
  }
}
export function parseState(input: unknown): Snapshot {
  const raw = fields(input)
  const ts = positive(raw.ts),
    intervalSeconds = positive(raw.interval_s)
  if (raw.schema !== 2 || ts === null || !intervalSeconds || !record(raw.router) || !record(raw.wan)) {
    throw new Error('Could not read network data. Check the address and Lookout version.')
  }
  const r = raw.router,
    w = raw.wan
  const ap = fields(raw.setup).topology === 'ap'
  const bridge = ap && fields(raw.uplink).kind === 'bridge'
  const lat = fields(w.latency_ms)
  // On an access point the third probe goes to the gateway, which can reply during an outage.
  const pings = [lat.cloudflare, lat.google, ap ? null : lat.isp]
    .map(positive)
    .filter((n) => n !== null)
    .sort((a, b) => a - b)
  const latencyMs = bridge ? null : (pings[Math.floor(pings.length / 2)] ?? null)
  const caps = fields(raw.caps),
    dns = fields(raw.dns),
    today = fields(dns.today)
  const enabled = (key: string) => !(key in caps) || fields(caps[key]).ok === true
  const logging = !ap && enabled('dns') && dns.logging !== false
  const history = fields(raw.history),
    you = fields(raw.you)
  const tunnels = list(fields(raw.vpn).conns).filter(record)
  const nodes = nodesOf(raw.nodes)
  const roaming: Snapshot['roaming'] = []
  const since = positive(fields(raw.roaming).since)
  const flowSupport = !ap && enabled('flows')
  const visible = {
    flows: flowSupport,
    measured: flowSupport && enabled('flow_bytes'),
    logging,
    domains: fields(raw.features).per_device_domains !== false,
    blocked: enabled('dns_blocked'),
    retries: enabled('wifi_retries'),
  }
  const devices = devicesOf(raw.devices, true, you, tunnels, roaming, since, ts, visible)
  devices.sort((a, b) => activity(b) - activity(a))
  const offline = devicesOf(raw.offline, false, you, tunnels, roaming, since, ts, visible)
  const sync = fields(raw.sync)
  const cloudHistory =
    enabled('sync') &&
    ('sinks' in sync
      ? list(sync.sinks)
          .filter(record)
          .some((s) => s.type === 'libsql' && (s.on === true || s.enabled === true))
      : sync.on === true)
  return {
    ts,
    cloudHistory,
    neighbors: parsePeers(raw),
    canCapture: fields(caps.capture).ok === true,
    wifiRetries: visible.retries ? retryHistogram(fields(fields(raw.wifi_health).retry_hist)) : {},
    intervalSeconds,
    router: {
      name:
        text(r.hostname) ??
        nodes.find((n) => n.self)?.name ??
        text(r.model) ??
        (ap ? 'Access point' : 'Router'),
      model: text(r.model),
      uptimeSeconds: positive(r.uptime_s),
      cpuPercent: positive(r.cpu_pct),
      temperatureC: number(r.temp_c),
      lanIp: text(r.lan_ip),
      ap,
      bridge,
    },
    isp: text(w.isp),
    online: latencyMs !== null ? true : w.up === false ? false : null,
    latencyMs,
    downMbps: mbps(w.down_bps),
    upMbps: mbps(w.up_bps),
    todayDownBytes: positive(w.today_rx_bytes),
    todayUpBytes: positive(w.today_tx_bytes),
    spark: samples(w.spark_down_mbps),
    sparkUp: Array.isArray(w.spark_up_mbps) ? samples(w.spark_up_mbps) : undefined,
    history: {
      h1: traffic(history, 'h1'),
      d1: traffic(history, 'd1'),
      w1: traffic(history, 'w1'),
      m1: traffic(history, 'm1'),
    },
    devices,
    offline,
    admin: parseAdmin(raw),
    flows: flowSupport ? liveFlows(raw.feed, enabled('flow_bytes'), [...devices, ...offline]) : [],
    flowSupport,
    flowBytes: visible.measured,
    savedDays: list(raw.days).filter(
      (day): day is string => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day),
    ),
    vpn: ap ? [] : vpnOf(tunnels),
    homeCountry: text(w.home_cc),
    moves: positive(fields(raw.roaming).moves),
    roaming,
    performance: performanceOf(r, flowSupport),
    radios: radiosOf(raw.radios),
    nodes,
    events: eventsOf(raw.events),
    apps: logging ? appTotals(dns.apps) : [],
    appBytes:
      !ap && enabled('flow_bytes')
        ? appTotals(raw.app_bytes).map(({ name, count }) => ({ name, bytes: count }))
        : [],
    queries: logging ? positive(today.queries) : null,
    blocked: logging && enabled('dns_blocked') ? positive(today.blocked) : null,
    alerts: alertsOf(raw.health),
  }
}

export function demoState(nowSeconds = Math.floor(Date.now() / 1000)): Snapshot {
  return parseState(demoDocument(nowSeconds))
}
