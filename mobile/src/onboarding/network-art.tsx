import { useMemo } from 'react'
import { View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { usePalette } from '@/ui/core'

// Coordinates are relative to the middle of the dot grid. The brackets and
// lower-case L use the same pitch as the surrounding dots.
function inMark(x: number, y: number) {
  const column = Math.abs(x)
  const row = Math.abs(y)
  const brackets = (column === 6 && row <= 5) || (row === 5 && column >= 4 && column <= 6)
  const stem = (x === 0 && y >= -4 && y <= 3) || (x === -1 && y === -4)
  return brackets || stem || (y === 4 && (x === 1 || x === 2))
}

// Batch by opacity so that the entire illustration needs only ten native
// paths. Build it once on first use, independent of window size and theme.
function dotPaths() {
  const layers = Array<string>(9).fill('')
  for (let y = -9; y <= 9; y++) {
    for (let x = -23; x <= 23; x++) {
      const solid = inMark(x, y)
      const level = solid ? 9 : Math.round(8 * (1 - (x / 23) ** 2 - (y / 10.4) ** 2))
      if (level < 1) continue
      const r = solid ? 2.72 : 1.28
      const arc = `a${r} ${r} 0 1 0 `
      layers[level - 1] +=
        `M${(x * 6.2 - r).toFixed(2)} ${(y * 6.2).toFixed(1)}${arc}${2 * r} 0${arc}${-2 * r} 0Z`
    }
  }
  return layers
}

export default function NetworkArt({ width }: { width: number }) {
  const { ink } = usePalette()
  const layers = useMemo(dotPaths, [])
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
    >
      <Svg width={width} height={(width * 166) / 320} viewBox="-160 -83 320 166">
        {layers.map((d, index) => (
          <Path key={index} d={d} fill={ink} fillOpacity={index === 8 ? 1 : (index + 1) * 0.04} />
        ))}
        <Path
          d="M-43 -61H-53Q-67 -61 -67 -47V-37M43 -61H53Q67 -61 67 -47V-37M-43 61H-53Q-67 61 -67 47V37M43 61H53Q67 61 67 47V37"
          stroke={ink}
          strokeWidth={3.8}
          strokeLinecap="round"
          fill="none"
        />
      </Svg>
    </View>
  )
}
