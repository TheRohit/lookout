import { SignalStrength } from '@/ui/signal-strength'
import { keepUnits } from '@/ui/measurements'
import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { Close } from '@/onboarding/close'
import { Stack, router } from 'expo-router'
import { useLibrary, useReading } from '@/connection/provider'
import type { Device } from '@/model'
import { AppIcon, Empty, Fact, Label, Line, s, Section, Surface, elapsed, clock, usePalette } from '@/ui/core'
import { Page } from '@/ui/connection-state'
import { Rates, TrafficChart } from '@/ui/traffic'
import { AppTile, DeviceMark } from '@/icons'
import { Permission, Row, useAdmin } from '@/admin/controls'
import Setting from '@/admin/switch'
import { DeviceVPN } from '@/admin/vpn'
import { DeviceEditor } from '@/admin/device-editor'
import { Dashboard } from '@/ui/dashboard'

// Hold the draft above the list and its responsive panes. A picker may
// temporarily hide the list when returning to a private HTTP connection.
export function useDeviceEditor() {
  const { source } = useLibrary()
  const { snapshot, error, refreshing } = useReading()
  const admin = useAdmin()
  const [editing, setEditing] = useState<{ source: typeof source; item: Device }>()
  const mac = editing?.item.mac
  const live =
    mac && (snapshot?.devices.find((d) => d.mac === mac) ?? snapshot?.offline.find((d) => d.mac === mac))
  const keep =
    editing && editing.source === source && !admin.paired && (live || error?.code === 'confirm' || refreshing)
  useEffect(() => {
    if (editing && !keep) setEditing(undefined)
  }, [editing, keep])
  return {
    edit: (item: Device) => setEditing({ source, item }),
    editor:
      keep && editing ? (
        <DeviceEditor
          key={mac}
          device={live || editing.item}
          admin={admin}
          close={() => setEditing(undefined)}
        />
      ) : null,
    admin,
  }
}

export function DeviceDetail({
  mac,
  sheet = false,
  edit,
  admin,
}: {
  mac: string
  sheet?: boolean
  edit: (item: Device) => void
  admin: ReturnType<typeof useAdmin>
}) {
  const { source } = useLibrary()
  const { snapshot: d, error, stale, refreshing } = useReading()
  const toolbar = sheet && process.env.EXPO_OS === 'ios'
  const p = usePalette()
  const item = d?.devices.find((n) => n.mac === mac) ?? d?.offline.find((n) => n.mac === mac)
  if (!d || !item)
    return (
      <Page sheet={sheet} embedded={!sheet}>
        {toolbar && <Close label="Close" />}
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
        ? 'This device'
        : item.link === 'wired'
          ? 'Ethernet'
          : toolbar && item.ssid
            ? 'Wi-Fi · ' + item.ssid
            : (item.ssid ?? 'Online')
  const signal = item.signalDbm
  return (
    <Page sheet={sheet} embedded={!sheet}>
      {toolbar && <Close label="Close" />}
      {toolbar && admin.enabled && (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button icon="pencil" accessibilityLabel="Edit device" onPress={() => edit(item)} />
        </Stack.Toolbar>
      )}
      {toolbar && <Stack.Title>{item.name}</Stack.Title>}
      <View style={[s.row, { paddingHorizontal: 4, gap: 16 }]}>
        <DeviceMark device={item} size={52} />
        <View style={{ flex: 1, gap: 5 }}>
          <Label
            style={{
              fontSize: toolbar ? 16 : 19,
              lineHeight: toolbar ? 23 : 27,
              fontWeight: toolbar ? '500' : '600',
              color: item.blocked ? p.bad : p.ink,
            }}
          >
            {toolbar ? status : item.name}
          </Label>
          <Label muted selectable>
            {[!toolbar && status, node?.name, sheet && item.ip].filter(Boolean).join(' · ') || item.mac}
          </Label>
        </View>
        {!toolbar && !admin.paired && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit device"
            disabled={!admin.enabled}
            onPress={() => edit(item)}
            style={({ pressed }) => ({
              width: 48,
              height: 48,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 24,
              backgroundColor: pressed ? p.soft : p.surface,
            })}
          >
            <AppIcon name={{ ios: 'pencil', android: 'edit' }} color={admin.enabled ? p.ink : p.tertiary} />
          </Pressable>
        )}
      </View>
      {item.online && !item.private && !item.blocked && (
        <>
          <View style={{ gap: 12 }}>
            <Rates down={item.downMbps} up={item.upMbps} />
            {!!item.spark.length && (
              <TrafficChart
                values={item.spark}
                end={d.ts}
                span={d.intervalSeconds * (item.spark.length - 1)}
              />
            )}
            {!!item.apps.length && (
              <View
                style={[s.row, { flexWrap: 'wrap' }, toolbar && !!item.spark.length && { marginTop: 22 }]}
              >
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
          {!item.private &&
            (d.flowSupport || (!admin.paired && d.savedDays.length > 0 && d.admin.domains)) && (
              <>
                <Row
                  title="Connections"
                  navigation
                  disabled={!!error || stale || refreshing}
                  onPress={() => {
                    source.selectDevice(item.mac)
                    router.navigate('/device-activity')
                  }}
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
          {!admin.paired && !admin.simulated && (
            <>
              <Line />
              <Row
                title="Erase history"
                danger
                disabled={!admin.enabled}
                onPress={() =>
                  admin.confirm({
                    title: 'Erase history for ' + item.name + '?',
                    detail:
                      'Permanently remove this device’s saved history from the router and pending uploads. Copies already sent to cloud destinations will remain.',
                    confirm: 'Erase history',
                    destructive: true,
                    success: 'Device history erased.',
                    command: { op: 'erase_history', body: { mac: item.mac } },
                  })
                }
              />
            </>
          )}
          {(d.admin.block || item.blocked) && (
            <>
              <Line />
              <Row
                title={item.blocked ? 'Restore internet' : 'Block internet'}
                danger={!item.blocked}
                disabled={!admin.enabled || (item.me && !item.blocked)}
                detail={
                  item.me && !item.blocked ? 'To block this device, open Lookout on another one.' : undefined
                }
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
    </Page>
  )
}
