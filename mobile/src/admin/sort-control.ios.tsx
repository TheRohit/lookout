import { Host, Picker, Text } from '@expo/ui/swift-ui'
import { frame, pickerStyle, tag, tint } from '@expo/ui/swift-ui/modifiers'
import { usePalette } from '@/ui/core'
import { sorts } from './filter'
import type { SortProps } from './sort-control'

export default function SortControl({ labels, value, change }: SortProps) {
  const p = usePalette()
  return (
    <Host matchContents>
      <Picker
        label="Sort devices"
        selection={value}
        onSelectionChange={change}
        modifiers={[pickerStyle('menu'), tint(p.ink), frame({ minHeight: 44 })]}
      >
        {sorts.map((sort) => (
          <Text key={sort} modifiers={[tag(sort)]}>
            {labels[sort]}
          </Text>
        ))}
      </Picker>
    </Host>
  )
}
