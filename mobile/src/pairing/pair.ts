import { normalizeOrigin, type Via } from '../transport/index.ts'
import type { Library, Network } from '../connection/profiles.ts'

export type Invitation = { lookout: 1; origin: string; via: Via; code: string }

export function pairedNetwork({ items, selected }: Library, { via, origin }: Invitation) {
  const matches = items.filter((network) => network.paired && network[via] === origin)
  // Several homes can have the same private IP. Never pick one arbitrarily.
  return matches.length === 1 ? matches[0] : matches.find((network) => network.id === selected)
}

export function withPairing(library: Library, item: Network): Library {
  const paired = { ...item, paired: true }
  const items = library.items.some((saved) => saved.id === item.id)
    ? library.items.map((saved) => (saved.id === item.id ? paired : saved))
    : [...library.items, paired]
  return { items, selected: item.id }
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

type Request = (
  url: string,
  init: {
    method: 'POST'
    headers: Record<string, string>
    body: string
    credentials: 'omit'
    redirect: 'manual'
    signal: AbortSignal
  },
) => Promise<Pick<Response, 'status' | 'headers' | 'json'>>

// This request consumes the invitation. No retries, redirects or route switching.
export async function redeem(
  invitation: Invitation,
  options: { request: Request; wifi: boolean; token?: string | null; signal: AbortSignal },
): Promise<string> {
  const { via, origin, code } = invitation
  const { signal, request, token } = options
  if (signal.aborted) throw new PairingError('cancelled')
  if (via === 'local' && !options.wifi) throw new PairingError('wifi')
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  }
  if (via === 'cloudflare') {
    if (!token || /\s/.test(token)) throw new PairingError('access')
    headers.Authorization = `Bearer ${token}`
  }
  const controller = new AbortController()
  const cancel = () => controller.abort()
  signal.addEventListener('abort', cancel)
  const timeout = setTimeout(cancel, 12000)
  try {
    const response = await request(origin + '/api/x?op=mobile_pair', {
      method: 'POST',
      headers,
      body: JSON.stringify({ code }),
      credentials: 'omit',
      redirect: 'manual',
      signal: controller.signal,
    })
    const { status } = response
    const html = response.headers.get('content-type')?.toLowerCase().includes('text/html')
    if (via === 'cloudflare' && ((status >= 300 && status < 400) || (html && status < 500))) {
      throw new PairingError('access')
    }
    const data = await response.json().catch(() => null)
    if (status === 401 && data?.error === 'code') throw new PairingError('expired')
    if (via === 'cloudflare' && (status === 401 || status === 403)) throw new PairingError('access')
    if (status === 503 && data?.error === 'storage') throw new PairingError('storage')
    if (
      status !== 200 ||
      typeof data?.key !== 'string' ||
      !/^m\.[a-f0-9]{32}\.[a-f0-9]{64}$/.test(data.key) ||
      controller.signal.aborted
    )
      throw new PairingError('connection')
    return data.key
  } catch (error) {
    if (signal.aborted) throw new PairingError('cancelled')
    if (error instanceof PairingError) throw error
    throw new PairingError('connection')
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort', cancel)
  }
}
