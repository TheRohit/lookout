import { historyStorage } from './settings-command.ts'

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
