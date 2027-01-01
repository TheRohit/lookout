import { Meter } from '@/ui/meter'
import { router } from 'expo-router'
import { Row } from '@/admin/controls'
import { AppIcon } from '@/ui/core'
import { useState, Fragment } from 'react'
import { View, ActivityIndicator, Pressable } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { useReading } from '@/connection/provider'
import { Page } from '@/ui/connection-state'
import { Fact, Label, Section, Empty, s, Surface, usePalette, bytes, elapsed, number, Line } from '@/ui/core'
import { series, yAt } from '@/ui/plot'
import { Choices } from '@/network/layout'
import { services, resourceHistory, serviceMeterRatio } from '@/network/reports'
import { AddDashboardKey } from '@/admin/controls'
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
  const { limited, data, failed, reload } = useReport('perf', demo)
  const [expanded, expand] = useState<string>()
  const [sort, setSort] = useState('CPU')
  const [range, setRange] = useState('Now')
  if (!d) return <Page />
  const q = d.performance
  const disabled = d.admin.performance === false || (data as { disabled?: boolean })?.disabled === true
  const history = range === 'Now' ? null : resourceHistory(data, range === '1 hour' ? 'h' : 'd', q.total)
  const metric = sort === 'CPU' ? 'cpu' : 'memory'
  const rows = services(data).sort((a, b) => (b[metric] ?? -1) - (a[metric] ?? -1))
  return (
    <Page>
      {!!data && !disabled && (
        <Choices labels={['Now', '1 hour', '24 hours']} value={range} change={setRange} />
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
              <Label>{disk.path}</Label>
              <Label muted>
                {bytes(disk.used)} of {bytes(disk.total)}
              </Label>
              <Meter ratio={disk.used / disk.total} tint={p.plot} />
            </View>
          ))}
        </Section>
      )}
      <Section title="Current services">
        {limited ? (
          <AddDashboardKey detail="A key is required to see usage by service." />
        ) : disabled ? (
          <Row
            navigation
            title="Monitoring is off"
            detail="Turn on performance monitoring in Settings to see service readings."
            onPress={() => router.navigate('/settings')}
          />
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
              const available = !!row.top.length || !!row.count || !!row.memory || row.cpu != null
              const series = open
                ? resourceHistory(data, range === '24 hours' ? 'd' : 'h', q.total, row.id)?.cpu
                : undefined
              const values = series?.filter((n): n is number => n !== null) ?? []
              return (
                <Fragment key={row.id}>
                  <Line />
                  <Pressable
                    accessibilityRole={available ? 'button' : undefined}
                    accessibilityState={{ expanded: open }}
                    disabled={!available}
                    onPress={() => expand(open ? undefined : row.id)}
                    style={({ pressed }) => [s.inset, { gap: 7, opacity: pressed ? 0.55 : 1 }]}
                  >
                    <View style={s.row}>
                      <Label style={{ flex: 1 }}>{row.name}</Label>
                      <Label style={s.number}>
                        {metric === 'cpu'
                          ? row.cpu === null
                            ? '—'
                            : number(row.cpu) + '%'
                          : bytes(row.memory)}
                      </Label>
                      {available && (
                        <AppIcon
                          size={14}
                          color={p.secondary}
                          name={
                            open
                              ? { ios: 'chevron.up', android: 'expand_less' }
                              : { ios: 'chevron.down', android: 'expand_more' }
                          }
                        />
                      )}
                    </View>
                    {row[metric] !== null && (
                      <Meter
                        compact
                        ratio={serviceMeterRatio(metric, row[metric], rows[0][metric])}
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
                      <Label muted>
                        {[
                          row.count != null
                            ? row.count + (row.count === 1 ? ' process' : ' processes')
                            : null,
                          row.cpu != null ? number(row.cpu) + '% CPU' : null,
                          row.memory != null ? bytes(row.memory) + ' memory' : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Label>
                      {row.top.map((proc) => (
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
    </Page>
  )
}
