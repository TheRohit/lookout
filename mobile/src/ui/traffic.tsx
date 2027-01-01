import { formatMbps } from '@/ui/measurements'
import { scaleFor, series, indexAt, xAt, yAt } from './plot'
import { useId, useMemo, useRef, useState } from 'react'
import { Pressable, View, type GestureResponderEvent } from 'react-native'
import Svg, { Path, Circle, Line, Defs, LinearGradient, Stop } from 'react-native-svg'
import { Label, s, usePalette, useStacked, clock, AppIcon } from './core'

type Value = number | null
function Metric({
  value,
  up,
  stacked,
  prominent,
  selected,
  onSelect,
}: {
  selected?: boolean
  onSelect?: (upload: boolean) => void
  prominent?: boolean
  value: Value
  up: boolean
  stacked: boolean
}) {
  const p = usePalette(),
    color = up ? p.green : p.plot
  const metric = (
    <View style={{ gap: 4 }}>
      <View style={[s.row, { gap: 5 }]}>
        <AppIcon
          size={16}
          color={color}
          name={
            up
              ? { ios: 'arrow.up', android: 'arrow_upward' }
              : { ios: 'arrow.down', android: 'arrow_downward' }
          }
        />
        <Label muted style={{ fontWeight: selected ? '600' : '500', color: selected ? p.ink : p.secondary }}>
          {up ? 'Upload' : 'Download'}
        </Label>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 5, alignItems: 'baseline' }}>
        <Label
          adjustsFontSizeToFit
          numberOfLines={1}
          minimumFontScale={0.8}
          style={[
            s.number,
            { fontSize: prominent ? 39 : 34, lineHeight: prominent ? 46 : 42, letterSpacing: -1.2 },
          ]}
        >
          {value == null ? '—' : formatMbps(value)}
        </Label>
        {value != null && (
          <Label muted style={{ fontSize: 13 }}>
            Mbps
          </Label>
        )}
      </View>
    </View>
  )
  const style = { flex: stacked ? undefined : 1 }
  return onSelect ? (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityHint={'Show ' + (up ? 'upload' : 'download') + ' history'}
      style={({ pressed }) => [style, { opacity: pressed ? 0.55 : 1 }]}
      onPress={() => onSelect(up)}
    >
      {metric}
    </Pressable>
  ) : (
    <View style={style} accessible>
      {metric}
    </View>
  )
}
export function Rates({
  down,
  up,
  prominent,
  selected,
  onSelect,
}: {
  prominent?: boolean
  down: Value
  up: Value
  selected?: boolean
  onSelect?: (upload: boolean) => void
}) {
  const stacked = useStacked()
  return (
    <View style={{ flexDirection: stacked ? 'column' : 'row', gap: 12 }}>
      <Metric
        prominent={prominent}
        stacked={stacked}
        value={down}
        up={false}
        selected={selected === false}
        onSelect={onSelect}
      />
      <Metric prominent={prominent} stacked={stacked} value={up} up selected={selected} onSelect={onSelect} />
    </View>
  )
}
export function TrafficChart({
  values,
  upload = false,
  end,
  span,
  live = false,
  mode = 'detail',
}: {
  values: Value[]
  upload?: boolean
  end: number
  span: number
  live?: boolean
  mode?: 'overview' | 'detail'
}) {
  const [container, setWidth] = useState(0),
    [selection, select] = useState<number>()
  const p = usePalette(),
    id = 'traffic' + useId().replace(/[^a-z0-9]/gi, '')
  const count = values.length
  const color = upload ? p.green : p.plot
  const start = useRef({ x: 0, y: 0 })
  const height = mode === 'overview' ? 132 : 146
  const { peak, scale, width, d } = useMemo(() => {
    const max = (max: number, n: Value) => Math.max(max, n ?? 0)
    const peak = values.reduce<number>(max, 0)
    const scale = scaleFor(peak)
    const gutter = Math.max(30, 8 * Math.max(String(scale).length, String(scale / 2).length) + 6)
    const width = Math.max(0, container - Math.min(60, gutter))
    return {
      peak,
      scale,
      width,
      d: series(values, count, width, scale, height, upload),
    }
  }, [values, container, count, height, upload])
  if (!d.line) return <Label muted>Traffic history isn’t available yet.</Label>
  const i = Math.min(count - 1, selection ?? count - 1),
    x = xAt(i, count, width)
  const direction = upload ? 'Upload' : 'Download'
  const selected = selection != null
  const stamp = (t: number) =>
    span >= 86400
      ? new Date(t * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
      : span < 60
        ? new Date(t * 1000).toLocaleTimeString()
        : clock(t)
  const t = count === 1 ? end : end - span * (1 - i / (count - 1))
  const stampAt =
    span >= 86400
      ? stamp(t) + ' ' + clock(t)
      : span < 600
        ? new Date(t * 1000).toLocaleTimeString()
        : clock(t)
  const v = values[i]
  const caption = stampAt + ' · ' + (v == null ? 'No reading' : direction + ' ' + formatMbps(v) + ' Mbps')
  function move(e: GestureResponderEvent) {
    select(indexAt(e.nativeEvent.locationX, count, width))
  }
  return (
    <View
      style={{ gap: mode === 'overview' ? 2 : 6 }}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={direction + ' in megabits per second'}
      accessibilityHint="Slide across the chart to inspect readings."
      accessibilityValue={{ text: caption }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) =>
        select(Math.min(count - 1, Math.max(0, i + (e.nativeEvent.actionName === 'increment' ? 1 : -1))))
      }
      onTouchStart={({ nativeEvent: e }) => {
        start.current = { x: e.pageX, y: e.pageY }
      }}
      onMoveShouldSetResponder={({ nativeEvent: e }) => {
        const dx = Math.abs(e.pageX - start.current.x)
        return width > 12 && dx > 4 && dx > Math.abs(e.pageY - start.current.y)
      }}
      onResponderGrant={move}
      onResponderMove={move}
      onResponderRelease={() => select(undefined)}
      onResponderTerminate={() => select(undefined)}
    >
      <View pointerEvents="none" style={{ height }}>
        {width > 12 && (
          <>
            {[0, 0.5, 1].map((f) => (
              <Label
                muted
                key={f}
                maxFontSizeMultiplier={1.15}
                style={{
                  position: 'absolute',
                  right: 0,
                  top: yAt(f, 1, height) - 8,
                  fontSize: 12,
                  lineHeight: 16,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {Number((scale * f).toPrecision(4))}
              </Label>
            ))}
            <Svg width={width} height={height}>
              <Defs>
                <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={color} stopOpacity={0.2} />
                  <Stop offset="1" stopColor={color} stopOpacity={0.02} />
                </LinearGradient>
              </Defs>
              {[0, 0.5, 1].map((f) => (
                <Line
                  key={f}
                  x1={6}
                  x2={width - 6}
                  y1={yAt(f, 1, height)}
                  y2={yAt(f, 1, height)}
                  stroke={p.rule}
                  strokeDasharray={f ? '3 4' : undefined}
                  strokeWidth={0.8}
                />
              ))}
              {!!d.area && <Path d={d.area} fill={'url(#' + id + ')'} />}
              {!!d.line && (
                <Path
                  d={d.line}
                  fill="none"
                  stroke={color}
                  strokeWidth={2.4}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}
              {selected && <Line x1={x} x2={x} y1={2} y2={height - 4} stroke={p.secondary} />}
              {values[i] != null && (
                <Circle
                  cx={x}
                  cy={yAt(values[i], scale, height)}
                  r={4.6}
                  stroke={p.surface}
                  strokeWidth={1.8}
                  fill={color}
                />
              )}
            </Svg>
          </>
        )}
      </View>
      <View
        pointerEvents="none"
        style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }]}
      >
        {selected ? (
          <Label style={[s.number, { fontSize: 14 }]}>{caption}</Label>
        ) : (
          <>
            <Label muted style={{ fontSize: 13 }}>
              {count === 1
                ? ''
                : live && span < 60
                  ? span + ' sec ago'
                  : live && span < 3600
                    ? Math.round(span / 60) + ' min ago'
                    : stamp(end - span)}
            </Label>
            <Label muted style={{ fontSize: 13 }}>
              {direction} peak {formatMbps(peak)} Mbps
            </Label>
            <Label muted style={{ fontSize: 13 }}>
              {live ? 'Now' : stamp(end)}
            </Label>
          </>
        )}
      </View>
    </View>
  )
}
