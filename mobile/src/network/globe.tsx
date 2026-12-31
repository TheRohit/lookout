// Land masks and centroids are from router/www/world.js, derived from Natural Earth (public domain).
import { useMemo } from 'react'
import Svg, { Path, Circle, G } from 'react-native-svg'
import { usePalette } from '@/ui/core'
import world from './world.json'

const rad = Math.PI / 180
const centers: Record<string, number[]> = world.c
const names: Record<string, string> = world.names
export const country = (code: string) =>
  code === '--' ? 'Unresolved' : Object.hasOwn(names, code) ? names[code] : code

// One SVG path for all visible land dots. No per-dot views and no work on background tabs.
function projection(center: string) {
  const [longitude, latitude] = centers[center] ?? [0, 20]
  const cos0 = Math.cos(latitude * rad),
    sin0 = Math.sin(latitude * rad)
  function point([lon, lat]: number[]) {
    const a = rad * (lon - longitude)
    const b = rad * lat
    const cosB = Math.cos(b),
      sinB = Math.sin(b)
    const front = sin0 * sinB + cos0 * cosB * Math.cos(a)
    return {
      x: 160 + 122 * cosB * Math.sin(a),
      y: 128 - 122 * (cos0 * sinB - sin0 * cosB * Math.cos(a)),
      front,
    }
  }
  let path = ''
  world.rows.forEach((row, j) => {
    const lat = world.lat0 - j * world.step
    const step = world.step / Math.max(0.2, Math.cos(lat * rad))
    for (let lon = -180 + step / 2; lon < 180; lon += step) {
      const col = Math.floor((lon + 180) / world.step)
      if (!(parseInt(row[col >> 2], 16) & (8 >> (col % 4)))) continue
      const { x, y, front } = point([lon, lat])
      if (front > 0.05) path += 'M' + x.toFixed(1) + ' ' + y.toFixed(1) + 'h0.1'
    }
  })
  return { point, path }
}
export function Globe({
  home,
  center,
  points,
}: {
  home: string | null
  center: string
  points: { name: string; size: number }[]
}) {
  const p = usePalette()
  const { point, path } = useMemo(() => projection(center), [center])
  const origin = home && Object.hasOwn(centers, home) ? point(centers[home]) : null
  const largest = points[0]?.size || 1
  return (
    <Svg
      viewBox="0 0 320 256"
      height={258}
      width="100%"
      accessible
      accessibilityLabel={'Destination map centered on ' + country(center)}
    >
      <Circle cx={160} cy={128} r={122} fill={p.plot} fillOpacity={0.065} stroke={p.rule} />
      <Path
        d={path}
        stroke={p.plot}
        strokeWidth={1.45}
        strokeOpacity={0.55}
        strokeLinecap="round"
        fill="none"
      />
      {points.map(({ name, size }) => {
        if (!centers[name]) return null
        const { x, y, front } = point(centers[name])
        if (front <= 0.04) return null
        const radius = 3 + 4 * Math.sqrt(size / largest)
        return (
          <G key={name}>
            {origin && origin.front > 0.05 && name !== home && (
              <Path
                d={
                  'M' +
                  origin.x +
                  ' ' +
                  origin.y +
                  'Q' +
                  (x + origin.x) / 2 +
                  ' ' +
                  Math.max(4, Math.min(y, origin.y) - 22) +
                  ' ' +
                  x +
                  ' ' +
                  y
                }
                stroke={p.plot}
                strokeOpacity={0.7}
                strokeWidth={0.85 + size / largest}
                fill="none"
              />
            )}
            <Circle
              cx={x}
              cy={y}
              r={radius}
              stroke={p.surface}
              strokeWidth={1.5}
              fill={name === home ? p.amber : p.plot}
            />
          </G>
        )
      })}
      {origin && origin.front > 0.05 && (
        <Circle cx={origin.x} cy={origin.y} r={4} stroke={p.surface} strokeWidth={1.2} fill={p.amber} />
      )}
    </Svg>
  )
}
