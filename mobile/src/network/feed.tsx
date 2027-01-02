import { keepUnits } from '@/ui/measurements'
import { useMemo, useDeferredValue, useState } from 'react'
import { View, FlatList, Pressable } from 'react-native'
import { Stack, router } from 'expo-router'
import { useLibrary, useReading } from '@/connection/provider'
import type { Device, Snapshot } from '@/model'
import { Notice, Page, Refresh } from '@/ui/connection-state'
import { AppIcon, bytes, clock, Label, Line, s, usePalette, Empty } from '@/ui/core'
import { DeviceMark, WebGlyph } from '@/icons'
import { Choices } from './layout'
import { eventFilters, inFilter } from './events-log'

type Item = {
  ts: number
  mac?: string
  source: string
  text: string
  kind: string
  caption?: string
  size?: number | null
}
const eventTime = (ts: number, now: number) =>
  new Date(now * 1000).toDateString() === new Date(ts * 1000).toDateString()
    ? clock(ts)
    : new Date(ts * 1000).toLocaleString(undefined, {
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
      })

export default function Feed({ live }: { live: boolean }) {
  const { snapshot, preview } = useReading()
  if (preview)
    return (
      <Page>
        <Empty>Activity will appear when the router reconnects.</Empty>
      </Page>
    )
  return snapshot ? <FeedList live={live} d={snapshot} /> : <Page />
}

function FeedList({ live, d }: { live: boolean; d: Snapshot }) {
  const { source } = useLibrary(),
    p = usePalette()
  const [filter, setFilter] = useState('All'),
    [input, setInput] = useState('')
  const q = useDeferredValue(input.trim().toLowerCase())
  const devices = useMemo(() => new Map([...d.devices, ...d.offline].map((item) => [item.mac, item])), [d])
  const labels = live
    ? Array.from(new Set(['All', ...d.flows.map((f) => f.protocol), filter]))
    : [...eventFilters]
  const { activity } = useReading()
  const log = activity ?? d.events
  // Connections count what is listed; events count against the whole log, as the dashboard does.
  const total = live ? 0 : log.length
  const rows = useMemo(() => {
    const results: Item[] = []
    const byAddress = new Map(d.devices.map((item) => [item.ip ?? item.mac, item]))
    if (live) {
      for (const f of d.flows) {
        if (filter !== 'All' && f.protocol !== filter) continue
        const owner = byAddress.get(f.source) ?? devices.get(f.source.toLowerCase())
        if (owner?.private) continue
        results.push({
          ts: f.ts,
          source: owner?.name ?? f.source,
          mac: owner?.mac,
          text: f.destination,
          kind: f.protocol,
          caption: f.port == null ? undefined : 'Port ' + f.port,
          size: f.bytes,
        })
      }
    } else {
      for (const e of log) {
        if (!inFilter(filter, e)) continue
        const owner = devices.get(e.who)
        results.push({
          ts: e.ts,
          source: owner?.name ?? (e.who === 'router' ? d.router.name : e.who),
          mac: owner?.mac,
          text: e.text.replace(
            /\b([0-9a-f]{2}:){5}[0-9a-f]{2}\b/gi,
            (m) => devices.get(m.toLowerCase())?.name ?? m,
          ),
          kind: e.kind,
        })
      }
    }
    return q
      ? results.filter((r) =>
          [r.text, r.kind, r.caption, r.source, r.mac && devices.get(r.mac)?.ip].some((v) =>
            v?.toLowerCase().includes(q),
          ),
        )
      : results
  }, [d, devices, filter, live, log, q])
  return (
    <>
      <Stack.SearchBar
        headerIconColor={p.ink}
        textColor={p.ink}
        hintTextColor={p.secondary}
        placeholder={live ? 'Device, server or port' : 'Device or event'}
        placement="integratedButton"
        allowToolbarIntegration={false}
        hideWhenScrolling
        onChangeText={(e) => setInput(e.nativeEvent.text)}
        onCancelButtonPress={() => setInput('')}
      />
      <FlatList
        data={rows}
        initialNumToRender={9}
        windowSize={5}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        style={{ backgroundColor: p.bg }}
        contentContainerStyle={[s.content, { gap: 0 }]}
        refreshControl={source.session ? <Refresh /> : undefined}
        keyExtractor={(item, i) => item.ts + '-' + i}
        ListHeaderComponent={
          <View style={{ gap: 6, paddingBottom: 4 }}>
            <Notice />
            <View
              style={!live ? [s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }] : { gap: 12 }}
            >
              <Choices value={filter} labels={labels} change={setFilter} preferMenu={!live} />
              <Label muted>
                {rows.length < total ? rows.length + ' of ' + total : rows.length}{' '}
                {live ? 'connection' : 'event'}
                {Math.max(rows.length, total) === 1 ? '' : 's'}
              </Label>
            </View>
          </View>
        }
        ItemSeparatorComponent={() => <Line inset={44} />}
        ListEmptyComponent={
          <Empty>
            {live && !d.flowSupport
              ? 'This router isn’t reporting live connections.'
              : q || filter !== 'All'
                ? 'Nothing matched. Try another search or filter.'
                : live
                  ? 'New connections appear as devices open them.'
                  : 'Activity will appear when devices join or leave.'}
          </Empty>
        }
        renderItem={({ item: r }) => {
          const device = r.mac ? devices.get(r.mac) : undefined
          return <FeedRow item={r} device={device} live={live} now={d.ts} />
        }}
      />
    </>
  )
}

export function FeedRow({
  item: r,
  device,
  live,
  now,
}: {
  item: Item
  device?: Device
  live?: boolean
  now: number
}) {
  const { source } = useLibrary(),
    p = usePalette()
  const color = r.kind === 'crash' ? p.bad : r.kind === 'warn' ? p.amber : p.secondary
  return (
    <Pressable
      accessibilityRole={device ? 'button' : undefined}
      disabled={!device}
      onPress={() => {
        if (device) {
          source.selectDevice(device.mac)
          router.navigate('/device')
        }
      }}
      style={({ pressed }) => [
        s.row,
        { alignItems: 'flex-start', paddingVertical: 13, opacity: pressed ? 0.55 : 1 },
      ]}
    >
      {device ? (
        <DeviceMark device={device} />
      ) : (
        <View style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}>
          <WebGlyph name={r.mac ? 'unknown' : 'gw'} size={20} color={p.secondary} />
        </View>
      )}
      <View style={{ flex: 1, gap: 4 }}>
        <View style={[s.row, { alignItems: 'baseline', flexWrap: 'wrap', rowGap: 4 }]}>
          <Label style={{ flexGrow: 1, flexShrink: 1, fontWeight: '600' }}>{r.source}</Label>
          <View style={[s.row, { gap: 6 }]}>
            <Label muted style={{ fontSize: 13 }}>
              {eventTime(r.ts, now)}
            </Label>
            {!!device && (
              <AppIcon
                name={{ ios: 'chevron.right', android: 'chevron_right' }}
                color={p.tertiary}
                size={11}
              />
            )}
          </View>
        </View>
        <Label muted style={{ color }}>
          {keepUnits(r.text)}
        </Label>
        {live && (
          <Label muted style={{ fontVariant: ['tabular-nums'], fontSize: 14 }}>
            {[r.kind, r.caption, r.size != null ? bytes(r.size) : null].filter(Boolean).join(' · ')}
          </Label>
        )}
      </View>
    </Pressable>
  )
}
