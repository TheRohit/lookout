import type { Via } from '../transport/index.ts'

export const routes = ['local', 'tailscale', 'cloudflare'] as const
export const option = {
  local: {
    tab: 'Wi-Fi',
    label: 'Local address',
    hint: '192.168.1.1:8080',
    help: 'Use the address you open on your home Wi-Fi. A private IP without a port uses HTTP on port 8080.',
    error: 'Enter your local dashboard address, such as 192.168.1.1:8080. Remove everything after the port.',
    icon: { ios: 'wifi', android: 'wifi' },
  },
  tailscale: {
    tab: 'VPN',
    label: 'Private VPN',
    hint: 'router.example.ts.net',
    help: 'Connect this phone to your private VPN. Copy its HTTPS address from Remote access on the dashboard.',
    error: 'Use the secure dashboard address ending in .ts.net from Remote access.',
    icon: { ios: 'lock.shield', android: 'vpn_lock' },
  },
  cloudflare: {
    tab: 'Tunnel',
    label: 'Protected tunnel',
    hint: 'home.example.com',
    help: 'Use your protected dashboard hostname. You’ll sign in through your browser. Keep the tunnel token on the router.',
    error: 'Enter your protected hostname, such as home.example.com, without a path or port.',
    icon: { ios: 'globe', android: 'public' },
  },
} as const

export type Draft = Record<Via, string> & { name: string; key: string }
export type FormProps = {
  initial: Draft
  editing: boolean
  initialVia: Via
  submit: (draft: Draft, via: Via) => void
}

// A previously typed, now hidden address must never receive an access key.
export function visibleDraft(draft: Draft, via: Via, all: boolean): Draft {
  if (all) return draft
  return { name: draft.name, key: draft.key, local: '', tailscale: '', cloudflare: '', [via]: draft[via] }
}
export function hasAlternates(draft: Draft, via: Via) {
  return routes.some((route) => route !== via && draft[route].trim() !== '')
}
