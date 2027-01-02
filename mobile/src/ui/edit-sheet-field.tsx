import type { ComponentPropsWithRef } from 'react'
import { TextInput } from 'react-native'
import { s, usePalette } from './core'

export function EditField({ style, ...props }: ComponentPropsWithRef<typeof TextInput>) {
  const p = usePalette()
  return (
    <TextInput
      autoCorrect={false}
      returnKeyType="done"
      selectTextOnFocus
      clearButtonMode="while-editing"
      placeholderTextColor={p.secondary}
      style={[
        s.inset,
        {
          borderRadius: 8,
          borderWidth: 1,
          borderColor: p.rule,
          backgroundColor: p.surface,
          color: p.ink,
          fontSize: 17,
        },
        style,
      ]}
      {...props}
    />
  )
}
