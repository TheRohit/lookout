import { Pressable, View } from 'react-native'
import { router } from 'expo-router'
import { AppIcon, Label, s, usePalette } from '@/ui/core'
import { MaterialMenu } from '@/ui/material-menu'
export type NetworkHeading = { title: string; back?: () => void }

// Android form sheets do not render native-stack toolbar items.
export function NetworkHeader({ title, back }: NetworkHeading) {
  const p = usePalette()
  return (
    <View style={[s.row, { gap: 8 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={back ? 'Back to networks' : 'Close'}
        style={{ alignItems: 'center', justifyContent: 'center', width: 48, height: 48 }}
        android_ripple={{ color: p.rule, borderless: true }}
        onPress={back ?? (() => router.back())}
      >
        <AppIcon
          name={back ? { ios: 'chevron.left', android: 'arrow_back' } : { ios: 'xmark', android: 'close' }}
          size={24}
        />
      </Pressable>
      <Label
        accessibilityRole="header"
        numberOfLines={1}
        style={{ fontSize: 21, lineHeight: 28, fontWeight: '500', flex: 1 }}
      >
        {title}
      </Label>
      {!back && (
        <MaterialMenu
          label="Add network"
          options={['Scan pairing code', 'Enter address and key'] as const}
          change={(v) => router.push(v === 'Scan pairing code' ? '/scan' : '/connect')}
        />
      )}
    </View>
  )
}
