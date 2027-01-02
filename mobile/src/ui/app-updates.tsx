import { useState } from 'react'
import { Alert, Linking, Platform } from 'react-native'
import { fetch } from 'expo/fetch'
import { checkForUpdateAsync, fetchUpdateAsync, isEnabled, useUpdates } from 'expo-updates'
import { Row } from '@/admin/controls'
import { checkNative } from './app-version'
import { nativeDownload } from '../../ota/native.mjs'
import { expo } from '../../app.json'

export const appUpdatesEnabled = isEnabled

export function AppUpdates() {
  const { isUpdatePending, isChecking, isDownloading } = useUpdates()
  const [checking, setChecking] = useState(false)
  const busy = checking || isChecking || isDownloading

  async function check() {
    if (busy) return
    setChecking(true)
    try {
      const native = await checkNative(
        (signal) => fetch(expo.updates.url + '/latest/' + Platform.OS, {
          signal,
          credentials: 'omit',
          redirect: 'error',
        }),
        expo.version,
      )
      if (native?.newer) {
        const { version } = native
        const file = Platform.OS === 'android' ? 'apk' : 'ipa'
        const { url } = nativeDownload(Platform.OS, version)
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
      } else if (!native) {
        Alert.alert('Couldn’t check for a new app version. Try again later.')
      } else {
        Alert.alert('The mobile app is up to date.')
      }
    } catch {
      Alert.alert('Couldn’t check for app updates. Try again later.')
    } finally {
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
