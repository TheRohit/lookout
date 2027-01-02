import { createContext, useContext, useState, type ReactNode } from 'react'
import { View, useWindowDimensions, type LayoutChangeEvent } from 'react-native'
import { canSplit, columnGap, columnWidth } from './adaptive'

export const PaneWidth = createContext(0)
export function usePaneMeasurement() {
  const [width, setWidth] = useState(0)
  function onLayout(e: LayoutChangeEvent) {
    setWidth(e.nativeEvent.layout.width)
  }
  return { width, onLayout }
}

export function PaneLayout({ children }: { children: ReactNode }) {
  const { width, onLayout } = usePaneMeasurement()
  return (
    <View style={{ flex: 1 }} onLayout={onLayout}>
      <PaneWidth.Provider value={width}>{children}</PaneWidth.Provider>
    </View>
  )
}

export function useSplit() {
  const width = useContext(PaneWidth)
  const { fontScale } = useWindowDimensions()
  return canSplit(width, fontScale)
}

// Controls size themselves for one column, not the whole tablet window.
export function usePaneDimensions() {
  const viewport = useWindowDimensions()
  const width = useContext(PaneWidth)
  const split = useSplit()
  // Consumers expect a screen width and account for their own 16 pt insets.
  const pane = columnWidth(width)
  return {
    fontScale: viewport.fontScale,
    width: split ? pane + 32 : width,
    portraitTablet: split && viewport.height > viewport.width,
  }
}

// Stack the same two groups on phones, preserving state when the window resizes.
export function Columns({ first, second }: { first: ReactNode; second: ReactNode }) {
  const width = useContext(PaneWidth)
  const wide = useSplit()
  if (!first) return second
  // Don't let a chart measured before rotation push the other pane off screen.
  const style = { width: wide ? columnWidth(width) : undefined, flexShrink: 1, gap: 22 }
  return (
    <View style={{ flexDirection: wide ? 'row' : 'column', gap: wide ? columnGap : 22 }}>
      <View style={style}>{first}</View>
      <View style={style}>{second}</View>
    </View>
  )
}
