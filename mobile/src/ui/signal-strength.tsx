import { View } from 'react-native'
import { dbm, signalQuality } from './measurements'
import { Label, s, usePalette } from './core'

export function SignalStrength({ value }: { value: number }) {
  const p = usePalette()
  const quality = signalQuality(value)
  const active = { Excellent: 4, Good: 3, Weak: 2, Poor: 1 }[quality]
  const color = active <= 2 ? p.amber : p.ink
  return (
    <View style={[s.row, { gap: 7 }]} accessible accessibilityLabel={quality + ' signal, ' + dbm(value)}>
      <View style={{ gap: 2, flexDirection: 'row', alignItems: 'flex-end' }}>
        {[4, 7, 10, 13].map((height, index) => (
          <View
            key={height}
            style={{ width: 3, height, borderRadius: 1, backgroundColor: index < active ? color : p.rule }}
          />
        ))}
      </View>
      <Label style={{ fontSize: 14, fontVariant: ['tabular-nums'], color }}>{dbm(value)}</Label>
    </View>
  )
}
