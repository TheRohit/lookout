import { Host, Picker, Text } from '@expo/ui/swift-ui'
import { pickerStyle, tag } from '@expo/ui/swift-ui/modifiers'
import type { Range } from '@/model'

export default function Period({ value, onChange }: { value: Range; onChange: (range: Range) => void }) {
  return (
    <Host matchContents={{ vertical: true }}>
      <Picker
        label="Time range"
        selection={value}
        onSelectionChange={onChange}
        modifiers={[pickerStyle('segmented')]}
      >
        <Text modifiers={[tag('h1')]}>1h</Text>
        <Text modifiers={[tag('d1')]}>24h</Text>
        <Text modifiers={[tag('w1')]}>7d</Text>
        <Text modifiers={[tag('m1')]}>30d</Text>
      </Picker>
    </Host>
  )
}
