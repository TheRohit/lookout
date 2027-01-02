import { readingWidth } from '@/ui/adaptive'
import { PaneWidth, usePaneMeasurement } from './panes'
import { SafeAreaView } from 'react-native-screens/experimental'
import { type ReactNode, useRef, useState } from 'react'
import { I18nManager, Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'
import { Choices } from '@/network/choices'
import { Page } from './connection-state'
import { Label, usePalette } from './core'
import { swipeTarget } from './page-swipe'

// Keep each visited scroll view mounted. This also preserves in-flight controls,
// including a capture countdown, without fetching reports for unopened tabs.
export function TabbedPage({
  tabs,
  label,
  presentation = 'stack',
  header,
}: {
  tabs: Record<string, ReactNode>
  label: string
  presentation?: 'stack' | 'sheet' | 'split'
  header?: ReactNode
}) {
  const p = usePalette()
  const { width, onLayout } = usePaneMeasurement()
  const { width: screenWidth, fontScale } = useWindowDimensions()
  const labels = Object.keys(tabs)
  const [visited, visit] = useState([labels[0]])
  const value = visited.at(-1)!
  const index = labels.indexOf(value)
  const start = useRef<{ x: number; y: number } | null>(null)
  function change(name: string) {
    if (labels.includes(name) && name !== value) visit((old) => [...old.filter((s) => s !== name), name])
  }
  const native =
    Platform.OS === 'ios' &&
    width >= (Math.max(...labels.map((s) => s.length)) * 8 + 24) * labels.length * fontScale + 64
  return (
    <SafeAreaView
      edges={{ top: Platform.OS === 'ios' && presentation !== 'stack' }}
      style={{ flex: 1, backgroundColor: presentation === 'sheet' ? p.sheet : p.bg }}
      onLayout={onLayout}
    >
      <PaneWidth.Provider value={width}>
        {header}
        <View
          style={{
            alignSelf: 'center',
            width: '100%',
            maxWidth: readingWidth,
            paddingHorizontal: 16,
            paddingVertical: native ? 8 : 0,
          }}
        >
          {native ? (
            <Choices labels={labels} label={label} value={value} change={change} />
          ) : (
            <View accessibilityRole="tablist" accessibilityLabel={label} style={{ flexDirection: 'row' }}>
              <View pointerEvents="none" style={[styles.underline, { backgroundColor: p.rule }]} />
              {labels.map((name) => (
                <Pressable
                  key={name}
                  android_ripple={{ color: p.press }}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: value === name }}
                  onPress={() => change(name)}
                  style={({ pressed }) => ({
                    flex: 1,
                    alignItems: 'center',
                    justifyContent: 'center',
                    minHeight: 48,
                    paddingTop: 8,
                    paddingBottom: 10,
                    opacity: pressed ? 0.6 : 1,
                  })}
                >
                  <Label
                    style={{
                      fontSize: 15,
                      fontWeight: '600',
                      color: name === value ? p.link : p.secondary,
                      textAlign: 'center',
                    }}
                  >
                    {name}
                  </Label>
                  {value === name && (
                    <View pointerEvents="none" style={[styles.underline, { backgroundColor: p.link }]} />
                  )}
                </Pressable>
              ))}
            </View>
          )}
        </View>
        <View
          style={{ flex: 1 }}
          onStartShouldSetResponderCapture={() => {
            // A chart or horizontal list stops touch-start propagation so it
            // retains the whole gesture, even after its responder is released.
            start.current = null
            return false
          }}
          onTouchStart={({ nativeEvent: e }) => {
            start.current = { x: e.pageX, y: e.pageY }
          }}
          onMoveShouldSetResponder={({ nativeEvent: e }) => {
            if (!start.current) return false
            const dx = Math.abs(e.pageX - start.current.x)
            return (
              e.touches.length === 1 &&
              (I18nManager.isRTL ? screenWidth - start.current.x : start.current.x) > 24 &&
              dx > 18 &&
              dx > Math.abs(e.pageY - start.current.y) * 2
            )
          }}
          onResponderRelease={({ nativeEvent: e }) => {
            if (!start.current) return
            change(
              labels[
                swipeTarget(
                  index,
                  labels.length,
                  e.pageX - start.current.x,
                  e.pageY - start.current.y,
                  I18nManager.isRTL,
                )
              ],
            )
          }}
        >
          {labels.map((name) => {
            if (!visited.includes(name)) return null
            const active = name === value
            return (
              <View
                key={name}
                style={[StyleSheet.absoluteFill, !active && { opacity: 0 }]}
                pointerEvents={active ? 'auto' : 'none'}
                accessibilityElementsHidden={!active}
                importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
              >
                <Page sheet={presentation === 'sheet'} embedded={presentation === 'split'} tabActive={active}>
                  {tabs[name]}
                </Page>
              </View>
            )
          })}
        </View>
      </PaneWidth.Provider>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  underline: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2 },
})
