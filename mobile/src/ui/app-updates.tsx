import { useState } from 'react'
import { Alert, Linking, Platform } from 'react-native'
import { fetch } from 'expo/fetch'
import { checkForUpdateAsync, fetchUpdateAsync, isEnabled, useUpdates } from 'expo-updates'
import { Row } from '@/admin/controls'
import { newerBuild } from './app-version'
import { expo } from '../../app.json'

export const appUpdatesEnabled = isEnabled

export function AppUpdates() {
  const { isUpdatePending, isChecking, isDownloading } = useUpdates()
  const [checking, setChecking] = useState(false)
  const busy = checking || isChecking || isDownloading

  async function check() {
    if (busy) return
    setChecking(true)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 10000)
    try {
      const response = await fetch(expo.updates.url + '/latest/' + Platform.OS, {
        signal: controller.signal,
        credentials: 'omit',
        redirect: 'error',
      })
      if (!response.ok) throw Error()
      const version = (await response.text()).trim()
      if (newerBuild(version, expo.version)) {
        const file = Platform.OS === 'android' ? 'apk' : 'ipa'
        const url =
          'https://github.com/TheRohit/lookout/releases/download/mobile-v' + version + '/Lookout.' + file
        Alert.alert(
          'Lookout ' + version + ' is available',
          file === 'apk'
            ? 'Open the downloaded APK to update the app. Keep your existing installation.'
            : 'Sign and install the new IPA from your computer using the same account and app identifier.',
          [
            { text: 'Later', style: 'cancel' },
            {
              text: 'Download ' + file.toUpperCase(),
              onPress: () =>
                void Linking.openURL(url).catch(() => Alert.alert('Couldn’t open the download.')),
            },
          ],
        )
        return
      }
      if (isUpdatePending) return
      if ((await checkForUpdateAsync()).isAvailable) {
        await fetchUpdateAsync()
      } else {
        Alert.alert('The mobile app is up to date.')
      }
    } catch {
      Alert.alert('Couldn’t check for app updates. Try again later.')
    } finally {
      clearTimeout(timer)
      setChecking(false)
    }
  }
  return (
    <Row
      icon={{ ios: 'arrow.triangle.2.circlepath', android: 'sync' }}
      title={isDownloading ? 'Downloading update…' : busy ? 'Checking for updates…' : 'App updates'}
      value={expo.version}
      detail={isUpdatePending ? 'An update is ready. Close and reopen Lookout to use it.' : undefined}
      disabled={busy}
      onPress={check}
    />
  )
}
