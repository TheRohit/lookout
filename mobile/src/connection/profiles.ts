import * as SecureStore from 'expo-secure-store'
import { randomUUID } from 'expo-crypto'
import { normalizeOrigin, type Profile } from '@/transport'
import { signOut } from '@/access'

export type Network = Profile & { id: string; name: string }
export type Library = { items: Network[]; selected?: string }
export const demo: Network = { id: 'demo', name: 'Demo network', key: '' }
const index = 'lookout.networks.1'
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }

export async function load(): Promise<Library> {
  const saved = await SecureStore.getItemAsync(index)
  if (!saved) return { items: [] }
  const { ids, selected } = JSON.parse(saved) as { ids: string[]; selected?: string }
  const items = await Promise.all(
    ids.map(async (id) => {
      const item = await SecureStore.getItemAsync('lookout.network.' + id)
      if (!item) throw Error('A saved network could not be opened.')
      return JSON.parse(item) as Network
    }),
  )
  // Earlier builds could leave the sample selected without a corresponding saved profile.
  return { items, selected: selected === demo.id ? items[0]?.id : selected }
}

export function prepare(fields: Profile & { name: string }, id = randomUUID()): Network {
  const name = fields.name.trim() || 'Home'
  const key = fields.key.trim()
  if (!key) throw Error('Enter the access key from your router.')
  if (key.length > 256) throw Error('The access key is too long.')
  const result: Network = { name, id, key }
  for (const via of ['local', 'tailscale', 'cloudflare'] as const) {
    const address = fields[via]?.trim()
    if (address) result[via] = normalizeOrigin(via, address)
  }
  if (!result.local && !result.tailscale && !result.cloudflare) throw Error('Enter at least one address.')
  return result
}

export async function save(next: Library, previous: Library) {
  for (const item of next.items) {
    if (!previous.items.includes(item)) {
      await SecureStore.setItemAsync('lookout.network.' + item.id, JSON.stringify(item), options)
    }
  }
  await SecureStore.setItemAsync(
    index,
    JSON.stringify({ ids: next.items.map((n) => n.id), selected: next.selected }),
    options,
  )
  for (const old of previous.items) {
    if (!next.items.some((n) => n.id === old.id)) {
      await SecureStore.deleteItemAsync('lookout.network.' + old.id)
      await SecureStore.deleteItemAsync('lookout.map.home.' + old.id)
    }
    if (old.cloudflare && !next.items.some((n) => n.cloudflare === old.cloudflare))
      await signOut(old.cloudflare)
  }
}
