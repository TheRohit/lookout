import { TabbedPage } from '@/ui/tabbed-page'
import { Columns, PaneLayout, useSplit } from '@/ui/panes'
import { useMemo, useState, type ReactNode } from 'react'
import { FlatList, Pressable, View } from 'react-native'
import { demo } from '@/connection/profiles'
import { useLibrary, useReading } from '@/connection/provider'
import { Page } from '@/ui/connection-state'
import { Empty, Label, Surface, s, usePalette, number, Fact, Line, elapsed, bytes, Heading } from '@/ui/core'
import { Volume } from '@/ui/summary'
import { useHistory } from '@/reports/use-history'
import { days } from '@/reports/parse'
import { exampleDays } from '@/reports/demo'
import { HistoryStatus } from '@/reports/history-status'
import { Choices } from '@/network/choices'
import { Dashboard } from '@/ui/dashboard'
import { ShareCsv, ShareReport } from '@/reports/share'
import { dailyCsv, dailyDevices, deviceCsv } from '@/reports/usage'
import { DayUsage } from '@/reports/day-usage'
import { highAndLow, periodJson } from '@/reports/daily'
import { reliability } from '@/reports/reliability'

const spans = ['7 days', '30 days', '90 days', '365 days']
function short(date: string) {
  return new Date(date + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

type Day = ReturnType<typeof days>[number]
function DayPicker({ rows, day, select }: { rows: Day[]; day: Day; select: (date: string) => void }) {
  const p = usePalette()
  const peak = useMemo(() => Math.max(1, ...rows.map((d) => d.total ?? 0)), [rows])
  return (
    <FlatList
      horizontal
      onTouchStart={(event) => event.stopPropagation()}
      initialNumToRender={9}
      maxToRenderPerBatch={9}
      windowSize={5}
      contentContainerStyle={{ paddingHorizontal: 10, paddingBottom: 12 }}
      showsHorizontalScrollIndicator={false}
      data={rows}
      extraData={day.date}
      keyExtractor={(entry) => entry.date}
      renderItem={({ item: entry }) => {
        const active = entry.date === day.date
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={entry.date + ', ' + (entry.total == null ? 'No total' : bytes(entry.total))}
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
            <View style={{ height: 94, justifyContent: 'flex-end' }}>
              <View
                style={{
                  width: 24,
                  borderRadius: 5,
                  overflow: 'hidden',
                  opacity: active ? 1 : 0.52,
                  height: entry.total == null ? 1 : Math.max(2, (94 * entry.total) / peak),
                  backgroundColor: entry.total == null ? p.rule : p.plot,
                }}
              >
                {!!entry.total && (
                  <View
                    style={{
                      backgroundColor: p.green,
                      height: ((100 * (entry.tx ?? 0)) / entry.total + '%') as `${number}%`,
                    }}
                  />
                )}
              </View>
            </View>
            <Label muted style={{ fontSize: 13, color: active ? p.ink : p.secondary }}>
              {short(entry.date)}
            </Label>
          </Pressable>
        )
      }}
    />
  )
}

function HistoryPages({
  filters,
  monthPicker,
  status,
  summary,
  devices,
  datePicker,
  period,
  extremes,
  footer,
}: {
  filters: ReactNode
  monthPicker: ReactNode
  status: ReactNode
  summary: ReactNode
  devices: ReactNode
  datePicker: ReactNode
  period: ReactNode
  extremes: ReactNode
  footer: ReactNode
}) {
  const split = useSplit()
  if (split || !summary)
    return (
      <Page columns>
        {filters}
        {monthPicker}
        {status}
        <Columns
          first={
            <>
              {summary}
              {period}
              {extremes}
            </>
          }
          second={
            devices && (
              <>
                <Heading title="By device" />
                {devices}
              </>
            )
          }
        />
        {footer}
      </Page>
    )
  return (
    <TabbedPage
      label="Daily usage sections"
      tabs={{
        Daily: (
          <>
            {filters}
            {monthPicker}
            {status}
            {summary}
            {extremes}
          </>
        ),
        Devices: (
          <>
            {monthPicker}
            {datePicker}
            {status}
            {devices}
          </>
        ),
        Reliability: (
          <>
            {filters}
            {status}
            {period}
            {footer}
          </>
        ),
      }}
    />
  )
}

function Extremes({ rows }: { rows: Day[] }) {
  const data = highAndLow(rows, 'total')
  const ping = highAndLow(rows, 'ms')
  if (!data && !ping) return null
  return (
    <View style={{ gap: 8 }}>
      <Heading title="Highs and lows" />
      <Surface>
        {data && (
          <>
            <Fact label="Most data" value={short(data.high.date) + ' · ' + bytes(data.high.total)} />
            <Line />
            <Fact label="Least data" value={short(data.low.date) + ' · ' + bytes(data.low.total)} />
          </>
        )}
        {data && ping && <Line />}
        {ping && (
          <>
            <Fact
              label="Lowest latency"
              value={short(ping.low.date) + ' · ' + number(ping.low.ms!) + ' ms'}
            />
            <Line />
            <Fact
              label="Highest latency"
              value={short(ping.high.date) + ' · ' + number(ping.high.ms!) + ' ms'}
            />
          </>
        )}
      </Surface>
    </View>
  )
}

export default function History() {
  const { snapshot, via } = useReading()
  const [span, choose] = useState('30 days')
  const [key, select] = useState<string>()
  const [limit, show] = useState(3)
  const [mode, setMode] = useState('Time online')
  const [allOnline, showOnline] = useState(false)
  const hours = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(undefined, {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'UTC',
    })
    return Array.from({ length: 24 }, (_, h) => formatter.format(h * 3600000))
  }, [])
  const length = parseInt(span, 10)
  const { current } = useLibrary()
  const preview = current === demo ? snapshot : undefined
  const example = useMemo(
    () => preview && exampleDays(preview.todayDownBytes, preview.todayUpBytes, preview.ts),
    [preview],
  )
  const report = useHistory(length, false, example)
  const { data, from, end, canExport } = report
  const p = usePalette()
  // Normalize only the selected day's 24-hour device arrays.
  const rows = useMemo(() => days(data, false), [data])
  const day = rows.find((d) => d.date === key) ?? rows.at(-1)
  const reversed = useMemo(() => rows.slice().reverse(), [rows])
  const months = useMemo(() => {
    const byMonth = new Map<string, Day[]>()
    if (length > 30) {
      for (const row of reversed) {
        const id = row.date.slice(0, 7)
        const group = byMonth.get(id)
        if (group) group.push(row)
        else byMonth.set(id, [row])
      }
    }
    return [...byMonth.values()].map((entries) => ({
      entries,
      label: new Date(entries[0].date + 'T12:00:00').toLocaleDateString(undefined, {
        month: 'long',
        year: 'numeric',
      }),
    }))
  }, [length, reversed])
  const month = months.find((group) => day && group.entries.includes(day))
  const byMac = useMemo(
    () => new Map([...(snapshot?.devices ?? []), ...(snapshot?.offline ?? [])].map((d) => [d.mac, d])),
    [snapshot],
  )
  const selectedDays = month?.entries ?? reversed
  const dates = useMemo(() => selectedDays.map((row) => short(row.date)), [selectedDays])
  const visible = useMemo(() => (day ? dailyDevices(data, day.date, byMac) : []), [data, day, byMac])
  const stats = useMemo(
    () => reliability(data, from ?? '', Math.floor(Date.now() / 1000), end),
    [data, from, end],
  )
  if (!snapshot) return <Page />
  return (
    <PaneLayout>
      <HistoryPages
        filters={
          data && !!rows.length ? (
            <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
              <Label>Period</Label>
              <Choices
                preferMenu
                label="Report period"
                labels={spans}
                value={span}
                change={(value) => {
                  choose(value)
                  select(undefined)
                  show(3)
                }}
              />
            </View>
          ) : null
        }
        monthPicker={
          month &&
          months.length > 1 && (
            <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
              <Label>Month</Label>
              <Choices
                label="Month"
                labels={months.map((group) => group.label)}
                value={month.label}
                preferMenu
                change={(label) => select(months.find((group) => group.label === label)?.entries[0].date)}
              />
            </View>
          )
        }
        status={
          <>
            <HistoryStatus report={report} />
            {data && !day ? (
              <Surface>
                <Empty>Daily records will appear after your router starts recording usage.</Empty>
              </Surface>
            ) : null}
          </>
        }
        datePicker={
          day && (
            <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
              <Label>Day</Label>
              {selectedDays.length > 1 ? (
                <Choices
                  preferMenu
                  label="Device report day"
                  labels={dates}
                  value={short(day.date)}
                  change={(value) => {
                    select(selectedDays[dates.indexOf(value)]?.date)
                    showOnline(false)
                  }}
                />
              ) : (
                <Label muted>{short(day.date)}</Label>
              )}
            </View>
          )
        }
        extremes={day && <Extremes rows={rows} />}
        summary={
          day && (
            <Surface>
              <View style={[s.inset, { gap: 12 }]}>
                <Label style={{ fontWeight: '600' }}>
                  {new Date(day.date + 'T12:00:00').toLocaleDateString(undefined, {
                    weekday: 'long',
                    month: 'long',
                    day: 'numeric',
                    year: 'numeric',
                  })}
                </Label>
                <Volume down={day.rx} up={day.tx} />
              </View>
              <DayPicker
                key={span + month?.label}
                rows={month?.entries ?? reversed}
                day={day}
                select={select}
              />
              {day.ms != null && (
                <>
                  <Line />
                  <Fact label="Daily latency" value={number(day.ms) + ' ms'} />
                </>
              )}
            </Surface>
          )
        }
        period={
          day && (
            <>
              <View style={{ gap: 8 }}>
                <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
                  <Heading title="Reliability" />
                  {canExport && from && end && (
                    <View style={s.row}>
                      <ShareReport
                        key={from + end}
                        name={'insights-' + from + '-' + end}
                        format="json"
                        label="Share raw daily totals, connection checks and outages as JSON"
                        content={() => periodJson(data, from, end, Math.floor(Date.now() / 1000))}
                      />
                      <ShareCsv
                        name="daily"
                        label="Share daily totals and reliability as CSV"
                        content={() => dailyCsv(rows, data)}
                      />
                    </View>
                  )}
                </View>
                <Label muted>
                  {rows.length} of {length} days recorded through {short(end ?? day.date)}
                </Label>
                <Surface>
                  {stats.observed ? (
                    <>
                      <Fact label="Days with checks" value={stats.observed} />
                      {stats.ms != null && (
                        <>
                          <Line />
                          <Fact label="Average latency" value={number(stats.ms) + ' ms'} />
                        </>
                      )}
                      {stats.loss != null && (
                        <>
                          <Line />
                          <Fact label="Packet loss" value={number(stats.loss) + '%'} />
                        </>
                      )}
                    </>
                  ) : (
                    <Empty>No connection checks recorded for this period.</Empty>
                  )}
                  <Line />
                  <Fact label="Recorded outages" value={stats.outages.length} />
                  {stats.outages.slice(0, limit).map((out, i) => (
                    <View key={i}>
                      <Line />
                      <View style={[s.row, s.inset]}>
                        <View style={{ flex: 1, gap: 4 }}>
                          <Label>{out.cause}</Label>
                          <Label muted>
                            {new Date(out.start * 1000).toLocaleString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              hour: 'numeric',
                              minute: '2-digit',
                            })}
                          </Label>
                        </View>
                        <Label muted>{out.ongoing ? 'Ongoing' : elapsed(out.end - out.start)}</Label>
                      </View>
                    </View>
                  ))}
                  {stats.outages.length > 3 && (
                    <Pressable
                      accessibilityRole="button"
                      style={s.inset}
                      onPress={() => show(limit >= stats.outages.length ? 3 : limit + 15)}
                    >
                      <Label>{limit >= stats.outages.length ? 'Show fewer' : 'Show more outages'}</Label>
                    </Pressable>
                  )}
                </Surface>
                <Label muted>
                  Outages use this device’s time zone. Daily totals follow the router’s calendar.
                </Label>
              </View>
            </>
          )
        }
        devices={
          day && (
            <View style={{ gap: 8 }}>
              <View style={{ gap: 8 }}>
                <Choices
                  labels={['Time online', 'Usage']}
                  label="Device report"
                  value={mode}
                  change={setMode}
                />
              </View>
              {mode === 'Usage' ? (
                <DayUsage key={day.date} date={day.date} total={day.total} ready={report.ready} />
              ) : (
                <>
                  <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
                    <Label muted>
                      {short(day.date)} · {visible.length === 1 ? '1 device' : visible.length + ' devices'}
                    </Label>
                    {canExport && visible.some((d) => byMac.has(d.id)) && (
                      <ShareCsv
                        name={'devices-' + day.date}
                        label="Share online minutes for known devices as CSV"
                        content={() => deviceCsv(day.date, visible, byMac)}
                      />
                    )}
                  </View>
                  <Surface>
                    {!visible.length && <Empty>No device activity for this day.</Empty>}
                    {visible.slice(0, allOnline || visible.length < 8 ? 40 : 5).map((d, i) => (
                      <View key={d.id}>
                        {!!i && <Line />}
                        <View style={[s.inset, { gap: 10 }]}>
                          <View style={s.row}>
                            <Label style={{ flex: 1 }}>{byMac.get(d.id)?.name ?? d.id}</Label>
                            <Label muted>{elapsed(d.minutes * 60)}</Label>
                          </View>
                          <View
                            accessibilityLabel={d.hours
                              .map((m, h) =>
                                m ? hours[h] + ', ' + m + (m === 1 ? ' minute' : ' minutes') : '',
                              )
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
                              {[hours[0], hours[6], hours[12], hours[18]].map((t) => (
                                <Label key={t} muted style={{ fontSize: 12, flex: 1 }}>
                                  {t}
                                </Label>
                              ))}
                            </View>
                          )}
                        </View>
                      </View>
                    ))}
                    {visible.length >= 8 && (
                      <>
                        <Line />
                        <Pressable
                          accessibilityRole="button"
                          accessibilityState={{ expanded: allOnline }}
                          style={s.inset}
                          onPress={() => showOnline(!allOnline)}
                        >
                          <Label style={{ color: p.link }}>
                            {allOnline
                              ? 'Show fewer devices'
                              : visible.length > 40
                                ? 'Show the 40 most active devices'
                                : 'Show all devices'}
                          </Label>
                        </Pressable>
                      </>
                    )}
                  </Surface>
                </>
              )}
            </View>
          )
        }
        footer={
          current &&
          current !== demo &&
          via &&
          current[via] && (
            <Surface>
              <Dashboard page="logs" title="Browse archived logs" />
              <Dashboard page="insights" title="Detailed reports" />
            </Surface>
          )
        }
      />
    </PaneLayout>
  )
}
