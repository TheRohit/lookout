import { Meter } from '@/ui/meter'
import { usePaneDimensions } from '@/ui/panes'
import { groupRadios } from './graph'
import { Fragment, useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import type { Device, Radio, Snapshot } from '@/model'
import { DeviceRow } from '@/ui/device-row'
import { series } from '@/ui/plot'
import { AppIcon, Fact, Label, Line, number, s, usePalette } from '@/ui/core'
import { dbm, keepUnits } from '@/ui/measurements'
import { recordRetries, retryDistribution } from './wifi-diagnostics'

export function SignalRows({ items, now }: { items: Device[]; now: number }) {
  return items.map((device, i) => (
    <Fragment key={device.mac}>
      {!!i && <Line inset={66} />}
      <DeviceRow device={device} now={now} signal />
    </Fragment>
  ))
}

const thresholds = [0, 5, 10, 15, 20, 25, 35]
function BandRetries({
  distribution: { counts, high, total, band },
  ts,
  interval,
}: {
  distribution: NonNullable<ReturnType<typeof retryDistribution>>
  ts: number
  interval: number
}) {
  const p = usePalette()
  const [previous, remember] = useState(() => ({ ts, counts: [high] }))
  const trend = recordRetries(previous, ts, interval, high)
  useEffect(() => {
    if (trend !== previous) remember(trend)
  }, [trend, previous])
  const peak = Math.max(...counts)
  const recent = trend.counts
  const summary = counts
    .map(
      (n, i) =>
        n +
        (i === 6 ? ' at 35% or more' : ' from ' + thresholds[i] + '% to under ' + thresholds[i + 1] + '%'),
    )
    .join(', ')
  return (
    <>
      <Line inset={0} />
      <View style={[s.inset, { gap: 8 }]}>
        <Label style={{ fontWeight: '500' }}>Wi-Fi retries on {band} GHz</Label>
        <View style={[s.row, { gap: 8 }]}>
          <Label muted style={{ flex: 1 }}>
            {high} of {total} {total === 1 ? 'device' : 'devices'} at 10% or more
          </Label>
          {recent.length > 2 && Math.max(...recent) !== Math.min(...recent) && (
            <View
              accessible
              style={{ width: 96, alignItems: 'center' }}
              accessibilityRole="image"
              accessibilityLabel={
                'Devices at 10% or more over the last ' +
                recent.length +
                ' readings, lowest ' +
                Math.min(...recent) +
                ', highest ' +
                Math.max(...recent) +
                ', latest ' +
                recent.at(-1)
              }
            >
              <Svg width={88} height={40}>
                <Path
                  d={series(recent, recent.length, 88, Math.max(total, ...recent), 40).line}
                  fill="none"
                  stroke={p.plot}
                  strokeWidth={2}
                  strokeLinejoin="round"
                />
              </Svg>
              <Label muted style={{ fontSize: 12, lineHeight: 16, textAlign: 'center' }}>
                {recent.length} readings
              </Label>
            </View>
          )}
        </View>
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={'Devices by Wi-Fi retry percentage, ' + summary}
          style={{ flexDirection: 'row', gap: 3 }}
        >
          {counts.map((n, i) => (
            <View key={i} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
              {!!n && (
                <Label muted style={{ fontSize: 13, lineHeight: 17 }}>
                  {n}
                </Label>
              )}
              <View
                style={{
                  width: '90%',
                  height: n ? Math.max(2, (28 * n) / peak) : 1,
                  backgroundColor: !n ? p.rule : i >= 2 ? p.amber : p.plot,
                }}
              />
              <Label
                muted
                adjustsFontSizeToFit
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
                style={{ fontSize: 12, lineHeight: 16 }}
              >
                {i === 0 ? '<5%' : thresholds[i] + '%'}
                {i === 6 ? '+' : ''}
              </Label>
            </View>
          ))}
        </View>
      </View>
    </>
  )
}

function RadioRow({
  radio: r,
  name,
  clients,
  now,
  expanded,
  toggle,
}: {
  radio: Radio
  name: string
  clients: Device[]
  now: number
  expanded: boolean
  toggle: () => void
}) {
  const p = usePalette()
  const { width, fontScale } = usePaneDimensions()
  const stack = (Math.min(width, 760) - 66) / fontScale < 268
  const usage = r.busyPercent != null && r.busyPercent >= 0 && r.busyPercent <= 100 ? r.busyPercent : null
  const busy = usage != null && usage >= 70
  const band = r.band && keepUnits(r.band + ' GHz')
  const channel = r.channel ? 'Ch ' + r.channel : null
  const count = r.stations ?? (clients.length || null)
  const devices = count != null ? count + (count === 1 ? ' device' : ' devices') : null
  const percent = usage == null ? null : number(usage) + '%'
  const description = [channel || r.id, devices].filter(Boolean).join(' · ')
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={[
          name,
          band,
          r.channel ? 'Channel ' + r.channel : null,
          devices,
          percent ? 'Channel busy ' + percent + ' of the time' : 'Channel usage unavailable',
        ]
          .filter(Boolean)
          .join(', ')}
        onPress={toggle}
        style={({ pressed }) => [
          s.row,
          s.inset,
          { gap: 8, paddingVertical: 11, backgroundColor: pressed ? p.soft : p.surface },
        ]}
      >
        <View style={[{ flex: 1 }, stack ? { gap: 6 } : [s.row, { gap: 8 }]]}>
          <View style={[{ gap: 4 }, !stack && { flex: 1 }]}>
            <Label style={{ fontSize: 16, lineHeight: 21, fontWeight: '500' }}>{name}</Label>
            <Label muted style={{ fontSize: 14, lineHeight: 19 }}>
              {description}
            </Label>
          </View>
          {percent && usage != null ? (
            <View style={{ gap: 6, alignItems: stack ? 'flex-start' : 'flex-end' }}>
              <Label style={[s.number, { fontSize: 16, lineHeight: 21, color: busy ? p.amber : p.ink }]}>
                {percent}
                <Label muted style={{ fontSize: 14, color: busy ? p.amber : p.secondary }}>
                  {' '}
                  busy
                </Label>
              </Label>
              <View style={{ width: 76 }}>
                <Meter compact ratio={usage / 100} tint={busy ? p.amber : p.plot} />
              </View>
            </View>
          ) : (
            <Label muted>No reading</Label>
          )}
        </View>
        <AppIcon
          name={
            expanded
              ? { ios: 'chevron.up', android: 'expand_less' }
              : { ios: 'chevron.down', android: 'expand_more' }
          }
          size={13}
          color={p.tertiary}
        />
      </Pressable>
      {expanded && (
        <>
          <Line />
          <Fact label="Radio" value={r.id} />
          {r.widthMHz != null && <Fact label="Channel width" value={r.widthMHz + ' MHz'} />}
          {r.noise !== null && <Fact label="Noise" value={dbm(r.noise)} />}
          {r.power !== null && <Fact label="Transmit power" value={dbm(r.power)} />}
          <Fact label="Standard" value={r.standard ? '802.11' + r.standard : null} />
          {r.networks.map((n, j) => (
            <Fact
              key={j}
              label={n.ssid}
              value={
                [n.segment, n.count != null ? n.count + ' connected' : null].filter(Boolean).join(' · ') ||
                '—'
              }
            />
          ))}
          <SignalRows now={now} items={clients} />
        </>
      )}
    </>
  )
}

export function RadioUsage({
  radios,
  data: { nodes, ts: now, intervalSeconds, wifiRetries },
  clients,
  live,
}: {
  radios: Radio[]
  data: Snapshot
  clients: Device[]
  live: boolean
}) {
  const distribution = live ? retryDistribution(radios, wifiRetries) : null
  const [expanded, expand] = useState<string>()
  const groups = groupRadios(radios, clients)
  return (
    <>
      {Array.from(groups, ([id, { radios: group, byId }], index) => {
        const node = nodes.find((item) => (id ? item.id === id : item.self))
        const name = node?.name ?? id ?? (group.length === 1 ? group[0]?.ssid : null) ?? 'This router'
        return (
          <Fragment key={id ?? 'self'}>
            {!!index && <Line inset={0} />}
            {group.map((r, i) => {
              const key = (id ?? 'self') + ':' + r.id
              const selected = expanded === key
              return (
                <Fragment key={key}>
                  {!!i && <Line />}
                  <RadioRow
                    radio={r}
                    name={name}
                    clients={byId.get(r.id) ?? []}
                    now={now}
                    expanded={selected}
                    toggle={() => expand(selected ? undefined : key)}
                  />
                </Fragment>
              )
            })}
          </Fragment>
        )
      })}
      {distribution && (
        <BandRetries
          key={distribution.band}
          distribution={distribution}
          ts={now}
          interval={intervalSeconds}
        />
      )}
    </>
  )
}
