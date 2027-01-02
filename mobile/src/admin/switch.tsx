import { Host, Switch } from '@expo/ui/jetpack-compose'
import { Pressable, View } from 'react-native'
import { Label, s, touch, usePalette } from '@/ui/core'

export type ToggleProps = {
  title: string
  detail: string
  value: boolean
  enabled: boolean
  change: (value: boolean) => void
}
// The whole row is the switch, so TalkBack reads the title with the state.
// The Material control only draws it, in the dashboard's colors.
export default function Setting({ title, detail, value, enabled, change }: ToggleProps) {
  const p = usePalette()
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={title}
      accessibilityHint={detail}
      accessibilityState={{ checked: value, disabled: !enabled }}
      disabled={!enabled}
      onPress={() => change(!value)}
      android_ripple={{ color: p.press }}
      style={[s.row, s.inset, { minHeight: touch }]}
    >
      <View style={{ flex: 1, gap: 4 }}>
        <Label style={enabled ? undefined : { color: p.tertiary }}>{title}</Label>
        <Label muted>{detail}</Label>
      </View>
      <View importantForAccessibility="no-hide-descendants" pointerEvents="none">
        <Host matchContents>
          <Switch
            value={value}
            enabled={enabled}
            colors={{
              checkedTrackColor: p.blue,
              checkedBorderColor: p.blue,
              checkedThumbColor: '#FFFFFF',
              uncheckedTrackColor: p.soft,
              uncheckedBorderColor: p.tertiary,
              uncheckedThumbColor: p.tertiary,
              disabledCheckedTrackColor: p.mutedPlot,
              disabledCheckedBorderColor: p.mutedPlot,
              disabledCheckedThumbColor: p.surface,
              disabledUncheckedTrackColor: p.soft,
              disabledUncheckedBorderColor: p.mutedPlot,
              disabledUncheckedThumbColor: p.mutedPlot,
            }}
          />
        </Host>
      </View>
    </Pressable>
  )
}
