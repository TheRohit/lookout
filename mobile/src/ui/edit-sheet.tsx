import type { ReactNode } from 'react'
import { Modal, Pressable, ScrollView, View } from 'react-native'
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
  const submit = () => {
    if (!disabled) confirm()
  }
  return (
    <Modal animationType="slide" onRequestClose={cancel}>
      <View style={{ flex: 1, backgroundColor: p.bg, paddingTop: 10 }}>
        <View style={[s.row, { paddingHorizontal: 16, justifyContent: 'space-between' }]}>
          <Pressable accessibilityRole="button" onPress={cancel} hitSlop={12}>
            <Label>Cancel</Label>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={disabled} onPress={submit} hitSlop={12}>
            <Label style={{ color: disabled ? p.tertiary : p.ink, fontWeight: '600' }}>Continue</Label>
          </Pressable>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
          <Label accessibilityRole="header" style={{ fontSize: 24, lineHeight: 32, fontWeight: '700' }}>
            {title}
          </Label>
          {children(submit)}
        </ScrollView>
      </View>
    </Modal>
  )
}
