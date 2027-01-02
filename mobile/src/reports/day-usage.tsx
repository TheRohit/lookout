import { Fragment, useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, View } from 'react-native'
import { useLibrary, useReading } from '@/connection/provider'
import { demo } from '@/connection/profiles'
import { AppIcon, bytes, Empty, Label, Line, s, Surface } from '@/ui/core'
import Action from '@/ui/action'
import { ShareCsv } from './share'
import { usageForDate, usageCsv } from './daily'
import { exampleUsage } from './demo'

type Usage = ReturnType<typeof usageForDate>

function Breakdown({
  title,
  entries,
  data,
}: {
  title: string
  entries: Usage[number]['apps']
  data?: boolean
}) {
  if (!entries.length) return null
  return (
    <>
      <Label muted style={{ fontSize: 14, marginTop: 4 }}>
        {title}
      </Label>
      {entries.map(({ name, value }) => (
        <View key={name} style={s.row}>
          <Label style={{ flex: 1 }} selectable>
            {name}
          </Label>
          <Label style={s.number}>{data ? bytes(value) : value.toLocaleString()}</Label>
        </View>
      ))}
    </>
  )
}

export function DayUsage({ date, ready, total }: { date: string; ready: boolean; total: number | null }) {
  const { current, source } = useLibrary()
  const { snapshot, via } = useReading()
  const [expanded, expand] = useState<string>()
  const [limit, show] = useState(10)
  const [attempt, retry] = useState(0)
  const [reply, setReply] = useState<{ source: typeof source; via: typeof via; rows?: Usage }>()
  const preview = current === demo
  const demoTime = preview ? snapshot?.ts : undefined
  const demoTotal = preview ? total : undefined
  const saved = preview || !!snapshot?.savedDays.includes(date)
  const sites = snapshot?.admin.domains === true
  useEffect(() => {
    setReply(undefined)
    if (!ready || !saved) return
    const controller = new AbortController()
    async function read() {
      try {
        const raw = preview
          ? exampleUsage(date, demoTotal ?? 0, demoTime ?? 0)
          : await source.session?.query('day', { date }, controller.signal)
        const latest = source.get()
        if (controller.signal.aborted || latest.via !== via || !latest.snapshot) return
        const known = new Map(
          [...latest.snapshot.devices, ...latest.snapshot.offline].map((device) => [device.mac, device]),
        )
        setReply({
          source,
          via,
          rows: usageForDate(raw, date, known, sites && latest.snapshot.admin.domains === true),
        })
      } catch {
        if (!controller.signal.aborted) setReply({ source, via })
      }
    }
    void read()
    return () => controller.abort()
  }, [source, via, ready, saved, date, sites, preview, demoTotal, demoTime, attempt])
  if (!ready || !snapshot) return null
  if (!saved)
    return (
      <Surface>
        <Empty>No device breakdown saved for this date. Try a more recent day.</Empty>
      </Surface>
    )
  if (!reply || reply.source !== source || reply.via !== via)
    return <ActivityIndicator accessibilityLabel="Loading daily usage" />
  if (!reply.rows)
    return (
      <Surface>
        <Action title="Try again" detail="Couldn’t read daily usage." press={() => retry((n) => n + 1)} />
      </Surface>
    )
  const known = new Map([...snapshot.devices, ...snapshot.offline].map((device) => [device.mac, device]))
  const rows = reply.rows.filter((row) => known.get(row.id)?.private === false)
  if (!rows.length)
    return (
      <Surface>
        <Empty>No usage recorded for known devices on this day.</Empty>
      </Surface>
    )
  return (
    <>
      <View style={[s.row, { flexWrap: 'wrap' }]}>
        <Label muted style={{ flex: 1 }}>
          {new Date(date + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ·{' '}
          {rows.length === 1 ? '1 device' : rows.length + ' devices'}
        </Label>
        <ShareCsv
          name={'usage-' + date}
          label="Share daily device usage as CSV"
          content={() => usageCsv(date, rows, known)}
        />
      </View>
      <Surface>
        {rows.slice(0, limit).map((row, index) => {
          const open = expanded === row.id
          const more = !!(row.apps.length || row.lookups.length || (sites && row.domains.length))
          const dns = [
            row.queries != null &&
              row.queries.toLocaleString() + (row.queries === 1 ? ' DNS lookup' : ' DNS lookups'),
            row.blocked != null && row.blocked.toLocaleString() + ' blocked',
          ]
            .filter(Boolean)
            .join(' · ')
          return (
            <Fragment key={row.id}>
              {!!index && <Line />}
              <Pressable
                accessibilityRole={more ? 'button' : undefined}
                accessibilityState={more ? { expanded: open } : undefined}
                disabled={!more}
                onPress={() => expand(open ? undefined : row.id)}
                style={({ pressed }) => [s.row, s.inset, { opacity: pressed ? 0.55 : 1 }]}
              >
                <View style={{ flex: 1, gap: 4 }}>
                  <Label>{known.get(row.id)?.name}</Label>
                  {!!dns && (
                    <Label muted style={{ fontSize: 14 }}>
                      {dns}
                    </Label>
                  )}
                </View>
                {row.bytes != null && <Label style={s.number}>{bytes(row.bytes)}</Label>}
                {more && (
                  <AppIcon
                    name={
                      open
                        ? { ios: 'chevron.up', android: 'expand_less' }
                        : { ios: 'chevron.down', android: 'expand_more' }
                    }
                    size={16}
                  />
                )}
              </Pressable>
              {more && open && (
                <View style={[s.inset, { paddingTop: 0, gap: 8 }]}>
                  <Breakdown title="Top apps by data" entries={row.apps} data />
                  <Breakdown title="App lookups" entries={row.lookups} />
                  {sites && <Breakdown title="Site lookups" entries={row.domains} />}
                </View>
              )}
            </Fragment>
          )
        })}
        {rows.length > limit && (
          <>
            <Line />
            <Action title="Show more devices" press={() => show((n) => n + 10)} />
          </>
        )}
      </Surface>
    </>
  )
}
