import { Pressable, View } from 'react-native'
import { Label, s, AppIcon, usePalette } from './core'

export default function Action({
  title,
  press,
  destructive = false,
  detail,
  selected = false,
}: {
  title: string
  press: () => void
  destructive?: boolean
  detail?: string
  selected?: boolean
}) {
  const p = usePalette()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={press}
      style={({ pressed }) => [s.row, s.inset, { minHeight: 50, opacity: pressed ? 0.55 : 1 }]}
    >
      <View style={{ flex: 1, gap: 4 }}>
        <Label style={{ color: destructive ? p.bad : p.ink }}>{title}</Label>
        {detail && <Label muted>{detail}</Label>}
      </View>
      {selected && <AppIcon name={{ ios: 'checkmark', android: 'check' }} color={p.ink} />}
    </Pressable>
  )
}
