import { Stack, router } from 'expo-router'
import { Pressable } from 'react-native'
import { AppIcon, touch, usePalette } from '@/ui/core'

export function Close({ back, label }: { back?: () => void; label?: string }) {
  const close = back ?? (() => router.back())
  const title = label ?? (back ? 'Edit' : 'Cancel')
  const p = usePalette()
  if (process.env.EXPO_OS === 'android') {
    return (
      <Stack.Toolbar placement="left" asChild>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={title}
          onPress={close}
          style={{ width: touch, height: touch, alignItems: 'center', justifyContent: 'center' }}
          android_ripple={{ color: p.press, borderless: true }}
        >
          <AppIcon
            name={back ? { ios: 'chevron.left', android: 'arrow_back' } : { ios: 'xmark', android: 'close' }}
            size={24}
          />
        </Pressable>
      </Stack.Toolbar>
    )
  }
  return (
    <Stack.Toolbar placement="left">
      <Stack.Toolbar.Button
        accessibilityLabel={title}
        icon={back ? 'chevron.left' : 'xmark'}
        onPress={close}
      />
    </Stack.Toolbar>
  )
}
