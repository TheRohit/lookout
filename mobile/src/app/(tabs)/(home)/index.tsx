import { showAllDevices } from '@/ui/navigation'
import { Columns } from '@/ui/panes'
import { FeedRow } from '@/network/feed'
import { Fragment } from 'react'
import { Pressable, View } from 'react-native'
import { router } from 'expo-router'
import { useLibrary, useReading } from '@/connection/provider'
import { Page } from '@/ui/connection-state'
import { bytes, Empty, Label, Line, s, Section, AppIcon, usePalette, touch } from '@/ui/core'
import type { Snapshot } from '@/model'
import { busiestRadio, routerHealth } from '@/network/wifi-diagnostics'
import { Destination } from '@/ui/destination'
import { DeviceRow } from '@/ui/device-row'
import { Overview, Ranked } from '@/ui/summary'

function NetworkSummary({ data: d }: { data: Snapshot }) {
  const busiest = busiestRadio(d.radios)
  const health = routerHealth(d)
  const count = d.radios.length
  if (!count && !health && d.queries == null) return null
  const radio =
    busiest && busiest.busyPercent != null
      ? [busiest.band && busiest.band + ' GHz', Math.round(busiest.busyPercent) + '% busy']
          .filter(Boolean)
          .join(' · ')
      : count + (count === 1 ? ' radio' : ' radios')
  return (
    <Section title="Network">
      {!!count && (
        <Destination
          title={busiest && count > 1 ? 'Busiest radio' : 'Wi-Fi'}
          detail={radio}
          icon={{ ios: 'wifi', android: 'wifi' }}
          press={() =>
            router.navigate({
              pathname: '/wifi',
              params: { weak: '0', band: busiest?.band ?? '5', focusId: String(Date.now()) },
            })
          }
        />
      )}
      {!!health && (
        <>
          {!!count && <Line inset={54} />}
          <Destination
            title="Router health"
            detail={health}
            icon={{ ios: 'cpu', android: 'memory' }}
            href="/performance"
          />
        </>
      )}
      {d.queries != null && (
        <>
          {(!!count || !!health) && <Line inset={54} />}
          <Destination
            title="DNS today"
            detail={d.queries.toLocaleString() + (d.queries === 1 ? ' lookup' : ' lookups')}
            icon={{ ios: 'globe', android: 'public' }}
            href="/insights"
          />
        </>
      )}
    </Section>
  )
}

export default function Home() {
  const { current } = useLibrary()
  const { snapshot: d, stale, error, refreshing, preview } = useReading()
  const p = usePalette()
  const top = d?.devices.slice(0, 3) ?? []
  return (
    <Page columns home title={current?.name ?? 'Home'}>
      {d && (
        <Columns
          first={
            <>
              <View style={{ gap: 12 }}>
                {d.alerts
                  .filter((a) => a.level !== 'info')
                  .slice(0, 2)
                  .map((a, i) => (
                    <Pressable
                      key={i}
                      accessibilityRole="button"
                      onPress={() => router.navigate('/diagnostics')}
                      style={({ pressed }) => [
                        s.row,
                        {
                          alignItems: 'flex-start',
                          minHeight: touch,
                          paddingVertical: 10,
                          opacity: pressed ? 0.55 : 1,
                        },
                      ]}
                    >
                      <AppIcon
                        name={{ ios: 'exclamationmark.triangle.fill', android: 'warning' }}
                        size={20}
                        color={a.level === 'error' ? p.bad : p.amber}
                      />
                      <Label style={{ flex: 1 }}>{a.text}</Label>
                    </Pressable>
                  ))}
                <Overview
                  data={d}
                  stale={!!(stale || error)}
                  failed={!!error && error.code !== 'confirm' && !refreshing}
                />
              </View>
              <Section title="Top devices" action="See all" press={() => showAllDevices('home')}>
                {top.map((device, i) => (
                  <Fragment key={device.mac}>
                    {!!i && <Line inset={66} />}
                    <DeviceRow device={device} now={d.ts} />
                  </Fragment>
                ))}
                {!d.devices.length && <Empty>No devices are online.</Empty>}
              </Section>
            </>
          }
          second={
            <>
              <NetworkSummary data={d} />
              {!!d.appBytes.length && (
                <Section title="Top apps today">
                  <Ranked
                    limit={4}
                    rows={d.appBytes.map((a) => ({ name: a.name, value: a.bytes, label: bytes(a.bytes) }))}
                  />
                </Section>
              )}
              {!preview && (
                <Section
                  title="Recent activity"
                  action={d.events.length > 4 ? 'All events' : undefined}
                  press={() => router.navigate('/activity')}
                >
                  {d.events.slice(0, 4).map((e, i) => {
                    const device =
                      d.devices.find((n) => n.mac === e.who) ?? d.offline.find((n) => n.mac === e.who)
                    return (
                      <Fragment key={e.ts + '-' + i}>
                        {!!i && <Line inset={60} />}
                        <View style={{ paddingHorizontal: 16 }}>
                          <FeedRow
                            device={device}
                            now={d.ts}
                            item={{
                              ts: e.ts,
                              kind: e.kind,
                              text: e.text,
                              mac: device?.mac,
                              source: device?.name ?? (e.who === 'router' ? d.router.name : e.who),
                            }}
                          />
                        </View>
                      </Fragment>
                    )
                  })}
                  {!d.events.length && <Empty>No new network events.</Empty>}
                </Section>
              )}
            </>
          }
        />
      )}
    </Page>
  )
}
