import { ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import { Label, usePalette } from '@/ui/core'
import NetworkArt from '@/onboarding/network-art'
import Primary from './primary'

export default function Welcome() {
  const p = usePalette()
  const insets = useSafeAreaInsets()
  return (
    <ScrollView
      style={{ backgroundColor: p.bg }}
      contentInsetAdjustmentBehavior="never"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        flexGrow: 1,
        width: '100%',
        maxWidth: 500,
        alignSelf: 'center',
        paddingHorizontal: 24,
        paddingTop: insets.top + 16,
        paddingBottom: insets.bottom + 14,
        gap: 32,
      }}
    >
      <View style={{ flexGrow: 1, justifyContent: 'center', gap: 25 }}>
        <NetworkArt />
        <View style={{ gap: 10, alignItems: 'center' }}>
          <Label
            accessibilityRole="header"
            style={{
              fontSize: 42,
              lineHeight: 52,
              fontWeight: '700',
              letterSpacing: -1.45,
              textAlign: 'center',
            }}
          >
            Lookout
          </Label>
          <Label muted style={{ fontSize: 19, lineHeight: 26, textAlign: 'center', maxWidth: 345 }}>
            See who’s connected, track traffic and check your Wi-Fi from home or away.
          </Label>
        </View>
      </View>
      <View style={{ gap: 12 }}>
        <Primary
          title="Scan pairing code"
          icon="qrcode.viewfinder"

          press={() => router.push('/scan')}
        />
        <Primary title="Enter address and key" secondary press={() => router.push('/connect')} />
      </View>
    </ScrollView>
  )
}
