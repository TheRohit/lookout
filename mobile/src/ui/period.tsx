import { Host, Picker } from '@expo/ui'
import type { Range } from '@/model'
export default function Period({ value, onChange }: { value: Range; onChange: (range: Range) => void }) {
  return (
    <Host matchContents>
      <Picker selectedValue={value} onValueChange={onChange} accessibilityLabel="Time range">
        <Picker.Item label="Last hour" value="h1" />
        <Picker.Item label="Last 24 hours" value="d1" />
        <Picker.Item label="Last 7 days" value="w1" />
        <Picker.Item label="Last 30 days" value="m1" />
      </Picker>
    </Host>
  )
}
