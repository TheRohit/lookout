import type { Snapshot, Device } from '../model/index.ts'

export type ApCommand =
  | { op: 'ap_add'; body: { name: string; addr: string } }
  | { op: 'ap_addr'; body: { id: string; addr: string } }
  | { op: 'ap_rename'; body: { id: string; name: string } }
  | { op: 'ap_remove'; body: { id: string } }
  // Reads what the box at a saved address runs. The router sends unsigned requests only.
  | { op: 'ap_probe'; body: { addr: string } }
  // Asks the router to read the access point now. via keeps or changes how it is read.
  | { op: 'ap_check'; body: { id: string; via?: ApVia } }
  // Both return a command to run on the access point. Showing it again keeps a working link.
  | { op: 'ap_setup' | 'ap_pair'; body: { id: string } }
  | { op: 'ap_unlink'; body: { id: string } }
export type ApVia = 'ubus' | 'lookout'
export const apWrites = {
  ap_add: true,
  ap_addr: true,
  ap_rename: true,
  ap_remove: true,
  ap_probe: true,
  ap_check: true,
  ap_setup: true,
  ap_pair: true,
  ap_unlink: true,
} as const
export const apErrors: Record<string, string> = {
  name: 'Enter a short name with letters or numbers. Avoid quotes and special characters.',
  addr: 'Use the access point’s private IPv4 address.',
  self: 'That address belongs to your router.',
  exists: 'That access point is already listed.',
  gone: 'That access point is no longer listed.',
  full: 'Remove an access point before adding another. The limit is eight.',
  blocked: 'Unblock this device before adding it as an access point.',
  setup: 'Run the setup command on the access point first.',
  mac: 'The router hasn’t identified this access point yet. Wait for it to come online, then try again.',
  cannot_host: 'This access point doesn’t have room for Lookout. Share its device list instead.',
  failed: 'The router couldn’t prepare the setup command. Try again.',
  write: 'The router couldn’t save this link. Check its free space.',
  'no random source': 'The router couldn’t create a secure link. Try again.',
  'this is an access point: the main router does that': 'Open your main router to manage access points.',
}
// Keep the same character ranges as the dashboard's peerText. This also avoids
// relying on support for Unicode property escapes in the JavaScript engine.
const hidden = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/u
const blank = /[\u00a0\u115f-\u1160\u2000-\u200a\u202f\u205f\u2800\u3000\u3164\uffa0\u{e0000}-\u{e007f}]/u
const mark =
  /[\u0300-\u036f\u0483-\u0489\u0591-\u05bd\u0610-\u061a\u064b-\u065f\u0e31\u0e34-\u0e3a\u0e47-\u0e4e\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]/u
const symbol =
  /[\u0080-\u00bf\u00d7\u00f7\u2000-\u2bff\u2e00-\u2e7f\u3000-\u303f\ue000-\uf8ff\ufe00-\ufe1f\ufe30-\ufe6f\ufff0-\uffff\u{1f000}-\u{1faff}]/u

export function validName(name: string) {
  if (/[<>"'`\\]/.test(name) || name.trim() !== name) return false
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
  return seen
}
export function apProblem(d: Snapshot, command: ApCommand) {
  const b = command.body
  if ('id' in b && !d.nodes.some((n) => !n.self && n.apId === b.id)) return apErrors.gone
  if (command.op === 'ap_add' && d.nodes.filter((n) => n.apId).length >= 8) return apErrors.full
  if ('name' in b) {
    if (!validName(b.name)) return apErrors.name
    if (new TextEncoder().encode(b.name).length > 48) return 'Choose a shorter name. The limit is 48 bytes.'
  }
  if ('addr' in b) {
    const octets = b.addr.split('.')
    const [first, second] = octets.map(Number)
    if (
      octets.length !== 4 ||
      !octets.every((v) => /^(0|[1-9]\d{0,2})$/.test(v) && Number(v) <= 255) ||
      !(first === 10 || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168))
    )
      return apErrors.addr
    if (b.addr === d.router.lanIp || d.nodes.some((n) => n.self && n.ip === b.addr)) return apErrors.self
    // A probe only reads, and its usual target is an access point already listed.
    if (command.op === 'ap_probe') return null
    if (d.nodes.some((n) => n.ip === b.addr && n.apId && n.apId !== ('id' in b ? b.id : null)))
      return apErrors.exists
    if (d.devices.some((v) => v.ip === b.addr && v.blocked)) return apErrors.blocked
  }
  return null
}
export function editDemoAp(d: Snapshot, command: ApCommand): Snapshot {
  if (apProblem(d, command)) return d
  if (command.op === 'ap_probe' || command.op === 'ap_setup' || command.op === 'ap_pair') return d
  if (command.op === 'ap_check' || command.op === 'ap_unlink') {
    const id = command.body.id
    const source =
      command.op === 'ap_unlink' ? 'none' : command.body.via === 'lookout' ? 'feed' : command.body.via
    if (!source) return d
    const detach = (v: Device): Device =>
      v.node !== id || source !== 'none' ? v : { ...v, node: null, radio: null }
    return {
      ...d,
      nodes: d.nodes.map((n) => (n.apId === id ? { ...n, via: undefined, source } : n)),
      radios: source === 'none' ? d.radios.filter((r) => r.node !== id) : d.radios,
      devices: d.devices.map(detach),
      offline: d.offline.map(detach),
    }
  }
  if (command.op === 'ap_add') {
    let counter = 1
    while (d.nodes.some((n) => n.id === counter.toString(16).padStart(8, '0'))) counter++
    const id = counter.toString(16).padStart(8, '0')
    return {
      ...d,
      nodes: [
        ...d.nodes,
        {
          id,
          apId: id,
          source: 'manual',
          name: command.body.name,
          ip: command.body.addr,
          self: false,
          state: 'ok',
          model: null,
          firmware: null,
          latencyMs: null,
          lastOk: null,
          uptimeSeconds: null,
          parent: null,
          parentPort: null,
          ports: [],
        },
      ],
    }
  }
  const id = command.body.id
  if (command.op === 'ap_remove') {
    const detach = (v: Device): Device =>
      v.node !== id
        ? v
        : {
            ...v,
            node: null,
            radio: null,
            link: 'unknown',
            ssid: null,
            channel: null,
            band: null,
            signalDbm: null,
            port: null,
          }
    return {
      ...d,
      nodes: d.nodes
        .filter((n) => n.apId !== id)
        .map((n) => (n.parent === id ? { ...n, parent: null, parentPort: null } : n)),
      radios: d.radios.filter((r) => r.node !== id),
      devices: d.devices.map(detach),
      offline: d.offline.map(detach),
    }
  }
  return {
    ...d,
    nodes: d.nodes.map((n) =>
      n.apId !== id
        ? n
        : command.op === 'ap_addr'
          ? { ...n, ip: command.body.addr }
          : command.op === 'ap_rename'
            ? { ...n, name: command.body.name }
            : n,
    ),
  }
}
