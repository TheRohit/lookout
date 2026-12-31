import { Fragment, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import type { Device } from '@/model'
import { AppIcon, Label, Line, s, usePalette } from '@/ui/core'
import { DeviceRow } from '@/ui/device-row'

export { Choices } from './choices'
export function DeviceRows({
  items,
  now,
  signal = false,
}: {
  items: Device[]
  now: number
  signal?: boolean
}) {
  return (
    <>
      {items.map((d, i) => (
        <Fragment key={d.mac}>
          {!!i && <Line inset={66} />}
          <DeviceRow device={d} now={now} signal={signal} />
        </Fragment>
      ))}
    </>
  )
}

export function Meter({ ratio, tint }: { ratio: number; tint?: string }) {
  const p = usePalette()
  return (
    <View style={{ height: 6, backgroundColor: p.rule, borderRadius: 3 }}>
      <View
        style={{
          height: 6,
          width: (100 * Math.min(1, Math.max(0, ratio)) + '%') as `${number}%`,
          backgroundColor: tint ?? p.plot,
          borderRadius: 3,
        }}
      />
    </View>
  )
}

export function Disclosure({
  title,
  description,
  expanded,
  onPress,
  leading,
  children,
  detail,
}: {
  title: string
  description: string
  expanded: boolean
  onPress: () => void
  leading?: ReactNode
  children: ReactNode
  detail?: ReactNode
}) {
  const p = usePalette()
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={onPress}
        style={({ pressed }) => [s.row, s.inset, { backgroundColor: pressed ? p.rule : p.surface }]}
      >
        {leading}
        <View style={{ flex: 1, gap: 5 }}>
          <Label style={{ fontWeight: '600' }}>{title}</Label>
          {!!description && <Label muted>{description}</Label>}
          {detail}
        </View>
        <AppIcon
          name={
            expanded
              ? { ios: 'chevron.up', android: 'expand_less' }
              : { ios: 'chevron.down', android: 'expand_more' }
          }
          size={14}
          color={p.secondary}
        />
      </Pressable>
      {expanded && (
        <>
          <Line />
          {children}
        </>
      )}
    </>
  )
}
