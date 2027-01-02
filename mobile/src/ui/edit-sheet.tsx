import { PaneWidth, usePaneMeasurement } from './panes'
import type { ReactNode } from 'react'
import { BottomSheet, RNHostView } from '@expo/ui'
import { Keyboard, Pressable, ScrollView, useWindowDimensions, View } from 'react-native'
import { Label, s, usePalette } from './core'

export type EditSheetProps = {
  title: string
  cancel: () => void
  confirm: () => void
  disabled: boolean
  children: (submit: () => void) => ReactNode
}

export function EditSheet({ title, cancel, confirm, disabled, children }: EditSheetProps) {
  const p = usePalette()
  const { width, onLayout } = usePaneMeasurement()
  const { height } = useWindowDimensions()
  function close() {
    Keyboard.dismiss()
    cancel()
  }
  function submit() {
    if (disabled) return
    Keyboard.dismiss()
    confirm()
  }
  return (
    <BottomSheet isPresented onDismiss={close} containerColor={p.bg} contentPadding={0}>
      <RNHostView matchContents={{ vertical: true }}>
        <View style={{ maxHeight: height * 0.82 }}>
          <ScrollView
            onLayout={onLayout}
            keyboardShouldPersistTaps="handled"
            nestedScrollEnabled
            contentContainerStyle={{ paddingHorizontal: 20, gap: 16, paddingBottom: 8 }}
          >
            <Label accessibilityRole="header" style={{ fontSize: 22, lineHeight: 30, fontWeight: '600' }}>
              {title}
            </Label>
            <PaneWidth.Provider value={width}>{children(submit)}</PaneWidth.Provider>
          </ScrollView>
          <View
            style={[
              s.row,
              { paddingHorizontal: 20, paddingVertical: 10, gap: 8, justifyContent: 'flex-end' },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              onPress={close}
              android_ripple={{ color: p.press }}
              style={{
                justifyContent: 'center',
                minHeight: 48,
                paddingHorizontal: 12,
                borderRadius: 24,
                overflow: 'hidden',
              }}
            >
              <Label>Cancel</Label>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={disabled}
              onPress={submit}
              accessibilityState={{ disabled }}
              style={({ pressed }) => ({
                paddingHorizontal: 18,
                minHeight: 48,
                justifyContent: 'center',
                borderRadius: 24,
                backgroundColor: disabled ? p.soft : p.ink,
                opacity: pressed ? 0.72 : 1,
              })}
            >
              <Label style={{ color: disabled ? p.secondary : p.bg, fontWeight: '600' }}>Continue</Label>
            </Pressable>
          </View>
        </View>
      </RNHostView>
    </BottomSheet>
  )
}
