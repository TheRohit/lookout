import { dbm, signalQuality as quality } from '@/ui/measurements'
import { useState, useRef, useEffect } from 'react'
import { Alert, TextInput, View } from 'react-native'
import { useIsFocused } from 'expo-router'
import { report, useLibrary, useReading } from '@/connection/provider'
import { Page } from '@/ui/connection-state'
import { Section, Surface, Empty, s, Label, Line, usePalette } from '@/ui/core'
import Action from '@/ui/action'
import Primary from '@/ui/primary'
import { Dashboard } from '@/ui/dashboard'
import { coverage, median } from '@/reports/parse'
import { exampleCoverage } from '@/reports/demo'
import { useReport } from '@/reports/report'

type Rooms = ReturnType<typeof coverage>['rooms']
export default function Coverage() {
  const { data, preview, notice, enabled, reload } = useReport('wifi', coverage, exampleCoverage)
  const { source } = useLibrary(),
    { via } = useReading()
  const [name, edit] = useState(''),
    [progress, setProgress] = useState<number>(),
    [rooms, update] = useState<Rooms>()
  const [last, setLast] = useState<number>()
  const p = usePalette(),
    focused = useIsFocused()
  const pending = useRef<AbortController | null>(null)
  useEffect(() => {
    setProgress(undefined)
    setLast(undefined)
    return () => {
      pending.current?.abort()
      pending.current = null
    }
  }, [source, focused])
  const available = preview || (via === 'local' && !!data?.mac && !!data?.sig)
  const saved = preview ? (rooms ?? data?.rooms) : data?.rooms
  const room = name.trim()
  async function measure() {
    if (!room || pending.current || !available || !enabled || !data) return
    const controller = (pending.current = new AbortController())
    const { signal } = controller
    try {
      const sig: number[] = [],
        links: number[] = []
      let first = data,
        current = data
      for (let i = 0; i < 10; i++) {
        if (signal.aborted) return
        setProgress(i)
        const start = Date.now()
        current = preview
          ? { ...data, sig: (data.sig ?? -52) + [1, -2, 1, -1, 0][i % 5] }
          : coverage(await source.session!.query('wifi', {}, signal))
        if (signal.aborted) return
        if (i === 0) first = current
        if (
          !current.sig ||
          !current.mac ||
          current.mac !== data.mac ||
          !current.band ||
          current.band !== first.band ||
          current.node !== first.node
        )
          throw Error('The Wi-Fi connection changed. Stay in one spot and try again.')
        sig.push(current.sig)
        if (current.link != null) links.push(current.link)
        setLast(current.sig)
        if (i < 9)
          await new Promise((resolve) =>
            setTimeout(resolve, preview ? 220 : Math.max(0, 1000 - (Date.now() - start))),
          )
      }
      if (signal.aborted) return
      setProgress(10)
      const reading = { band: current.band, sig: median(sig)!, link: median(links) }
      if (preview) {
        const old = saved?.find((r) => r.name === room)
        const readings = [...(old?.readings ?? []).filter((r) => r.band !== current.band), reading]
        update([{ name: room, readings }, ...(saved ?? []).filter((r) => r !== old)])
      } else {
        const packets = (current.txp ?? 0) - (first.txp ?? 0)
        const rt =
          packets > 20 && first.txr != null && current.txr != null
            ? Math.max(0, Math.min(100, Math.round(((current.txr - first.txr) * 1000) / packets) / 10))
            : null
        await source.session!.command({
          op: 'wifi_save',
          body: { room, ...reading, dev: current.mac, node: current.node || undefined, rt },
        })
        reload()
      }
      if (!signal.aborted) {
        edit('')
        setLast(reading.sig)
      }
    } catch (e) {
      if (!signal.aborted) report(e)
    } finally {
      if (pending.current === controller) {
        pending.current = null
        setProgress(undefined)
      }
    }
  }
  function remove(room: string) {
    Alert.alert('Delete ' + room + '?', 'Remove all signal readings for this room.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          if (preview) update(saved?.filter((r) => r.name !== room))
          else source.session?.command({ op: 'wifi_del', body: { room } }).then(reload).catch(report)
        },
      },
    ])
  }
  const strength = last ?? data?.sig
  return (
    <Page>
      {notice}
      {data && (
        <>
          {available ? (
            <View style={{ gap: 14 }}>
              <Surface>
                <View style={[s.inset, { gap: 8 }]}>
                  <Label muted>
                    {[data.ssid, data.band + ' GHz', preview ? 'Demo' : null].filter(Boolean).join(' · ')}
                  </Label>
                  {strength != null && (
                    <>
                      <Label style={[s.number, { fontSize: 30, lineHeight: 38 }]}>
                        {dbm(strength)} · {quality(strength)}
                      </Label>
                      <View style={{ flexDirection: 'row', gap: 3 }}>
                        {Array.from({ length: 30 }, (_, i) => (
                          <View
                            key={i}
                            style={{
                              flex: 1,
                              height: 18,
                              borderRadius: 2,
                              backgroundColor:
                                i * 2 - 90 <= strength ? (strength >= -67 ? p.good : p.amber) : p.rule,
                            }}
                          />
                        ))}
                      </View>
                    </>
                  )}
                  <Label muted>
                    Stand in the room and hold your phone steady. Lookout saves the median of ten readings for
                    this band.
                  </Label>
                </View>
                <Line />
                <TextInput
                  accessibilityLabel="Room name"
                  placeholder="Room name"
                  placeholderTextColor={p.secondary}
                  value={name}
                  onChangeText={edit}
                  maxLength={32}
                  editable={progress == null}
                  style={[s.inset, { fontSize: 17, color: p.ink }]}
                />
              </Surface>
              {progress != null ? (
                <Action
                  title={progress === 10 ? 'Saving…' : 'Stop measurement · ' + (progress + 1) + ' of 10'}
                  press={() => {
                    if (progress < 10) {
                      pending.current?.abort()
                      pending.current = null
                      setProgress(undefined)
                      setLast(undefined)
                    }
                  }}
                />
              ) : room && enabled ? (
                <Primary title="Measure and save" press={measure} />
              ) : null}
            </View>
          ) : (
            <Surface>
              <Empty>Open Lookout over the router’s local Wi-Fi to measure this phone’s signal.</Empty>
            </Surface>
          )}
          <Section title="Saved rooms">
            {!saved?.length && <Empty>Take your first reading to start comparing rooms.</Empty>}
            {saved?.map((r, i) => (
              <View key={r.name}>
                {!!i && <Line />}
                <View style={[s.inset, { gap: 6 }]}>
                  <Label style={{ fontWeight: '600' }}>{r.name}</Label>
                  {r.readings.map((v) => (
                    <Label muted key={v.band}>
                      {v.band} GHz · {v.sig == null ? 'No reading' : dbm(v.sig) + ' · ' + quality(v.sig)}
                    </Label>
                  ))}
                  {progress == null && enabled && (
                    <View style={[s.row, { flexWrap: 'wrap' }]}>
                      {available && <Action title="Measure again" press={() => edit(r.name)} />}
                      <Action title="Delete" destructive press={() => remove(r.name)} />
                    </View>
                  )}
                </View>
              </View>
            ))}
          </Section>
        </>
      )}
      {!preview && (
        <Surface>
          <Dashboard page="wifi" title="Open coverage on the web" />
        </Surface>
      )}
    </Page>
  )
}
