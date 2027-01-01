import { fetch } from 'expo/fetch'
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import { openAuthSessionAsync } from 'expo-web-browser'
import { Platform } from 'react-native'
import { createAccess } from './oauth'
import { associated, createSetup, returnUrl, supported } from './setup'

const pkce = {
  random: async () =>
    Array.from(await Crypto.getRandomBytesAsync(32), (byte) => byte.toString(16).padStart(2, '0')).join(''),
  sha256Base64: (text: string) =>
    Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text, {
      encoding: Crypto.CryptoEncoding.BASE64,
    }),
}

export const { signIn, accessToken, signOut } = createAccess({
  ...pkce,
  request: fetch,
  async openBrowser(url, redirect) {
    const result = await openAuthSessionAsync(url, redirect)
    return result.type === 'success' ? result.url : null
  },
  read: SecureStore.getItemAsync,
  write: (key, value) =>
    SecureStore.setItemAsync(key, value, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    }),
  remove: SecureStore.deleteItemAsync,
})

// Require the HTTPS callback API on iOS. Android receives an app link.
// Both platforms must pass the exact callback and state checks in setup.
export const setupTunnel = createSetup({
  ...pkce,
  request: fetch,
  async openBrowser(url, redirect) {
    if (__DEV__ || !supported(Platform.OS, Platform.Version) || redirect !== returnUrl) return null
    const result = await openAuthSessionAsync(url, redirect, {
      preferUniversalLinks: true,
      preferEphemeralSession: true,
    })
    return result.type === 'success' ? result.url : null
  },
})

export async function setupAvailable(signal: AbortSignal) {
  const ios = Platform.OS === 'ios'
  if (__DEV__ || !supported(Platform.OS, Platform.Version) || signal.aborted) return false
  // Skip the automated option until the release association is published.
  // The OS is responsible for verifying the binary against that association.
  const file = ios ? 'apple-app-site-association' : 'assetlinks.json'
  const abort = new AbortController()
  const cancel = () => abort.abort()
  signal.addEventListener('abort', cancel)
  const timer = setTimeout(cancel, 4000)
  try {
    const response = await fetch(new URL(returnUrl).origin + '/.well-known/' + file, {
      credentials: 'omit',
      redirect: 'error',
      signal: abort.signal,
    })
    if (!response.ok || signal.aborted) return false
    const data = await response.json()
    return !abort.signal.aborted && associated(ios, data)
  } catch {
    return false
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
  }
}
