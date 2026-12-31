import { Stack, router } from 'expo-router'

export function Close({ back, label }: { back?: () => void; label?: string }) {
  const close = back ?? (() => router.back())
  const title = label ?? (back ? 'Edit' : 'Cancel')
  return (
    <Stack.Toolbar placement="left">
      {process.env.EXPO_OS === 'ios' ? (
        <Stack.Toolbar.Button
          accessibilityLabel={title}
          icon={back ? 'chevron.left' : 'xmark'}
          onPress={close}
        />
      ) : (
        <Stack.Toolbar.Button onPress={close}>{title}</Stack.Toolbar.Button>
      )}
    </Stack.Toolbar>
  )
}
