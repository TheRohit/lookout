import type { Via } from '../transport/index.ts'

export type BlockerAction =
  | { action: 'status' | 'disconnect' }
  | { action: 'connect'; url: string; user: string; password: string }
export type SettingsCommand =
  | { op: 'reset_all'; body: Record<string, never> }
  | { op: 'adguard_connection'; via: Via; body: BlockerAction }

export const settingsErrors: Record<string, string> = {
  adguard_invalid: 'Check the server address and make sure setup is complete.',
  adguard_binding: 'Use an HTTPS address or let the server listen on 127.0.0.1.',
  adguard_auth: 'Sign-in failed. Check the username and password before trying again.',
  adguard_wait: 'Too many sign-in attempts. Wait 15 minutes before trying again.',
  adguard_large: 'The server returned too much data to check its lists.',
  adguard_redirect: 'Enter the server’s final address, without a redirect.',
  adguard_unreachable: 'The router can’t reach the server. Check the address and port.',
  adguard_tls: 'Check that the certificate matches the address and the router trusts it.',
  adguard_no_curl: 'The router needs curl to check an HTTPS address.',
  adguard_storage: 'The router couldn’t read or save this connection. Check its storage.',
  adguard_unsupported: 'This router can’t connect to an external blocker.',
  adguard_busy: 'Another change is in progress. Try again shortly.',
  adguard_internal: 'The router couldn’t finish the check. Try again shortly.',
  'Cloud sync is sending. Try again in a moment.': 'Cloud sync is sending. Try again in a moment.',
  'Wait for a fresh device list and try again.': 'Wait for a fresh device list and try again.',
  'Some history could not be erased. Check storage and try again.':
    'Some history couldn’t be erased. Check router storage and try again.',
  'Reconnect history storage before erasing history.': 'Reconnect the history drive before erasing history.',
}
export const settingsWrites = {
  adguard_connection: { errors: settingsErrors, effect: 'none' },
  reset_all: { errors: settingsErrors, effect: 'erase' },
} as const

// Keep form validation aligned with router/lib/lookout/adguard_http.lua. The
// router alone resolves names, pins their private address and checks the TLS peer.
export function blockerAddress(url: string) {
  if (url.length > 270) return false
  const match = /^(https?):\/\/([a-z0-9.-]+)(?::(\d{1,5}))?\/?$/i.exec(url)
  if (!match) return false
  const host = match[2].toLowerCase(),
    port = match[3]
  if (port && (+port === 0 || +port > 65535)) return false
  if (match[1].toLowerCase() === 'http') return !!port && (host === '127.0.0.1' || host === 'localhost')
  const parts = host.split('.')
  if (host.length > 253 || parts.some((s) => !s || s.length > 63 || s.startsWith('-') || s.endsWith('-')))
    return false
  if (!parts.every((s) => /^(?:\d+|0x[0-9a-f]*)$/.test(s))) return true
  if (parts.length !== 4 || !parts.every((s) => /^(?:0|[1-9]\d{0,2})$/.test(s) && +s <= 255)) return false
  const [a, b] = parts.map(Number)
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

export function credentialIssue(url: string, user: string, password: string) {
  if (!blockerAddress(url))
    return 'Use a private HTTPS address or http://127.0.0.1 with a port. Leave out paths.'
  if (!!user !== !!password || (!user && /^https:/i.test(url))) return 'Enter both the username and password.'
  if (user.includes(':') || /[\x00-\x1f\x7f]/.test(user + password))
    return 'Remove control characters and any colon in the username.'
  const encoder = new TextEncoder()
  if (encoder.encode(user).length > 128 || encoder.encode(password).length > 512)
    return 'Use up to 128 bytes for the username and 512 for the password.'
  return ''
}

const states = ['absent', 'detected', 'connected', 'unavailable', 'managed', 'unsupported', 'interrupted']
const count = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null

// Keep only fields intended for display. Never echo credentials, API error text or rules.
export function blockerStatus(value: unknown) {
  const raw = value as Record<string, unknown> | null
  if (raw?.ok !== true || typeof raw.state !== 'string' || !states.includes(raw.state))
    throw new Error('Couldn’t confirm the connection. Check again.')
  return {
    state: raw.state,
    url: typeof raw.url === 'string' && blockerAddress(raw.url) ? raw.url : '',
    reason:
      typeof raw.reason === 'string' && Object.hasOwn(settingsErrors, raw.reason)
        ? settingsErrors[raw.reason]
        : '',
    authPaused: raw.reason === 'adguard_auth',
    version: typeof raw.version === 'string' && /^v?\d[\w.+-]{0,60}$/.test(raw.version) ? raw.version : '',
    protection: typeof raw.protection === 'boolean' ? raw.protection : null,
    filtering: typeof raw.filtering === 'boolean' ? raw.filtering : null,
    lists: count(raw.lists),
    rules: count(raw.rules),
  }
}

export function historyStorage(value: unknown) {
  if (!Array.isArray(value)) return null
  const disk = value.find((drive) => drive?.role === 'data')
  if (!disk) return null
  const mode = disk.mode || disk.tier
  const free = count(disk.free_bytes),
    total = count(disk.total_bytes)
  const fallback = disk.fallback === true
  return {
    medium:
      fallback || mode === 'ram'
        ? 'Memory'
        : mode === 'usb'
          ? 'USB drive'
          : mode === 'flash'
            ? 'Router storage'
            : 'Local storage',
    days: count(disk.history_days),
    fallback,
    free: !fallback && free != null && total && free <= total ? free : null,
  }
}
