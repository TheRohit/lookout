import { Host, Button, Label, Text } from '@expo/ui/swift-ui'
import { usePalette } from './core'
import { tint, buttonStyle, controlSize, frame, disabled, font } from '@expo/ui/swift-ui/modifiers'
import { Platform } from 'react-native'
import type { PrimaryProps } from './primary'

const glass = Number.parseInt(String(Platform.Version)) >= 26
const content = [
  font({ textStyle: 'body', weight: 'semibold' }),
  frame({ maxWidth: Infinity, minHeight: 26 }),
]
export default function Primary({ title, press, busy = false, secondary = false, icon }: PrimaryProps) {
  const p = usePalette()
  return (
    <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
      <Button
        onPress={press}
        modifiers={[
          controlSize('large'),
          tint(secondary ? p.ink : p.blue),
          buttonStyle(
            secondary ? (glass ? 'glass' : 'bordered') : glass ? 'glassProminent' : 'borderedProminent',
          ),
          disabled(busy),
        ]}
      >
        {icon ? (
          <Label title={title} systemImage={icon} modifiers={content} />
        ) : (
          <Text modifiers={content}>{title}</Text>
        )}
      </Button>
    </Host>
  )
}
