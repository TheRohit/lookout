import { Host, Toggle, Text } from '@expo/ui/swift-ui'
import { disabled, foregroundStyle, tint } from '@expo/ui/swift-ui/modifiers'
import { View } from 'react-native'
import { s, usePalette } from '@/ui/core'
import type { ToggleProps } from './switch'

export default function Setting({ title, detail, value, enabled, change }: ToggleProps) {
  const p = usePalette()
  return (
    <View style={s.inset}>
      <Host matchContents={{ vertical: true }}>
        <Toggle
          isOn={value}
          onIsOnChange={(next) => {
            if (next !== value && enabled) change(next)
          }}
          modifiers={[tint(p.blue), disabled(!enabled)]}
        >
          <Text>{title}</Text>
          <Text modifiers={[foregroundStyle(p.secondary)]}>{detail}</Text>
        </Toggle>
      </Host>
    </View>
  )
}
