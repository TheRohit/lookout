import { useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { useReading } from '@/connection/provider'
import { Page } from '@/ui/connection-state'
import { Section, Empty, Label, Surface, s, usePalette, number, Fact, Line, elapsed } from '@/ui/core'
import { Volume } from '@/ui/summary'
import { useReport } from '@/reports/report'
import { days } from '@/reports/parse'
import { exampleDays } from '@/reports/demo'
import { Dashboard } from '@/ui/dashboard'

function short(date: string) {
  return new Date(date + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}
export default function History() {
  const { data, notice, preview } = useReport('ins', days, exampleDays)
  const { snapshot } = useReading()
  const [key, select] = useState<string>()
  const p = usePalette()
  const day = data?.find((d) => d.date === key) ?? data?.at(-1)
  const peak = Math.max(1, ...(data ?? []).map((d) => d.total ?? 0))
  const byMac = new Map([...(snapshot?.devices ?? []), ...(snapshot?.offline ?? [])].map((d) => [d.mac, d]))
  const visible = day?.devices.filter((d) => !byMac.get(d.id)?.private && d.minutes > 0) ?? []
  return (
    <Page>
      {notice}
      {data && !day && (
        <Surface>
          <Empty>No daily records are available yet.</Empty>
        </Surface>
      )}
      {day && data && (
        <>
          <Surface>
            <View style={[s.inset, { gap: 12 }]}>
              <Label style={{ fontWeight: '600' }}>
                {new Date(day.date + 'T12:00:00').toLocaleDateString(undefined, {
                  weekday: 'long',
                  month: 'long',
                  day: 'numeric',
                })}
              </Label>
              <Volume down={day.rx} up={day.tx} />
            </View>
            <ScrollView
              horizontal
              contentContainerStyle={{ paddingHorizontal: 10, paddingBottom: 12 }}
              showsHorizontalScrollIndicator={false}
            >
              {data
                .slice()
                .reverse()
                .map((entry) => {
                  const active = entry.date === day.date
                  return (
                    <Pressable
                      key={entry.date}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={short(entry.date)}
                      onPress={() => select(entry.date)}
                      style={{
                        paddingHorizontal: 5,
                        paddingVertical: 10,
                        borderRadius: 12,
                        minWidth: 55,
                        alignItems: 'center',
                        gap: 8,
                        backgroundColor: active ? p.soft : 'transparent',
                      }}
                    >
                      <View style={{ height: 106, justifyContent: 'flex-end' }}>
                        <View
                          style={{
                            width: 24,
                            borderRadius: 5,
                            overflow: 'hidden',
                            height: entry.total == null ? 1 : Math.max(2, (106 * entry.total) / peak),
                            opacity: active ? 1 : 0.52,
                          }}
                        >
                          <View style={{ backgroundColor: p.green, flex: entry.tx ?? 0 }} />
                          <View
                            style={{
                              backgroundColor: entry.total == null ? p.rule : p.plot,
                              flex: entry.rx ?? 1,
                            }}
                          />
                        </View>
                      </View>
                      <Label muted style={{ fontSize: 13, color: active ? p.ink : p.secondary }}>
                        {short(entry.date)}
                      </Label>
                    </Pressable>
                  )
                })}
            </ScrollView>
            {day.ms != null && (
              <>
                <Line />
                <Fact label="Average latency" value={number(day.ms) + ' ms'} />
              </>
            )}
          </Surface>
          <Section title="Time online">
            {!visible.length && <Empty>No device activity for this day.</Empty>}
            {visible.slice(0, 40).map((d, i) => (
              <View key={d.id}>
                {!!i && <Line />}
                <View style={[s.inset, { gap: 10 }]}>
                  <View style={s.row}>
                    <Label style={{ flex: 1 }}>{byMac.get(d.id)?.name ?? d.id}</Label>
                    <Label muted>{elapsed(d.minutes * 60)}</Label>
                  </View>
                  <View
                    accessibilityLabel={d.hours
                      .map((m, h) => (m ? h + 'h, ' + m + ' minutes' : ''))
                      .filter(Boolean)
                      .join(', ')}
                    accessible
                    style={{ flexDirection: 'row', gap: 2 }}
                  >
                    {d.hours.map((m, h) => (
                      <View
                        key={h}
                        style={{
                          height: 18,
                          borderRadius: 3,
                          flex: 1,
                          backgroundColor: m ? p.plot : p.rule,
                          opacity: m ? 0.22 + (0.78 * m) / 60 : 0.6,
                        }}
                      />
                    ))}
                  </View>
                  {!i && (
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      {['12 AM', '6 AM', '12 PM', '6 PM'].map((t) => (
                        <Label key={t} muted style={{ fontSize: 12, flex: 1 }}>
                          {t}
                        </Label>
                      ))}
                    </View>
                  )}
                </View>
              </View>
            ))}
            {visible.length > 40 && <Empty>Showing the 40 most active devices.</Empty>}
          </Section>
        </>
      )}
      {!preview && (
        <Surface>
          <Dashboard page="logs" title="Browse archived logs" />
          <Dashboard page="insights" title="Detailed reports" />
        </Surface>
      )}
    </Page>
  )
}
