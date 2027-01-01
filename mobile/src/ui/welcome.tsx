import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import { AppIcon, Label, Line, s, Surface, usePalette } from '@/ui/core'
import NetworkArt from '@/onboarding/network-art'
import { option, routes } from '@/onboarding/routes'
import { RouteMark } from '@/onboarding/services'
import Primary from './primary'

export default function Welcome() {
  const p = usePalette()
  const insets = useSafeAreaInsets()
  const window = useWindowDimensions()
  const width = window.width - insets.left - insets.right
  const height = window.height - insets.top - insets.bottom
  const split = width >= 760 && width >= height && window.fontScale < 1.35
  const gutter = width < 380 ? 16 : 24
  const compact = height < 725 || window.fontScale > 1.25
  const titleSize = split || width >= 600 ? 36 : width < 380 ? 25 : 28
  const artWidth = split
    ? Math.min(496, (width - gutter * 2 - 44) / 2, height * 0.78)
    : Math.min(width - gutter * 2, 430, Math.max(144, ((height - 490) * 1.45) / window.fontScale))

  return (
    <ScrollView
      style={{ backgroundColor: p.bg }}
      contentInsetAdjustmentBehavior="never"
      contentContainerStyle={{
        flexGrow: 1,
        flexDirection: split ? 'row' : 'column',
        justifyContent: 'center',
        alignItems: 'center',
        paddingLeft: insets.left + gutter,
        paddingRight: insets.right + gutter,
        paddingTop: insets.top + 16,
        paddingBottom: insets.bottom + 20,
        gap: split ? 44 : compact ? 20 : 32,
      }}
    >
      <View style={{ width: split ? artWidth : '100%', alignItems: 'center', gap: compact ? 6 : 10 }}>
        <NetworkArt width={artWidth} />
        <Label
          accessibilityRole="header"
          style={{
            fontSize: titleSize,
            lineHeight: Math.ceil(titleSize * 1.3),
            textAlign: 'center',
            fontWeight: '700',
            letterSpacing: -1,
          }}
        >
          Connect to Lookout
        </Label>
        <Label
          muted
          style={{ fontSize: compact ? 15 : 16, lineHeight: compact ? 20 : 22, textAlign: 'center' }}
        >
          Scan a code or use your access key.
        </Label>
      </View>
      <View style={{ flexShrink: split ? 1 : 0, width: '100%', maxWidth: 420, gap: compact ? 18 : 26 }}>
        <View style={{ gap: 8 }}>
          <Primary title="Scan pairing code" icon="qrcode.viewfinder" press={() => router.push('/scan')} />
          <Label muted style={{ textAlign: 'center' }}>
            For read-only access, choose Pair phone in Remote access on your dashboard.
          </Label>
        </View>
        <View style={{ gap: 10 }}>
          <Label accessibilityRole="header" style={{ fontWeight: '600' }}>
            Manage with an access key
          </Label>
          <Surface>
            {routes.map((via, index) => (
              <View key={via}>
                {index > 0 && <Line inset={62} />}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push({ pathname: '/connect', params: { via } })}
                  style={({ pressed }) => [
                    s.row,
                    s.inset,
                    { paddingVertical: compact ? 10 : 13, backgroundColor: pressed ? p.press : undefined },
                  ]}
                >
                  <RouteMark via={via} size={34} />
                  <View style={{ flex: 1, gap: 4 }}>
                    <Label style={{ fontWeight: '500' }}>{option[via].title}</Label>
                    <Label muted>{option[via].detail}</Label>
                  </View>
                  <AppIcon
                    name={{ ios: 'chevron.right', android: 'chevron_right' }}
                    size={17}
                    color={p.secondary}
                  />
                </Pressable>
              </View>
            ))}
          </Surface>
        </View>
      </View>
    </ScrollView>
  )
}
