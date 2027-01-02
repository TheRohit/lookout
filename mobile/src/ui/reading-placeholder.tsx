import { useEffect } from 'react'
import { View, type DimensionValue } from 'react-native'
import { useIsFocused } from 'expo-router'
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  ReduceMotion,
} from 'react-native-reanimated'
import { s, usePalette } from './core'
import { Columns } from './panes'

function Block({ width = '100%', height = 14 }: { width?: DimensionValue; height?: number }) {
  const p = usePalette()
  return <View style={{ backgroundColor: p.tickTrack, borderRadius: 6, width, height }} />
}

function List({ count }: { count: number }) {
  const p = usePalette()
  return (
    <View style={[s.group, { backgroundColor: p.surface, paddingHorizontal: 16 }]}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[s.row, { minHeight: 70 }]}>
          <Block width={32} height={32} />
          <View style={{ gap: 9, flex: 1 }}>
            <Block width={i % 2 ? '38%' : '52%'} />
            <Block width="68%" height={10} />
          </View>
        </View>
      ))}
    </View>
  )
}

export function ReadingPlaceholder({ page }: { page?: string }) {
  const focused = useIsFocused()
  const opacity = useSharedValue(1)
  useEffect(() => {
    if (!focused) return
    opacity.value = withRepeat(withTiming(0.58, { duration: 950 }), -1, true, undefined, ReduceMotion.System)
    return () => cancelAnimation(opacity)
  }, [focused, opacity])
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }))
  const home = page === 'Home'
  const plot = home || page === 'Insights' || page === 'Wi-Fi'
  return (
    <Animated.View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={page ? 'Loading ' + page : 'Loading reading'}
      style={style}
    >
      <Columns
        first={
          <View style={{ gap: 22, paddingTop: 12 }}>
            <Block width={home ? '55%' : '42%'} height={23} />
            {plot && <Block width={home ? '68%' : '100%'} height={home ? 14 : 34} />}
            {home && (
              <View style={s.row}>
                {[0, 1].map((i) => (
                  <View key={i} style={{ flex: 1, gap: 12 }}>
                    <Block width="56%" />
                    <Block width="78%" height={36} />
                  </View>
                ))}
              </View>
            )}
            {plot ? <Block height={154} /> : <List count={page === 'Devices' ? 6 : 3} />}
            {home && (
              <View style={[s.row, { justifyContent: 'space-between' }]}>
                <Block width="35%" />
                <Block width="39%" />
              </View>
            )}
          </View>
        }
        second={
          plot && (
            <>
              <Block width="40%" height={21} />
              <List count={3} />
            </>
          )
        }
      />
    </Animated.View>
  )
}
