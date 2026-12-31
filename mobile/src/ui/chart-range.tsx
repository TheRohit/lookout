import { Host, Picker } from '@expo/ui'
import type { Range } from '@/model'

export default function RangeMenu({
  value,
  choose,
}: {
  value: 'now' | Range
  choose: (v: Range | 'now') => void
}) {
  return (
    <Host matchContents>
      <Picker selectedValue={value} onValueChange={choose} accessibilityLabel="Time range">
        <Picker.Item value="now" label="Live" />
        <Picker.Item value="h1" label="Last hour" />
        <Picker.Item value="d1" label="24 hours" />
        <Picker.Item value="w1" label="7 days" />
        <Picker.Item value="m1" label="30 days" />
      </Picker>
    </Host>
  )
}
