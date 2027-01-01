import { validName as validPeerName } from '../network/ap-command.ts'
import type { Snapshot, Tunnel } from '../model/index.ts'

export type VpnFallback = 'block' | 'direct'
export type VpnVerb = 'restart' | 'enable' | 'disable'
// vpn_conn answers 200 { ok: true }. vpn_job answers 202 { job }: the router has started the
// work and the next readings show how it ended. Removing a connection stays on the dashboard.
export type VpnCommand =
  | {
      op: 'vpn_conn'
      body: {
        id: string
        name?: string
        down?: VpnFallback
        dns?: boolean
        dns4?: string[]
      }
    }
  | { op: 'vpn_job'; body: { verb: VpnVerb; id: string } }
export const vpnWrites = { vpn_conn: true, vpn_job: true } as const
export const vpnErrors: Record<string, string> = {
  id: 'This VPN connection is no longer listed. Refresh the network.',
  name: 'Enter a short name with letters or numbers. Avoid quotes and special characters.',
  down: 'Choose what devices do while the VPN is disconnected.',
  dns4: 'Enter one or two IPv4 addresses for the VPN’s DNS servers.',
  verb: 'Update Lookout on your router to use this action.',
  vpn_gone: 'This VPN connection was removed. Refresh the network.',
  outside: 'This tunnel was set up outside Lookout. Restart it where it was set up.',
  busy: 'Another VPN change is in progress. Try again when it finishes.',
  vendor_firmware: 'This router’s firmware doesn’t allow VPN changes from Lookout.',
  vpn_unsupported: 'This router does not support VPN routing.',
}

// What the reading says about a connection beyond the shared Tunnel fields. Every field is
// optional so an older reading, or a model that does not carry them yet, hides the matching
// control instead of offering a guess.
export type VpnDetails = {
  kind?: 'wireguard' | 'tunnel' | 'exit'
  owned?: boolean
  dns?: boolean
  dns4?: string[]
  why?: string
  device?: string
  endpoint?: string
}
export type VpnTunnel = Tunnel & VpnDetails

// Reads vpn.conns[] of the router's reading (docs/schema.md, "VPN").
export function parseVpnDetails(raw: Record<string, unknown>): VpnDetails {
  const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined)
  const kind = raw.kind
  return {
    kind: kind === 'wireguard' || kind === 'tunnel' || kind === 'exit' ? kind : undefined,
    owned: typeof raw.owned === 'boolean' ? raw.owned : undefined,
    dns: typeof raw.dns === 'boolean' ? raw.dns : undefined,
    dns4: Array.isArray(raw.dns4) ? raw.dns4.filter((a): a is string => validIp(a)).slice(0, 2) : undefined,
    why: text(raw.why),
    device: text(raw.dev),
    endpoint: text(raw.endpoint),
  }
}

function validIp(v: unknown) {
  if (typeof v !== 'string') return false
  const parts = v.split('.')
  return parts.length === 4 && parts.every((n) => /^(0|[1-9]\d{0,2})$/.test(n) && Number(n) <= 255)
}
function validName(name: string) {
  return validPeerName(name) && new TextEncoder().encode(name).length <= 32
}
export function parseDns(input: string) {
  return input.split(/[\s,]+/).filter(Boolean)
}

export function vpnProblem(d: Snapshot, command: VpnCommand) {
  const tunnel: VpnTunnel | undefined = d.vpn.find((t) => t.id === command.body.id)
  if (!tunnel) return vpnErrors.vpn_gone
  if (command.op === 'vpn_job') {
    return command.body.verb === 'restart' && tunnel.owned === false && tunnel.kind !== 'exit'
      ? vpnErrors.outside
      : null
  }
  const b = command.body
  if (b.name !== undefined && !validName(b.name)) return vpnErrors.name
  if (b.dns4 && (b.dns4.length > 2 || !b.dns4.every(validIp))) return vpnErrors.dns4
  if (b.dns && !(b.dns4 ?? tunnel.dns4 ?? []).length) return vpnErrors.dns4
  return null
}

export type VpnDraft = {
  name: string
  down: VpnFallback
  dns: boolean
  dns4: string
}
export function vpnDraft(t: VpnTunnel): VpnDraft {
  return {
    name: t.name,
    down: t.fallback === 'direct' ? 'direct' : 'block',
    dns: t.dns === true,
    dns4: (t.dns4 ?? []).join(', '),
  }
}
// Only what changed is sent, so an untouched choice is never rewritten. DNS fields are left
// out when the reading does not say what the connection uses now.
export function vpnEdit(t: VpnTunnel, draft: VpnDraft): VpnCommand | null {
  const was = vpnDraft(t)
  const body: Extract<VpnCommand, { op: 'vpn_conn' }>['body'] = { id: t.id }
  const name = draft.name.trim()
  if (name !== was.name) body.name = name
  if (draft.down !== was.down) body.down = draft.down
  if (t.dns !== undefined && t.dns4) {
    const dns4 = parseDns(draft.dns4)
    if (dns4.join() !== t.dns4.join()) body.dns4 = dns4
    if (draft.dns !== was.dns) body.dns = draft.dns
  }
  return Object.keys(body).length > 1 ? { op: 'vpn_conn', body } : null
}

export const fallbackName = (down: string | null) =>
  down === 'block' ? 'Block internet' : down === 'direct' ? 'Use normal connection' : null

export function vpnStatus(t: VpnTunnel) {
  const exit = t.kind === 'exit'
  switch (t.state) {
    case 'up':
      return 'Connected'
    case 'off':
      return 'Turned off'
    case 'connecting':
      return 'Waiting for the VPN server to answer'
    case 'stalled':
      return exit ? 'The exit node is offline' : 'The VPN server stopped answering'
    case 'missing':
      return 'VPN support is no longer installed on the router'
    case 'needs_firewall':
      return 'The router’s firewall doesn’t let devices use this connection yet'
    case 'down':
      if (t.why === 'ts_off') return 'Tailscale is off on this router'
      if (t.why === 'other_exit') return 'Tailscale is using another exit node'
      if (t.why === 'not_set') return 'Tailscale no longer uses this exit node'
      return t.owned === false ? 'The tunnel is not running' : 'Disconnected'
    default:
      return 'Status unknown'
  }
}
export const vpnKind = (t: VpnTunnel) =>
  t.kind === 'exit'
    ? 'Tailscale exit node'
    : t.kind === 'tunnel'
      ? 'Tunnel set up on the router'
      : t.kind === 'wireguard'
        ? t.owned === false
          ? 'WireGuard, set up on the router'
          : 'WireGuard'
        : null

export type VpnAction = {
  verb: VpnVerb
  title: string
  detail: string
  confirm: string
  success: string
  destructive?: boolean
}
// The actions that are safe from a phone: each can be undone from the same screen, and none
// installs anything or rewrites the firewall. `blocked` counts assigned devices that lose
// internet while the connection is not up.
export function vpnActions(t: VpnTunnel, assigned: number): VpnAction[] {
  const on = t.state !== 'off'
  const cut =
    assigned && t.fallback !== 'direct'
      ? ' Its ' +
        (assigned === 1 ? 'device has' : assigned + ' devices have') +
        ' no internet until it is back.'
      : assigned
        ? ' Its ' +
          (assigned === 1 ? 'device uses' : assigned + ' devices use') +
          ' the normal connection meanwhile.'
        : ''
  if (!on)
    return [
      {
        verb: 'enable',
        title: 'Turn on ' + t.name + '?',
        detail: assigned
          ? 'Assigned devices go through this VPN again once it connects.'
          : 'The router connects this VPN. No devices are assigned to it yet.',
        confirm: 'Turn on',
        success: 'Router enabled ' + t.name + '. Check its connection status below.',
      },
    ]
  const actions: VpnAction[] = []
  const exit = t.kind === 'exit'
  if (exit ? t.why !== 'ts_off' : t.owned !== false && t.state !== 'missing')
    actions.push({
      verb: 'restart',
      title: exit ? 'Use ' + (t.server ?? t.name) + ' again?' : 'Restart ' + t.name + '?',
      detail: exit
        ? 'The router chooses this exit node again in Tailscale.'
        : 'The connection drops for a few seconds.' + cut,
      confirm: exit ? 'Use exit node' : 'Restart',
      success: exit
        ? 'Exit node selected. Check its status below.'
        : 'Restart finished. Check the connection status below.',
    })
  actions.push({
    verb: 'disable',
    title: 'Turn off ' + t.name + '?',
    detail: 'The connection stays off until you turn it on again.' + cut,
    confirm: 'Turn off',
    success: t.name + ' disabled.',
    destructive: true,
  })
  return actions
}

export function editDemoVpn(d: Snapshot, command: VpnCommand): Snapshot {
  if (vpnProblem(d, command)) return d
  const b = command.body
  const change = (t: VpnTunnel): VpnTunnel => {
    if (t.id !== b.id) return t
    if (command.op === 'vpn_job')
      return command.body.verb === 'disable'
        ? { ...t, state: 'off', since: d.ts, downMbps: null, upMbps: null }
        : { ...t, state: 'up', since: d.ts }
    const { name, down, dns, dns4 } = command.body
    return {
      ...t,
      name: name ?? t.name,
      fallback: down ?? t.fallback,
      ...(dns4 ? { dns4 } : {}),
      ...(dns !== undefined ? { dns } : {}),
    }
  }
  const vpn = d.vpn.map(change)
  const rename = (v: Snapshot['devices'][number]) =>
    v.tunnelId === b.id ? { ...v, vpn: vpn.find((t) => t.id === b.id)!.name } : v
  return {
    ...d,
    vpn,
    devices: d.devices.map(rename),
    offline: d.offline.map(rename),
  }
}
