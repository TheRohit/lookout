import { Fragment } from 'react'
import type { Device, Snapshot, Tunnel } from '@/model'
import { stateName } from '@/network/graph'
import { Label, Line, Section, s, usePalette } from '@/ui/core'
import { Row, type useAdmin } from './controls'
import Setting from './switch'

function issue(t: Tunnel) {
  if (t.state === 'missing') return 'Reinstall VPN support on the router first.'
  if (t.state === 'needs_firewall') return 'Finish firewall setup on the VPN page first.'
}

function forwardWarning(item: Device) {
  if (item.private || !item.forwards?.length) return ''
  return 'Port forwarding stops while this device uses the VPN (' + item.forwards.join(', ') + ').'
}

export function ForwardNotice({ item, active }: { item: Device; active: boolean }) {
  const p = usePalette()
  const note = forwardWarning(item)
  if (!note || !active) return null
  return (
    <Label muted style={[s.inset, { color: p.amber }]}>
      {note}
    </Label>
  )
}

function consequence(item: Device, tunnel: Tunnel) {
  const fallback = item.vpnFallback ?? tunnel.fallback
  return [
    tunnel.state === 'off'
      ? 'This VPN is off. Routing starts when you turn it on.'
      : 'New connections will use ' + tunnel.name + '.',
    forwardWarning(item),
    fallback === 'direct'
      ? 'If the VPN stops, this device uses the normal connection.'
      : fallback === 'block'
        ? 'If the VPN stops, this device loses internet access until it reconnects.'
        : 'Check the VPN settings to see what happens if the connection drops.',
    parseInt(item.mac.slice(0, 2), 16) & 2
      ? 'If its private Wi-Fi address changes, the VPN assignment will no longer apply.'
      : '',
    'Existing connections may keep their old route for a few minutes.',
  ]
    .filter(Boolean)
    .join(' ')
}

export function DeviceVPN({
  data,
  item,
  admin,
}: {
  data: Snapshot
  item: Device
  admin: ReturnType<typeof useAdmin>
}) {
  if (!data.admin.vpn || (item.online && item.upstream) || (!data.vpn.length && !item.tunnelId)) return null
  const mac = item.mac
  function change(tunnel?: Tunnel) {
    if (tunnel && issue(tunnel)) return
    admin.confirm(
      tunnel
        ? {
            title: 'Send ' + item.name + ' through ' + tunnel.name + '?',
            detail: consequence(item, tunnel),
            command: { op: 'vpn_device', body: { mac, via: tunnel.id } },
            confirm: 'Use VPN',
            success: item.name + ' assigned to ' + tunnel.name + '.',
          }
        : {
            title: 'Remove VPN from ' + item.name + '?',
            detail:
              'New connections will use the normal internet connection. This also clears the device’s VPN preferences.',
            command: { op: 'vpn_device', body: { mac } },
            confirm: 'Remove VPN',
            destructive: true,
            success: 'VPN assignment removed.',
          },
    )
  }
  const assigned = data.vpn.some((t) => t.id === item.tunnelId && t.state !== 'off')
  const [only] = data.vpn
  if (data.vpn.length === 1 && (!item.tunnelId || item.tunnelId === only.id))
    return (
      <Section title="VPN">
        <ForwardNotice item={item} active={assigned} />
        <Setting
          title={'Use ' + only.name}
          detail={
            issue(only) ??
            (only.state === 'off' ? 'This VPN is turned off.' : 'Tunnel · ' + stateName(only.state))
          }
          enabled={admin.enabled && (!!item.tunnelId || !issue(only))}
          value={!!item.tunnelId}
          change={(on) => change(on ? only : undefined)}
        />
      </Section>
    )
  return (
    <Section title="VPN">
      <ForwardNotice item={item} active={assigned} />
      <Row
        title="Normal connection"
        value={!item.tunnelId ? 'Selected' : undefined}
        disabled={!admin.enabled}
        onPress={item.tunnelId ? () => change() : undefined}
      />
      {data.vpn.map((t) => {
        const active = item.tunnelId === t.id
        return (
          <Fragment key={t.id}>
            <Line />
            <Row
              title={t.name}
              detail={issue(t) ?? stateName(t.state)}
              value={active ? 'Selected' : undefined}
              disabled={!admin.enabled || (!active && !!issue(t))}
              onPress={active ? undefined : () => change(t)}
            />
          </Fragment>
        )
      })}
    </Section>
  )
}
