import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync } from 'expo-crypto'
import { File, Paths } from 'expo-file-system'
import * as SecureStore from 'expo-secure-store'
import type { Device, Snapshot } from '../model/index.ts'
import type { ReadingCache } from './session.ts'

const keyName = 'lookout.readings.key.1'
const limit = 512 * 1024
const day = 86400000
const encoder = new TextEncoder()
let opening: Promise<AESEncryptionKey> | undefined

async function openKey() {
  const saved = await SecureStore.getItemAsync(keyName)
  if (saved) return AESEncryptionKey.import(saved, 'base64')
  const key = await AESEncryptionKey.generate()
  await SecureStore.setItemAsync(keyName, await key.encoded('base64'), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  })
  return key
}

// A profile switch can overlap first use. Only one caller may provision the key.
function encryptionKey() {
  return (opening ??= openKey().finally(() => {
    opening = undefined
  }))
}

function summary(d: Device): Device {
  return {
    ...d,
    connections: [],
    apps: [],
    using: undefined,
    dns: undefined,
    forwards: undefined,
    activityHistory: undefined,
    signalHistory: undefined,
  }
}

// Only normalized display data is eligible. Keep detailed activity, domains,
// connections and the administrative allow/deny lists out of the disk copy.
function preview(d: Snapshot): Snapshot {
  const protection = d.admin.protection
  return {
    ...d,
    devices: d.devices.map(summary),
    offline: d.offline.map(summary),
    events: [],
    flows: [],
    roaming: [],
    neighbors: undefined,
    alerts: [],
    admin: { ...d.admin, protection: protection && { ...protection, top: [], deny: [], allow: [] } },
  }
}

function fileFor(ref: string) {
  if (!/^[A-Za-z0-9_-]+$/.test(ref)) throw Error('Invalid network reference')
  return new File(Paths.cache, 'lookout-reading-' + ref)
}

export function removeReading(ref: string) {
  const file = fileFor(ref)
  if (file.exists) file.delete()
}

export function readingCache(ref: string): ReadingCache & { retire(): void } {
  // Authenticate the immutable profile generation and format with the ciphertext.
  const additionalData = encoder.encode('reading-v1-' + ref)
  let revision = 0
  let retired = false
  function clear() {
    revision++
    try {
      removeReading(ref)
    } catch {
      /* The profile journal also retries removal. */
    }
  }
  return {
    retire() {
      retired = true
      clear()
    },
    clear,
    async load() {
      const start = revision
      try {
        const file = fileFor(ref)
        if (retired || !file.exists) return
        if (file.size > limit || file.size < 28) return clear()
        const sealed = AESSealedData.fromCombined(await file.bytes())
        const bytes = await aesDecryptAsync(sealed, await encryptionKey(), { additionalData })
        if (start !== revision) return
        const { saved, snapshot } = JSON.parse(new TextDecoder().decode(bytes))
        const age = Date.now() - saved
        if (!(age >= 0 && age < day) || !Number.isFinite(snapshot?.ts)) return clear()
        return snapshot
      } catch {
        // A cache miss, eviction or locked keychain must never block polling.
        return undefined
      }
    },
    async save(snapshot) {
      if (retired) return
      const start = ++revision
      try {
        const bytes = encoder.encode(JSON.stringify({ saved: Date.now(), snapshot: preview(snapshot) }))
        if (bytes.length + 28 > limit) return clear()
        const sealed = await aesEncryptAsync(bytes, await encryptionKey(), { additionalData })
        const data = await sealed.combined()
        // A revoke, edit or erase can arrive while encryption is in flight.
        if (start === revision) fileFor(ref).writeSync(data)
      } catch {
        // Persistence is optional. Never fall back to plaintext.
      }
    },
  }
}
