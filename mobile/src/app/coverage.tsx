import { Meter } from '@/ui/meter'
import { dbm, number, signalQuality as quality } from '@/ui/measurements'
import { useState, useRef, useEffect, type ComponentRef } from 'react'
import { ActionSheetIOS, Alert, findNodeHandle, Platform, Pressable, TextInput, View } from 'react-native'
import { useIsFocused } from 'expo-router'
import { report, useLibrary, useReading } from '@/connection/provider'
import { Page } from '@/ui/connection-state'
import { AppIcon, Section, Surface, Empty, s, Label, Line, touch, usePalette } from '@/ui/core'
import Action from '@/ui/action'
import Primary from '@/ui/primary'
import { Dashboard } from '@/ui/dashboard'
import { coverage, median } from '@/reports/parse'
import { measuredRetries, roomAdvice, roomReport, type Room } from '@/network/wifi-diagnostics'
import { exampleCoverage } from '@/reports/demo'
import { useReport } from '@/reports/report'

function RoomReadings({ room, names }: { room: Room; names: Map<string, string> }) {
  const advice = roomAdvice(room.readings)
  return (
    <View style={{ flex: 1, gap: 4 }}>
      <Label style={{ fontWeight: '600' }}>{room.name}</Label>
      {!room.readings.length && <Label muted>Not measured</Label>}
      {room.readings.map((v) => (
        <Label muted key={v.band}>
          {[
            v.band + ' GHz',
            v.sig == null ? 'No reading' : dbm(v.sig) + ' · ' + quality(v.sig),
            v.retryPct != null ? number(v.retryPct) + '% resent' : null,
            v.node ? names.get(v.node) : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Label>
      ))}
      {!!advice && <Label style={{ fontSize: 15, lineHeight: 21, marginTop: 4 }}>{advice}</Label>}
    </View>
  )
}

export default function Coverage() {
  const { data, preview, notice, enabled, reload } = useReport('wifi', roomReport, exampleCoverage)
  const { source } = useLibrary(),
    { via, snapshot } = useReading()
  const names = new Map(snapshot?.nodes.map((node) => [node.id, node.name]))
  const [name, edit] = useState(''),
    [progress, setProgress] = useState<number>(),
    [rooms, update] = useState<Room[]>()
  const [last, setLast] = useState<number>()
  const p = usePalette(),
    focused = useIsFocused()
  const roomInput = useRef<ComponentRef<typeof TextInput>>(null)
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
      setProgress(0)
      let first = data,
        current = data
      for (let i = 0; i < 10; i++) {
        if (signal.aborted) return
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
        setProgress(i + 1)
        if (i < 9)
          await new Promise((resolve) =>
            setTimeout(resolve, preview ? 220 : Math.max(0, 1000 - (Date.now() - start))),
          )
      }
      if (signal.aborted) return
      const reading = { band: current.band, sig: median(sig)!, link: median(links) }
      if (preview) {
        const old = saved?.find((r) => r.name === room)
        const readings = [...(old?.readings ?? []).filter((r) => r.band !== current.band), reading]
        update([{ name: room, readings }, ...(saved ?? []).filter((r) => r !== old)])
      } else {
        const rt = measuredRetries(first, current)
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
  function roomActions(name: string, anchor?: number) {
    if (!available) return remove(name)
    const repeat = () => {
      edit(name)
      roomInput.current?.focus()
    }
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: name,
          options: ['Measure again', 'Delete room', 'Cancel'],
          destructiveButtonIndex: 1,
          cancelButtonIndex: 2,
          anchor,
          tintColor: p.blue,
        },
        (index) => {
          if (index === 0) repeat()
          if (index === 1) remove(name)
        },
      )
    } else {
      Alert.alert(name, undefined, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete room', onPress: () => remove(name) },
        { text: 'Measure again', onPress: repeat },
      ])
    }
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
                      {progress == null && (
                        <Meter ratio={(strength + 90) / 60} tint={strength >= -67 ? p.good : p.amber} />
                      )}
                    </>
                  )}
                  {progress == null ? (
                    <Label muted>Stand in the room and hold your device steady for about 10 seconds.</Label>
                  ) : (
                    <>
                      <Label muted>{progress === 10 ? 'Saving…' : progress + ' of 10 readings'}</Label>
                      <Meter ratio={progress / 10} tint={p.green} />
                    </>
                  )}
                </View>
                <Line />
                <TextInput
                  ref={roomInput}
                  accessibilityLabel="Room name"
                  returnKeyType="done"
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
                progress < 10 && (
                  <Action
                    title="Stop measurement"
                    press={() => {
                      pending.current?.abort()
                      pending.current = null
                      setProgress(undefined)
                      setLast(undefined)
                    }}
                  />
                )
              ) : room && enabled ? (
                <Primary title="Measure and save" press={measure} />
              ) : null}
            </View>
          ) : (
            <Surface>
              <Empty>Open Lookout over the router’s local Wi-Fi to measure this device’s signal.</Empty>
            </Surface>
          )}
          <Section title="Saved rooms">
            {!saved?.length && <Empty>Take your first reading to start comparing rooms.</Empty>}
            {saved?.map((r, i) => (
              <View key={r.name}>
                {!!i && <Line />}
                <View style={[s.inset, s.row, { paddingRight: 6 }]}>
                  <RoomReadings room={r} names={names} />
                  {progress == null && enabled && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={(available ? 'Room actions for ' : 'Delete ') + r.name}
                      onPress={(event) =>
                        roomActions(r.name, findNodeHandle(event.currentTarget) ?? undefined)
                      }
                      style={({ pressed }) => ({
                        width: touch,
                        height: touch,
                        alignItems: 'center',
                        justifyContent: 'center',
                        opacity: pressed ? 0.55 : 1,
                      })}
                    >
                      <AppIcon
                        name={
                          available
                            ? { ios: 'ellipsis', android: 'more_vert' }
                            : { ios: 'trash', android: 'delete' }
                        }
                        color={available ? p.ink : p.bad}
                      />
                    </Pressable>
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
