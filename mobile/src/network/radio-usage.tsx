import { Fragment, useState } from 'react'
import { Pressable, useWindowDimensions, View } from 'react-native'
import type { Device, NodeInfo, Radio } from '@/model'
import { AppIcon, Fact, Label, Line, number, s, usePalette } from '@/ui/core'
import { dbm, keepUnits } from '@/ui/measurements'
import { DeviceRows, Meter } from './layout'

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
  const { width, fontScale } = useWindowDimensions()
  const stack = (Math.min(width, 760) - 66) / fontScale < 268
  const usage = r.busyPercent != null && r.busyPercent <= 100 ? r.busyPercent : null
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
                <Meter ratio={usage / 100} tint={busy ? p.amber : p.plot} />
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
          <DeviceRows now={now} items={clients} signal />
        </>
      )}
    </>
  )
}

export function RadioUsage({
  radios,
  nodes,
  clients,
  now,
}: {
  radios: Radio[]
  nodes: NodeInfo[]
  clients: Device[]
  now: number
}) {
  const [expanded, expand] = useState<string>()
  const groups = new Map<string | null, Radio[]>()
  for (const radio of radios) {
    const group = groups.get(radio.node)
    if (group) group.push(radio)
    else groups.set(radio.node, [radio])
  }
  return (
    <>
      {Array.from(groups, ([id, group], index) => {
        const node = nodes.find((item) => (id ? item.id === id : item.self))
        const name = node?.name ?? id ?? (group.length === 1 ? group[0]?.ssid : null) ?? 'This router'
        const here = clients.filter((item) => item.node === id)
        return (
          <Fragment key={id ?? 'self'}>
            {!!index && <Line inset={0} />}
            {group.map((r, i) => {
              const key = (id ?? 'self') + ':' + r.id
              const selected = expanded === key
              // Only infer a missing radio ID when one radio on this access
              // point serves the band. A second radio makes the match ambiguous.
              const uniqueBand = r.band && !group.some((other) => other !== r && other.band === r.band)
              const connected = here.filter(
                (item) => item.radio === r.id || (!item.radio && uniqueBand && item.band === r.band),
              )
              return (
                <Fragment key={key}>
                  {!!i && <Line />}
                  <RadioRow
                    radio={r}
                    name={name}
                    clients={connected}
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
    </>
  )
}
