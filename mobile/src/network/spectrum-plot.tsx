import { useState } from 'react'
import { View } from 'react-native'
import Svg, { Line, Path, Rect } from 'react-native-svg'
import type { Radio } from '@/model'
import { Label, s, usePalette } from '@/ui/core'
import { useReport } from '@/reports/report'
import { exampleRadios } from '@/reports/demo'
import { radios as parseRadios } from '@/reports/parse'
import { channelAxis, footprint } from './spectrum'

// op=channels reads a cached survey. It never requests a new radio scan.
// A paired connection can still see all of its own channels without a survey.
export function SpectrumPlot({ band, radios }: { band: string; radios: Radio[] }) {
  const p = usePalette()
  const { data, enabled } = useReport('channels', parseRadios, exampleRadios)
  const [measured, measure] = useState(0)
  const ours = radios.flatMap((r) => (r.channel ? [{ ch: r.channel, width: r.widthMHz }] : []))
  if (!ours.length) return null
  const nearby =
    (enabled ? data : undefined)
      ?.filter((r) => r.band === band)
      .flatMap((r) =>
        r.nets.flatMap((n) =>
          n.ch && n.ch > 0 && n.ch <= 233 && n.sig != null && n.sig < 0
            ? [{ ch: n.ch, width: n.width, signal: n.sig }]
            : [],
        ),
      ) ?? []
  const channels = ours.map((r) => r.ch)
  const survey = nearby.length > 0
  const height = survey ? 134 : 24
  const width = Math.max(measured - (survey ? 34 : 0), 100)
  const bounds = [...ours, ...nearby].flatMap((r) => footprint(band, r.ch, r.width))
  const { x, labels, project } = channelAxis(
    band,
    channels,
    nearby.map((n) => n.ch),
    width,
    bounds,
  )
  const y = (dbm: number) => Math.min(height - 1, Math.max(0, ((-dbm - 30) / 70) * height))
  const levels = survey ? [-40, -65, -90] : []
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={
        'Your channels, ' +
        channels.join(', ') +
        (survey ? '. Nearby signals on channels ' + [...new Set(nearby.map((n) => n.ch))].join(', ') : '')
      }
      style={{ gap: 10 }}
    >
      <View style={[s.row, { flexWrap: 'wrap', gap: 16, rowGap: 4 }]}>
        <View style={[s.row, { gap: 6 }]}>
          <View style={{ height: 3, width: 14, borderRadius: 2, backgroundColor: p.plot }} />
          <Label muted style={{ fontSize: 14 }}>
            Your channels
          </Label>
        </View>
        {survey && (
          <View style={[s.row, { gap: 6 }]}>
            <View style={{ height: 3, width: 14, borderRadius: 2, backgroundColor: p.tertiary }} />
            <Label muted style={{ fontSize: 14 }}>
              Nearby signals (dBm)
            </Label>
          </View>
        )}
      </View>
      <View onLayout={(e) => measure(e.nativeEvent.layout.width)} style={{ height: height + 24 }}>
        {measured > 0 && (
          <>
            <Svg width={width} height={height}>
              {levels.map((level) => (
                <Line
                  key={level}
                  x1={0}
                  x2={width}
                  y1={y(level)}
                  y2={y(level)}
                  stroke={p.rule}
                  strokeDasharray="3 4"
                />
              ))}
              <Line x1={0} x2={width} y1={height - 0.5} y2={height - 0.5} stroke={p.rule} />
              {ours.map((r, i) => {
                const [left, right] = footprint(band, r.ch, r.width).map(project)
                return (
                  <Rect
                    key={i}
                    x={left}
                    width={right - left}
                    height={height}
                    fill={p.plot}
                    opacity={p.channelOpacity}
                  />
                )
              })}
              {nearby.map((n, i) => {
                const [left, right] = footprint(band, n.ch, n.width).map(project)
                const slope = (right - left) * 0.18
                return (
                  <Path
                    key={i}
                    d={`M${left} ${height} L${left + slope} ${y(n.signal)} H${right - slope} L${right} ${height}`}
                    stroke={p.tertiary}
                    strokeWidth={1.5}
                    fill={p.secondary}
                    fillOpacity={0.14}
                  />
                )
              })}
              {ours.map((r, i) => {
                const [left, right] = footprint(band, r.ch, r.width).map(project)
                return (
                  <Line
                    key={i}
                    x1={left}
                    x2={right}
                    y1={height - 2}
                    y2={height - 2}
                    stroke={p.plot}
                    strokeWidth={3}
                  />
                )
              })}
            </Svg>
            {levels.map((level) => (
              <Label
                muted
                maxFontSizeMultiplier={1.1}
                key={level}
                style={{ position: 'absolute', fontSize: 12, lineHeight: 16, right: 0, top: y(level) - 8 }}
              >
                −{Math.abs(level)}
              </Label>
            ))}
            {labels.map((ch) => (
              <Label
                muted
                key={ch}
                maxFontSizeMultiplier={1.15}
                style={{
                  position: 'absolute',
                  left: x(ch) - 16,
                  width: 32,
                  textAlign: 'center',
                  top: height + 4,
                  fontSize: 13,
                  lineHeight: 17,
                  fontWeight: channels.includes(ch) ? '600' : '400',
                  color: channels.includes(ch) ? p.ink : p.secondary,
                }}
              >
                {ch}
              </Label>
            ))}
          </>
        )}
      </View>
    </View>
  )
}
