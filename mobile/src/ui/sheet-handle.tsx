import { router } from 'expo-router'
import { Platform, Pressable, View } from 'react-native'
import { AppIcon, usePalette } from './core'
export function SheetHandle({ close }: { close?: boolean }) {
  const p = usePalette()
  if (Platform.OS !== 'android') return null
  return (
    <View
      style={{
        backgroundColor: p.sheet,
        height: close ? 48 : 24,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <View style={{ width: 32, height: 4, borderRadius: 2, backgroundColor: p.tertiary }} />
      {close && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={() => router.back()}
          style={{
            position: 'absolute',
            left: 8,
            width: 48,
            height: 48,
            alignItems: 'center',
            justifyContent: 'center',
          }}
          android_ripple={{ color: p.rule, borderless: true }}
        >
          <AppIcon name={{ ios: 'xmark', android: 'close' }} size={24} />
        </Pressable>
      )}
    </View>
  )
}
