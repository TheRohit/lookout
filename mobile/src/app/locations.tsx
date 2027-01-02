import { Meter } from '@/ui/meter'
import { Row, Permission, useAdmin } from '@/admin/controls'
import { Columns, PaneLayout } from '@/ui/panes'
import { AppTile } from '@/icons'
import { Dashboard } from '@/ui/dashboard'
import { useMemo, useState, Fragment } from 'react'
import { View, Pressable } from 'react-native'
import { useReading, useLibrary } from '@/connection/provider'
import { Page } from '@/ui/connection-state'
import { s, Surface, Label, Empty, usePalette, Section, Line, bytes, number } from '@/ui/core'
import { useHistory } from '@/reports/use-history'
import { HistoryStatus } from '@/reports/history-status'
import { ShareCsv } from '@/reports/share'
import { csv } from '@/reports/reliability'
import { destinations } from '@/network/reports'
import { CountryPicker, useHomeCountry } from '@/reports/home-country'
import { carrierTotals } from '@/reports/carriers'
import { Globe, country } from '@/network/globe'
import { Choices } from '@/network/layout'

const example = (factor: number) => ({
  v: 2,
  ai: factor * 0.32,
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
const ranges = ['Now', 'Day', '7 days', '30 days', '90 days', '365 days']
export default function Locations() {
  const { current } = useLibrary()
  return <LocationReport key={current?.id} />
}
function LocationReport() {
  const admin = useAdmin()
  const { snapshot: d } = useReading(),
    p = usePalette()
  const [range, choose] = useState('Day')
  const [target, select] = useState<string>()
  const length = [0, 1, 7, 30, 90, 365][ranges.indexOf(range)]
  const report = useHistory(length, true, demo)
  const { data, limited, failed, canExport } = report
  const result = useMemo(() => destinations(data, length), [data, length])
  const choice = useHomeCountry(result.home ?? d?.homeCountry ?? null)
  if (!d) return <Page />
  if (d.admin.mapMissing && !limited)
    return (
      <Page>
        <Section title="Location data">
          <Row
            title="Download map data"
            detail="The router needs a 5 MB location table to identify destination countries."
            disabled={!admin.enabled}
            onPress={() =>
              admin.confirm({
                command: { op: 'geo_update', body: {} },
                title: 'Download map data?',
                detail: 'The router will verify the download and store it with your network history.',
                confirm: 'Download',
                success: 'Map data downloaded. New traffic will appear on the map.',
              })
            }
          />
        </Section>
        <Permission admin={admin} />
      </Page>
    )
  if (limited || failed || !data)
    return (
      <Page>
        <HistoryStatus report={report} />
        <Surface>
          <Dashboard page="map" title="View destination map" />
        </Surface>
      </Page>
    )
  const home = choice.home
  const traffic = home && result.total ? carrierTotals(result, home) : null
  const provider = result.organization
  const carriers =
    traffic && home
      ? [
          { name: provider ? 'Inside ' + provider : 'Inside your provider', size: traffic.provider },
          { name: 'Other networks in ' + country(home), size: traffic.other },
          { name: 'Abroad', size: traffic.foreign },
          ...(traffic.unknown ? [{ name: 'Unresolved', size: traffic.unknown }] : []),
        ]
      : []
  const known = result.countries.filter((item) => item.name !== '--')
  const active = known.find((item) => item.name === target) ?? known[0]
  const percent = (size: number) => number((100 * size) / result.total) + '%'
  return (
    <PaneLayout>
      <Page columns>
        <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
          <Choices labels={ranges} value={range} change={choose} preferMenu />
          {!!result.total && canExport && (
            <ShareCsv
              name="destinations"
              label="Share destination estimates as CSV"
              content={() =>
                csv([
                  ['Period', 'Through', 'Group', 'Name', 'Estimated bytes'],
                  ...result.countries.map((row) => [
                    range,
                    result.date,
                    'Country',
                    country(row.name),
                    row.size,
                  ]),
                  ...carriers.map((row) => [range, result.date, 'Carrier', row.name, row.size]),
                  ...result.owners.map((row) => [range, result.date, 'Network owner', row.name, row.size]),
                ])
              }
            />
          )}
        </View>
        <HistoryStatus report={report} />
        <Columns
          first={
            <>
              {active && (
                <View style={{ gap: 10, alignItems: 'center' }}>
                  <Globe home={home} center={active.name} points={known} />
                  <Label style={{ fontWeight: '700', fontSize: 24, lineHeight: 30 }}>
                    {country(active.name)}
                  </Label>
                  <Label muted>
                    {bytes(active.size)} · {percent(active.size)} of estimated traffic
                  </Label>
                </View>
              )}
              {!!result.total && (
                <Section title="Traffic by network">
                  <CountryPicker choice={choice} />
                  {carriers.map(({ name, size }, i) => (
                    <Fragment key={i}>
                      <Line />
                      <View style={[s.row, s.inset, { flexWrap: 'wrap' }]}>
                        <Label style={{ flex: 1, minWidth: 112 }}>{name}</Label>
                        <Label muted>{bytes(size)}</Label>
                        <Label style={s.number}>{percent(size)}</Label>
                      </View>
                    </Fragment>
                  ))}
                </Section>
              )}
            </>
          }
          second={
            <>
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
                        <Label style={{ flex: 1, fontWeight: '600', color: p.ink }}>
                          {country(name)}
                          {name === home ? ' · Home' : ''}
                        </Label>
                        <Label muted>{bytes(size)}</Label>
                        <Label style={s.number}>{percent(size)}</Label>
                      </View>
                      <Meter
                        compact
                        ratio={size / result.total}
                        tint={name === '--' ? p.secondary : p.plot}
                      />
                    </Pressable>
                  </Fragment>
                ))}
                {!result.total && (
                  <Empty>
                    No destination estimates in this period. Try another range or check whether location data
                    is enabled on your router.
                  </Empty>
                )}
              </Section>
              {!!result.total && (
                <Label muted>
                  {result.date
                    ? result.observed + ' of ' + length + ' days measured through ' + result.date + '. '
                    : ''}
                  Locations are estimated from the services each device uses. Some servers can’t be placed.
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
            </>
          }
        />
      </Page>
    </PaneLayout>
  )
}
