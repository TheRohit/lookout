import { TabbedPage } from '@/ui/tabbed-page'
import { Meter } from '@/ui/meter'
import { router } from 'expo-router'
import { Row, AddDashboardKey } from '@/admin/controls'
import { AppIcon } from '@/ui/core'
import { useState, Fragment } from 'react'
import { View, ActivityIndicator, Pressable } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { useReading } from '@/connection/provider'
import { Page } from '@/ui/connection-state'
import { Fact, Label, Section, Empty, s, Surface, usePalette, bytes, elapsed, number, Line } from '@/ui/core'
import { series, yAt } from '@/ui/plot'
import { Choices, Disclosure } from '@/network/layout'
import { services, resourceHistory, serviceMeterRatio } from '@/network/reports'
import { memoryBreakdown, processSummary } from '@/network/performance'
import { useReport } from '@/network/report'
import Action from '@/ui/action'

function demoHistory(sec: number, n: number) {
  const now = Math.floor(Date.now() / 1000)
  const t = Array.from({ length: n }, (_, i) => now - (n - 1 - i) * sec)
  return {
    sec,
    t,
    cpu: t.map((_, i) => Math.round(150 + 80 * Math.sin(i * 0.82) + 250 * (i % 12 === 0 ? 1 : 0))),
    g: { wifi: t.map((_, i) => Math.round(35 + 19 * Math.sin(i * 0.2))) },
    mem: t.map((_, i) => 210000 + 1000 * (i % 42)),
  }
}
const demo = {
  hist: { h: demoHistory(60, 60), d: demoHistory(300, 288) },
  v: 1,
  mem: {
    total: 500e6,
    avail: 265e6,
    free: 180e6,
    cache: 85e6,
    services: 123e6,
    files: 22e6,
    core: 90e6,
    buffers: 5e6,
    cached: 92e6,
    slab: 28e6,
    sreclaim: 10e6,
    sunreclaim: 18e6,
  },
  groups: [
    { id: 'net', cpu_pct: 6.2 },
    {
      id: 'wifi',
      cpu_pct: 3,
      mem_bytes: 38e6,
      n: 4,
      top: [
        { name: 'hostapd', pid: 240, cpu_pct: 2.3, mem_bytes: 12e6 },
        { name: 'wpa_supplicant', pid: 392, cpu_pct: 0.7, mem_bytes: 8e6 },
      ],
    },
    { id: 'sys', cpu_pct: 2, mem_bytes: 66e6, n: 18 },
    { id: 'lookout', cpu_pct: 1.4, mem_bytes: 8e6, n: 2 },
    { id: 'dns', cpu_pct: 0.4, mem_bytes: 11e6, n: 1 },
  ],
}
function Memory({ memory: m }: { memory: NonNullable<ReturnType<typeof memoryBreakdown>> }) {
  const p = usePalette()
  const [open, setOpen] = useState(false)
  const parts = [
    { label: 'Services', value: m.services, tint: p.plot, note: 'Private memory used by programs' },
    { label: 'Files in memory', value: m.files, tint: p.green, note: 'Temporary files and shared memory' },
    {
      label: 'Core system',
      value: m.core,
      tint: p.secondary,
      note: 'Kernel, drivers and connection tracking',
    },
    { label: 'Cache', value: m.cache, tint: p.mutedPlot, note: 'Memory the router can reuse' },
    { label: 'Free', value: m.free, tint: p.tickTrack, note: 'Unused memory' },
  ]
  return (
    <Section title="Where memory goes">
      <View style={[s.inset, { gap: 12 }]}>
        <Label muted>
          {bytes(m.available)} available of {bytes(m.total)}
        </Label>
        <View style={{ flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden' }}>
          {parts.map(
            ({ label, value, tint }) =>
              value > 0 && <View key={label} style={{ flex: value, backgroundColor: tint }} />,
          )}
        </View>
        {parts.map(({ label, value, tint, note }) => (
          <View key={label} style={[s.row, { alignItems: 'flex-start', gap: 8 }]}>
            <View style={{ width: 10, height: 10, borderRadius: 2, marginTop: 6, backgroundColor: tint }} />
            <View style={{ flex: 1, gap: 4 }}>
              <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 4 }]}>
                <Label>{label}</Label>
                <Label style={s.number}>{bytes(value)}</Label>
              </View>
              <Label muted>{note}</Label>
            </View>
          </View>
        ))}
      </View>
      {!!m.details.length && (
        <>
          <Line />
          <Disclosure title="Memory details" description="" expanded={open} onPress={() => setOpen(!open)}>
            {m.details.map(([label, value]) => (
              <Fact key={label} label={label} value={bytes(value)} />
            ))}
          </Disclosure>
        </>
      )}
    </Section>
  )
}
function Trace({
  title,
  value,
  values,
  tint,
}: {
  title: string
  value: number | null
  values: (number | null)[]
  tint: string
}) {
  const p = usePalette()
  const [width, resize] = useState(0)
  const height = 90
  const path = width > 12 ? series(values, values.length, width, 100, height).line : ''
  return (
    <View style={{ gap: 6 }}>
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
        <Label style={{ fontWeight: '600' }}>{title}</Label>
        <Label style={[s.number, { fontSize: 27, lineHeight: 34 }]}>
          {value === null ? '—' : number(value) + '%'}
        </Label>
      </View>
      {values.some((v) => v != null) && (
        <View
          style={[s.row, { gap: 4 }]}
          accessible
          accessibilityLabel={title + ' usage history from 0 to 100 percent'}
        >
          <View style={{ flex: 1, height }} onLayout={(e) => resize(e.nativeEvent.layout.width)}>
            {!!path && (
              <Svg width={width} height={height}>
                <Path
                  d={[100, 50, 0].map((n) => 'M6 ' + yAt(n, 100, height) + 'H' + (width - 6)).join('')}
                  stroke={p.rule}
                  strokeDasharray="4 4"
                  fill="none"
                />
                <Path
                  d={path}
                  fill="none"
                  stroke={tint}
                  strokeWidth={2.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </Svg>
            )}
          </View>
          <View style={{ height, justifyContent: 'space-between', alignItems: 'flex-end' }}>
            {[100, 50, 0].map((n) => (
              <Label
                key={n}
                muted
                maxFontSizeMultiplier={1.15}
                style={{ fontSize: 12, lineHeight: 20, fontVariant: ['tabular-nums'] }}
              >
                {n}%
              </Label>
            ))}
          </View>
        </View>
      )}
    </View>
  )
}
export default function Performance() {
  const { snapshot: d } = useReading(),
    p = usePalette()
  const { limited, data: reply, ready, failed, reload } = useReport('perf', demo)
  const data = ready ? reply : undefined
  const [expanded, expand] = useState<string>()
  const [sort, setSort] = useState('CPU')
  const [range, setRange] = useState('Now')
  if (!d) return <Page />
  const q = d.performance
  const disabled = d.admin.performance === false || (data as { disabled?: boolean })?.disabled === true
  const history = range === 'Now' ? null : resourceHistory(data, range === '1 hour' ? 'h' : 'd', q.total)
  const metric = sort === 'CPU' ? 'cpu' : 'memory'
  const memory = memoryBreakdown(data)
  const other = metric === 'cpu' ? 'memory' : 'cpu'
  const rows = services(data).sort(
    (a, b) => (b[metric] ?? -1) - (a[metric] ?? -1) || (b[other] ?? -1) - (a[other] ?? -1),
  )
  return (
    <TabbedPage
      label="Performance sections"
      tabs={{
        Overview: (
          <>
            {!!data && !disabled && (
              <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
                <Label>Time range</Label>
                <Choices
                  preferMenu
                  label="Time range"
                  labels={['Now', '1 hour', '24 hours']}
                  value={range}
                  change={setRange}
                />
              </View>
            )}
            <View style={{ gap: 12 }}>
              <Trace
                title="Processor"
                tint={p.plot}
                value={d.router.cpuPercent}
                values={range === 'Now' ? q.cpu : (history?.cpu ?? [])}
              />
              <Trace
                title="Memory"
                tint={p.secondary}
                value={q.used !== null && q.total ? (100 * q.used) / q.total : null}
                values={range === 'Now' ? q.memory : (history?.memory ?? [])}
              />
              {range !== 'Now' && (
                <Label muted>
                  {history
                    ? 'History through ' +
                      new Date(history.end * 1000).toLocaleTimeString(undefined, {
                        hour: 'numeric',
                        minute: '2-digit',
                      }) +
                      ' · Current usage above'
                    : 'No readings in this period yet.'}
                </Label>
              )}
              {q.total !== null && q.used !== null && (
                <Label muted>
                  {bytes(q.used)} used of {bytes(q.total)}
                </Label>
              )}
            </View>
            {memory && <Memory memory={memory} />}
          </>
        ),
        Services: (
          <Section title="Current services">
            {limited ? (
              <AddDashboardKey detail="A key is required to see usage by service." />
            ) : disabled ? (
              <Row
                navigation
                title="Monitoring is off"
                detail="Turn on performance monitoring in Router settings to see service readings."
                onPress={() => router.navigate('/settings')}
              />
            ) : !ready ? (
              <Empty>Waiting for a current reading.</Empty>
            ) : failed ? (
              <Action title="Try again" detail="Couldn’t load service usage." press={reload} />
            ) : !data ? (
              <ActivityIndicator style={s.inset} />
            ) : !rows.length ? (
              <Empty>Waiting for the first service reading.</Empty>
            ) : (
              <>
                <View style={s.inset}>
                  <Choices labels={['CPU', 'Memory']} value={sort} change={setSort} />
                </View>
                {rows.map((row) => {
                  const open = expanded === row.id
                  const cpu = row.cpu === null ? '—' : number(row.cpu) + '% CPU'
                  const amount = bytes(row.memory)
                  const series = open
                    ? resourceHistory(data, range === '24 hours' ? 'd' : 'h', q.total, row.id)?.cpu
                    : undefined
                  const values = series?.filter((n): n is number => n !== null) ?? []
                  return (
                    <Fragment key={row.id}>
                      <Line />
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ expanded: open }}
                        onPress={() => expand(open ? undefined : row.id)}
                        style={({ pressed }) => [s.inset, { gap: 7, opacity: pressed ? 0.55 : 1 }]}
                      >
                        <View style={s.row}>
                          <Label style={{ flex: 1 }}>{row.name}</Label>
                          <View style={{ alignItems: 'flex-end', gap: 4, maxWidth: '45%' }}>
                            <Label style={s.number}>{metric === 'cpu' ? cpu : amount}</Label>
                            <Label muted>{metric === 'memory' ? cpu : amount}</Label>
                          </View>
                          <AppIcon
                            size={14}
                            color={p.secondary}
                            name={
                              open
                                ? { ios: 'chevron.up', android: 'expand_less' }
                                : { ios: 'chevron.down', android: 'expand_more' }
                            }
                          />
                        </View>
                        {row[metric] !== null && (
                          <Meter
                            compact
                            ratio={serviceMeterRatio(
                              metric,
                              row[metric],
                              memory?.total ?? q.total ?? rows[0][metric],
                            )}
                            tint={metric === 'cpu' ? p.plot : p.secondary}
                          />
                        )}
                      </Pressable>
                      {open && (
                        <View style={{ paddingHorizontal: 16, paddingBottom: 16, gap: 12 }}>
                          {values.length > 0 && series && (
                            <Trace
                              title={'Peak CPU · ' + (range === '24 hours' ? '24 hours' : '1 hour')}
                              value={Math.max(...values)}
                              values={series}
                              tint={p.plot}
                            />
                          )}
                          <Label muted>{processSummary(row.id, row.count, row.top.length)}</Label>
                          {row.id !== 'net' &&
                            row.top.map((proc) => (
                              <View key={proc.pid} style={{ gap: 4 }}>
                                <Label>{proc.name}</Label>
                                <Label muted>
                                  {[
                                    'PID ' + proc.pid,
                                    proc.cpu != null ? number(proc.cpu) + '% CPU' : null,
                                    proc.memory != null ? bytes(proc.memory) : null,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </Label>
                              </View>
                            ))}
                        </View>
                      )}
                    </Fragment>
                  )
                })}
              </>
            )}
          </Section>
        ),
        System: (
          <>
            <Surface>
              <Fact label="Model" value={d.router.model} />
              <Fact label="Uptime" value={elapsed(d.router.uptimeSeconds)} />
              {d.router.temperatureC !== null && (
                <Fact label="Temperature" value={number(d.router.temperatureC) + ' °C'} />
              )}
              <Fact label="Processor" value={q.chip} />
              <Fact label="One-minute load" value={q.load} />
              <Fact label="Firmware" value={q.firmware} />
              <Fact label="Kernel" value={q.kernel} />
            </Surface>
            {(q.disks.length > 0 || q.connections !== null) && (
              <Section title="Capacity">
                {q.connections !== null && (
                  <View style={[s.inset, { gap: 8 }]}>
                    <Label>Open connections</Label>
                    <Label muted>
                      {q.connections.toLocaleString()}
                      {q.capacity ? ' of ' + q.capacity.toLocaleString() : ''}
                    </Label>
                    {!!q.capacity && <Meter ratio={q.connections / q.capacity} tint={p.plot} />}
                  </View>
                )}
                {q.disks.map((disk) => (
                  <View key={disk.path} style={[s.inset, { gap: 8 }]}>
                    <Label>{q.disks.length === 1 ? 'Storage' : disk.path}</Label>
                    <Label muted>
                      {bytes(disk.used)} of {bytes(disk.total)}
                    </Label>
                    <Meter ratio={disk.used / disk.total} tint={p.plot} />
                  </View>
                ))}
              </Section>
            )}
          </>
        ),
      }}
    />
  )
}
