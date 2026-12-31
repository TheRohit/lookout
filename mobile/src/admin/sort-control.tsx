import { Alert, Pressable } from 'react-native'
import { AppIcon, Label, s, usePalette } from '@/ui/core'
import { sorts, type Sort } from './filter'

export type SortProps = {
  title: string
  labels: Record<Sort, string>
  value: Sort
  change: (sort: Sort) => void
}

export default function SortControl({ title, labels, value, change }: SortProps) {
  const p = usePalette()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={'Sort by ' + value}
      onPress={() =>
        Alert.alert(
          'Sort devices',
          undefined,
          sorts.map((sort) => ({ text: labels[sort], onPress: () => change(sort) })),
          { cancelable: true },
        )
      }
      style={[s.row, { gap: 5, minHeight: 44 }]}
    >
      <AppIcon name={{ ios: 'arrow.up.arrow.down', android: 'sort' }} size={15} />
      <Label muted style={{ color: p.ink, fontWeight: '600' }}>
        {title}
      </Label>
    </Pressable>
  )
}
