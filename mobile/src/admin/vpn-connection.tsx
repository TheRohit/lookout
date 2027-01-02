import { useReading } from '@/connection/provider'
import { Fragment, useState } from 'react'
import { Pressable, View } from 'react-native'
import type { Snapshot } from '@/model'
import { AppIcon, Label, Line, s, usePalette } from '@/ui/core'
import { EditSheet } from '@/ui/edit-sheet'
import { EditField } from '@/ui/edit-sheet-field'
import { Row, type useAdmin } from './controls'
import {
  fallbackName,
  vpnActions,
  vpnDraft,
  vpnEdit,
  vpnProblem,
  type VpnDraft,
  type VpnFallback,
  type VpnTunnel,
} from './vpn-command'

type Admin = ReturnType<typeof useAdmin>

function Option({
  title,
  detail,
  selected,
  onPress,
}: {
  title: string
  detail: string
  selected: boolean
  onPress: () => void
}) {
  const p = usePalette()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      style={({ pressed }) => [s.row, { minHeight: 52, paddingVertical: 8, opacity: pressed ? 0.62 : 1 }]}
    >
      <View style={{ flex: 1, gap: 4 }}>
        <Label style={{ fontWeight: '500' }}>{title}</Label>
        <Label muted>{detail}</Label>
      </View>
      {selected && <AppIcon name={{ ios: 'checkmark', android: 'check' }} color={p.blue} size={18} />}
    </Pressable>
  )
}

function ConnectionEditor({
  data,
  tunnel,
  cancel,
  save,
}: {
  data: Snapshot
  tunnel: VpnTunnel
  cancel: () => void
  save: (draft: VpnDraft) => void
}) {
  const [draft, setDraft] = useState(() => vpnDraft(tunnel))
  const set = (change: Partial<VpnDraft>) => setDraft((was) => ({ ...was, ...change }))
  const command = vpnEdit(tunnel, draft)
  const problem = command ? vpnProblem(data, command) : draft.name.trim() ? null : 'Enter a name.'
  const knowsDns = tunnel.dns !== undefined && !!tunnel.dns4
  const fallbacks: [VpnFallback, string][] = [
    ['block', 'Devices have no internet until the VPN is back.'],
    ['direct', 'Devices use the normal connection until the VPN is back.'],
  ]
  const lookups: [boolean, string, string][] = [
    [false, 'This router', 'Lookups stay on your network, as for other devices.'],
    [true, 'The VPN’s DNS servers', 'Lookups go through the VPN to the addresses below.'],
  ]
  return (
    <EditSheet
      title={'Edit ' + tunnel.name}
      cancel={cancel}
      confirm={() => save(draft)}
      disabled={!command || !!problem}
    >
      {(submit) => (
        <View style={{ gap: 16 }}>
          <View style={{ gap: 8 }}>
            <Label muted>Name</Label>
            <EditField
              accessibilityLabel="Connection name"
              placeholder="Connection name"
              value={draft.name}
              onChangeText={(name) => set({ name })}
              onSubmitEditing={submit}
              maxLength={32}
            />
          </View>
          <View accessibilityRole="radiogroup">
            <Label muted>While the VPN is disconnected</Label>
            {fallbacks.map(([down, detail]) => (
              <Option
                key={down}
                title={fallbackName(down)!}
                detail={detail}
                selected={draft.down === down}
                onPress={() => set({ down })}
              />
            ))}
          </View>
          {knowsDns && (
            <View accessibilityRole="radiogroup">
              <Label muted>Name lookups</Label>
              {lookups.map(([dns, title, detail]) => (
                <Option
                  key={title}
                  title={title}
                  detail={detail}
                  selected={draft.dns === dns}
                  onPress={() => set({ dns })}
                />
              ))}
              <EditField
                accessibilityLabel="DNS server addresses"
                placeholder="10.64.0.1, 10.64.0.2"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="numbers-and-punctuation"
                value={draft.dns4}
                onChangeText={(dns4) => set({ dns4 })}
                onSubmitEditing={submit}
                maxLength={40}
              />
            </View>
          )}
          <Label muted accessibilityLiveRegion="polite">
            {problem ?? 'A device with its own choice on its page keeps that choice.'}
          </Label>
        </View>
      )}
    </EditSheet>
  )
}

function summary(command: NonNullable<ReturnType<typeof vpnEdit>>, tunnel: VpnTunnel) {
  if (command.op !== 'vpn_conn') return ''
  const b = command.body
  const dns4 = b.dns4 ?? tunnel.dns4 ?? []
  return [
    b.name !== undefined && 'The name changes to ' + b.name + ' here and on each device that uses it.',
    b.down === 'block' && 'Devices on this VPN will have no internet while it is disconnected.',
    b.down === 'direct' && 'Devices on this VPN will use the normal connection while it is disconnected.',
    b.dns === true && 'Their name lookups will go through the VPN to ' + dns4.join(' and ') + '.',
    b.dns === false && 'Their name lookups will go to this router.',
    b.dns === undefined &&
      b.dns4 &&
      'The VPN’s DNS servers change to ' + (dns4.join(' and ') || 'none') + '.',
  ]
    .filter(Boolean)
    .join(' ')
}

// Edit and the safe router actions for one connection. Shown only with a dashboard key.
export function ConnectionControls({
  data,
  tunnel,
  assigned,
  admin,
}: {
  data: Snapshot
  tunnel: VpnTunnel
  assigned: number
  admin: Admin
}) {
  const { via } = useReading()
  const [editing, setEditing] = useState(false)
  if (!data.admin.vpn || admin.paired) return null
  function save(draft: VpnDraft) {
    const command = vpnEdit(tunnel, draft)
    setEditing(false)
    if (!command || vpnProblem(data, command)) return
    admin.confirm({
      title: 'Save changes to ' + tunnel.name + '?',
      detail: summary(command, tunnel),
      command,
      confirm: 'Save',
      success: 'Saved ' + (draft.name.trim() || tunnel.name) + '.',
    })
  }
  return (
    <>
      <Line />
      <Row
        title="Edit connection"
        detail="Name, behavior while disconnected and name lookups"
        icon={{ ios: 'pencil', android: 'edit' }}
        disabled={!admin.enabled}
        onPress={() => setEditing(true)}
      />
      {vpnActions(tunnel, assigned).map((action) => (
        <Fragment key={action.verb}>
          <Line />
          <Row
            title={action.confirm}
            icon={
              action.verb === 'restart'
                ? { ios: 'arrow.clockwise', android: 'refresh' }
                : { ios: 'power', android: 'power_settings_new' }
            }
            danger={action.destructive}
            disabled={!admin.enabled}
            onPress={() =>
              admin.confirm({
                title: action.title,
                detail:
                  action.detail +
                  (via && via !== 'local'
                    ? ' This can disconnect your device from the router. Make sure you can reconnect locally.'
                    : ''),
                command: {
                  op: 'vpn_job',
                  body: { verb: action.verb, id: tunnel.id },
                },
                confirm: action.confirm,
                destructive: action.destructive,
                success: action.success,
              })
            }
          />
        </Fragment>
      ))}
      {editing && (
        <ConnectionEditor data={data} tunnel={tunnel} cancel={() => setEditing(false)} save={save} />
      )}
    </>
  )
}
