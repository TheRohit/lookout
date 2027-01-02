import { PaneWidth, usePaneMeasurement } from './panes'
import { useRef, useState } from 'react'
import { Keyboard, Platform, ScrollView } from 'react-native'
import { BottomSheet, Button, Host, HStack, RNHostView, Text, VStack } from '@expo/ui/swift-ui'
import {
  buttonBorderShape,
  buttonStyle,
  controlSize,
  disabled,
  font,
  frame,
  labelStyle,
  padding,
  presentationDetents,
  presentationDragIndicator,
  tint,
} from '@expo/ui/swift-ui/modifiers'
import { usePalette } from './core'
import type { EditSheetProps } from './edit-sheet'

const glass = Number.parseInt(String(Platform.Version)) >= 26
const button = [labelStyle('iconOnly'), buttonBorderShape('circle'), controlSize('large')]

export function EditSheet({ title, cancel, confirm, disabled: invalid, children }: EditSheetProps) {
  const p = usePalette()
  const { width, onLayout } = usePaneMeasurement()
  const [open, setOpen] = useState(true)
  // A medium/large pair expands to full height when the keyboard appears.
  // Use the scroll content's natural height plus the fixed header instead.
  const [bodyHeight, setBodyHeight] = useState(144)
  const afterDismiss = useRef<(() => void) | null>(null)
  function close(next: () => void) {
    if (!open || afterDismiss.current) return
    // Capture the validated edit now, but present its native confirmation only after dismissal.
    afterDismiss.current = next
    Keyboard.dismiss()
    setOpen(false)
  }
  function submit() {
    if (!invalid) close(confirm)
  }
  return (
    <Host style={{ position: 'absolute' }} pointerEvents="none">
      <BottomSheet
        isPresented={open}
        onIsPresentedChange={setOpen}
        onDismiss={() => (afterDismiss.current ?? cancel)()}
      >
        <VStack
          spacing={0}
          modifiers={[
            presentationDetents([{ height: 76 + bodyHeight }]),
            presentationDragIndicator('visible'),
          ]}
        >
          <HStack spacing={10} modifiers={[padding({ top: 18, horizontal: 16, bottom: 8 })]}>
            <Button
              label="Cancel"
              systemImage="xmark"
              onPress={() => close(cancel)}
              modifiers={[...button, buttonStyle(glass ? 'glass' : 'bordered'), tint(p.ink)]}
            />
            <Text modifiers={[font({ textStyle: 'headline' }), frame({ maxWidth: Infinity })]}>{title}</Text>
            <Button
              label="Continue"
              systemImage="checkmark"
              onPress={submit}
              modifiers={[
                ...button,
                buttonStyle(glass ? 'glassProminent' : 'borderedProminent'),
                tint(p.blue),
                disabled(invalid),
              ]}
            />
          </HStack>
          <RNHostView>
            <ScrollView
              onLayout={onLayout}
              onContentSizeChange={(_, height) => {
                if (height > 0) setBodyHeight(Math.ceil(height))
              }}
              keyboardDismissMode="interactive"
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24, gap: 16 }}
            >
              <PaneWidth.Provider value={width}>{children(submit)}</PaneWidth.Provider>
            </ScrollView>
          </RNHostView>
        </VStack>
      </BottomSheet>
    </Host>
  )
}
