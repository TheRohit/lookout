import { WebGlyph } from '@/icons'
import { Image, View, useWindowDimensions } from 'react-native'
import Svg, { Path, G } from 'react-native-svg'
import { usePalette } from '@/ui/core'

// Dotted paths are wireless. The uninterrupted line is the dashboard connection.
const endpoints = [
  {
    x: 55,
    y: 76,
    icon: 'laptop',
    route: 'M55 76H83Q102 76 112 92L132 124H180',
  },
  {
    x: 141,
    y: 215,
    icon: 'phone',
    route: 'M141 215V197Q141 185 154 176L180 159V124',
  },
  { x: 293, y: 177, icon: 'tv', route: 'M293 177H266Q246 177 237 161L215 124H180' },
  {
    x: 239,
    y: 34,
    icon: 'ap',
    route: 'M239 34V52Q239 66 223 75L180 100V124',
  },
] as const

export default function NetworkArt() {
  const { width, height, fontScale } = useWindowDimensions()
  const p = usePalette()
  const scale = Math.min(width - 40, Math.max(210, height * (fontScale > 1.3 ? 0.34 : 0.48)), 400) / 360
  const center = Math.round(scale * 82)
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={{
        width: 360 * scale,
        height: 248 * scale,
        alignSelf: 'center',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Svg viewBox="0 0 360 248" width="100%" height="100%" style={{ position: 'absolute' }}>
        <G stroke={p.secondary} strokeLinecap="round" fill="none">
          {endpoints.map(({ route, x }, i) => (
            <Path
              key={x}
              d={route}
              strokeWidth={i ? 2.6 : 1.8}
              strokeDasharray={i ? '0.6 6' : undefined}
              opacity={0.74}
            />
          ))}
        </G>
      </Svg>
      {endpoints.map(({ x, y, icon }) => (
        <View
          key={x}
          style={{
            position: 'absolute',
            left: (x - 27) * scale,
            top: (y - 27) * scale,
            width: 54 * scale,
            height: 54 * scale,
            borderRadius: 12 * scale,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: p.surface,
            borderColor: p.rule,
            borderWidth: 1,
          }}
        >
          <WebGlyph name={icon} size={Math.round(26 * scale)} />
        </View>
      ))}
      <Image
        source={require('../../assets/icon.png')}
        style={{ width: center, height: center, borderRadius: center * 0.24, borderCurve: 'continuous' }}
      />
    </View>
  )
}
