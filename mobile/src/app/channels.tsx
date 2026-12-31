import { dbm } from '@/ui/measurements'
import { Fragment, useState } from 'react'
import { ScrollView, View, Pressable } from 'react-native'
import { Page } from '@/ui/connection-state'
import { Label, Line, Section, Empty, Surface, s, usePalette, clock } from '@/ui/core'
import { useReport } from '@/reports/report'
import { radios } from '@/reports/parse'
import { exampleRadios } from '@/reports/demo'
import { Dashboard } from '@/ui/dashboard'

function Spectrum({ radio: r }: { radio: ReturnType<typeof radios>[number] }) {
  const p = usePalette()
  const [filter, choose] = useState<number>()
  const current = r.busy.find((n) => n.ch === (filter ?? r.channel))
  const nets = r.nets.filter((n) => filter == null || n.ch === filter)
  return (
    <View style={{ gap: 14 }}>
      <Section title={[r.ssid || r.id, r.band && r.band + ' GHz'].filter(Boolean).join(' · ')}>
        <View style={[s.inset, { gap: 4 }]}>
          <Label style={{ fontWeight: '600' }}>
            {r.channel == null ? 'Channel unknown' : 'Channel ' + r.channel}
            {r.width != null ? ' · ' + r.width + ' MHz' : ''}
          </Label>
          {r.time != null && <Label muted>Last scan at {clock(r.time)}</Label>}
        </View>
        {!!r.busy.length && (
          <>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 12, gap: 2 }}
            >
              {r.busy.map((n) => (
                <Pressable
                  key={n.ch}
                  accessibilityRole="button"
                  accessibilityLabel={'Channel ' + n.ch + ', ' + n.value + '% busy'}
                  accessibilityState={{ selected: filter === n.ch }}
                  onPress={() => choose(filter === n.ch ? undefined : n.ch)}
                  style={{
                    width: 44,
                    alignItems: 'center',
                    gap: 6,
                    backgroundColor: filter === n.ch ? p.soft : 'transparent',
                    borderRadius: 10,
                    paddingVertical: 8,
                  }}
                >
                  <View
                    style={{
                      height: 90,
                      width: 17,
                      borderRadius: 6,
                      backgroundColor: p.rule,
                      justifyContent: 'flex-end',
                    }}
                  >
                    <View
                      style={{
                        height: Math.max(2, 0.9 * n.value),
                        borderRadius: 6,
                        backgroundColor: n.ch === r.channel ? p.plot : n.value > 75 ? p.amber : p.secondary,
                      }}
                    />
                  </View>
                  <Label muted style={{ color: r.channel === n.ch ? p.ink : p.secondary }}>
                    {n.ch}
                  </Label>
                </Pressable>
              ))}
            </ScrollView>
            <Label muted style={s.inset}>
              {current ? 'Channel ' + current.ch + ' · ' + current.value + '% busy. ' : ''}Tap a channel to
              filter nearby networks.
            </Label>
          </>
        )}
        <Line />
        {nets.slice(0, 25).map((network, i) => (
          <Fragment key={i}>
            {!!i && <Line />}
            <View style={[s.row, s.inset]}>
              <View style={{ flex: 1, gap: 4 }}>
                <Label>{network.name}</Label>
                <Label muted>
                  {[
                    network.ch != null ? 'Channel ' + network.ch : null,
                    network.width != null ? network.width + ' MHz' : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Label>
              </View>
              {network.sig != null && <Label muted>{dbm(network.sig)}</Label>}
            </View>
          </Fragment>
        ))}
        {!nets.length && (
          <Empty>
            {filter ? 'No neighboring networks on this channel.' : 'No nearby networks were reported.'}
          </Empty>
        )}
        {nets.length > 25 && <Empty>Showing the 25 strongest networks.</Empty>}
      </Section>
    </View>
  )
}
export default function Channels() {
  const { data, notice, preview } = useReport('channels', radios, exampleRadios)
  return (
    <Page>
      {notice}
      {data?.map((r) => (
        <Spectrum key={r.id} radio={r} />
      ))}
      {data && !data.length && (
        <Surface>
          <Empty>There’s no channel scan for this router yet.</Empty>
        </Surface>
      )}
      {!preview && (
        <Surface>
          <Dashboard page="channels" title="Scan or change channels" />
        </Surface>
      )}
    </Page>
  )
}
