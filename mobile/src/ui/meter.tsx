import { useState } from 'react'
import { View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { usePalette } from './core'
import { meterTicks } from './ticks'

// The adjacent label carries the exact reading, including on screen readers.
export function Meter({ ratio, tint, compact = false }: { ratio: number; tint?: string; compact?: boolean }) {
  const p = usePalette()
  const [width, measure] = useState(0)
  const { height, stroke, active, rest } = meterTicks(width, ratio, compact)
  return (
    <View
      pointerEvents="none"
      aria-hidden
      onLayout={(e) => measure(e.nativeEvent.layout.width)}
      style={{ height, alignSelf: 'stretch', overflow: 'hidden' }}
    >
      {width > 0 && (
        <Svg width={width} height={height}>
          {!!rest && <Path d={rest} stroke={p.tickTrack} strokeWidth={stroke} strokeLinecap="round" />}
          {!!active && <Path d={active} stroke={tint ?? p.plot} strokeWidth={stroke} strokeLinecap="round" />}
        </Svg>
      )}
    </View>
  )
}
