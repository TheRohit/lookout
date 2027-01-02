import { historyStorage } from './settings-command.ts'
import { editDemoVpn } from './vpn-command.ts'
import { editDemoAp } from '../network/ap-command.ts'
import type { Command } from '../transport/index.ts'
import type { Device, Snapshot } from '../model/index.ts'

type Protection = {
  on: boolean
  managed: boolean
  busy: boolean
  count: number | null
  updated: number | null
  blocked: number | null
  top: { domain: string; count: number }[]
  deny: string[]
  allow: string[]
}
export type AdminState = {
  storage: ReturnType<typeof historyStorage>
  ownsBlocker: boolean
  protection: Protection | null
  block: boolean
  vpn: boolean
  dns: { provider: 'google' | 'cloudflare' | 'isp' | 'custom'; editable: boolean } | null
  performance: boolean | null
  mapMissing: boolean
  domains: boolean | null
  updates: boolean | null
}
const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
const number = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null)
const flag = (x: unknown) => (typeof x === 'boolean' ? x : null)
const strings = (v: unknown) =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s.length > 0) : []

export function parseAdmin(raw: Record<string, unknown>): AdminState {
  const ap = record(raw.setup).topology === 'ap'
  const caps = record(raw.caps),
    features = record(raw.features),
    ad = record(raw.adblock)
  const up = record(record(raw.dns).upstream)
  const provider = up.provider
  const geo = record(caps.geo)
  const top: Protection['top'] = []
  if (Array.isArray(ad.top))
    for (const row of ad.top) {
      if (!Array.isArray(row) || typeof row[0] !== 'string') continue
      const count = number(row[1])
      if (count != null) top.push({ domain: row[0], count })
    }
  return {
    storage: historyStorage(record(raw.router).storage),
    ownsBlocker: ad.engine === 'adguard' && ad.managed === true,
    block: !ap && record(caps.block).ok === true,
    vpn: !ap && record(caps.vpn).ok === true,
    dns:
      !ap &&
      (provider === 'google' || provider === 'cloudflare' || provider === 'isp' || provider === 'custom')
        ? { provider, editable: up.editable === true }
        : null,
    mapMissing: !ap && geo.ok === false && geo.why === 'geo_db_missing',
    performance: flag(features.performance),
    domains: ap ? null : flag(features.per_device_domains),
    updates: flag(features.update_check),
    protection:
      ap || record(caps.adblock).ok === false || typeof ad.on !== 'boolean'
        ? null
        : {
            on: ad.on,
            managed: ad.managed === true && record(caps.adblock).managed !== false,
            busy: ad.busy === true,
            count: number(ad.count),
            updated: number(ad.updated),
            blocked: number(ad.blocked_today),
            deny: strings(ad.deny),
            allow: strings(ad.allow),
            top,
          },
  }
}

// Apply edits to the in-memory example only. No router address, credentials or
// storage are needed in demo mode.
export function editDemo(previous: Snapshot, command: Command): Snapshot {
  if (
    command.op === 'ap_unlink' ||
    command.op === 'ap_check' ||
    command.op === 'ap_add' ||
    command.op === 'ap_addr' ||
    command.op === 'ap_rename' ||
    command.op === 'ap_remove'
  )
    return editDemoAp(previous, command)
  if (command.op === 'vpn_conn' || command.op === 'vpn_job') return editDemoVpn(previous, command)
  const admin = { ...previous.admin }
  if (command.op === 'dns_provider' && admin.dns?.editable)
    admin.dns = { ...admin.dns, provider: command.body.provider }
  if (command.op === 'vpn_device') {
    const { mac, via } = command.body
    const target = previous.vpn.find((v) => v.id === via)
    const device = previous.devices.find((d) => d.mac === mac) ?? previous.offline.find((d) => d.mac === mac)
    if (!device || !admin.vpn || (via && (!target || ['missing', 'needs_firewall'].includes(target.state))))
      return previous
    const assign = (d: Device) =>
      d === device ? { ...d, tunnelId: target?.id ?? null, vpn: target?.name ?? null } : d
    const devices = previous.devices.map(assign)
    const offline = previous.offline.map(assign)
    const vpn = previous.vpn.map((t) => ({
      ...t,
      count: [...devices, ...offline].filter((d) => d.tunnelId === t.id).length,
    }))
    return { ...previous, devices, offline, vpn }
  }
  const ad = admin.protection
  if (command.op === 'features') {
    admin.performance = command.body.performance ?? admin.performance
    admin.domains = command.body.per_device_domains ?? admin.domains
    admin.updates = command.body.update_check ?? admin.updates
  }
  if (ad) {
    const change = (list: string[], item: string, on: boolean) => [
      ...list.filter((name) => name !== item),
      ...(on ? [item] : []),
    ]
    if (command.op === 'adblock') admin.protection = { ...ad, on: command.body.on }
    if (command.op === 'adblock_update') admin.protection = { ...ad, updated: Math.floor(Date.now() / 1000) }
    if (command.op === 'adblock_allow')
      admin.protection = { ...ad, allow: change(ad.allow, command.body.domain, command.body.allow) }
    if (command.op === 'adblock_deny')
      admin.protection = { ...ad, deny: change(ad.deny, command.body.domain, command.body.block) }
  }
  const update = (d: Device) => {
    if (!('mac' in command.body) || command.body.mac !== d.mac) return d
    switch (command.op) {
      case 'rename':
        return {
          ...d,
          name: command.body.name || d.automaticName,
          customName: command.body.name,
        }
      case 'device_privacy':
        return { ...d, private: command.body.enabled }
      case 'block':
        return { ...d, blocked: true }
      case 'unblock':
        return { ...d, blocked: false }
      default:
        return d
    }
  }
  return { ...previous, admin, devices: previous.devices.map(update), offline: previous.offline.map(update) }
}
