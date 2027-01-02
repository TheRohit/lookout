import { Host, HStack, Image, Menu, Picker, Spacer, Text } from '@expo/ui/swift-ui'
import { accessibilityLabel, frame, padding, pickerStyle, tag, tint } from '@expo/ui/swift-ui/modifiers'
import { usePalette } from './core'
import type { AppearanceMenuProps } from './appearance-menu'

export function AppearanceMenu({ options, value, change }: AppearanceMenuProps) {
  const p = usePalette()
  return (
    <Host matchContents={{ vertical: true }}>
      <Menu
        modifiers={[tint(p.ink), accessibilityLabel('Appearance, ' + value)]}
        label={
          <HStack spacing={12} modifiers={[frame({ minHeight: 52 }), padding({ horizontal: 16 })]}>
            <Image systemName="circle.lefthalf.filled" size={21} modifiers={[frame({ width: 26 })]} />
            <Text>Appearance</Text>
            <Spacer />
            <HStack spacing={5}>
              <Text>{value}</Text>
              <Image systemName="chevron.up.chevron.down" size={12} />
            </HStack>
          </HStack>
        }
      >
        <Picker selection={value} onSelectionChange={change} modifiers={[pickerStyle('inline')]}>
          {options.map((option) => (
            <Text key={option} modifiers={[tag(option)]}>
              {option}
            </Text>
          ))}
        </Picker>
      </Menu>
    </Host>
  )
}
