import { AppTile } from '@/icons'
import { Dashboard } from '@/ui/dashboard'
import { useMemo, useState, Fragment } from 'react'
import { ActivityIndicator, View, Pressable } from 'react-native'
import { useReading } from '@/connection/provider'
import { Page } from '@/ui/connection-state'
import { s, Surface, Label, Empty, usePalette, Section, Line, bytes, number } from '@/ui/core'
import { useReport } from '@/network/report'
import { destinations } from '@/network/reports'
import { Globe, country } from '@/network/globe'
import { Meter, Choices } from '@/network/layout'
import Action from '@/ui/action'

const example = (factor: number) => ({
  v: 2,
  c: { IN: factor * 0.44, SG: factor * 0.28, DE: factor * 0.13, JP: factor * 0.1, US: factor * 0.05 },
  o: { Fiber: factor * 0.44, iCloud: factor * 0.32, Netflix: factor * 0.24 },
})
const demo = {
  home_cc: 'IN',
  now: example(2.9e6),
  days: Object.fromEntries(
    Array.from({ length: 30 }, (_, i) => [
      new Date(Date.now() - 86400000 * i).toISOString().slice(0, 10),
      { geo: example(33241000000 / (1 + (i % 5))) },
    ]),
  ),
}
const ranges = ['Now', 'Day', '7 days', '30 days']
export default function Locations() {
  const { snapshot: d } = useReading(),
    p = usePalette()
  const [range, choose] = useState('Day')
  const [target, select] = useState<string>()
  const { data, limited, failed, reload } = useReport('ins', demo)
  const result = useMemo(() => destinations(data, [0, 1, 7, 30][ranges.indexOf(range)]), [data, range])
  if (!d) return <Page />
  if (limited || failed || !data)
    return (
      <Page>
        <Surface>
          {limited ? (
            <Empty>Connect with your dashboard key to see destination history.</Empty>
          ) : failed ? (
            <Action title="Try again" detail="Couldn’t read destination history." press={reload} />
          ) : (
            <ActivityIndicator style={s.inset} />
          )}
          <Dashboard page="map" title="View destination map" />
        </Surface>
      </Page>
    )
  const home = result.home ?? d.homeCountry
  const known = result.countries.filter((item) => item.name !== '--')
  const active = known.find((item) => item.name === target) ?? known[0]
  const percent = (size: number) => number((100 * size) / result.total) + '%'
  return (
    <Page>
      <Choices labels={ranges} value={range} change={choose} />
      {active && (
        <View style={{ gap: 10, alignItems: 'center' }}>
          <Globe home={home} center={active.name} points={known} />
          <Label style={{ fontWeight: '700', fontSize: 24, lineHeight: 30 }}>{country(active.name)}</Label>
          <Label muted>
            {bytes(active.size)} · {percent(active.size)} of estimated traffic
          </Label>
        </View>
      )}
      <Section title="Destinations">
        {result.countries.map(({ name, size }, i) => (
          <Fragment key={name}>
            {!!i && <Line />}
            <Pressable
              disabled={name === '--'}
              accessibilityRole={name === '--' ? undefined : 'button'}
              accessibilityState={{ selected: name === active?.name }}
              onPress={() => select(name)}
              style={({ pressed }) => [s.inset, { gap: 8, opacity: pressed ? 0.6 : 1 }]}
            >
              <View style={s.row}>
                <Label style={{ flex: 1, fontWeight: '600', color: name === active?.name ? p.ink : p.ink }}>
                  {country(name)}
                  {name === home ? ' · Home' : ''}
                </Label>
                <Label muted>{bytes(size)}</Label>
                <Label style={s.number}>{percent(size)}</Label>
              </View>
              <Meter
                ratio={size / result.total}
                tint={name === home ? p.amber : name === '--' ? p.secondary : p.plot}
              />
            </Pressable>
          </Fragment>
        ))}
        {!result.total && (
          <Empty>
            No destination estimates in this period. Try another range or check whether location data is
            enabled on your router.
          </Empty>
        )}
      </Section>
      {!!result.total && (
        <Label muted>
          {result.date ? 'Through ' + result.date + '. ' : ''}Locations are estimated from the services each
          device uses. Some servers can’t be placed.
        </Label>
      )}
      {!!result.owners.length && (
        <Section title="Network owners">
          {result.owners.slice(0, 12).map(({ name, size }, i) => (
            <Fragment key={name}>
              {!!i && <Line inset={58} />}
              <View style={[s.row, s.inset]}>
                <AppTile name={name} />
                <Label style={{ flex: 1 }}>{name}</Label>
                <Label muted>{bytes(size)}</Label>
              </View>
            </Fragment>
          ))}
        </Section>
      )}
    </Page>
  )
}
