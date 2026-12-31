import { FeedRow } from '@/network/feed'
import { Fragment } from 'react'
import { Pressable, View } from 'react-native'
import { router } from 'expo-router'
import { useLibrary, useReading } from '@/connection/provider'
import { Page } from '@/ui/connection-state'
import { bytes, elapsed, Empty, Label, Line, s, Section, AppIcon, usePalette } from '@/ui/core'
import { DeviceRow } from '@/ui/device-row'
import { Destination } from '@/ui/destination'
import { Overview, Ranked } from '@/ui/summary'

export default function Home() {
  const { current } = useLibrary()
  const { snapshot: d, stale, error } = useReading()
  const p = usePalette()
  const top = d?.devices.slice(0, 3) ?? []
  return (
    <Page home title={current?.name ?? 'Home'}>
      {d && (
        <>
          <View style={{ gap: 12 }}>
            {d.alerts
              .filter((a) => a.level !== 'info')
              .slice(0, 2)
              .map((a, i) => (
                <Pressable
                  key={i}
                  accessibilityRole="button"
                  onPress={() => router.push('/diagnostics')}
                  style={[s.row, { alignItems: 'flex-start' }]}
                >
                  <AppIcon
                    name={{ ios: 'exclamationmark.triangle.fill', android: 'warning' }}
                    size={20}
                    color={a.level === 'error' ? p.bad : p.amber}
                  />
                  <Label style={{ flex: 1 }}>{a.text}</Label>
                </Pressable>
              ))}
            <Overview data={d} stale={!!(stale || error)} />
          </View>
          <Section title="Top devices" action="See all" press={() => router.navigate('/devices')}>
            {top.map((device, i) => (
              <Fragment key={device.mac}>
                {!!i && <Line inset={66} />}
                <DeviceRow device={device} now={d.ts} />
              </Fragment>
            ))}
            {!d.devices.length && <Empty>No devices are online.</Empty>}
          </Section>
          {!!d.appBytes.length && (
            <Section title="Top apps today" action="Insights" press={() => router.navigate('/insights')}>
              <Ranked
                limit={3}
                rows={d.appBytes.map((a) => ({ name: a.name, value: a.bytes, label: bytes(a.bytes) }))}
              />
            </Section>
          )}
          <Section title="Recent activity" action="All events" press={() => router.push('/activity')}>
            {d.events.slice(0, 4).map((e, i) => {
              const device = d.devices.find((n) => n.mac === e.who) ?? d.offline.find((n) => n.mac === e.who)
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
          <Section title="Network" action="Topology" press={() => router.push('/topology')}>
            <Destination
              title={d.router.model ?? d.router.name}
              icon={{ ios: 'wifi.router', android: 'router' }}
              href="/performance"
              detail={d.router.uptimeSeconds == null ? undefined : 'Up ' + elapsed(d.router.uptimeSeconds)}
            />
            <Line inset={54} />
            <Destination
              title="Wi-Fi radios"
              icon={{ ios: 'wifi', android: 'wifi' }}
              href="/wifi"
              detail={String(d.radios.length)}
            />
            {d.nodes.some((n) => !n.self) && (
              <>
                <Line inset={54} />
                <Destination
                  title="Access points"
                  icon={{ ios: 'antenna.radiowaves.left.and.right', android: 'wifi_tethering' }}
                  href="/access-points"
                  detail={String(d.nodes.filter((n) => !n.self).length)}
                />
              </>
            )}
            <Line inset={54} />
            <Destination
              title="Live connections"
              icon={{ ios: 'waveform.path.ecg', android: 'timeline' }}
              href="/live"
              detail={d.performance.connections?.toLocaleString()}
            />
          </Section>
        </>
      )}
    </Page>
  )
}
