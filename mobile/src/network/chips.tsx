import { Pressable, ScrollView } from 'react-native'
import { Label, usePalette } from '@/ui/core'
export function Chips({
  labels,
  value,
  change,
}: {
  preferMenu?: boolean
  labels: string[]
  value: string
  change: (label: string) => void
}) {
  const p = usePalette()
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
      {labels.map((label) => (
        <Pressable
          key={label}
          accessibilityRole="button"
          accessibilityState={{ selected: value === label }}
          hitSlop={3}
          onPress={() => change(label)}
          style={({ pressed }) => ({
            paddingHorizontal: 15,
            paddingVertical: 9,
            borderRadius: 8,
            backgroundColor: value === label ? p.ink : p.surface,
            opacity: pressed ? 0.65 : 1,
          })}
        >
          <Label
            style={{ fontWeight: '600', fontSize: 15, lineHeight: 21, color: value === label ? p.bg : p.ink }}
          >
            {label}
          </Label>
        </Pressable>
      ))}
    </ScrollView>
  )
}
