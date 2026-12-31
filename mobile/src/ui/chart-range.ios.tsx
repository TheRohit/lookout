import { Host, Picker, Text } from '@expo/ui/swift-ui'
import { usePalette } from './core'
import { frame, pickerStyle, tag, tint } from '@expo/ui/swift-ui/modifiers'
import type { Range } from '@/model'
const values = { now: 'Live', h1: 'Last hour', d1: '24 hours', w1: '7 days', m1: '30 days' }

export default function RangeMenu({
  value,
  choose,
}: {
  value: 'now' | Range
  choose: (v: Range | 'now') => void
}) {
  const p = usePalette()
  return (
    <Host matchContents>
      <Picker
        label="Time range"
        selection={value}
        onSelectionChange={choose}
        modifiers={[pickerStyle('menu'), tint(p.ink), frame({ minHeight: 44 })]}
      >
        {(Object.keys(values) as (Range | 'now')[]).map((v) => (
          <Text key={v} modifiers={[tag(v)]}>
            {values[v]}
          </Text>
        ))}
      </Picker>
    </Host>
  )
}
