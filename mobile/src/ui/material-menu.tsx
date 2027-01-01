import { useState } from 'react'
import { Pressable } from 'react-native'
import {
  DropdownMenu,
  DropdownMenuItem,
  Host,
  RNHostView,
  SelectableDropdownMenuItem,
  Text,
} from '@expo/ui/jetpack-compose'
import { AppIcon, Label, s, usePalette } from './core'

// Imported by Android controls only. Anchor menus to the value they change,
// using an action menu (no current selection) for the Networks + button.
export function MaterialMenu<T extends string>({
  label,
  value,
  options,
  change,
  title,
}: {
  label: string
  value?: T
  options: readonly T[]
  change: (value: T) => void
  title?: (value: T) => string
}) {
  const [open, setOpen] = useState(false)
  const p = usePalette()
  const display = (item: T) => title?.(item) ?? item
  return (
    <Host matchContents>
      <DropdownMenu
        expanded={open}
        onDismissRequest={() => setOpen(false)}
        color={p.surface}
        cornerRadius={12}
      >
        <DropdownMenu.Trigger>
          <RNHostView matchContents>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={value ? label + ', ' + display(value) : label}
              accessibilityState={{ expanded: open }}
              android_ripple={{ color: p.press }}
              onPress={() => setOpen(true)}
              style={[
                s.row,
                {
                  alignSelf: 'flex-start',
                  gap: 4,
                  minHeight: 48,
                  minWidth: 48,
                  justifyContent: 'center',
                  borderRadius: 12,
                  overflow: 'hidden',
                },
              ]}
            >
              {value ? (
                <>
                  <Label style={{ fontSize: 15, lineHeight: 21, fontWeight: '500' }}>{display(value)}</Label>
                  <AppIcon name={{ ios: 'chevron.down', android: 'arrow_drop_down' }} size={20} />
                </>
              ) : (
                <AppIcon name={{ ios: 'plus', android: 'add' }} size={24} />
              )}
            </Pressable>
          </RNHostView>
        </DropdownMenu.Trigger>
        <DropdownMenu.Items>
          {options.map((option) => {
            const choose = () => {
              setOpen(false)
              change(option)
            }
            return value === undefined ? (
              <DropdownMenuItem key={option} onClick={choose}>
                <DropdownMenuItem.Text>
                  <Text color={p.ink}>{display(option)}</Text>
                </DropdownMenuItem.Text>
              </DropdownMenuItem>
            ) : (
              <SelectableDropdownMenuItem
                key={option}
                selected={option === value}
                onClick={choose}
                colors={{
                  containerColor: 'transparent',
                  selectedContainerColor: p.soft,
                  textColor: p.ink,
                  selectedTextColor: p.ink,
                  leadingIconColor: p.ink,
                  selectedLeadingIconColor: p.ink,
                  trailingContentColor: p.secondary,
                  selectedTrailingContentColor: p.ink,
                }}
              >
                <SelectableDropdownMenuItem.Text>
                  <Text color={p.ink}>{display(option)}</Text>
                </SelectableDropdownMenuItem.Text>
              </SelectableDropdownMenuItem>
            )
          })}
        </DropdownMenu.Items>
      </DropdownMenu>
    </Host>
  )
}
