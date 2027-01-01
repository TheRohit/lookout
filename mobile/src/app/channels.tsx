import { Fragment, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, ScrollView, View } from 'react-native'
import { useIsFocused } from 'expo-router'
import { isUnconfirmed } from '@/transport/admin'
import { Row } from '@/admin/controls'
import { report, useLibrary, useReading } from '@/connection/provider'
import { Choices } from '@/network/layout'
import type { ChannelCommand } from '@/network/channel-command'
import {
  SETTLE,
  changeDemo,
  changeProblem,
  choiceName,
  demoChannels,
  follow,
  inUse,
  neighbours,
  parseChannels,
  progress,
  radarEvents,
  radarUntil,
  review,
  settling,
  span,
  target,
  targetName,
  verdict,
  wait,
  type Change,
  type ChannelDoc,
  type ChannelRadio,
  type Choice,
} from '@/network/channel-plan'
import { useReport } from '@/reports/report'
import { Page } from '@/ui/connection-state'
import { AppIcon, Empty, Label, Line, Section, Surface, clock, s, usePalette } from '@/ui/core'
import { Dashboard } from '@/ui/dashboard'
import { dbm } from '@/ui/measurements'

type Body = ChannelCommand['body']
// The example network's channels, and where each radio was before the last
// change made here. Both last as long as the app stays open.
let example = demoChannels()
const readExample = () => example
const before = new Map<string, { ch: number; width: number; at: number }>()
const seconds = () => Date.now() / 1000
const devices = (n: number) => (n === 1 ? '1 device' : n + ' devices')

function Status({
  doc,
  radio: r,
  now,
  waiting,
}: {
  doc: ChannelDoc
  radio: ChannelRadio
  now: number
  waiting: boolean
}) {
  const p = usePalette()
  const c = doc.change
  const state = progress(doc, r.band, now)
  if (!c || state === 'none') return null
  const what = targetName(
    r,
    target(
      r,
      c.restore
        ? { band: r.band, restore: true }
        : { band: r.band, ch: c.ch ?? r.channel, width: c.width ?? undefined },
    ),
  )
  const title =
    state === 'switching'
      ? c.restore
        ? 'Restoring ' + what + ' on ' + r.band + ' GHz'
        : 'Switching ' + r.band + ' GHz to ' + what
      : state === 'done'
        ? r.band + ' GHz is ' + (c.restore ? 'back at ' : 'on ') + what
        : 'Still on ' + inUse(r)
  const detail =
    state === 'switching'
      ? 'Devices on ' +
        r.band +
        ' GHz reconnect ' +
        wait(c, now) +
        '.' +
        (c.eta > 60 ? ' The router listens for radar for a minute before it may send.' : '') +
        (waiting ? ' This device may be reconnecting too.' : '') +
        ' This page updates by itself.'
      : state === 'done'
        ? 'Changed at ' + clock(c.at) + '.'
        : c.restore
          ? 'The router took the restore at ' +
            clock(c.at) +
            ' but kept the radio running as it was. Restarting the router brings ' +
            what +
            ' back.'
          : 'The router took the change to ' + what + ' at ' + clock(c.at) + ' but the radio did not move.'
  return (
    <Surface>
      <View accessibilityLiveRegion="polite" style={[s.row, s.inset, { alignItems: 'flex-start', gap: 12 }]}>
        {state === 'switching' ? (
          <ActivityIndicator />
        ) : state === 'done' ? (
          <AppIcon
            name={{ ios: 'checkmark.circle.fill', android: 'check_circle' }}
            color={p.good}
            size={20}
          />
        ) : (
          <AppIcon
            name={{ ios: 'exclamationmark.triangle.fill', android: 'warning' }}
            color={p.amber}
            size={20}
          />
        )}
        <View style={{ flex: 1, gap: 4 }}>
          <Label style={{ fontWeight: '600' }}>{title}</Label>
          <Label muted>{detail}</Label>
        </View>
      </View>
    </Surface>
  )
}

function Busy({
  radio: r,
  filter,
  choose,
}: {
  radio: ChannelRadio
  filter?: number
  choose: (ch?: number) => void
}) {
  const p = usePalette()
  const bars = Object.entries(r.busy)
    .map(([ch, value]) => ({ ch: +ch, value }))
    .sort((a, b) => a.ch - b.ch)
  if (!bars.length) return null
  const mine = span(r.band, r.channel, r.width)
  const shown = bars.find((n) => n.ch === (filter ?? r.channel))
  return (
    <>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 12, gap: 2 }}
      >
        {bars.map((n) => (
          <Pressable
            key={n.ch}
            accessibilityRole="button"
            accessibilityLabel={'Channel ' + n.ch + ', busy ' + n.value + '% of the time'}
            accessibilityState={{ selected: filter === n.ch }}
            onPress={() => choose(filter === n.ch ? undefined : n.ch)}
            style={{
              width: 44,
              alignItems: 'center',
              gap: 6,
              backgroundColor: filter === n.ch ? p.soft : 'transparent',
              borderRadius: 8,
              paddingVertical: 8,
            }}
          >
            <View
              style={{
                height: 90,
                width: 17,
                borderRadius: 6,
                backgroundColor: p.rule,
                justifyContent: 'flex-end',
              }}
            >
              <View
                style={{
                  height: Math.max(2, 0.9 * n.value),
                  borderRadius: 6,
                  backgroundColor: mine.includes(n.ch) ? p.plot : p.secondary,
                }}
              />
            </View>
            <Label muted style={{ color: mine.includes(n.ch) ? p.ink : p.secondary }}>
              {n.ch}
            </Label>
          </Pressable>
        ))}
      </ScrollView>
      <Label muted style={s.inset}>
        {shown ? 'Channel ' + shown.ch + ' is busy ' + shown.value + '% of the time. ' : ''}
        Busy is the share of time a channel carried traffic in the last measurement, yours included. Tap a
        channel to list the networks on it.
      </Label>
    </>
  )
}

function Nearby({ radio: r, filter }: { radio: ChannelRadio; filter?: number }) {
  const [all, setAll] = useState(false)
  const found = neighbours(r)
  const list = found.filter((n) => filter == null || span(r.band, n.ch, n.width, n.below).includes(filter))
  const shown = all ? list : list.slice(0, 8)
  const overlap = list.filter((n) => n.overlaps).length
  return (
    <Section title="Networks nearby">
      {!list.length && (
        <Empty>
          {filter != null && found.length ? 'No networks on channel ' + filter + '.' : 'None listed.'}
        </Empty>
      )}
      {shown.map((n, i) => (
        <Fragment key={n.key + n.bssid}>
          {(i === 0 || shown[i - 1].overlaps !== n.overlaps) && (
            <>
              {!!i && <Line inset={0} />}
              <Label muted style={[s.inset, { fontWeight: '600' }]}>
                {n.overlaps
                  ? 'Overlap your channel (' + overlap + ')'
                  : 'Elsewhere on ' + r.band + ' GHz (' + (list.length - overlap) + ')'}
              </Label>
            </>
          )}
          <Line />
          <View style={[s.row, s.inset]}>
            <View style={{ flex: 1, gap: 4 }}>
              <Label>
                {(n.name || 'Hidden network') +
                  (n.extra ? ' +' + n.extra + (n.extra > 1 ? ' hidden names' : ' hidden name') : '')}
              </Label>
              <Label muted>
                {['Channel ' + n.ch, n.width + ' MHz', n.gen ? 'Wi-Fi ' + n.gen : null]
                  .filter(Boolean)
                  .join(' · ')}
              </Label>
            </View>
            {n.signal != null && <Label muted>{dbm(n.signal)}</Label>}
          </View>
        </Fragment>
      ))}
      {list.length > 8 && (
        <>
          <Line />
          <Row title={all ? 'Show fewer' : 'Show all ' + list.length} onPress={() => setAll(!all)} />
        </>
      )}
    </Section>
  )
}

function Radio({
  doc,
  radio: r,
  now,
  count,
  locked,
  prior,
  send,
}: {
  doc: ChannelDoc
  radio: ChannelRadio
  now: number
  count: number
  // A change is being sent or is still landing, or changes are not possible now.
  locked: boolean
  prior?: { ch: number; width: number; at: number }
  send: (body: Body) => void
}) {
  const p = usePalette()
  const [filter, choose] = useState<number>()
  const b = r.band
  const v = verdict(doc, r)
  const { best, current } = v
  const narrow = r.widthSet > r.width
  const events = radarEvents(doc, r)
  const last = events.at(-1)
  const until = radarUntil(doc, r, now)
  const moving = progress(doc, b, now) === 'switching'
  const can = doc.canChange
  const rated = v.all.filter((c) => c.busy != null)
  const wanted = span(b, r.channel, r.widthSet)
  const body = (c: Choice): Body =>
    b === '5' && c.setting && narrow
      ? { band: b, restore: true }
      : b === '5'
        ? { band: b, ch: c.ch, width: c.width }
        : { band: b, ch: c.ch }
  const restart = can
    ? ''
    : ' Restarting the 5 GHz radio brings it back. Devices on it drop for about a minute.'

  let head = '',
    why = '',
    act: Body | undefined
  if (!best) head = ''
  else if (!r.nets.length && b === '5' && narrow) {
    head = 'Restore ' + r.widthSet + ' MHz on ' + wanted[0] + '–' + wanted.at(-1)
    why =
      'Radar narrowed the radio from your ' +
      r.widthSet +
      ' MHz setting. Restoring brings that width back.' +
      restart
    act = { band: b, restore: true }
  } else if (!r.nets.length) {
    head = 'Stay on ' + inUse(r)
    why =
      'The router lists no other ' +
      b +
      ' GHz networks. It lists only what its own scans heard, and it may not have scanned since the radio started, so this does not show that the channels are clear.'
  } else if (v.unread) {
    head = 'No busy reading for ' + inUse(r) + ' yet'
    why =
      'The router measures how busy each channel is during its own scans, and it has not measured the channels in use since it last restarted. Until it does, there is nothing to compare the other choices against.'
  } else if (b === '5' && best.setting && narrow) {
    head = 'Restore ' + best.width + ' MHz on ' + best.channels[0] + '–' + best.channels.at(-1)
    why = 'It is busy ' + best.busy + '% of the time at most, so the wider channel is worth it.' + restart
    act = { band: b, restore: true }
  } else if (v.stay && current) {
    head = 'Stay on ' + inUse(r)
    why =
      b === '5'
        ? 'It is busy ' + current.busy + '% of the time, and no choice is clearly quieter.'
        : 'No channel is clearly better than ' +
          r.channel +
          '. They are busy about ' +
          Math.round(rated.reduce((sum, c) => sum + (c.busy ?? 0), 0) / rated.length / 5) * 5 +
          '% of the time.'
  } else {
    head =
      b === '5' ? 'Move to ' + choiceName(b, best) : 'Channel ' + best.ch + ' is quieter than ' + r.channel
    why =
      b === '5' && events.length >= 3
        ? 'Radar pushed this radio off ' +
          r.widthSet +
          ' MHz ' +
          events.length +
          ' times in the last 7 days. ' +
          best.channels[0] +
          '–' +
          best.channels.at(-1) +
          ' is never shared with radar.'
        : current
          ? 'Busy ' + best.busy + '% of the time against ' + current.busy + '% now.'
          : 'Busy ' + best.busy + '% of the time.'
    act = body(best)
  }
  const shut = (dfs: boolean) =>
    dfs && until ? 'Radar channels are usable again at ' + clock(until) + '.' : ''
  const reason = (c: Choice) =>
    [
      shut(c.dfs && !c.current),
      c.setting ? 'Your setting.' : '',
      c.overlap
        ? (c.overlap === 1 ? '1 router overlaps' : c.overlap + ' routers overlap') +
          (c.loudest != null ? ', loudest ' + dbm(c.loudest) + '.' : '.')
        : 'No other routers overlap.',
      c.dfs
        ? 'Shared with radar: a minute of listening before use, and radar can ' +
          (c.width > 80 ? 'force it back to 80 MHz.' : 'force the radio off these channels.')
        : b === '5'
          ? 'Never shared with radar.'
          : '',
    ]
      .filter(Boolean)
      .join(' ')
  const order = v.all
    .slice()
    .sort((x, y) => +(y === best) - +(x === best) || (x.busy ?? 101) - (y.busy ?? 101) || y.width - x.width)
  const actDfs = act ? target(r, act).dfs : false
  const back: Body | undefined =
    prior && (b === '5' ? { band: b, ch: prior.ch, width: prior.width } : { band: b, ch: prior.ch })
  const c = doc.change
  const backWait = c && c.band === b ? c.at + c.eta + SETTLE : prior ? prior.at + SETTLE : 0
  const backProblem = back && now >= backWait && !moving ? changeProblem(doc, r, back, now) : null
  return (
    <View style={{ gap: 14 }}>
      <Section title={'Your ' + b + ' GHz Wi-Fi' + (r.ssid ? ' · ' + r.ssid : '')}>
        <View style={[s.inset, { gap: 4 }]}>
          <Label style={{ fontWeight: '600' }}>
            {'Channel ' +
              r.channel +
              ', ' +
              r.width +
              ' MHz' +
              (narrow ? ' (set to ' + r.widthSet + ')' : '')}
          </Label>
          <Label muted>
            {[devices(count), r.scannedAt ? 'scanned at ' + clock(r.scannedAt) : null]
              .filter(Boolean)
              .join(' · ')}
          </Label>
        </View>
        {!moving && b === '5' && narrow && (
          <>
            <Line />
            <View style={[s.row, s.inset, { alignItems: 'flex-start', gap: 12 }]}>
              <AppIcon
                name={{
                  ios: 'exclamationmark.triangle.fill',
                  android: 'warning',
                }}
                color={p.amber}
                size={20}
              />
              <View style={{ flex: 1, gap: 4 }}>
                <Label style={{ fontWeight: '600' }}>
                  {last
                    ? 'Radar was heard at ' +
                      clock(last.at) +
                      ' on ' +
                      new Date(last.at * 1000).toLocaleDateString([], {
                        day: 'numeric',
                        month: 'short',
                      })
                    : 'Running at ' + r.width + ' MHz, set to ' + r.widthSet}
                </Label>
                <Label muted>
                  {last
                    ? 'So the radio dropped to ' +
                      r.width +
                      ' MHz. It stays there until the radio restarts. The radar channels ' +
                      (until ? 'become' : 'became') +
                      ' usable again at ' +
                      clock(last.at + 1800) +
                      '. ' +
                      (events.length === 1
                        ? 'This is the only time in the last 7 days.'
                        : 'Radar was heard ' + events.length + ' times in the last 7 days.')
                    : 'Radios narrow like this after hearing radar, and stay narrow until they restart. No radar was logged in the last 7 days.'}
                </Label>
              </View>
            </View>
          </>
        )}
        {b === '2.4' && narrow && (
          <>
            <Line />
            <Label muted style={s.inset}>
              Other networks overlap the extra 20 MHz your router would need, so the Wi-Fi standard keeps it
              at 20 MHz. In a block this crowded, 20 MHz is usually faster anyway.
            </Label>
          </>
        )}
        {!!head && !moving && (
          <>
            <Line />
            <View style={[s.inset, { gap: 4 }]}>
              <Label style={{ fontWeight: '600' }}>{head}</Label>
              <Label muted>{why}</Label>
            </View>
            {act && can && (
              <Row
                title={act.restore ? 'Review restore' : 'Review this change'}
                detail={shut(actDfs) || undefined}
                icon={{
                  ios: 'arrow.triangle.2.circlepath',
                  android: 'sync_alt',
                }}
                disabled={locked || (actDfs && !!until)}
                onPress={() => send(act)}
              />
            )}
          </>
        )}
        {back && can && (
          <>
            <Line />
            <Row
              title={'Go back to ' + targetName(r, target(r, back))}
              detail={
                now < backWait || moving
                  ? 'Available once the radio settles, about ' + clock(backWait) + '.'
                  : (backProblem ??
                    'Where this radio was before the change at ' + clock(prior?.at ?? 0) + '.')
              }
              icon={{ ios: 'arrow.uturn.backward', android: 'undo' }}
              disabled={locked || now < backWait || !!backProblem}
              onPress={() => send(back)}
            />
          </>
        )}
      </Section>
      {!!r.nets.length && !!order.length && (
        <Section title="Choices">
          {order.map((c, i) => (
            <Fragment key={c.ch + '/' + c.width}>
              {!!i && <Line />}
              <Row
                title={choiceName(b, c)}
                detail={reason(c)}
                value={c.current ? 'In use now' : c.busy == null ? 'No busy reading' : 'Busy ' + c.busy + '%'}
                disabled={!c.current && can && (locked || (c.dfs && !!until))}
                onPress={can && !c.current ? () => send(body(c)) : undefined}
              />
            </Fragment>
          ))}
          {!can && (
            <>
              <Line />
              <Empty>
                This router can’t change channels from Lookout. Use these readings in its own Wi-Fi settings.
              </Empty>
            </>
          )}
        </Section>
      )}
      {!!Object.keys(r.busy).length && (
        <Section title={b + ' GHz channels'}>
          <Busy radio={r} filter={filter} choose={choose} />
        </Section>
      )}
      <Nearby radio={r} filter={filter} />
    </View>
  )
}

export default function Channels() {
  const { data, notice, preview, reload, enabled } = useReport('channels', parseChannels, readExample)
  const { snapshot } = useReading()
  const { current, source } = useLibrary()
  const focused = useIsFocused()
  const [now, setNow] = useState(seconds)
  const [band, setBand] = useState('')
  const [sending, setSending] = useState(false)
  const busy = useRef(false)
  // The last good reading and the change sent from here, for this network only.
  const [kept, keep] = useState<{
    source: typeof source
    raw?: ChannelDoc
    doc?: ChannelDoc
    sent: Change | null
  }>({ source, sent: null })
  const mine = kept.source === source ? kept : { source, sent: null, raw: undefined, doc: undefined }
  const fresh = data && mine.raw !== data ? data : undefined
  // doc already holds a restarting radio from the reading before it.
  const doc = follow(fresh, mine.doc, mine.sent, now)
  if (fresh) keep({ source, raw: fresh, doc, sent: mine.sent })
  const active = !!doc?.change && settling(doc.change, now)
  useEffect(() => {
    if (!focused) return
    setNow(seconds())
    const tick = setInterval(() => setNow(seconds()), active ? 1000 : 15000)
    const poll = setInterval(reload, active ? 8000 : 30000)
    return () => {
      clearInterval(tick)
      clearInterval(poll)
    }
  }, [focused, active, reload])

  const radios = doc?.radios ?? []
  const bands = ['5', '2.4'].filter((b) => radios.some((r) => r.band === b))
  const chosen = bands.includes(band) ? band : bands[0]
  const radio = radios.find((r) => r.band === chosen)
  const on = (snapshot?.devices ?? []).filter((d) => d.link === 'wifi' && !d.node && d.band === chosen)
  const key = (current?.id ?? '') + '|' + chosen
  const prior = before.get(key)
  // Back where it was: nothing left to undo.
  if (
    prior &&
    radio &&
    !radio.gone &&
    !active &&
    !sending &&
    !!data &&
    now >= prior.at + SETTLE &&
    span(radio.band, radio.channel, radio.width)[0] === span(radio.band, prior.ch, prior.width)[0] &&
    (radio.band !== '5' || radio.width === prior.width)
  )
    before.delete(key)

  function send(body: Body) {
    if (!enabled || !data || !doc || !radio || busy.current) return
    const problem = changeProblem(doc, radio, body, seconds())
    if (problem) return report(new Error(problem))
    const text = review(
      radio,
      body,
      on.length,
      on.some((d) => d.me),
    )
    const r = radio
    async function apply() {
      if (busy.current || !doc) return
      const at = Math.floor(seconds())
      const late = changeProblem(doc, r, body, at)
      if (late) return report(new Error(late))
      busy.current = true
      setSending(true)
      const t = target(r, body)
      const was = {
        ch: span(r.band, r.channel, r.width)[0],
        width: r.width,
        at,
      }
      try {
        if (preview) {
          example = changeDemo(example, body, at)
          before.set(key, was)
        } else if (source.session) {
          const result = (await source.session.command({
            op: 'chan_set',
            body,
          })) as Record<string, unknown> | null
          const value = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
          // Show it at once. The next reading confirms it.
          const sent = {
            at,
            band: r.band,
            ch: value(result?.ch) ?? t.ch,
            width: value(result?.width) ?? t.width,
            restore: t.restore,
            eta: value(result?.eta_s) ?? text.eta,
          }
          keep((k) => (k.source === source ? { ...k, sent } : k))
          if (!t.restore) before.set(key, was)
        } else throw new Error('Reconnect to the router before making changes.')
      } catch (error) {
        // Changing channels can drop Wi-Fi before the response arrives.
        // Retain the return path and follow readings without repeating the POST.
        if (isUnconfirmed(error)) {
          if (!t.restore) before.set(key, was)
          const sent = { at, band: r.band, ch: t.ch, width: t.width, restore: t.restore, eta: text.eta }
          keep((k) => (k.source === source ? { ...k, sent } : k))
        }
        report(error)
      } finally {
        busy.current = false
        setSending(false)
        setNow(seconds())
        reload()
      }
    }
    Alert.alert(text.title, text.detail + (preview ? '\n\nThis changes only the demo.' : ''), [
      { text: 'Cancel', style: 'cancel' },
      { text: text.confirm, onPress: () => void apply() },
    ])
  }

  const waiting = active && !data
  return (
    <Page>
      {!waiting && notice}
      {bands.length > 1 && (
        <Choices
          label="Band"
          labels={bands.map((b) => b + ' GHz')}
          value={chosen + ' GHz'}
          change={(label) => setBand(label.replace(' GHz', ''))}
        />
      )}
      {doc && radio && <Status doc={doc} radio={radio} now={now} waiting={waiting} />}
      {doc && radio && !radio.gone && (
        <Radio
          key={radio.id}
          doc={doc}
          radio={radio}
          now={now}
          count={on.length}
          locked={sending || active || !data || !enabled}
          prior={before.get(key)}
          send={send}
        />
      )}
      {doc && !radios.length && (
        <Surface>
          <View style={[s.inset, { gap: 4 }]}>
            <Label style={{ fontWeight: '600' }}>
              {doc.unsupported
                ? 'Not available on this router'
                : doc.error
                  ? 'Couldn’t read the channels'
                  : 'Reading the channels…'}
            </Label>
            <Label muted>
              {doc.unsupported
                ? 'Its Wi-Fi driver does not report the networks around it.'
                : doc.error || 'This takes a few seconds.'}
            </Label>
          </View>
        </Surface>
      )}
      {!preview && (
        <Surface>
          <Dashboard page="channels" title="Open the channel chart" />
        </Surface>
      )}
    </Page>
  )
}
