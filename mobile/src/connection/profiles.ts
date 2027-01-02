import * as SecureStore from 'expo-secure-store'
import { randomUUID } from 'expo-crypto'
import { normalizeOrigin, type Profile } from '@/transport'
import { credentialOf, priority, type LegacyProfile, type Addresses } from '../transport/profile.ts'
import { readingCache, removeReading } from './reading-cache'
import { signOut } from '@/access'

export type Network = Profile & { id: string; name: string }
export type Library = { items: Network[]; selected?: string }
const index = 'lookout.networks.1'
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }

// ids are storage references, in library order. Legacy references were profile IDs.
// A changed profile gets a fresh reference, so readers see one complete generation.
type Index = { revision?: string; ids: string[]; selected?: string; garbage?: string[]; signOut?: string[] }
const prefix = 'lookout.network.'
const record = (ref: string) => prefix + ref
const caches = new WeakMap<Network, ReturnType<typeof readingCache>>()
export const cacheFor = (network: Network) => caches.get(network)
async function readIndex(): Promise<Index> {
  const raw = await SecureStore.getItemAsync(index)
  return raw ? JSON.parse(raw) : { ids: [] }
}
function writeIndex(value: Index) {
  return SecureStore.setItemAsync(index, JSON.stringify(value), options)
}

// Only delete data outside the live index. Keep the retry list on disk if interrupted.
async function cleanup(saved: Index, clearJournal: boolean) {
  if (!saved.garbage?.length && !saved.signOut?.length) return
  const results = await Promise.allSettled([
    ...(saved.garbage ?? []).map(async (key) => {
      await SecureStore.deleteItemAsync(key)
      if (key.startsWith(prefix)) removeReading(key.slice(prefix.length))
    }),
    ...(saved.signOut ?? []).map((origin) => signOut(origin)),
  ])
  if (clearJournal && results.every((r) => r.status === 'fulfilled'))
    await writeIndex({ revision: saved.revision, ids: saved.ids, selected: saved.selected })
}

// A rendered list is a snapshot, never permission to replace the current list.
const versions = new WeakMap<Library, string | undefined>()
function published(library: Library, saved: Index) {
  library.items.forEach((item, i) => {
    if (!caches.has(item)) caches.set(item, readingCache(saved.ids[i]))
  })
  versions.set(library, saved.revision)
  return library
}

let generation = 0
export async function load(current: () => boolean = () => true): Promise<Library> {
  const started = ++generation
  const saved = await readIndex()
  const { ids, selected } = saved
  const items = await Promise.all(
    ids.map(async (id) => {
      const item = await SecureStore.getItemAsync(record(id))
      if (!item) throw Error('A saved network could not be opened.')
      const stored: Network | (LegacyProfile & { id: string; name: string }) = JSON.parse(item)
      if ('credential' in stored) return stored
      const { key, paired, pairedKeys, ...network } = stored
      return { ...network, credential: credentialOf(stored) }
    }),
  )
  // A timed-out read can finish after a retry. It must never write an old
  // index over a newer save. The next save compacts the cleanup journal.
  if (current() && started === generation && !saving && (saved.garbage?.length || saved.signOut?.length)) {
    const latest = await readIndex()
    if (current() && started === generation && !saving && latest.revision === saved.revision)
      await cleanup(latest, false)
  }
  // Earlier builds could leave the sample selected without a corresponding saved profile.
  return published({ items, selected: selected === 'demo' ? items[0]?.id : selected }, saved)
}

export function prepare(fields: Addresses & { name: string; key: string }, existing?: Network): Network {
  const name = fields.name.trim() || 'Home'
  const key = fields.key.trim()
  const addresses: Addresses = {}
  for (const via of priority) {
    const address = fields[via]?.trim()
    if (address) addresses[via] = normalizeOrigin(via, address)
  }
  if (!Object.keys(addresses).length) throw Error('Enter at least one address.')
  if (existing && !key) {
    if (priority.some((via) => addresses[via] !== existing[via]))
      throw Error('Enter the dashboard key to use a new address, or pair again from that address.')
    return { ...existing, name }
  }
  if (!key) throw Error('Enter the access key from your router.')
  if (key.length > 256) throw Error('The access key is too long.')
  const credential = credentialOf({ ...addresses, key })
  if (credential.access === 'readonly') {
    if (existing?.credential.access === 'readonly')
      throw Error('Enter the dashboard key to replace a paired connection.')
    if (Object.keys(addresses).length !== 1)
      throw Error('Enter one address for this pairing key. Pair other addresses separately.')
  }
  return { name, id: existing?.id ?? randomUUID(), ...addresses, credential }
}

export type Change = { put: Network } | { select: string } | { remove: string }

function changed(previous: Library, change: Change): Library {
  const { items, selected } = previous
  if ('put' in change) {
    const item = change.put
    const index = items.findIndex((n) => n.id === item.id)
    const next = items.slice()
    next[index < 0 ? next.length : index] = item
    return { items: next, selected: item.id }
  }
  const id = 'remove' in change ? change.remove : change.select
  if (!items.some((n) => n.id === id)) throw Error('This network is no longer saved.')
  if ('select' in change) return { items, selected: id }
  const remaining = items.filter((n) => n.id !== id)
  return { items: remaining, selected: selected === id ? remaining[0]?.id : selected }
}

let saving = false
export async function save(previous: Library, change: Change): Promise<Library> {
  if (saving) throw Error('Please wait for the previous change.')
  generation++
  saving = true
  try {
    const unavailable = () => {
      throw Error('Couldn’t save your networks. Unlock your device and try again.')
    }
    const saved = await readIndex().catch(unavailable)
    if (
      !versions.has(previous) ||
      saved.revision !== versions.get(previous) ||
      saved.ids.length !== previous.items.length
    )
      throw Error('Networks changed. Reopen this screen before saving.')
    const next = changed(previous, change)
    return await persist(saved, previous, next, change).catch(unavailable)
  } finally {
    saving = false
  }
}

async function persist(saved: Index, previous: Library, next: Library, change: Change) {
  const refs = new Map(previous.items.map((item, i) => [item.id, saved.ids[i]]))
  const staged = new Map<string, Network>()
  const ids = next.items.map((item) => {
    const ref = refs.get(item.id)
    if (ref && !('put' in change && change.put.id === item.id)) return ref
    const fresh = randomUUID()
    staged.set(record(fresh), item)
    return fresh
  })
  const live = new Set(ids)
  const garbage = new Set(saved.garbage)
  const origins = new Set(saved.signOut)
  for (const ref of saved.ids) if (!live.has(ref)) garbage.add(record(ref))
  for (const old of previous.items) {
    if (!next.items.some((n) => n.id === old.id)) garbage.add('lookout.map.home.' + old.id)
    if (old.cloudflare) origins.add(old.cloudflare)
  }
  for (const item of next.items) if (item.cloudflare) origins.delete(item.cloudflare)

  // Journal staged keys before writing secrets. A crash before the swap leaves
  // the previous generation usable and staged keys eligible for cleanup.
  if (staged.size) {
    await writeIndex({ ...saved, garbage: [...(saved.garbage ?? []), ...staged.keys()] })
    for (const [key, item] of staged) await SecureStore.setItemAsync(key, JSON.stringify(item), options)
  }
  const committed = {
    revision: randomUUID(),
    ids,
    selected: next.selected,
    garbage: [...garbage],
    signOut: [...origins],
  }
  await writeIndex(committed)
  previous.items.forEach((item, i) => {
    if (!live.has(saved.ids[i])) {
      caches.get(item)?.retire()
      caches.delete(item)
    }
  })
  // The index swap committed the change. Cleanup cannot roll it back.
  await cleanup(committed, true).catch(() => {
    // The committed index already contains everything needed to retry.
  })
  return published(next, committed)
}
