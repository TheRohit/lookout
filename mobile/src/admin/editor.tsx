import { useState } from 'react'
import { View } from 'react-native'
import { EditField } from '@/ui/edit-sheet-field'
import { EditSheet } from '@/ui/edit-sheet'
import { Label } from '@/ui/core'

type EditorProps = {
  initial?: string
  domain?: boolean
  title: string
  cancel: () => void
  save: (value: string) => void
}
export function Editor({ initial = '', domain, title, cancel, save }: EditorProps) {
  const [value, setValue] = useState(initial)
  const clean = domain ? value.toLowerCase().trim() : value.trim()
  const valid = domain
    ? clean.length <= 253 &&
      clean.includes('.') &&
      clean.split('.').every((part) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(part))
    : !!clean && !/[<>"\x00-\x1f\x7f]/.test(clean) && new TextEncoder().encode(clean).length <= 40
  return (
    <EditSheet
      title={title}
      cancel={cancel}
      confirm={() => save(clean)}
      disabled={!valid || clean === initial}
    >
      {(submit) => (
        <View style={{ gap: 12 }}>
          <EditField
            autoFocus
            accessibilityLabel={title}
            autoCapitalize={domain ? 'none' : 'sentences'}
            keyboardType={domain ? 'url' : 'default'}
            placeholder={domain ? 'ads.example.com' : 'Device name'}
            value={value}
            onChangeText={setValue}
            onSubmitEditing={submit}
            maxLength={domain ? 253 : 40}
          />
          <Label muted>
            {domain
              ? 'Enter a domain without a protocol, path or wildcard.'
              : valid
                ? 'This name will appear on all your Lookout screens.'
                : 'Enter a short name without angle brackets or double quotes. Use up to 40 bytes.'}
          </Label>
        </View>
      )}
    </EditSheet>
  )
}
