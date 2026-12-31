import { fetch } from 'expo/fetch'
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import { openAuthSessionAsync } from 'expo-web-browser'
import { createAccess } from './oauth'

export const { signIn, accessToken, signOut } = createAccess({
  request: fetch,
  random: async () =>
    Array.from(await Crypto.getRandomBytesAsync(32), (byte) => byte.toString(16).padStart(2, '0')).join(''),
  sha256Base64: (text) =>
    Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text, {
      encoding: Crypto.CryptoEncoding.BASE64,
    }),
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
