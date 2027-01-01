import { Meter } from '@/ui/meter'
import { Columns, useSplit } from '@/ui/panes'
import { useState } from 'react'
import { router } from 'expo-router'
import { View } from 'react-native'
import { useReading } from '@/connection/provider'
import type { Range } from '@/model'
import { Page } from '@/ui/connection-state'
import {
  Empty,
  Fact,
  Line,
  Section,
  Heading,
  headingOffset,
  touch,
  Surface,
  s,
  bytes,
  usePalette,
} from '@/ui/core'
import { dailyBlocks, Ranked } from '@/ui/summary'
import { Choices } from '@/network/choices'
import { Destination } from '@/ui/destination'
import Period from '@/ui/period'
import { VolumeChart } from '@/ui/volume-chart'
export default function Insights() {
  const split = useSplit()
  const { snapshot: d } = useReading()
  const [range, setRange] = useState<Range>('d1')
  const [metric, setMetric] = useState('Data')
  const p = usePalette()
  const h = d?.history[range]
  const blocked = d ? dailyBlocks(d) : null
  return (
    <Page title="Insights" columns>
      {d && h && (
        <Columns
          first={
            <>
              <View style={{ gap: 16 }}>
                <View style={{ gap: 12 }}>
                  <Heading title="Data transferred" />
                  <Period value={range} onChange={setRange} />
                  <VolumeChart key={range} range={range} history={h} end={d.ts} />
                </View>
                <Surface>
                  <Destination
                    title="Daily usage and reliability"
                    href="/history"
                    icon={{ ios: 'calendar', android: 'calendar_month' }}
                  />
                  <Line inset={54} />
                  <Destination
                    title="Where your data goes"
                    href="/locations"
                    icon={{ ios: 'globe', android: 'public' }}
                  />
                </Surface>
              </View>
            </>
          }
          second={
            <>
              <View style={{ gap: 12 }}>
                <View
                  style={[
                    s.row,
                    {
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      alignContent: 'center',
                      minHeight: touch,
                      marginVertical: split ? headingOffset : 0,
                    },
                  ]}
                >
                  <Heading title="Apps today" />
                  <Choices preferMenu labels={['Data', 'DNS lookups']} value={metric} change={setMetric} />
                </View>
                <Surface>
                  {metric === 'Data' ? (
                    d.appBytes.length ? (
                      <Ranked
                        key="bytes"
                        rows={d.appBytes.map((a) => ({
                          name: a.name,
                          value: a.bytes,
                          label: bytes(a.bytes),
                        }))}
                      />
                    ) : (
                      <Empty>App usage hasn’t been recorded today.</Empty>
                    )
                  ) : d.apps.length ? (
                    <Ranked
                      key="dns"
                      rows={d.apps.map((a) => ({
                        name: a.name,
                        value: a.count,
                        label: a.count.toLocaleString(),
                      }))}
                    />
                  ) : (
                    <Empty>No app lookups recorded today.</Empty>
                  )}
                </Surface>
              </View>
              <Section title="DNS today" action="Protection" press={() => router.push('/protection')}>
                {d.queries == null ? (
                  <Empty>This router isn’t reporting DNS queries.</Empty>
                ) : (
                  <>
                    <Fact label="Queries" value={d.queries.toLocaleString()} />
                    {blocked != null && (
                      <>
                        <Line />
                        <Fact
                          label="Blocked"
                          value={
                            blocked.toLocaleString() +
                            (d.queries ? ' · ' + ((100 * blocked) / d.queries).toFixed(1) + '%' : '')
                          }
                        />
                      </>
                    )}
                    {blocked != null && blocked > 0 && d.queries > 0 && (
                      <View style={{ marginHorizontal: 16, marginBottom: 16 }}>
                        <Meter ratio={blocked / d.queries} tint={p.green} />
                      </View>
                    )}
                  </>
                )}
              </Section>
              <Surface>
                <Destination
                  title="Live connections"
                  href="/live"
                  icon={{ ios: 'waveform', android: 'timeline' }}
                />
              </Surface>
            </>
          }
        />
      )}
    </Page>
  )
}
