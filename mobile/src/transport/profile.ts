export const priority = ['local', 'tailscale', 'cloudflare'] as const
export type Via = (typeof priority)[number]
export type Addresses = Partial<Record<Via, string>>
export type Credential =
  | { access: 'admin'; key: string }
  | { access: 'readonly'; tokens: Record<string, string> }
export type Profile = Addresses & { credential: Credential }
export type LegacyProfile = Addresses & { key: string; paired?: boolean; pairedKeys?: Record<string, string> }

export function isPairingKey(key: string) {
  return /^m\.[a-f0-9]{32}\.[a-f0-9]{64}$/.test(key)
}

export function isReadOnly(profile?: Profile) {
  return profile?.credential.access === 'readonly'
}

// Old builds stored the last token twice. A per-origin map is authoritative,
// even when empty. Never fall back to a token belonging to another address.
export function credentialOf(profile: LegacyProfile): Credential {
  if (profile.pairedKeys) return { access: 'readonly', tokens: profile.pairedKeys }
  const key = profile.key.replace(/\s/g, '')
  if (!profile.paired && !isPairingKey(key.toLowerCase())) return { access: 'admin', key }
  const tokens: Record<string, string> = {}
  for (const via of priority) {
    const address = profile[via]
    if (address) tokens[address] = key
  }
  return { access: 'readonly', tokens }
}
