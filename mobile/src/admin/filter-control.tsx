import { Host, Picker } from '@expo/ui'
import { filters, type FilterProps } from './filter'
export default function DeviceFilter({ value, change }: FilterProps) {
  return (
    <Host matchContents>
      <Picker selectedValue={value} onValueChange={change} accessibilityLabel="Filter devices">
        {filters.map((name) => (
          <Picker.Item key={name} value={name} label={name} />
        ))}
      </Picker>
    </Host>
  )
}
