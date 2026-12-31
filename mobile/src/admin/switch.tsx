import { Host, Switch } from '@expo/ui'
import { View } from 'react-native'
import { Label, s } from '@/ui/core'

export type ToggleProps = {
  title: string
  detail: string
  value: boolean
  enabled: boolean
  change: (value: boolean) => void
}
export default function Setting({ title, detail, value, enabled, change }: ToggleProps) {
  return (
    <View style={[s.row, s.inset]}>
      <View style={{ flex: 1, gap: 4 }}>
        <Label>{title}</Label>
        <Label muted>{detail}</Label>
      </View>
      <Host matchContents>
        <Switch value={value} disabled={!enabled} onValueChange={change} />
      </Host>
    </View>
  )
}
