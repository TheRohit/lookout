import { WebGlyph, type Glyph } from '@/icons'
import { Pressable, View } from 'react-native'
import { router, type Href } from 'expo-router'
import type { SymbolViewProps } from 'expo-symbols'
import { AppIcon, Label, s, usePalette, useStacked } from './core'

const destinations: Record<string, Glyph> = {
  '/topology': 'topo',
  '/live': 'flows',
  '/activity': 'logs',
  '/locations': 'map',
  '/wifi': 'radios',
  '/coverage': 'sensor',
  '/access-points': 'aps',
  '/vpn': 'vpn',
  '/remote': 'globe',
  '/settings': 'settings',
  '/performance': 'perf',
  '/devices': 'clients',
}

export function Destination({
  title,
  icon,
  detail,
  href,
  press,
  tint,
  external = false,
}: {
  title: string
  icon: SymbolViewProps['name']
  detail?: string
  tint?: string
  external?: boolean
} & ({ href: Href; press?: never } | { press: () => void; href?: never })) {
  const p = usePalette(),
    stacked = useStacked()
  const glyph =
    icon && typeof icon === 'object' && icon.ios === 'wifi.router'
      ? 'gw'
      : typeof href === 'string'
        ? destinations[href]
        : undefined
  return (
    <Pressable
      accessibilityRole={external ? 'link' : 'button'}
      accessibilityLabel={title}
      accessibilityValue={detail ? { text: detail } : undefined}
      onPress={press ?? (() => router.navigate(href!))}
      style={({ pressed }) => [
        s.row,
        s.inset,
        { minHeight: 48, paddingVertical: 10 },
        pressed && { backgroundColor: p.soft },
      ]}
    >
      <View style={{ width: 26, alignItems: 'center' }}>
        {glyph ? (
          <WebGlyph name={glyph} color={tint ?? p.ink} size={22} />
        ) : (
          <AppIcon name={icon} color={tint ?? p.ink} size={20} />
        )}
      </View>
      <View style={[{ flex: 1 }, stacked ? { gap: 4 } : s.row]}>
        <Label style={{ flex: stacked ? undefined : 1 }}>{title}</Label>
        {!!detail && (
          <Label
            muted
            style={[{ fontVariant: ['tabular-nums'] }, !stacked && { maxWidth: '54%', textAlign: 'right' }]}
          >
            {detail}
          </Label>
        )}
      </View>
      <AppIcon
        name={
          external
            ? { ios: 'arrow.up.right', android: 'open_in_new' }
            : { ios: 'chevron.right', android: 'chevron_right' }
        }
        size={external ? 15 : 12}
        color={p.tertiary}
      />
    </Pressable>
  )
}
