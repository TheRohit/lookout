import { Columns, useSplit } from '@/ui/panes'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { router, useIsFocused, useLocalSearchParams } from 'expo-router'
import { useLibrary, useReading } from '@/connection/provider'
import type { Snapshot } from '@/model'
import { Page } from '@/ui/connection-state'
import { AppIcon, Empty, Surface, Label, Line, Section, usePalette, Heading, s, touch } from '@/ui/core'
import { Destination } from '@/ui/destination'
import { Choices } from '@/network/layout'
import { RadioUsage, SignalRows } from '@/network/radio-usage'
import { SpectrumPlot } from '@/network/spectrum-plot'
import { bandName } from '@/network/spectrum'
import { weakClients } from '@/network/signal'

export default function Wifi() {
  const { snapshot, stale, error } = useReading()
  const { current } = useLibrary()
  const focused = useIsFocused()
  const params = useLocalSearchParams<{ weak?: string; focusId?: string; band?: string }>()
  if (!snapshot) return <Page title="Wi-Fi" />
  return (
    <WifiOverview
      key={current?.id + ':' + params.focusId}
      d={snapshot}
      startWeak={params.weak === '1'}
      startBand={params.band}
      live={focused && !stale && !error}
    />
  )
}

function WifiOverview({
  d,
  startWeak,
  startBand,
  live,
}: {
  d: Snapshot
  startWeak: boolean
  startBand?: string
  live: boolean
}) {
  const p = usePalette()
  const [weakOnly, showWeak] = useState(startWeak)
  const [selected, filter] = useState('All bands')
  const [preferred, tune] = useState(bandName(startBand || '5'))
  const clients = d.devices.filter((device) => device.link === 'wifi')
  const weak = weakClients(clients)
  const filters = ['All bands', ...Array.from(new Set(clients.map((device) => bandName(device.band)))).sort()]
  if (!filters.includes(selected)) filters.push(selected)
  const shown = (
    weakOnly
      ? weak
      : clients.filter((device) => selected === 'All bands' || bandName(device.band) === selected)
  ).sort((a, b) => (a.signalDbm ?? 0) - (b.signalDbm ?? 0))
  const nodes = d.nodes.filter((n) => !n.self)
  const bands = Array.from(new Set(d.radios.map((r) => bandName(r.band)))).sort()
  const active = bands.includes(preferred) ? preferred : bands[0]
  const radios = d.radios.filter((r) => bandName(r.band) === active)
  const band = radios[0]?.band
  const split = useSplit()
  const besideSignals = split && !weakOnly
  const network = (
    <Section title="Network">
      {weakOnly && (
        <>
          <Destination title="Wi-Fi coverage" href="/coverage" icon={{ ios: 'wifi', android: 'wifi' }} />
          <Line inset={54} />
        </>
      )}
      {d.moves != null && (
        <>
          <Destination
            title="Roaming today"
            detail={d.moves + (d.moves === 1 ? ' move' : ' moves')}
            href="/roaming"
            icon={{ ios: 'arrow.left.arrow.right', android: 'swap_horiz' }}
          />
          <Line inset={54} />
        </>
      )}
      <Destination
        icon={{ ios: 'wifi.router', android: 'router' }}
        title="Access points"
        detail={
          nodes.length
            ? nodes.filter((n) => n.state === 'ok').length + ' of ' + nodes.length + ' online'
            : undefined
        }
        href="/access-points"
      />
    </Section>
  )
  const focus = (on: boolean) => {
    filter('All bands')
    showWeak(on)
  }
  return (
    <Page columns key={weakOnly ? 'weak' : 'all'} title="Wi-Fi">
      <Columns
        first={
          weakOnly ? null : (
            <>
              <View style={{ gap: 12 }}>
                <Heading
                  title={bands.length === 1 && band ? active + ' channels' : 'Channels'}
                  action="Compare"
                  press={() => router.navigate('/channels')}
                />
                {bands.length > 1 && <Choices labels={bands} value={active} change={tune} />}
                {!!band && <SpectrumPlot band={band} radios={radios} />}
                <Surface>
                  <RadioUsage radios={radios} data={d} clients={clients} live={live} />
                  {!d.radios.length && <Empty>This router isn’t reporting Wi-Fi radios.</Empty>}
                </Surface>
              </View>
              {besideSignals && network}
            </>
          )
        }
        second={
          <>
            <View style={{ gap: 10 }}>
              {weakOnly ? (
                <>
                  <Heading title="Weak signals" immediate action="Show all" press={() => focus(false)} />
                  {!!weak.length && <Label muted>Below −67 dBm, starting with the weakest signal.</Label>}
                </>
              ) : (
                <>
                  <Heading
                    title="Signal strength"
                    action="Coverage"
                    press={() => router.navigate('/coverage')}
                  />
                  {!!clients.length && (
                    <View style={[s.row, { justifyContent: 'space-between', rowGap: 4, flexWrap: 'wrap' }]}>
                      {!!weak.length ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => focus(true)}
                          hitSlop={{ left: 8, right: 8 }}
                          style={({ pressed }) => [
                            s.row,
                            {
                              gap: 5,
                              minHeight: touch,
                              marginVertical: (32 - touch) / 2,
                              opacity: pressed ? 0.55 : 1,
                            },
                          ]}
                        >
                          <Label muted style={{ color: p.amber, fontWeight: '500' }}>
                            {weak.length} {weak.length === 1 ? 'weak signal' : 'weak signals'}
                          </Label>
                          <AppIcon
                            name={{ ios: 'chevron.right', android: 'chevron_right' }}
                            color={p.amber}
                            size={12}
                          />
                        </Pressable>
                      ) : (
                        <Label muted>
                          {clients.length} {clients.length === 1 ? 'device' : 'devices'} connected
                        </Label>
                      )}
                      {(filters.length > 2 || selected !== 'All bands') && (
                        <Choices preferMenu labels={filters} value={selected} change={filter} />
                      )}
                    </View>
                  )}
                </>
              )}
              <Surface>
                <SignalRows items={shown} now={d.ts} />
                {!shown.length && (
                  <Empty>
                    {!clients.length
                      ? 'No devices are connected to Wi-Fi.'
                      : weakOnly
                        ? 'No signals below −67 dBm.'
                        : 'No devices on this band.'}
                  </Empty>
                )}
              </Surface>
            </View>
          </>
        }
      />
      {!besideSignals && network}
    </Page>
  )
}
