import { Image, Pressable, ScrollView } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router, usePathname } from 'expo-router'
import { AppIcon, Label, usePalette } from './core'

export const destinations = [
  ['/', 'Home', require('../icons/tabs/dash.png')],
  ['/devices', 'Devices', require('../icons/tabs/clients.png')],
  ['/wifi', 'Wi-Fi', require('../icons/tabs/radios.png')],
  ['/insights', 'Insights', require('../icons/tabs/ins.png')],
  ['/more', 'More', null],
] as const

export function TabRail() {
  const p = usePalette()
  const path = usePathname()
  const insets = useSafeAreaInsets()
  return (
    <ScrollView
      accessibilityRole="tablist"
      style={{
        flexGrow: 0,
        width: 96 + insets.left,
        backgroundColor: p.surface,
      }}
      contentContainerStyle={{
        paddingTop: insets.top + 16,
        paddingBottom: insets.bottom + 16,
        paddingLeft: insets.left + 8,
        paddingRight: 8,
        gap: 8,
        alignItems: 'center',
      }}
    >
      {destinations.map(([href, title, image]) => {
        const active = href === path
        const color = active ? p.ink : p.secondary
        return (
          <Pressable
            key={href}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => router.navigate(href)}
            android_ripple={{ color: p.rule }}
            style={{
              width: 80,
              borderRadius: 18,
              overflow: 'hidden',
              alignItems: 'center',
              paddingVertical: 9,
              gap: 5,
              backgroundColor: active ? p.soft : undefined,
            }}
          >
            {image ? (
              <Image source={image} style={{ width: 24, height: 24, tintColor: color }} />
            ) : (
              <AppIcon name={{ ios: 'ellipsis', android: 'more_horiz' }} size={24} color={color} />
            )}
            <Label style={{ fontSize: 13, lineHeight: 18, color, fontWeight: active ? '600' : '400' }}>
              {title}
            </Label>
          </Pressable>
        )
      })}
    </ScrollView>
  )
}
