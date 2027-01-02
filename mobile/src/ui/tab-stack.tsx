import { PaneLayout } from './panes'
import { Stack } from 'expo-router/stack'
import { Platform, useColorScheme, StyleSheet, View, useWindowDimensions } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import { usePalette } from './core'

// The native bar floats over the scroll view. Keep the outer margins quiet
// while text passes behind it, without intercepting a swipe or a tap.
function ScrollEdge() {
  const { height, width } = useWindowDimensions()
  const p = usePalette()
  if (Platform.OS !== 'ios' || width >= 768 || width > height) return null
  return (
    <View pointerEvents="none" style={styles.edge}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id="tabEdge" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={p.bg} stopOpacity={0} />
            <Stop offset="0.24" stopColor={p.bg} stopOpacity={1} />
            <Stop offset="1" stopColor={p.bg} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#tabEdge)" />
      </Svg>
    </View>
  )
}
const styles = StyleSheet.create({
  edge: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 104 },
})
export default function TabStack() {
  const p = usePalette()
  return (
    <PaneLayout>
      <Stack
        screenOptions={{
          statusBarStyle: useColorScheme() === 'dark' ? 'light' : 'dark',
          // Keep large titles on the canvas and shield the collapsed toolbar
          // from text and artwork as they scroll underneath it.
          headerStyle: { backgroundColor: p.bg },
          headerLargeStyle: { backgroundColor: 'transparent' },
          scrollEdgeEffects: { top: 'soft', bottom: 'soft' },
          headerShadowVisible: false,
          headerLargeTitleShadowVisible: false,
          contentStyle: { backgroundColor: p.bg },
        }}
      />
      <ScrollEdge />
    </PaneLayout>
  )
}
