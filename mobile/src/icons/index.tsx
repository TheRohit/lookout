import { memo, useId, useState } from 'react'
import { Image, StyleSheet, Text, View } from 'react-native'
import Svg, { Circle, Ellipse, Path, Rect, Defs, RadialGradient, Stop } from 'react-native-svg'
import { useDeviceImage } from '@/connection/provider'
import type { Device } from '@/model'
import { usePalette } from '@/ui/core'
import catalog from './catalog.json'

type Artwork = { img?: string; g?: number; p?: string; c?: string; bg?: string; fg?: string; border?: number }
const shapes = { path: Path, rect: Rect, circle: Circle, ellipse: Ellipse }
type Shape = [keyof typeof shapes, Record<string, number | string>]
const glyphs = catalog.glyphs as unknown as Record<string, Shape[]>
export type Glyph = keyof typeof catalog.glyphs

function lookup<T>(table: Record<string, T>, key?: string | null): T | undefined {
  return key && Object.hasOwn(table, key) ? table[key] : undefined
}

export const WebGlyph = memo(function WebGlyph({
  name,
  size = 21,
  color,
}: {
  name: string
  size?: number
  color?: string
}) {
  const p = usePalette()
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color ?? p.ink}
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {(lookup(glyphs, name) ?? glyphs.unknown).map(([kind, props], i) => {
        const Shape = shapes[kind]
        return <Shape key={i} {...props} />
      })}
    </Svg>
  )
})

function Logo({ art, size, monochrome }: { art: Artwork; size: number; monochrome?: boolean }) {
  const p = usePalette()
  if (art.img)
    return (
      <Image
        source={{ uri: art.img }}
        style={{ width: size, height: size, tintColor: monochrome ? p.ink : undefined }}
      />
    )
  return (
    <Svg width={size} height={size} viewBox={art.g ? '0 0 48 48' : '0 0 24 24'}>
      {art.g ? (
        catalog.google.map((path) => <Path key={path.fill} {...path} />)
      ) : (
        <Path d={art.p} fill={art.c === 'var(--t1)' ? p.ink : (art.c ?? art.fg ?? '#fff')} />
      )}
    </Svg>
  )
}

const tile = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
}).base

// Keep snapshot traffic changes out of the image and SVG trees.
const Mark = memo(function Mark({
  mac,
  brand,
  glyph,
  size,
}: Pick<Device, 'mac' | 'brand' | 'glyph'> & { size: number }) {
  const p = usePalette()
  const uri = useDeviceImage(mac)
  const [broken, setBroken] = useState<string>()
  const logo = lookup<Artwork>(catalog.brands, brand)
  const wide =
    brand && ['samsung', 'sonos', 'sony', 'lenovo', 'asus', 'acer', 'bose', 'nokia'].includes(brand)
  const inner = Math.round(size * (wide ? 0.88 : logo?.img ? 0.75 : 0.625))
  return (
    <View
      style={[
        tile,
        { width: size, height: size, borderRadius: Math.round(size / 4), backgroundColor: p.soft },
      ]}
    >
      {uri && uri !== broken ? (
        <Image source={{ uri }} style={{ width: size, height: size }} onError={() => setBroken(uri)} />
      ) : logo ? (
        <Logo art={logo} size={inner} monochrome={brand === 'wiz'} />
      ) : (
        <WebGlyph name={glyph ?? 'unknown'} size={inner} />
      )}
    </View>
  )
})

export function DeviceMark({ device, size = 32 }: { device: Device; size?: number }) {
  if (device.private)
    return (
      <View style={[tile, { width: size, height: size }]}>
        <WebGlyph name="lock" size={size * 0.625} />
      </View>
    )
  return <Mark mac={device.mac} brand={device.brand} glyph={device.glyph} size={size} />
}

function initials(name: string) {
  const parts = name
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean)
  return parts.length > 1 ? (parts[0][0] + parts[1][0]).toUpperCase() : name.trim().slice(0, 2)
}

function initialColor(name: string) {
  let h = 0
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return 'hsl(' + (h % 360) + ', 46%, 46%)'
}

export const AppTile = memo(function AppTile({
  name,
  size = 30,
  sync = false,
}: {
  name: string
  size?: number
  sync?: boolean
}) {
  const p = usePalette()
  const art = lookup<Artwork>(sync ? catalog.sync : catalog.apps, name)
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        tile,
        {
          width: size,
          height: size,
          borderRadius: Math.round(size / 4),
          backgroundColor: art ? (art.bg?.startsWith('#') ? art.bg : p.surface) : initialColor(name),
          borderColor: p.rule,
          borderWidth: art?.border || art?.img ? 1 : 0,
        },
      ]}
    >
      {art?.bg?.startsWith('radial-gradient') && <TileGradient size={size} css={art.bg} />}
      {art ? (
        <Logo art={art} size={Math.round(size * 0.65)} />
      ) : (
        <Text
          allowFontScaling={false}
          style={{ color: '#fff', fontWeight: '700', fontSize: Math.round(size * 0.4) }}
        >
          {initials(name)}
        </Text>
      )}
    </View>
  )
})

// Only the multicolor photo-service tile uses the dashboard's radial fill.
function TileGradient({ size, css }: { size: number; css: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  return (
    <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
      <Defs>
        <RadialGradient id={id} cx="30%" cy="107%" r="128%">
          {Array.from(css.matchAll(/(#[0-9a-f]+) (\d+%)/gi), ([, color, offset]) => (
            <Stop key={offset} offset={offset} stopColor={color} />
          ))}
        </RadialGradient>
      </Defs>
      <Rect width={size} height={size} fill={'url(#' + id + ')'} />
    </Svg>
  )
}

export function ProviderMark({ name, size = 24 }: { name: string; size?: number }) {
  const key = Object.hasOwn(catalog.apps, name) ? name : name.split(/\s+/)[0]
  return Object.hasOwn(catalog.apps, key) ? <AppTile name={key} size={size} /> : null
}
