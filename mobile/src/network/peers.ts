// Keep the same character ranges as the dashboard's peerText. This also avoids
// relying on support for Unicode property escapes in the JavaScript engine.
const hidden = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/u
const blank = /[\u00a0\u115f-\u1160\u2000-\u200a\u202f\u205f\u2800\u3000\u3164\uffa0\u{e0000}-\u{e007f}]/u
const mark =
  /[\u0300-\u036f\u0483-\u0489\u0591-\u05bd\u0610-\u061a\u064b-\u065f\u0e31\u0e34-\u0e3a\u0e47-\u0e4e\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]/u
const symbol =
  /[\u0080-\u00bf\u00d7\u00f7\u2000-\u2bff\u2e00-\u2e7f\u3000-\u303f\ue000-\uf8ff\ufe00-\ufe1f\ufe30-\ufe6f\ufff0-\uffff\u{1f000}-\u{1faff}]/u

export function peerText(name: unknown): name is string {
  if (typeof name !== 'string' || name.length > 64) return false
  if (/[<>"`\\]/.test(name) || name.trim() !== name) return false
  let seen = false,
    run = 0
  for (const ch of name) {
    const cp = ch.codePointAt(0)!
    if ((cp >= 0xd800 && cp <= 0xdfff) || hidden.test(ch) || blank.test(ch)) return false
    const combining = mark.test(ch)
    run = combining ? run + 1 : 0
    if (run > 2) return false
    if (/[a-z0-9]/i.test(ch) || (cp >= 0xc0 && !combining && !symbol.test(ch))) seen = true
  }
  return seen && new TextEncoder().encode(name).length <= 64
}

type Fields = Record<string, unknown>
const record = (v: unknown): v is Fields => !!v && typeof v === 'object' && !Array.isArray(v)
const count = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null)

export function homeAddress(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 15) return false
  const parts = value.split('.')
  if (parts.length !== 4 || !parts.every((s) => /^(0|[1-9]\d{0,2})$/.test(s) && +s <= 255)) return false
  const [a, b] = parts.map(Number)
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

export type Peer = {
  id: string
  addr: string
  url: string
  name: string
  model: string | null
  mode: 'router' | 'ap' | null
  confirmed: boolean
  replace?: string
  sameId: boolean
  lastSeen: number | null
  missing: boolean
  unlisted: boolean
}

// Parse the wire spelling directly. URL parsers can silently normalize an octal
// host, remove a default port or rewrite a path the owner is being asked to pin.
function discovered(raw: unknown, kind: 'listed' | 'unlisted' | 'missing'): Peer | null {
  if (!record(raw) || typeof raw.id !== 'string' || !/^[a-f0-9]{16,32}$/.test(raw.id)) return null
  if (typeof raw.url !== 'string' || raw.url.length > 96) return null
  const match = /^http:\/\/([\d.]+):([1-9]\d{0,4})(\/[A-Za-z0-9._~/-]{0,63})$/.exec(raw.url)
  if (!match) return null
  const [, addr, port, path] = match
  if (!homeAddress(addr) || +port > 65535 || path.includes('//') || path.includes('..')) return null
  const missing = kind === 'missing'
  const mode = raw.mode === 'router' || raw.mode === 'ap' ? raw.mode : null
  const name = peerText(raw.name) ? raw.name : null
  if (!missing && (!mode || !name)) return null
  const confirmed = missing || raw.confirmed === true
  const old = raw.confirmed_addr
  if (!confirmed && old != null && (!homeAddress(old) || old === addr)) return null
  return {
    id: raw.id,
    addr,
    url: 'http://' + addr + ':' + port + path,
    name: name ?? 'Unnamed Lookout',
    model: peerText(raw.model) ? raw.model : null,
    mode,
    confirmed,
    replace: !confirmed && homeAddress(old) ? old : undefined,
    sameId: raw.same_id === true,
    lastSeen: count(raw.last_seen),
    missing,
    unlisted: kind === 'unlisted',
  }
}

function specs(n: Fields) {
  const total = count(n.mem_total_bytes),
    available = count(n.mem_avail_bytes)
  const via = n.via ?? (n.source === 'feed' ? 'lookout' : n.source === 'ubus' ? 'ubus' : null)
  const linked = via === 'ubus' || via === 'lookout'
  const storage = count(n.flash_avail_kb)
  return {
    load: typeof n.load1 === 'number' && Number.isFinite(n.load1) && n.load1 >= 0 ? n.load1 : null,
    total,
    available: total && available !== null && available <= total ? available : null,
    radios: count(n.radios),
    stations: count(n.stations),
    storage: storage !== null && Number.isSafeInteger(storage * 1024) ? storage * 1024 : null,
    os: typeof n.os_version === 'string' && /^[\w.-]{1,32}$/.test(n.os_version) ? n.os_version : null,
    transport: linked && (n.transport === 'ssh' || n.transport === 'http') ? n.transport : null,
    live:
      via === 'ubus' && (n.live === 'on' || n.live === 'off' || n.live === 'needs_permission')
        ? n.live
        : null,
  }
}

export function parsePeers(raw: Fields) {
  const peers: Peer[] = []
  const addresses = new Set<string>()
  const entries = new Set<string>()
  const ids = new Map<string, Peer>()
  const own = record(raw.router) ? raw.router.lan_ip : null
  function read(rows: unknown, kind: 'listed' | 'unlisted' | 'missing', limit: number) {
    if (!Array.isArray(rows)) return
    for (const row of rows.slice(0, limit)) {
      const peer = discovered(row, kind)
      if (!peer || peer.addr === own || (peer.replace && peer.replace === own)) continue
      // A saved but missing box can have its IP reassigned to another ID.
      const key = peer.id + '@' + peer.addr
      if (entries.has(key) || (!peer.missing && addresses.has(peer.addr))) continue
      entries.add(key)
      if (!peer.missing) addresses.add(peer.addr)
      const other = ids.get(peer.id)
      if (other) {
        peer.sameId = true
        other.sameId = true
      } else ids.set(peer.id, peer)
      peers.push(peer)
    }
  }
  read(raw.lookouts, 'listed', 16)
  read(raw.lookouts_missing, 'missing', 32)
  read(raw.lookouts_unlisted, 'unlisted', 8)
  const nodes = new Map<string, ReturnType<typeof specs>>()
  if (Array.isArray(raw.nodes))
    for (const n of raw.nodes.slice(0, 25)) {
      if (!record(n)) continue
      const id = n.ap_id ?? n.id
      if (typeof id === 'string' && /^(self|[0-9a-f]{8}|[0-9a-f]{16,32})$/.test(id) && !nodes.has(id))
        nodes.set(id, specs(n))
    }
  return { peers, nodes, more: count(raw.lookouts_more) ?? 0 }
}

export type PeerCommand = {
  op: 'peer_confirm'
  body: { id: string; addr: string } & ({ on: false } | { on: true; url: string; replace?: string })
}
export function peerCommand({ id, addr, url, confirmed, replace }: Peer): PeerCommand {
  return {
    op: 'peer_confirm',
    body: confirmed ? { id, addr, on: false } : { id, addr, on: true, url, ...(replace ? { replace } : {}) },
  }
}
