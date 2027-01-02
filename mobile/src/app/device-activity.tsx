import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, AppState, FlatList, Pressable, View } from 'react-native'
import { Stack, useIsFocused } from 'expo-router'
import { useLibrary, useReading } from '@/connection/provider'
import type { Device, Snapshot } from '@/model'
import type { LogEvent } from '@/network/events-log'
import { keepUnits } from '@/ui/measurements'
import {
  type Connection,
  matchesConnection,
  openConnections,
  savedConnections,
} from '@/model/device-connections'
import { Choices } from '@/network/choices'
import { Notice, Page } from '@/ui/connection-state'
import { AppIcon, bytes, clock, Empty, Label, Line, s, usePalette, touch } from '@/ui/core'
import Action from '@/ui/action'
import { Close } from '@/onboarding/close'

export default function DeviceActivity() {
  // The iOS stack presents this route above the device sheet without a
  // native Back button. Keep dismissal available even during reconnects.
  return (
    <>
      {process.env.EXPO_OS === 'ios' && <Close label="Close" />}
      <DeviceActivityContent />
    </>
  )
}

function DeviceActivityContent() {
  const { source, current } = useLibrary()
  const { snapshot, via, error, stale, refreshing } = useReading()
  const focused = useIsFocused()
  const [mac] = useState(() => source.device())
  const item = snapshot?.devices.find((d) => d.mac === mac) ?? snapshot?.offline.find((d) => d.mac === mac)
  const [foreground, setForeground] = useState(AppState.currentState === 'active')
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setForeground(state === 'active'))
    return () => sub.remove()
  }, [])
  // Discard paused and saved rows as soon as the route, access or privacy state changes.
  if (!snapshot || error || stale || refreshing || !focused || !foreground) return <Page />
  if (!item || item.private) {
    return (
      <Page>
        <Empty>{item ? 'Privacy mode is on for this device.' : 'This device is no longer listed.'}</Empty>
      </Page>
    )
  }
  const saved =
    !current?.paired && !current?.pairedKeys && !!source.session && snapshot.admin.domains === true
  return (
    <Connections
      key={[
        current?.id,
        via,
        item.mac,
        saved,
        snapshot.flowSupport,
        snapshot.flowBytes,
        !!snapshot.savedDays.length,
      ].join(':')}
      device={item}
      snapshot={snapshot}
      saved={saved}
    />
  )
}

function Connections({ device, snapshot, saved }: { device: Device; snapshot: Snapshot; saved: boolean }) {
  const { source } = useLibrary()
  const { activity } = useReading()
  const p = usePalette()
  const days = snapshot.savedDays
  const canRead = saved && days.length > 0
  const periods = [...(snapshot.flowSupport ? ['Live'] : []), ...(canRead ? ['Saved'] : []), 'Logs']
  const [period, change] = useState(!device.online && canRead ? 'Saved' : periods[0])
  const selected = periods.includes(period) ? period : periods[0]
  const [date, select] = useState<string>()
  const [input, setInput] = useState('')
  const query = useDeferredValue(input)
  const [paused, pause] = useState<(Connection | LogEvent)[]>()
  const live = selected === 'Live'
  const logs = selected === 'Logs'
  const target = selected === 'Saved' ? (date && days.includes(date) ? date : days.at(-1)) : undefined
  const [reply, setReply] = useState<{ date: string; items?: Connection[] }>()
  const [attempt, retry] = useState(0)
  const mac = device.mac
  useEffect(() => {
    const session = source.session
    if (!target || !session) return
    const controller = new AbortController()
    setReply(undefined)
    session
      .query('day', { date: target }, controller.signal)
      .then((raw) => {
        if (!controller.signal.aborted) setReply({ date: target, items: savedConnections(raw, mac) })
      })
      .catch(() => {
        if (!controller.signal.aborted) setReply({ date: target })
      })
    return () => controller.abort()
  }, [source, mac, target, attempt])
  const result = target && reply?.date === target ? reply : undefined
  const rows = useMemo(() => {
    if (paused) return paused
    if (logs) return (activity ?? snapshot.events).filter((e) => e.who === mac)
    return live ? openConnections(device.connections, snapshot.flowBytes) : (result?.items ?? [])
  }, [live, logs, activity, snapshot.events, mac, paused, device.connections, snapshot.flowBytes, result])
  const found = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q
      ? rows.filter((row) =>
          'who' in row
            ? row.text.toLowerCase().includes(q) || row.kind.toLowerCase().includes(q)
            : matchesConnection(row, q),
        )
      : rows
  }, [rows, query])
  const dates = useMemo(() => (target ? [...days].reverse() : []), [days, target])
  return (
    <>
      <Stack.Screen options={{ title: periods.length > 1 ? 'Connections and logs' : 'Device logs' }} />
      <Stack.SearchBar
        headerIconColor={p.ink}
        textColor={p.ink}
        hintTextColor={p.secondary}
        placeholder={logs ? 'Search logs' : 'App, address or port'}
        placement="integratedButton"
        allowToolbarIntegration={false}
        hideWhenScrolling
        onChangeText={(event) => setInput(event.nativeEvent.text)}
        onCancelButtonPress={() => setInput('')}
      />
      <FlatList<Connection | LogEvent>
        style={{ backgroundColor: p.bg }}
        contentContainerStyle={[s.content, { gap: 0 }]}
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        data={found}
        initialNumToRender={10}
        windowSize={5}
        keyExtractor={(item, index) =>
          index + '-' + ('who' in item ? item.ts : (item.ts ?? item.destination))
        }
        ListHeaderComponent={
          <View style={{ gap: 12, paddingBottom: 8 }}>
            <Notice />
            <Label accessibilityRole="header" style={{ fontWeight: '600', fontSize: 20, lineHeight: 27 }}>
              {device.name}
            </Label>
            {periods.length > 1 && (
              <Choices
                label="Device activity"
                labels={periods}
                value={selected}
                change={(next) => {
                  pause(undefined)
                  change(next)
                }}
              />
            )}
            {target && (
              <FlatList
                horizontal
                data={dates}
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ gap: 6 }}
                keyExtractor={(day) => day}
                renderItem={({ item: day }) => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: day === target }}
                    onPress={() => select(day)}
                    style={{
                      paddingHorizontal: 14,
                      minHeight: touch,
                      justifyContent: 'center',
                      borderRadius: 8,
                      backgroundColor: day === target ? p.ink : p.surface,
                    }}
                  >
                    <Label muted style={{ color: day === target ? p.bg : p.ink }}>
                      {new Date(day + 'T12:00:00').toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </Label>
                  </Pressable>
                )}
              />
            )}
            {(live || logs || result?.items) && (
              <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
                <Label muted>
                  {found.length}{' '}
                  {logs
                    ? found.length === 1
                      ? 'event'
                      : 'events'
                    : live
                      ? found.length === 1
                        ? 'connection'
                        : 'connections'
                      : found.length === 1
                        ? 'saved sample'
                        : 'saved samples'}
                </Label>
                {(live || logs) && (paused || rows.length > 0) && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => pause(paused ? undefined : rows)}
                    style={[s.row, { minHeight: touch, gap: 6 }]}
                  >
                    <AppIcon
                      name={
                        paused
                          ? { ios: 'play.fill', android: 'play_arrow' }
                          : { ios: 'pause.fill', android: 'pause' }
                      }
                      size={16}
                    />
                    <Label>{paused ? 'Resume' : 'Pause'}</Label>
                  </Pressable>
                )}
              </View>
            )}
          </View>
        }
        ListEmptyComponent={
          target && !result ? (
            <ActivityIndicator />
          ) : result && !result.items ? (
            <Action title="Try again" detail="Couldn’t read this date." press={() => retry((n) => n + 1)} />
          ) : (
            <Empty>
              {logs
                ? rows.length
                  ? 'No events match this search.'
                  : 'No events recorded for this device.'
                : rows.length
                  ? 'No connections match this search.'
                  : live
                    ? device.online
                      ? 'No open connections right now.'
                      : 'This device is offline.'
                    : 'No saved traffic samples for this date.'}
            </Empty>
          )
        }
        ItemSeparatorComponent={() => <Line inset={0} />}
        renderItem={({ item }) =>
          'who' in item ? (
            <View style={{ gap: 4, paddingVertical: 12 }}>
              <Label selectable>{keepUnits(item.text)}</Label>
              <Label muted>
                {new Date(item.ts * 1000).toLocaleString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                })}
              </Label>
            </View>
          ) : (
            <View style={{ gap: 4, paddingVertical: 12 }}>
              <View style={[s.row, { alignItems: 'baseline' }]}>
                <Label selectable style={{ fontWeight: '500', flex: 1 }}>
                  {item.destination}
                </Label>
                {item.bytes != null && <Label style={s.number}>{bytes(item.bytes)}</Label>}
              </View>
              <Label muted selectable>
                {[
                  item.app,
                  item.ip !== item.destination && item.ip,
                  [item.protocol, item.port].filter(Boolean).join(' '),
                  item.ts && clock(item.ts),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Label>
            </View>
          )
        }
      />
    </>
  )
}
