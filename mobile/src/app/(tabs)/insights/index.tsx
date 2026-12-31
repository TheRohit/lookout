import { useState } from 'react'
import { View } from 'react-native'
import { router } from 'expo-router'
import { useReading } from '@/connection/provider'
import type { Range } from '@/model'
import { Page } from '@/ui/connection-state'
import { Empty, Fact, Line, Section, Heading, Surface, s, bytes, usePalette } from '@/ui/core'
import { Ranked } from '@/ui/summary'
import { Choices } from '@/network/choices'
import { Destination } from '@/ui/destination'
import Period from '@/ui/period'
import { VolumeChart } from '@/ui/volume-chart'
export default function Insights() {
  const { snapshot: d } = useReading()
  const [range, setRange] = useState<Range>('d1')
  const [metric, setMetric] = useState('Data')
  const p = usePalette(),
    h = d?.history[range]
  return (
    <Page title="Insights">
      {d && h && (
        <>
          <View style={{ gap: 16 }}>
            <Period value={range} onChange={setRange} />
            <View style={{ gap: 8 }}>
              <Heading title="Data transferred" action="Daily usage" press={() => router.push('/history')} />
              <VolumeChart key={range} range={range} history={h} end={d.ts} />
            </View>
            <Line inset={0} />
          </View>
          <View style={{ gap: 10 }}>
            <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
              <Heading title="Apps since midnight" />
              <Choices preferMenu labels={['Data', 'DNS lookups']} value={metric} change={setMetric} />
            </View>
            <Surface>
              {metric === 'Data' ? (
                d.appBytes.length ? (
                  <Ranked
                    key="bytes"
                    rows={d.appBytes.map((a) => ({ name: a.name, value: a.bytes, label: bytes(a.bytes) }))}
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
                <Line />
                <Fact
                  label="Blocked"
                  value={
                    d.blocked != null
                      ? d.blocked.toLocaleString() +
                        (d.queries ? ' · ' + ((100 * d.blocked) / d.queries).toFixed(1) + '%' : '')
                      : null
                  }
                />
                {d.blocked != null && d.queries > 0 && (
                  <View
                    style={{
                      height: 8,
                      marginHorizontal: 16,
                      marginBottom: 18,
                      borderRadius: 4,
                      backgroundColor: p.rule,
                    }}
                  >
                    <View
                      style={{
                        height: 8,
                        borderRadius: 4,
                        backgroundColor: p.good,
                        width: (Math.min(100, (100 * d.blocked) / d.queries) + '%') as `${number}%`,
                      }}
                    />
                  </View>
                )}
              </>
            )}
          </Section>
          <Surface>
            <Destination
              title="Where your data goes"
              href="/locations"
              icon={{ ios: 'globe', android: 'public' }}
            />
            <Line inset={54} />
            <Destination
              title="Live connections"
              href="/live"
              icon={{ ios: 'waveform', android: 'timeline' }}
            />
          </Surface>
        </>
      )}
    </Page>
  )
}
