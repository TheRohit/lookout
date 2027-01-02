import type { Snapshot } from '../model/index.ts'
import { peerText, homeAddress, type PeerCommand } from './peers.ts'

export type ApCommand =
  | PeerCommand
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
export const apErrors: Record<string, string> = {
  name: 'Enter a short name with letters or numbers. Avoid quotes and special characters.',
  addr: 'Use the device’s private IPv4 address.',
  self: 'That address belongs to your router.',
  exists: 'That access point is already listed.',
  gone: 'This entry has changed. Check the address and try again.',
  moved: 'The saved address has changed. Review the new address before trying again.',
  url: 'This dashboard link has changed. Review its address and try again.',
  full: 'The list is full. Remove an entry before adding another.',
  blocked: 'Unblock this device before adding it as an access point.',
  setup: 'Run the setup command on the access point first.',
  mac: 'The router hasn’t identified this access point yet. Wait for it to come online, then try again.',
  cannot_host: 'This access point doesn’t have room for Lookout. Share its device list instead.',
  failed: 'The router couldn’t prepare the setup command. Try again.',
  write: 'The router couldn’t save this link. Check its free space.',
  'no random source': 'The router couldn’t create a secure link. Try again.',
  'this is an access point: the main router does that': 'Open your main router to manage access points.',
}
export const apWrites = {
  peer_confirm: { errors: apErrors },
  ap_add: { errors: apErrors },
  ap_addr: { errors: apErrors },
  ap_rename: { errors: apErrors },
  ap_remove: { errors: apErrors },
  ap_probe: { errors: apErrors },
  ap_check: { errors: apErrors },
  ap_setup: { errors: apErrors },
  ap_pair: { errors: apErrors },
  ap_unlink: { errors: apErrors },
} as const

export function validName(name: string) {
  return peerText(name) && !name.includes("'")
}
export function apProblem(d: Snapshot, command: ApCommand) {
  if (command.op === 'peer_confirm') {
    const b = command.body
    const peer = d.neighbors?.peers.find((p) => p.id === b.id && p.addr === b.addr)
    if (!peer || peer.confirmed === b.on || (b.on && peer.url !== b.url)) return apErrors.gone
    if (b.on && peer.replace !== b.replace) return apErrors.moved
    return null
  }
  const b = command.body
  if ('id' in b && !d.nodes.some((n) => !n.self && n.apId === b.id)) return apErrors.gone
  if (command.op === 'ap_add' && d.nodes.filter((n) => n.apId).length >= 8)
    return 'Remove an access point before adding another. The limit is eight.'
  if ('name' in b) {
    if (!validName(b.name)) return apErrors.name
    if (new TextEncoder().encode(b.name).length > 48) return 'Choose a shorter name. The limit is 48 bytes.'
  }
  if ('addr' in b) {
    if (!homeAddress(b.addr)) return apErrors.addr
    if (b.addr === d.router.lanIp || d.nodes.some((n) => n.self && n.ip === b.addr)) return apErrors.self
    // A probe only reads, and its usual target is an access point already listed.
    if (command.op === 'ap_probe') return null
    if (d.nodes.some((n) => n.ip === b.addr && n.apId && n.apId !== ('id' in b ? b.id : null)))
      return apErrors.exists
    if (d.devices.some((v) => v.ip === b.addr && v.blocked)) return apErrors.blocked
  }
  return null
}
