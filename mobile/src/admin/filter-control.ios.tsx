import { Host, Picker, Text } from '@expo/ui/swift-ui'
import { frame, pickerStyle, tag, tint } from '@expo/ui/swift-ui/modifiers'
import { usePalette } from '@/ui/core'
import { filters, type FilterProps } from './filter'

export default function DeviceFilter({ value, change }: FilterProps) {
  const p = usePalette()
  return (
    <Host matchContents>
      <Picker
        label="Filter devices"
        selection={value}
        onSelectionChange={change}
        modifiers={[pickerStyle('menu'), tint(p.ink), frame({ minHeight: 44 })]}
      >
        {filters.map((name) => (
          <Text key={name} modifiers={[tag(name)]}>
            {name === 'All' ? 'All devices' : name}
          </Text>
        ))}
      </Picker>
    </Host>
  )
}
