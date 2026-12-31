import { SignalStrength } from '@/ui/signal-strength'
import { keepUnits } from '@/ui/measurements'
import { useState } from 'react'
import { View } from 'react-native'
import { Close } from '@/onboarding/close'
import { Stack } from 'expo-router'
import { useLibrary, useReading } from '@/connection/provider'
import { Empty, Fact, Label, Line, s, Section, Surface, elapsed, clock, usePalette } from '@/ui/core'
import { Page } from '@/ui/connection-state'
import { Rates, TrafficChart } from '@/ui/traffic'
import { AppTile, DeviceMark } from '@/icons'
import { Permission, Row, useAdmin } from '@/admin/controls'
import Setting from '@/admin/switch'
import { DeviceVPN } from '@/admin/vpn'
import { Editor } from '@/admin/editor'
import { Dashboard } from '@/ui/dashboard'

export default function DeviceDetails() {
  const { source } = useLibrary()
  const mac = source.device()
  const { snapshot: d } = useReading()
  const p = usePalette(),
    admin = useAdmin()
  const [editing, setEditing] = useState(false)
  const item = d?.devices.find((n) => n.mac === mac) ?? d?.offline.find((n) => n.mac === mac)
  if (!d || !item)
    return (
      <Page sheet>
        <Close label="Close" />
        {d && <Empty>This device is no longer listed.</Empty>}
      </Page>
    )
  const node = d.nodes.find((n) => (item.node ? n.id === item.node : n.self))
  const events = d.events.filter((e) => e.who === mac).slice(0, 10)
  const status = item.blocked
    ? 'Internet blocked'
    : !item.online
      ? 'Offline'
      : item.me
        ? 'This phone'
        : item.link === 'wired'
          ? 'Ethernet'
          : (item.ssid ?? 'Online')
  const signal = item.signalDbm
  return (
    <Page sheet>
      <Close label="Close" />
      {admin.enabled && process.env.EXPO_OS === 'ios' && (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon="pencil"
            accessibilityLabel="Rename device"
            onPress={() => setEditing(true)}
          />
        </Stack.Toolbar>
      )}
      <Stack.Title>{item.name}</Stack.Title>
      <View style={[s.row, { paddingHorizontal: 4, gap: 16 }]}>
        <DeviceMark device={item} size={52} />
        <View style={{ flex: 1, gap: 5 }}>
          <Label
            style={{
              fontSize: 19,
              lineHeight: 27,
              letterSpacing: -0.4,
              fontWeight: '600',
              color: item.blocked ? p.bad : p.ink,
            }}
          >
            {status}
          </Label>
          <Label muted selectable>
            {[node?.name, item.ip].filter(Boolean).join(' · ') || item.mac}
          </Label>
        </View>
      </View>
      {item.online && !item.private && !item.blocked && (
        <>
          <View style={{ gap: 12 }}>
            <Rates down={item.downMbps} up={item.upMbps} />
            {!!item.spark.length && (
              <TrafficChart down={item.spark} end={d.ts} span={d.intervalSeconds * (item.spark.length - 1)} />
            )}
            {!!item.apps.length && (
              <View style={[s.row, { flexWrap: 'wrap' }]}>
                {item.apps.slice(0, 4).map((name, i) => (
                  <View key={name + i} style={[s.row, { gap: 6, maxWidth: '100%' }]}>
                    <AppTile name={name} size={24} />
                    <Label muted style={{ flexShrink: 1 }}>
                      {name}
                    </Label>
                  </View>
                ))}
              </View>
            )}
          </View>
        </>
      )}
      <View style={{ gap: 12 }}>
        <Surface>
          {process.env.EXPO_OS !== 'ios' && (
            <>
              <Row
                title="Rename device"
                icon={{ ios: 'pencil', android: 'edit' }}
                disabled={!admin.enabled}
                onPress={() => setEditing(true)}
              />
              <Line />
            </>
          )}
          <Setting
            title="Privacy mode"
            detail="Pause history and cloud sync for this device."
            value={item.private}
            enabled={admin.enabled}
            change={(enabled) =>
              admin.confirm({
                title: enabled
                  ? 'Pause recording for ' + item.name + '?'
                  : 'Resume recording for ' + item.name + '?',
                detail: enabled
                  ? 'Existing history stays on the router. The device will still appear while online.'
                  : 'Future activity will be recorded and included in any sync you have set up.',
                confirm: enabled ? 'Pause' : 'Resume',
                success: enabled ? 'Privacy mode enabled.' : 'Recording resumed.',
                command: { op: 'device_privacy', body: { mac: item.mac, enabled } },
              })
            }
          />
          {(d.admin.block || item.blocked) && (
            <>
              <Line />
              <Row
                title={item.blocked ? 'Restore internet' : 'Block internet'}
                icon={
                  item.blocked ? { ios: 'globe', android: 'public' } : { ios: 'nosign', android: 'block' }
                }
                danger={!item.blocked}
                disabled={!admin.enabled || (item.me && !item.blocked)}
                detail={item.me && !item.blocked ? 'Use a different device to block this phone.' : undefined}
                onPress={() =>
                  admin.confirm({
                    title: (item.blocked ? 'Restore internet for ' : 'Block internet for ') + item.name + '?',
                    detail: item.blocked
                      ? 'This device will be able to reach the internet again.'
                      : 'New connections will be blocked until you restore access. The device may disconnect from Wi-Fi.',
                    destructive: !item.blocked,
                    confirm: item.blocked ? 'Restore' : 'Block',
                    success: item.blocked ? 'Internet access restored.' : 'Internet access blocked.',
                    command: { op: item.blocked ? 'unblock' : 'block', body: { mac: item.mac } },
                  })
                }
              />
            </>
          )}
        </Surface>
        <Permission admin={admin} />
      </View>
      <DeviceVPN data={d} item={item} admin={admin} />
      <Section title="Connection">
        {signal != null && (
          <View style={[s.row, s.inset, { flexWrap: 'wrap' }]}>
            <Label style={{ flexGrow: 1 }}>Signal</Label>
            <SignalStrength value={signal} />
          </View>
        )}
        <Fact label="Address" value={item.ip} />
        <Fact label="MAC" value={item.mac} />
        <Fact label="Connected for" value={elapsed(item.connectedSeconds)} />
        {!item.online && !item.private && !!item.lastSeen && (
          <Fact label="Last seen" value={new Date(item.lastSeen * 1000).toLocaleString()} />
        )}
        <Fact label="Port" value={item.port} />
        <Fact label="Network" value={item.segment} />
        {(!d.admin.vpn || item.upstream || !d.vpn.some((t) => t.id === item.tunnelId)) && (
          <Fact label="VPN" value={item.vpn} />
        )}
        {item.band && <Fact label="Band" value={item.band + ' GHz'} />}
        <Fact label="Channel" value={item.channel} />
        {item.latencyMs != null && !item.private && <Fact label="Latency" value={item.latencyMs + ' ms'} />}
      </Section>
      {!item.private && !!events.length && (
        <Section title="Recent activity">
          {events.map((event, i) => (
            <View key={i}>
              {!!i && <Line />}
              <View style={[s.inset, { gap: 4 }]}>
                <Label>{keepUnits(event.text)}</Label>
                <Label muted>
                  {d.ts - event.ts < 86400 ? clock(event.ts) : new Date(event.ts * 1000).toLocaleDateString()}
                </Label>
              </View>
            </View>
          ))}
        </Section>
      )}
      {!admin.simulated && (
        <Surface>
          <Dashboard page="devices" title="Open device dashboard" />
        </Surface>
      )}
      {editing && (
        <Editor
          initial={item.name}
          title="Rename device"
          cancel={() => setEditing(false)}
          save={(name) => {
            setEditing(false)
            admin.confirm({
              title: 'Rename ' + item.name + '?',
              detail: 'This device will appear as “' + name + '” on the network.',
              confirm: 'Rename',
              success: 'Device renamed.',
              command: { op: 'rename', body: { mac: item.mac, name } },
            })
          }}
        />
      )}
    </Page>
  )
}
