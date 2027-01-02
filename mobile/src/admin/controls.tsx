import { isReadOnly } from '@/transport'
import { useRef, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, View } from 'react-native'
import { router } from 'expo-router'
import type { SymbolViewProps } from 'expo-symbols'
import { useLibrary, useReading, report } from '@/connection/provider'
import { useConfirmation } from './confirmation'
import { decide, type Proposal } from './decision'
import { AppIcon, Label, s, Surface, usePalette, useStacked } from '@/ui/core'

export function useAdmin(options?: { fresh: boolean; assertCurrent: () => void; reload: () => void }) {
  const { current, source } = useLibrary()
  const { scope } = useReading()
  const confirmOnce = useConfirmation(options?.reload)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const saving = useRef(false)
  const paired = isReadOnly(current)
  const enabled = !paired && !!scope && !pending && (options?.fresh ?? true)
  function confirm(proposal: Proposal) {
    if (!enabled || saving.current) return
    async function apply() {
      if (saving.current) return
      saving.current = true
      setPending(true)
      setMessage('')
      let followUp: Proposal | void = undefined
      // Bind any second question before the first request can outlive this screen.
      const askAgain = confirmOnce(() => {
        if (followUp) confirm(followUp)
      })
      try {
        options?.assertCurrent()
        const session = source.session
        if (!session) throw Error('Reconnect to the router before making changes.')
        followUp = await decide(proposal, (command) => session.command(command), setMessage, options?.reload)
      } catch (error) {
        report(error)
      } finally {
        saving.current = false
        setPending(false)
      }
      if (followUp) askAgain()
    }
    const answer = confirmOnce(() => void apply())
    if (proposal.title === undefined) return answer()
    Alert.alert(proposal.title, proposal.detail, [
      { text: 'Cancel', style: 'cancel' },
      { text: proposal.confirm, style: proposal.destructive ? 'destructive' : 'default', onPress: answer },
    ])
  }
  return { enabled, pending, paired, message, confirm }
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

export function Permission({ admin }: { admin: Pick<Access, 'paired' | 'pending' | 'message'> }) {
  const p = usePalette()
  if (admin.paired)
    return (
      <Surface>
        <AddDashboardKey detail="Your connection is read-only. A key lets you change router settings." />
      </Surface>
    )
  if (!admin.message && !admin.pending) return null
  return (
    <View accessibilityLiveRegion="polite" style={[s.row, { gap: 8 }]}>
      {admin.pending ? (
        <ActivityIndicator />
      ) : admin.message ? (
        <AppIcon name={{ ios: 'checkmark.circle.fill', android: 'check_circle' }} color={p.good} size={18} />
      ) : null}
      <Label muted style={{ flex: 1 }}>
        {admin.pending ? 'Saving changes…' : admin.message}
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
