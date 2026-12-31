import { Dashboard } from '@/ui/dashboard'
import { useState, Fragment } from 'react'
import { View, ActivityIndicator } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { useReading } from '@/connection/provider'
import { Page } from '@/ui/connection-state'
import { Fact, Label, Section, Empty, s, Surface, usePalette, bytes, elapsed, number, Line } from '@/ui/core'
import { Meter, Choices } from '@/network/layout'
import { services, resourceHistory } from '@/network/reports'
import { useReport } from '@/network/report'
import Action from '@/ui/action'

function demoHistory(sec: number, n: number) {
  const now = Math.floor(Date.now() / 1000)
  const t = Array.from({ length: n }, (_, i) => now - (n - 1 - i) * sec)
  return {
    sec,
    t,
    cpu: t.map((_, i) => Math.round(150 + 80 * Math.sin(i * 0.82) + 250 * (i % 12 === 0 ? 1 : 0))),
    mem: t.map((_, i) => 210000 + 1000 * (i % 42)),
  }
}
const demo = {
  hist: { h: demoHistory(60, 60), d: demoHistory(300, 288) },
  v: 1,
  groups: [
    { id: 'net', cpu_pct: 6.2 },
    { id: 'wifi', cpu_pct: 3, mem_bytes: 38e6, n: 4 },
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
  let path = '',
    start = true
  values.forEach((v, i) => {
    if (v == null) {
      start = true
      return
    }
    path +=
      (start ? 'M' : 'L') +
      (((width - 4) * i) / Math.max(values.length - 1, 1) + 2).toFixed(1) +
      ' ' +
      (74 - 0.7 * Math.min(100, v)).toFixed(1)
    start = false
  })
  return (
    <View style={{ gap: 6 }} onLayout={(e) => resize(e.nativeEvent.layout.width)}>
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
        <Label style={{ fontWeight: '600' }}>{title}</Label>
        <Label style={[s.number, { fontSize: 27, lineHeight: 34, color: tint }]}>
          {value === null ? '—' : number(value) + '%'}
        </Label>
      </View>
      {!!path && width > 4 && (
        <Svg
          width={width}
          height={78}
          accessible
          accessibilityLabel={title + ' usage history from 0 to 100 percent'}
        >
          <Path
            d={'M0 4H' + width + 'M0 39H' + width + 'M0 74H' + width}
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
  )
}
export default function Performance() {
  const { snapshot: d } = useReading(),
    p = usePalette()
  const { limited, data, failed, reload } = useReport('perf', demo)
  const [sort, setSort] = useState('CPU')
  const [range, setRange] = useState('Now')
  if (!d) return <Page />
  const q = d.performance
  const history = range === 'Now' ? null : resourceHistory(data, range === '1 hour' ? 'h' : 'd', q.total)
  const metric = sort === 'CPU' ? 'cpu' : 'memory'
  const rows = services(data).sort((a, b) => (b[metric] ?? -1) - (a[metric] ?? -1))
  return (
    <Page>
      {!!data && <Choices labels={['Now', '1 hour', '24 hours']} value={range} change={setRange} />}
      <View style={{ gap: 12 }}>
        <Trace
          title="Processor"
          tint={p.plot}
          value={d.router.cpuPercent}
          values={range === 'Now' ? q.cpu : (history?.cpu ?? [])}
        />
        <Trace
          title="Memory"
          tint={p.amber}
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
              {!!q.capacity && <Meter ratio={q.connections / q.capacity} />}
            </View>
          )}
          {q.disks.map((disk) => (
            <View key={disk.path} style={[s.inset, { gap: 8 }]}>
              <Label>{disk.path}</Label>
              <Label muted>
                {bytes(disk.used)} of {bytes(disk.total)}
              </Label>
              <Meter ratio={disk.used / disk.total} />
            </View>
          ))}
        </Section>
      )}
      <Section title="Services">
        {limited ? (
          <Empty>Connect with your dashboard key to see usage by service.</Empty>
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
            {rows.map((row) => (
              <Fragment key={row.id}>
                <Line />
                <View style={[s.inset, { gap: 6 }]}>
                  <View style={s.row}>
                    <Label style={{ flex: 1 }}>{row.name}</Label>
                    <Label style={s.number}>
                      {metric === 'cpu'
                        ? row.cpu === null
                          ? '—'
                          : number(row.cpu) + '%'
                        : bytes(row.memory)}
                    </Label>
                  </View>
                  {row[metric] !== null && (
                    <Meter
                      ratio={row[metric] / Math.max(1, rows[0][metric] ?? 1)}
                      tint={metric === 'cpu' ? p.plot : p.amber}
                    />
                  )}
                </View>
              </Fragment>
            ))}
          </>
        )}
      </Section>
      <Surface>
        <Dashboard page="performance" title="Service history and processes" />
      </Surface>
    </Page>
  )
}
