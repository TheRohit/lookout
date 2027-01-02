import { Fragment, useState } from 'react'
import { View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { AppTile } from '@/icons'
import type { Device } from '@/model'
import { historySamples } from '@/model/device-usage'
import { AppIcon, Fact, Label, Line, s, Section, usePalette } from './core'
import { dbm, formatMbps, keepUnits } from './measurements'
import { series } from './plot'

export function UsingNow({ item }: { item: Device }) {
  const [more, show] = useState(false)
  const usage = item.using
  if (!usage || item.private || item.blocked || !item.online) return null
  const { active, unnamed } = usage
  if (!active.length && !unnamed) return null
  return (
    <Section
      title="Using now"
      immediate
      action={active.length > 3 ? (more ? 'Show less' : 'See all (' + active.length + ')') : undefined}
      press={() => show(!more)}
    >
      {(more ? active : active.slice(0, 3)).map(({ kind, name, open, rate }, i) => (
        <Fragment key={i}>
          {!!i && <Line inset={56} />}
          <View style={[s.row, s.inset]}>
            {kind === 'app' ? (
              <AppTile name={name} size={28} />
            ) : (
              <AppIcon size={28} name={{ ios: 'globe', android: 'language' }} />
            )}
            <View style={{ flex: 1, gap: 4 }}>
              <Label selectable style={{ fontWeight: '500' }}>
                {name}
              </Label>
              <Label
                muted
                style={{ fontVariant: ['tabular-nums'] }}
                accessibilityLabel={[
                  open + (open === 1 ? ' open connection' : ' open connections'),
                  rate && 'Download ' + formatMbps(rate.down) + ' Mbps',
                  rate && 'Upload ' + formatMbps(rate.up) + ' Mbps',
                ]
                  .filter(Boolean)
                  .join(', ')}
              >
                {keepUnits(
                  [
                    open + ' open',
                    rate && '↓ ' + formatMbps(rate.down) + ' Mbps',
                    rate && '↑ ' + formatMbps(rate.up) + ' Mbps',
                  ]
                    .filter(Boolean)
                    .join(' · '),
                )}
              </Label>
            </View>
          </View>
        </Fragment>
      ))}
      {unnamed > 0 && <Fact label="Other connections" value={unnamed} />}
    </Section>
  )
}

function HistoryLine({ samples, signal = false }: { samples: (number | null)[]; signal?: boolean }) {
  const [width, setWidth] = useState(0)
  const p = usePalette()
  const known = samples.filter((n) => n != null)
  if (!known.length) return null
  const min = Math.min(...known),
    max = Math.max(...known)
  const low = signal ? Math.min(-80, min) : 0
  const high = signal ? Math.max(-40, max) : max || 1
  // Right-align the retained intervals. Missing samples stay empty even on
  // short histories, so a new device never looks a whole day old.
  const values = Array(96 - samples.length)
    .fill(null)
    .concat(samples.map((v) => (v == null ? null : v - low)))
  const range = signal
    ? min === max
      ? dbm(min)
      : dbm(min) + ' to ' + dbm(max)
    : 'Peak ' + formatMbps(max) + ' Mbps'
  return (
    <View
      style={[s.inset, { gap: 4 }]}
      accessible
      accessibilityLabel={(signal ? 'Signal, ' : 'Activity, ') + range}
    >
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 }]}>
        <Label>{signal ? 'Signal' : 'Activity'}</Label>
        <Label muted>{keepUnits(range)}</Label>
      </View>
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: 62 }}>
        {width > 12 && (
          <Svg width={width} height={62}>
            <Path d={'M6 52H' + (width - 6)} stroke={p.rule} />
            <Path
              d={series(values, 96, width, high - low, 62).line}
              stroke={signal ? p.good : p.plot}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              fill="none"
            />
          </Svg>
        )}
      </View>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Label muted style={{ fontSize: 13 }}>
          24h ago
        </Label>
        <Label muted style={{ fontSize: 13 }}>
          Latest
        </Label>
      </View>
    </View>
  )
}

export function DeviceHistory({ item }: { item: Device }) {
  if (item.private || !item.online) return null
  const signal = historySamples(item.signalHistory ?? [], true)
  const activity = historySamples(item.activityHistory ?? [], false)
  const hasSignal = signal.some((v) => v != null)
  const hasActivity = activity.some((v) => v != null)
  if (!hasSignal && !hasActivity) return null
  return (
    <Section title="Last 24 hours">
      {hasSignal && <HistoryLine signal samples={signal} />}
      {hasSignal && hasActivity && <Line />}
      {hasActivity && <HistoryLine samples={activity} />}
    </Section>
  )
}

export function DeviceDns({ item }: { item: Device }) {
  const [more, show] = useState(false)
  const dns = item.dns
  if (!dns || item.private || !item.online) return null
  const { apps, sites, blocked } = dns
  if (!apps.length && !sites.length && !blocked) return null
  return (
    <Section
      title="DNS lookups"
      immediate
      action={apps.length > 3 || sites.length > 3 ? (more ? 'Show less' : 'Show all') : undefined}
      press={() => show(!more)}
    >
      {blocked != null && <Fact label="Blocked today" value={blocked.toLocaleString()} />}
      {[apps, sites].map((rows, i) =>
        rows.length ? (
          <View key={i} style={[s.inset, { gap: 10 }]}>
            <Label style={{ fontWeight: '500' }}>{i ? 'By site' : 'By app'}</Label>
            {(more ? rows : rows.slice(0, 3)).map(({ name, count }, j) => (
              <View key={j} style={s.row}>
                <Label muted selectable style={{ flex: 1 }}>
                  {name}
                </Label>
                <Label muted style={{ fontVariant: ['tabular-nums'] }}>
                  {count.toLocaleString()}
                </Label>
              </View>
            ))}
          </View>
        ) : null,
      )}
    </Section>
  )
}
