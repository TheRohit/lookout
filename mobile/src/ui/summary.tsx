import { AppTile, ProviderMark } from '@/icons'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { router, type Href } from 'expo-router'
import type { Range, Snapshot } from '@/model'
import { AppIcon, Label, s, bytes, number, usePalette, useStacked, Line } from './core'
import { Rates, TrafficChart } from './traffic'
import { VolumeChart } from './volume-chart'
import { weakClients } from '@/network/signal'
import RangeMenu from './chart-range'

export function Volume({ down, up }: { down: number | null; up: number | null }) {
  const p = usePalette()
  return (
    <View style={{ gap: 6 }}>
      <Label muted>Total transferred</Label>
      <Label style={[s.number, { fontSize: 37, lineHeight: 44, letterSpacing: -1.2 }]}>
        {bytes(down != null && up != null ? down + up : null)}
      </Label>
      <View style={[s.row, { flexWrap: 'wrap', gap: 18 }]}>
        <Label style={[s.number, { color: p.ink, fontSize: 16 }]}>
          <Label style={{ color: p.plot }}>↓</Label> {bytes(down)}
        </Label>
        <Label style={[s.number, { color: p.ink, fontSize: 16 }]}>
          <Label style={{ color: p.good }}>↑</Label> {bytes(up)}
        </Label>
      </View>
    </View>
  )
}

function SummaryLink({ label, value, href }: { label: string; value: string; href: Href }) {
  const p = usePalette()
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.navigate(href)}
      style={({ pressed }) => [s.row, { gap: 6, minHeight: 44, opacity: pressed ? 0.55 : 1 }]}
    >
      <Label muted>
        <Label style={s.number}>{value}</Label> {label}
      </Label>
      <AppIcon name={{ ios: 'chevron.right', android: 'chevron_right' }} size={12} color={p.tertiary} />
    </Pressable>
  )
}

export function Overview({ data: d, stale }: { data: Snapshot; stale: boolean }) {
  const [range, choose] = useState<Range | 'now'>('now')
  const weak = stale ? [] : weakClients(d.devices)
  const p = usePalette()
  const total = d.todayDownBytes != null && d.todayUpBytes != null ? d.todayDownBytes + d.todayUpBytes : null
  const status = stale
    ? 'Last reading'
    : d.router.bridge
      ? 'Bridge mode'
      : d.online === false
        ? 'Internet offline'
        : d.online
          ? 'Internet online'
          : d.router.ap
            ? 'Access point'
            : 'Internet status unknown'
  const isp = d.online && !d.router.bridge && d.isp
  const details = [
    isp,
    d.latencyMs != null && d.online !== false ? number(d.latencyMs) + ' ms' : null,
    d.devices.length + (d.devices.length === 1 ? ' device' : ' devices'),
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <View style={{ gap: range === 'now' ? 8 : 12 }}>
      <View
        style={[
          s.row,
          { justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', rowGap: 4 },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Show router performance"
          onPress={() => router.push('/performance')}
          style={({ pressed }) => [
            s.row,
            { alignItems: 'flex-start', flexShrink: 1, gap: 7, opacity: pressed ? 0.55 : 1 },
          ]}
        >
          {!stale && !d.router.bridge && d.online != null && (
            <View style={{ paddingTop: 4 }}>
              <AppIcon
                name={
                  d.online
                    ? { ios: 'checkmark.circle.fill', android: 'check_circle' }
                    : { ios: 'exclamationmark.circle.fill', android: 'error' }
                }
                size={21}
                color={d.online ? p.good : p.bad}
              />
            </View>
          )}
          <View style={{ gap: 4, flexShrink: 1 }}>
            <View style={[s.row, { gap: 7 }]}>
              <Label
                accessibilityRole="header"
                style={{
                  fontSize: 22,
                  lineHeight: 29,
                  letterSpacing: -0.45,
                  fontWeight: '600',
                  flexShrink: 1,
                }}
              >
                {status}
              </Label>
              <AppIcon
                name={{ ios: 'chevron.right', android: 'chevron_right' }}
                color={p.tertiary}
                size={12}
              />
            </View>
            <View style={[s.row, { gap: 6 }]}>
              {!!isp && <ProviderMark name={isp} size={17} />}
              <Label muted style={{ flexShrink: 1 }}>
                {details}
              </Label>
            </View>
          </View>
        </Pressable>
        <View style={{ marginTop: -7 }}>
          <RangeMenu value={range} choose={choose} />
        </View>
      </View>
      {!!weak.length && (
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Show affected Wi-Fi devices"
          onPress={() =>
            router.navigate({ pathname: '/wifi', params: { weak: '1', focusId: String(Date.now()) } })
          }
          style={({ pressed }) => [s.row, { opacity: pressed ? 0.55 : 1, gap: 7, minHeight: 44 }]}
        >
          <AppIcon
            size={21}
            name={{ ios: 'wifi.exclamationmark', android: 'signal_wifi_bad' }}
            color={p.amber}
          />
          <Label style={{ fontSize: 16, flexShrink: 1, color: p.amber, fontWeight: '500' }}>
            {weak.length === 1
              ? (weak[0].private ? 'One device' : weak[0].name) + ' has a weak signal'
              : weak.length + ' devices have weak signals'}
          </Label>
          <AppIcon name={{ ios: 'chevron.right', android: 'chevron_right' }} size={12} color={p.amber} />
        </Pressable>
      )}
      {range !== 'now' ? (
        <VolumeChart compact key={range} range={range} history={d.history[range]} end={d.ts} />
      ) : (
        <>
          <Rates prominent down={d.downMbps} up={d.upMbps} />
          <TrafficChart
            live={!stale}
            mode="overview"
            down={d.spark}
            up={d.sparkUp}
            end={d.ts}
            span={Math.max(0, Math.max(d.spark.length, d.sparkUp?.length ?? 0) - 1) * d.intervalSeconds}
          />
        </>
      )}
      {range === 'now' && (total != null || d.blocked != null) && (
        <View style={{ marginBottom: -10 }}>
          <Line inset={0} />
          <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 0 }]}>
            {total != null && <SummaryLink href="/insights" label="today" value={bytes(total)} />}
            {d.blocked != null && (
              <SummaryLink
                href="/protection"
                label={d.blocked === 1 ? 'DNS block' : 'DNS blocks'}
                value={d.blocked.toLocaleString()}
              />
            )}
          </View>
        </View>
      )}
    </View>
  )
}
export function Ranked({
  rows,
  limit = 5,
}: {
  rows: { name: string; value: number; label: string }[]
  limit?: number
}) {
  const p = usePalette(),
    stack = useStacked()
  const [all, show] = useState(false)
  const sorted = [...rows].sort((a, b) => b.value - a.value)
  const peak = sorted[0]?.value || 1
  return (
    <View style={[s.inset, { gap: 16 }]}>
      {sorted.slice(0, all ? sorted.length : limit).map((r, i) => (
        <View key={r.name + i} style={s.row}>
          <AppTile name={r.name} />
          <View style={{ flex: 1, gap: 6 }}>
            <View style={[stack ? { gap: 4 } : s.row, { justifyContent: 'space-between' }]}>
              <Label style={{ flexShrink: 1 }}>{r.name}</Label>
              <Label muted style={{ fontVariant: ['tabular-nums'] }}>
                {r.label}
              </Label>
            </View>
            <View style={{ height: 4, borderRadius: 3, backgroundColor: p.rule }}>
              <View
                style={{
                  height: 4,
                  borderRadius: 3,
                  width: ((r.value / peak) * 100 + '%') as `${number}%`,
                  backgroundColor: p.plot,
                }}
              />
            </View>
          </View>
        </View>
      ))}
      {rows.length > limit && (
        <Pressable accessibilityRole="button" onPress={() => show(!all)} hitSlop={8}>
          <Label style={{ color: p.ink }}>{all ? 'Show less' : 'Show all ' + rows.length}</Label>
        </Pressable>
      )}
    </View>
  )
}
