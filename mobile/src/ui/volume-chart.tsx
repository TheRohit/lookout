import { useMemo, useRef, useState } from 'react'
import { View, useWindowDimensions, type GestureResponderEvent } from 'react-native'
import type { Range, Traffic } from '@/model'
import { volumeSeries } from '@/model/volume'
import { bytes, clock, elapsed, Label, s, usePalette } from './core'
import { scaleFor } from './plot'

const day = (t: number) =>
  new Date(t * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

function intervalLabel(start: number, end: number) {
  const different = day(start) !== day(end)
  return day(start) + ' · ' + clock(start) + ' – ' + (different ? day(end) + ' · ' : '') + clock(end)
}

function stepLabel(seconds: number) {
  if (seconds === 86400) return 'day'
  if (seconds === 3600) return 'hour'
  if (seconds === 60) return 'minute'
  return seconds > 3600 ? seconds / 3600 + ' hours' : seconds / 60 + ' minutes'
}

function Legend({ color, title, value }: { color: string; title: string; value: number | null }) {
  return (
    <View style={[s.row, { gap: 6 }]}>
      <View style={{ width: 9, height: 9, borderRadius: 2, backgroundColor: color }} />
      <Label muted style={{ fontSize: 14, flexGrow: 1 }}>
        {title}
      </Label>
      <Label style={{ fontSize: 14, lineHeight: 21, fontVariant: ['tabular-nums'] }}>{bytes(value)}</Label>
    </View>
  )
}

export function VolumeChart({
  range,
  history,
  end,
  compact = false,
}: {
  range: Range
  history: Traffic
  end: number
  compact?: boolean
}) {
  const p = usePalette()
  const { fontScale, width } = useWindowDimensions()
  const stacked = (Math.min(width, 760) - 36) / fontScale < 334
  const [selected, select] = useState<number>()
  const start = useRef({ x: 0, y: 0 })
  const [plotWidth, measure] = useState(0)
  const { bars, first, last, interval, partialSpan } = useMemo(
    () => volumeSeries(history, range, end),
    [history, range, end],
  )
  const active = selected == null ? undefined : bars[selected]
  const down = active ? (active.bytes?.down ?? null) : history.downBytes
  const up = active ? (active.bytes?.up ?? null) : history.upBytes
  const total = down != null && up != null ? bytes(down + up) : '—'
  const peak = bars.reduce((v, b) => (b.bytes ? Math.max(v, b.bytes.down + b.bytes.up) : v), 0)
  const scale = scaleFor(peak)
  const height = compact ? 106 : 148
  const span = last - first
  const caption = active
    ? intervalLabel(active.start, active.end)
    : 'Estimated usage per ' + stepLabel(interval)
  const dates = span > 2 * 86400
  const crossDay = !dates && day(first) !== day(last)
  const fullDay = span === 86400 && crossDay
  const tick = (t: number) => {
    if (fullDay) {
      if (t === first || t === last) return day(t)
      // Match the nearest local hour, including half-hour time zones.
      const middle = new Date(t * 1000)
      middle.setMinutes(middle.getMinutes() >= 30 ? 60 : 0, 0, 0)
      return middle.toLocaleTimeString(undefined, { hour: 'numeric' })
    }
    return dates ? day(t) : (crossDay && (t === first || t === last) ? day(t) + ' · ' : '') + clock(t)
  }
  function move(e: GestureResponderEvent) {
    const position = first + (span * e.nativeEvent.locationX) / plotWidth
    select(Math.max(0, Math.min(bars.length - 1, bars.length - 1 - Math.floor((last - position) / interval))))
  }
  return (
    <View style={{ gap: 12 }}>
      <View style={[stacked ? { gap: 8 } : s.row, { justifyContent: 'space-between' }]}>
        <View style={{ flexShrink: 1 }}>
          <Label
            adjustsFontSizeToFit
            numberOfLines={1}
            minimumFontScale={0.65}
            style={[
              s.number,
              { fontSize: compact ? 34 : 42, lineHeight: compact ? 43 : 51, letterSpacing: -1.3 },
            ]}
          >
            {active && active.bytes ? '≈' : ''}
            {total}
          </Label>
          {!active && partialSpan != null && partialSpan > 0 && (
            <Label muted>Last {elapsed(partialSpan)}</Label>
          )}
        </View>
        <View style={{ minWidth: 158, gap: 4 }}>
          <Legend color={p.plot} title="Download" value={down} />
          <Legend color={p.green} title="Upload" value={up} />
        </View>
      </View>
      {peak > 0 ? (
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Estimated data transferred"
          accessibilityHint="Slide horizontally across the chart to inspect a period."
          accessibilityValue={{
            text: active
              ? caption +
                ' · ' +
                (active.bytes ? total + ', download ' + bytes(down) + ', upload ' + bytes(up) : 'No reading')
              : total + ' total',
          }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={({ nativeEvent: e }) => {
            const step = e.actionName === 'increment' ? 1 : -1
            const next = (selected ?? (step > 0 ? -1 : bars.length)) + step
            select(next < 0 || next >= bars.length ? undefined : next)
          }}
          style={{ gap: 6 }}
        >
          <Label muted style={{ fontSize: 13 }}>
            {caption}
            {active && !active.bytes ? ' · No reading' : ''}
          </Label>
          <View style={[s.row, { gap: 7 }]}>
            <View
              style={{ flex: 1, height }}
              onLayout={({ nativeEvent: e }) => measure(e.layout.width)}
              onTouchStart={({ nativeEvent: e }) => {
                start.current = { x: e.pageX, y: e.pageY }
              }}
              onMoveShouldSetResponder={({ nativeEvent: e }) => {
                const dx = Math.abs(e.pageX - start.current.x)
                return plotWidth > 0 && dx > 4 && dx > Math.abs(e.pageY - start.current.y)
              }}
              onResponderGrant={move}
              onResponderMove={move}
              onResponderRelease={() => select(undefined)}
              onResponderTerminate={() => select(undefined)}
            >
              <View pointerEvents="none" style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-end' }}>
                {[0, 0.5, 1].map((f) => (
                  <View
                    key={f}
                    style={{
                      position: 'absolute',
                      bottom: f * height,
                      left: 0,
                      right: 0,
                      height: 1,
                      backgroundColor: p.rule,
                    }}
                  />
                ))}
                {bars.map((b) => {
                  const amount = b.bytes
                  return (
                    <View
                      key={b.start}
                      style={{
                        flex: (b.end - b.start) / interval,
                        alignItems: 'center',
                        justifyContent: 'flex-end',
                        height,
                        opacity: active && active !== b ? 0.3 : 1,
                      }}
                    >
                      {active === b && (
                        <View
                          style={{ position: 'absolute', width: '100%', height, backgroundColor: p.rule }}
                        />
                      )}
                      {amount != null && (
                        <View
                          style={{
                            width: '77%',
                            maxWidth: 26,
                            borderTopLeftRadius: 3,
                            borderTopRightRadius: 3,
                            overflow: 'hidden',
                          }}
                        >
                          <View style={{ backgroundColor: p.green, height: (height * amount.up) / scale }} />
                          <View style={{ backgroundColor: p.plot, height: (height * amount.down) / scale }} />
                        </View>
                      )}
                    </View>
                  )
                })}
              </View>
            </View>
            <View style={{ height: height + 16, justifyContent: 'space-between', alignItems: 'flex-end' }}>
              {[scale, scale / 2, 0].map((n) => (
                <Label
                  key={n}
                  muted
                  maxFontSizeMultiplier={1.25}
                  style={{ fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] }}
                >
                  {n ? bytes(n) : '0'}
                </Label>
              ))}
            </View>
          </View>
          <View
            style={[
              s.row,
              { justifyContent: 'space-between', width: plotWidth || '100%', flexWrap: 'wrap', gap: 4 },
            ]}
          >
            {[first, ...(stacked || span < 120 ? [] : [(first + last) / 2]), last].map((t) => (
              <Label muted key={t} style={{ fontSize: 12, lineHeight: 17 }}>
                {tick(t)}
              </Label>
            ))}
          </View>
        </View>
      ) : (
        <Label muted>
          {bars.some((b) => b.bytes)
            ? 'No measurable traffic in completed intervals.'
            : 'No complete traffic readings yet.'}
        </Label>
      )}
    </View>
  )
}
