import { normalizeOrigin, type Via } from '../transport/index.ts'

export const routes = ['local', 'tailscale', 'cloudflare'] as const
const tailscale = 'Tailscale'
const cloudflare = 'Cloudflare Tunnel'
export const option = {
  local: {
    tab: 'Wi-Fi',
    label: 'Local address',
    title: 'Home Wi-Fi',
    detail: 'On the same network as your router',
    hint: 'https://router.home.arpa',
    help: 'Join your home Wi-Fi and use the same address you open in your browser.',
    error: 'Use your dashboard address without a path, for example https://router.home.arpa.',
    icon: { ios: 'wifi', android: 'wifi' },
  },
  tailscale: {
    tab: tailscale,
    label: tailscale,
    title: tailscale,
    detail: 'Use your .ts.net address',
    hint: 'router.example.ts.net',
    help: 'Connect to the same Tailscale network as your router. Paste the .ts.net address from Remote access.',
    error: 'Use the secure dashboard address ending in .ts.net from Remote access.',
    icon: { ios: 'lock.shield', android: 'vpn_lock' },
  },
  cloudflare: {
    tab: cloudflare,
    label: cloudflare,
    title: cloudflare,
    detail: 'Sign in through your browser',
    hint: 'home.example.com',
    help: 'Enter the dashboard address protected by Cloudflare Access. Sign in through your browser to finish connecting.',
    error: 'Enter your protected hostname, such as home.example.com, without a path or port.',
    icon: { ios: 'globe', android: 'public' },
  },
} as const

export type Draft = Record<Via, string> & { name: string; key: string }
// A previously typed, now hidden address must never receive an access key.
export function visibleDraft(draft: Draft, via: Via, all: boolean): Draft {
  if (all) return draft
  return { name: draft.name, key: draft.key, local: '', tailscale: '', cloudflare: '', [via]: draft[via] }
}
export function hasAlternates(draft: Draft, via: Via) {
  return routes.some((route) => route !== via && draft[route].trim() !== '')
}

// Only new, single HTTPS destinations qualify for inline confirmation.
// Keep this decision identical for the button label and the actual submission.
export function directDestination(draft: Draft, via: Via, editing: boolean) {
  if (editing || hasAlternates(draft, via)) return
  try {
    const address = normalizeOrigin(via, draft[via])
    if (address.startsWith('https://')) return address
  } catch {
    // A partially typed address is not a submission error yet.
  }
}

// Switching tabs during an edit must expose the original address. Once a
// backup is entered it stays visible until the user explicitly clears it.
export function formState(draft: Draft, via: Via, editing: boolean, all: boolean) {
  const lockedOpen = (editing || all) && hasAlternates(draft, via)
  const expanded = all || lockedOpen
  const visible = visibleDraft(draft, via, expanded)
  const direct = directDestination(visible, via, editing)
  const review = editing || lockedOpen || (via === 'local' && !!draft.local.trim() && !direct)
  const action = review ? 'Review network' : via === 'cloudflare' ? 'Sign in and connect' : 'Connect'
  return { visible, expanded, lockedOpen, direct, action }
}

// A pasted page link can supply a dashboard host, never a credential. Discard
// the page, query and fragment before they reach the draft. Don't rewrite a
// partially typed address, ambiguous authority, or unsupported destination.
export function pastedAddress(via: Via, value: string) {
  const match = /^(https?:\/\/[^/\\?#\s]+)[/?#][^\\\s]*$/i.exec(value.trim())
  if (!match) return value
  try {
    return normalizeOrigin(via, match[1])
  } catch {
    return value
  }
}

export function fieldIssue(
  draft: Draft,
  via: Via,
  canKeepKey: boolean,
): { field: keyof Draft; message: string } | undefined {
  for (const path of [via, ...routes.filter((route) => route !== via)]) {
    if (path !== via && !draft[path].trim()) continue
    try {
      normalizeOrigin(path, draft[path])
    } catch {
      return { field: path, message: option[path].error }
    }
  }
  if (!canKeepKey && !draft.key.trim()) return { field: 'key', message: 'Enter your dashboard access key.' }
  if (draft.key.trim().length > 256) return { field: 'key', message: 'The access key is too long.' }
}
