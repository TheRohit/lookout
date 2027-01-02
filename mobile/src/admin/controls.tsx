import { useRef, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, View } from 'react-native'
import { router } from 'expo-router'
import type { SymbolViewProps } from 'expo-symbols'
import { useLibrary, useReading, report } from '@/connection/provider'
import { demo } from '@/connection/profiles'
import type { Command } from '@/transport'
import { AppIcon, Label, s, Surface, usePalette, useStacked } from '@/ui/core'
import { editDemo } from './state'

type Proposal = {
  command: Command
  title: string
  detail: string
  confirm: string
  success: string
  destructive?: boolean
  onStart?: () => void
  onSuccess?: (result: unknown) => void
}
export function useAdmin() {
  const { current, source } = useLibrary()
  const reading = useReading()
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const saving = useRef(false)
  const simulated = current === demo
  const paired = !!current?.paired || !!current?.pairedKeys
  const ready = !!reading.snapshot && !reading.error && !reading.stale && !reading.refreshing
  const enabled = !paired && ready && !pending
  function confirm(proposal: Proposal) {
    if (!enabled || saving.current) return
    async function apply() {
      if (saving.current) return
      saving.current = true
      setPending(true)
      setMessage('')
      try {
        if (simulated) source.applyDemo((previous) => editDemo(previous, proposal.command))
        else if (source.session) {
          if (source.get().via !== reading.via) throw Error('The connection changed. Review this action again.')
          proposal.onStart?.()
          const result = await source.session.command(proposal.command)
          proposal.onSuccess?.(result)
        } else throw new Error('Reconnect to the router before making changes.')
        setMessage(proposal.success)
      } catch (error) {
        report(error)
      } finally {
        saving.current = false
        setPending(false)
      }
    }
    Alert.alert(proposal.title, proposal.detail + (simulated ? ' This changes only the demo.' : ''), [
      { text: 'Cancel', style: 'cancel' },
      {
        text: proposal.confirm,
        style: proposal.destructive ? 'destructive' : 'default',
        onPress: () => void apply(),
      },
    ])
  }
  return { enabled, pending, paired, simulated, message, confirm }
}

type Access = ReturnType<typeof useAdmin>
export function AddDashboardKey({ detail }: { detail: string }) {
  const { current } = useLibrary()
  const { via } = useReading()
  if (!current) return null
  return (
    <Row
      icon={{ ios: 'lock', android: 'lock' }}
      navigation
      title="Add dashboard key"
      detail={detail}
      onPress={() =>
        router.navigate({ pathname: '/connect', params: { id: current.id, mode: 'upgrade', via } })
      }
    />
  )
}

export function Permission({
  admin,
}: {
  admin: Pick<Access, 'paired' | 'pending' | 'message' | 'simulated'>
}) {
  const p = usePalette()
  if (admin.paired)
    return (
      <Surface>
        <AddDashboardKey detail="Your connection is read-only. A key lets you change router settings." />
      </Surface>
    )
  if (!admin.message && !admin.pending && !admin.simulated) return null
  return (
    <View accessibilityLiveRegion="polite" style={[s.row, { gap: 8 }]}>
      {admin.pending ? (
        <ActivityIndicator />
      ) : admin.message ? (
        <AppIcon name={{ ios: 'checkmark.circle.fill', android: 'check_circle' }} color={p.good} size={18} />
      ) : null}
      <Label muted style={{ flex: 1 }}>
        {admin.pending
          ? 'Saving changes…'
          : admin.message ||
            (admin.simulated ? 'You can try these controls without changing a real network.' : '')}
      </Label>
    </View>
  )
}

type RowProps = {
  title: string
  detail?: string
  icon?: SymbolViewProps['name']
  onPress?: () => void
  disabled?: boolean
  navigation?: boolean
  danger?: boolean
  value?: string
}
export function Row({ title, detail, icon, onPress, disabled = false, danger, value, navigation }: RowProps) {
  const p = usePalette()
  const stacked = useStacked()
  const color = disabled ? p.tertiary : danger ? p.bad : onPress && !navigation ? p.blue : p.ink
  return (
    <Pressable
      disabled={!onPress || disabled}
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [
        s.row,
        s.inset,
        { minHeight: 52, backgroundColor: pressed ? p.press : undefined },
      ]}
    >
      {icon && (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ width: 26, alignItems: 'center' }}
        >
          <AppIcon name={icon} color={color} size={21} />
        </View>
      )}
      <View style={{ flex: 1, gap: 4 }}>
        <View style={stacked ? { gap: 4 } : [s.row, { alignItems: 'baseline' }]}>
          <Label style={{ flex: stacked ? undefined : 1, color, fontWeight: '500' }}>{title}</Label>
          {!!value && (
            <Label
              muted
              style={[{ fontVariant: ['tabular-nums'] }, !stacked && { maxWidth: '52%', textAlign: 'right' }]}
            >
              {value}
            </Label>
          )}
        </View>
        {!!detail && <Label muted>{detail}</Label>}
      </View>
      {navigation && onPress && !disabled && (
        <AppIcon name={{ ios: 'chevron.right', android: 'chevron_right' }} color={p.secondary} size={13} />
      )}
    </Pressable>
  )
}
