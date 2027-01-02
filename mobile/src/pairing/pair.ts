import { exchange, ExchangeError, type ClientOptions } from '../transport/exchange.ts'
import { isReadOnly, isPairingKey } from '../transport/profile.ts'
import { normalizeOrigin, type Via } from '../transport/index.ts'
import type { Library, Network } from '../connection/profiles.ts'

export type Invitation = { lookout: 1; origin: string; via: Via; code: string }

export function pairedNetwork({ items, selected }: Library, { via, origin }: Invitation) {
  const matches = items.filter((network) => isReadOnly(network) && network[via] === origin)
  // Several homes can have the same private IP. Never pick one arbitrarily.
  return matches.length === 1 ? matches[0] : matches.find((network) => network.id === selected)
}

export function withPairing(
  item: Network,
  { via, origin }: Invitation,
  token: string,
): Network {
  const tokens = item.credential.access === 'readonly' ? { ...item.credential.tokens } : {}
  const old = item[via]
  if (old) delete tokens[old]
  tokens[origin] = token
  return { ...item, [via]: origin, credential: { access: 'readonly', tokens } }
}

const messages = {
  invalid: 'Scan the pairing code shown in your Lookout dashboard.',
  wifi: 'Connect to the router’s Wi-Fi before pairing.',
  access: 'Sign in to the remote dashboard to pair this device.',
  expired: 'This code expired or has already been used. Get a new code on the dashboard.',
  storage: 'The router couldn’t save this device. Check the router’s storage and get a new code.',
  connection: 'Couldn’t finish pairing. Check the connection and scan a new code.',
  cancelled: 'Pairing cancelled.',
}

export class PairingError extends Error {
  readonly code: keyof typeof messages
  constructor(code: keyof typeof messages) {
    super(messages[code])
    this.code = code
  }
}

// A scan is untrusted input. Never follow a URL from a general-purpose QR or
// let it supply other routes, an existing credential or a callback.
export function parsePairing(text: string): Invitation {
  if (text.length > 1024) throw new PairingError('invalid')
  try {
    const data = JSON.parse(text)
    if (
      data?.lookout === 1 &&
      Object.keys(data).length === 4 &&
      ['local', 'cloudflare', 'tailscale'].includes(data.via) &&
      typeof data.code === 'string' &&
      /^[a-f0-9]{32}$/.test(data.code) &&
      typeof data.origin === 'string' &&
      /^https?:\/\//.test(data.origin) &&
      data.origin === normalizeOrigin(data.via, data.origin)
    ) {
      return data
    }
  } catch {
    // Parser errors can contain the scanned code. Only return the safe message below.
  }
  throw new PairingError('invalid')
}

// This request consumes the invitation. No retries, redirects or route switching.
export async function redeem(
  invitation: Invitation,
  options: { request: ClientOptions['fetch']; wifi: boolean; token?: string | null; signal: AbortSignal },
): Promise<string> {
  const { via, origin, code } = invitation
  const { signal, request, token } = options
  if (signal.aborted) throw new PairingError('cancelled')
  if (via === 'local' && !options.wifi) throw new PairingError('wifi')
  try {
    const {
      response: { status },
      data,
    } = await exchange(
      { via, origin, request, token, signal, timeout: 12000 },
      ({ send }) => send('/api/x?op=mobile_pair', JSON.stringify({ code })),
    )
    if (signal.aborted) throw new PairingError('cancelled')
    if (status === 401 && data?.error === 'code') throw new PairingError('expired')
    if (via === 'cloudflare' && (status === 401 || status === 403)) throw new PairingError('access')
    if (status === 503 && data?.error === 'storage') throw new PairingError('storage')
    if (status !== 200 || typeof data?.key !== 'string' || !isPairingKey(data.key))
      throw new PairingError('connection')
    return data.key
  } catch (error) {
    if (signal.aborted) throw new PairingError('cancelled')
    if (error instanceof ExchangeError && error.code === 'access') throw new PairingError('access')
    if (error instanceof PairingError) throw error
    throw new PairingError('connection')
  }
}
