import { settingsWrites, type SettingsCommand } from '../admin/settings-command.ts'
import { syncWrites, type SyncCommand } from '../admin/sync-command.ts'
import { vpnWrites, type VpnCommand } from '../admin/vpn-command.ts'
import { channelWrites, type ChannelCommand } from '../network/channel-command.ts'
import { apWrites, type ApCommand } from '../network/ap-command.ts'
import type { Via } from './profile.ts'

export type Command =
  | { op: 'remote_connect' | 'remote_disconnect'; body: { kind: 'tailscale' | 'cloudflare' } }
  | { op: 'remote_verify'; body: { kind: 'cloudflare' } }
  | SettingsCommand
  | { op: 'capture'; via: Via; body: { mac: string; ip?: string } }
  | ApCommand
  | VpnCommand
  | SyncCommand
  | ChannelCommand
  | { op: 'geo_update' | 'mobile_invite'; body: Record<string, never> }
  | { op: 'dns_provider'; body: { provider: 'google' | 'cloudflare' | 'isp' } }
  | { op: 'erase_history'; body: { mac: string } }
  | { op: 'rename'; body: { mac: string; name: string; device_type?: string; icon?: string } }
  | { op: 'block' | 'unblock'; body: { mac: string } }
  | { op: 'device_privacy'; body: { mac: string; enabled: boolean } }
  | { op: 'vpn_device'; body: { mac: string; via?: string } }
  | { op: 'features'; body: { performance?: boolean; per_device_domains?: boolean; update_check?: boolean } }
  | { op: 'update_check'; body: Record<string, never> }
  | { op: 'update_install'; version: string; body: Record<string, never> }
  | { op: 'adblock'; body: { on: boolean } }
  | { op: 'adblock_update' | 'mobile_revoke'; body: Record<string, never> }
  | { op: 'adblock_allow'; body: { domain: string; allow: boolean } }
  | { op: 'adblock_deny'; body: { domain: string; block: boolean } }
  | {
      op: 'wifi_save'
      body: {
        room: string
        band: string
        sig: number
        link: number | null
        rt: number | null
        dev: string
        node?: string
      }
    }
  | { op: 'wifi_del'; body: { room: string } }

const uncertain = 'Couldn’t confirm the change. Check the router before trying again.'
export const unavailable = 'Refresh the network and wait for a current reading.'
export const readOnly = 'A dashboard key is required for this action.'
export const errors: Record<string, string> = {
  geo_unpublished: 'A verified map download isn’t available yet.',
  geo_failed: 'Couldn’t download map data. Check the router’s connection and free space.',
  dns_write: 'Couldn’t save the DNS provider. Check the router’s DNS settings.',
  erase_days_incomplete: 'Some daily history couldn’t be erased. Check the router before trying again.',
  dns_unsupported: 'DNS is managed outside Lookout.',
  dns_adguard_readonly: 'The current DNS service doesn’t allow changes.',
  erase_incomplete: 'Some history couldn’t be erased. Check the router before trying again.',
  '16 rooms at most': 'Remove a room before adding another.',
  reading: 'Take another signal reading.',
  device_icon: 'Choose another image for this device.',
  device_type: 'This router doesn’t recognize that device type.',
  icons_full: 'Remove another custom device icon to make room on this router.',
  busy: 'Another change is in progress.',
  update_failed: 'The router couldn’t check for updates. Try again later.',
  update_running: 'An update is already in progress.',
  update_no_update: 'This router already runs the latest release.',
  update_kind: 'This installation needs to be updated manually.',
  update_setup: 'Finish setting up Lookout before updating.',
  update_dev: 'Development builds cannot update automatically.',
  update_spawn: 'The router couldn’t start the installer.',
  vpn_not_ready: 'Finish setting up this connection in VPN before routing devices through it.',
  vpn_gone: 'This VPN connection was removed. Refresh the network and choose another.',
  vpn_full: 'Remove a device from VPN before assigning another.',
  vpn_unsupported: 'This router does not support VPN routing.',
  key: 'Check your dashboard key.',
  storage_write: 'The router couldn’t save this change. Check its free space.',
  op: 'Update Lookout on your router to use this feature.',
}
export class RequestError extends Error {}

export class Unconfirmed extends RequestError {
  constructor() {
    super(uncertain)
  }
}
export function isUnconfirmed(error: unknown) {
  return error instanceof Unconfirmed
}

export type Policy = {
  path?: string
  job?: 'remote' | 'vpn'
  effect?: 'none' | 'erase'
  errors?: Record<string, string>
  response?: 'rooms' | 'save' | 'test' | 'remove' | 'invite' | 'update' | 'install' | 'insights'
  binary?: boolean
  queued?: boolean
}
const reads = {
  remote_status: { path: '/api/remote/status' },
  channels: {},
  device_icons: {},
  pcap: { binary: true },
  wifi: {},
  day: {},
  sync: {},
  remote: {},
  doctor: {},
  ins: { response: 'insights' },
  perf: {},
  history: { queued: true },
  ins_archive: {},
  update: { response: 'update' },
} as const satisfies Record<string, Policy>
export type Query = keyof typeof reads

// The allowed commands and their wire and refresh policies are one exhaustive table.
const writes: Record<Command['op'], Policy> = {
  ...apWrites,
  // admin.request binds adguard_connection credentials to the checked HTTPS route.
  ...settingsWrites,
  ...vpnWrites,
  ...syncWrites,
  ...channelWrites,
  // admin.request requires the route selected when confirming the capture.
  capture: {},
  // admin.command allows remote jobs only on the local route. A remote
  // connection must never be used to disable its own access path.
  remote_connect: { path: '/api/remote/connect', job: 'remote' },
  remote_disconnect: { path: '/api/remote/disconnect', job: 'remote' },
  remote_verify: { path: '/api/remote/verify', job: 'remote' },
  mobile_invite: { response: 'invite', effect: 'none' },
  geo_update: {},
  dns_provider: {},
  erase_history: { effect: 'erase' },
  mobile_revoke: {},
  rename: {},
  block: {},
  unblock: {},
  device_privacy: {},
  vpn_device: {},
  features: {},
  update_check: { response: 'update', effect: 'none' },
  // admin.command rechecks the confirmed version and permission to install on
  // this route immediately before POST. The router accepts no version argument.
  update_install: { response: 'install', effect: 'none' },
  adblock: {},
  adblock_update: {},
  adblock_allow: {},
  adblock_deny: {},
  wifi_save: { response: 'rooms' },
  wifi_del: { response: 'rooms' },
}
export function commandPolicy(op: Command['op']): Policy {
  if (!Object.hasOwn(writes, op)) throw new RequestError(unavailable)
  return writes[op]
}
export function queryPolicy(op: Query): Policy {
  if (!Object.hasOwn(reads, op)) throw new RequestError(unavailable)
  return reads[op]
}

function reason(policy: Policy, code: unknown) {
  if (typeof code !== 'string') return
  if (policy.errors && Object.hasOwn(policy.errors, code)) return policy.errors[code]
  if (Object.hasOwn(errors, code)) return errors[code]
}

export function accept(policy: Policy, write: boolean, status: number, raw: unknown): unknown {
  const data = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : undefined
  const response = policy.response
  if (response === 'insights' && status === 404 && data?.error === 'no insights yet')
    return { days: {}, out: [] }
  if (
    response === 'update' &&
    status === 200 &&
    typeof data?.current === 'string' &&
    typeof data.newer === 'boolean' &&
    typeof data.status === 'string' &&
    (!data.error || data.status === 'error')
  )
    return data
  if (response === 'save' || response === 'test' || response === 'remove') {
    if (status === 200 && !data?.error && data?.ok === false) {
      if (response === 'test') return data
      if (response === 'save' && data.need_consent === 'sync_migrate')
        return { ok: false, need_consent: 'sync_migrate' }
    }
    if (status === 400 || data?.ok === false)
      throw new RequestError(
        reason(policy, data?.error) ??
          reason(policy, data?.detail) ??
          'The router declined the destination settings. Check the address and credentials.',
      )
  }
  if (status !== 200 || !data || data.error) {
    const message = reason(policy, data?.error)
    if (message) throw new RequestError(message)
    if (status === 401 || status === 403) throw new RequestError('Sign in to the dashboard again.')
    if (status === 400) throw new RequestError('The router declined this request. Check your settings.')
    if (write) throw new Unconfirmed()
    throw new RequestError('The router could not provide these details.')
  }
  if (!write) return data
  switch (response) {
    case 'invite':
      if (typeof data.code !== 'string' || !/^[a-f0-9]{32}$/.test(data.code)) throw new Unconfirmed()
      return { code: data.code }
    case 'update':
      throw new RequestError(errors.update_failed)
    case 'install':
      if (typeof data.id !== 'string' || !data.id) throw new Unconfirmed()
      break
    case 'rooms':
      if (data.rooms == null) throw new Unconfirmed()
      return data
  }
  if (data.ok !== true) throw new Unconfirmed()
  return data
}
