import { type ReactNode } from 'react'
import {
  Platform,
  Pressable,
  Text,
  View,
  StyleSheet,
  useColorScheme,
  useWindowDimensions,
  type TextProps,
} from 'react-native'
import { SymbolView, type SymbolViewProps } from 'expo-symbols'
import { router, Stack } from 'expo-router'
import { useLibrary } from '@/connection/provider'

// Keep surfaces and data colors aligned with router/www/design.css.
const light = {
  bg: '#F5F5F6',
  surface: '#FFFFFF',
  soft: '#EBEBEE',
  rule: '#DDDEE1',
  mutedPlot: '#BFC0C6',
  ink: '#18181B',
  secondary: '#52525B',
  tertiary: '#71717A',
  blue: '#1B4ED8',
  plot: '#3B82F6',
  green: '#10B981',
  amber: '#B45309',
  bad: '#B91C1C',
  good: '#047857',
}
const dark = {
  bg: '#000000',
  surface: '#111111',
  soft: '#1A1A1A',
  rule: '#FFFFFF14',
  mutedPlot: '#505056',
  ink: '#F5F5F5',
  secondary: '#A3A3A3',
  tertiary: '#8F8F8F',
  blue: '#346BF1',
  plot: '#60A5FA',
  green: '#10B981',
  amber: '#FBBF24',
  bad: '#F87171',
  good: '#34D399',
}
export const usePalette = () => (useColorScheme() === 'dark' ? dark : light)
export const useStacked = () => {
  const { fontScale, width } = useWindowDimensions()
  return width / fontScale < 295
}
export const s = StyleSheet.create({
  content: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 104,
    gap: 22,
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
  },
  group: { borderRadius: 12, borderCurve: 'continuous', overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  inset: { paddingHorizontal: 16, paddingVertical: 14 },
  number: { fontVariant: ['tabular-nums'], fontWeight: '600' },
})
export function Label({ style, muted, ...props }: TextProps & { muted?: boolean }) {
  const p = usePalette()
  return (
    <Text
      {...props}
      style={[
        { color: muted ? p.secondary : p.ink, fontSize: muted ? 15 : 17, lineHeight: muted ? 21 : 23 },
        style,
      ]}
    />
  )
}
export function AppIcon({
  name,
  size = 21,
  color,
}: {
  name: SymbolViewProps['name']
  size?: number
  color?: string
}) {
  const p = usePalette()
  return (
    <SymbolView name={name} tintColor={color ?? p.ink} size={size} style={{ width: size, height: size }} />
  )
}
export function Toolbar({ title, home }: { title: string; home?: boolean }) {
  const { current } = useLibrary()
  const { width } = useWindowDimensions()
  const p = usePalette()
  const ios = Platform.OS === 'ios'
  const selector = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={'Networks, ' + (current?.name ?? 'Switch network')}
      accessibilityHint="Switch or add a network"
      onPress={() => router.push('/networks')}
      style={({ pressed }) => [
        s.row,
        {
          maxWidth: width * (home ? 0.65 : 0.4),
          height: 44,
          paddingHorizontal: 10,
          gap: 7,
          opacity: pressed ? 0.55 : 1,
        },
      ]}
    >
      <Label
        maxFontSizeMultiplier={1.25}
        numberOfLines={1}
        style={{ flexShrink: 1, fontWeight: home ? '600' : '500', fontSize: home ? 18 : 15 }}
      >
        {current?.name ?? 'Networks'}
      </Label>
      <AppIcon size={12} color={p.secondary} name={{ ios: 'chevron.down', android: 'expand_more' }} />
    </Pressable>
  )
  return (
    <>
      <Stack.Screen options={{ title }} />
      {home ? (
        <Stack.Title asChild>
          <View />
        </Stack.Title>
      ) : (
        <Stack.Title large={ios}>{title}</Stack.Title>
      )}
      <Stack.Toolbar placement={ios || home ? 'left' : 'right'} asChild>
        {selector}
      </Stack.Toolbar>
      {home && (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon="clock.arrow.circlepath"
            accessibilityLabel="Activity log"
            onPress={() => router.push('/activity')}
          />
        </Stack.Toolbar>
      )}
    </>
  )
}
export function Heading({ title, action, press }: { title: string; action?: string; press?: () => void }) {
  const p = usePalette()
  return (
    <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
      <Label
        accessibilityRole="header"
        style={{ fontWeight: '600', fontSize: 19, lineHeight: 25, letterSpacing: -0.3 }}
      >
        {title}
      </Label>
      {action && (
        <Pressable
          hitSlop={10}
          accessibilityRole="button"
          onPress={press}
          style={({ pressed }) => [s.row, { gap: 4, opacity: pressed ? 0.55 : 1 }]}
        >
          <Label style={{ fontSize: 15, fontWeight: '500' }}>{action}</Label>
          <AppIcon name={{ ios: 'chevron.right', android: 'chevron_right' }} color={p.secondary} size={12} />
        </Pressable>
      )}
    </View>
  )
}
export function Surface({ children }: { children: ReactNode }) {
  const p = usePalette()
  return (
    <View style={[s.group, { backgroundColor: p.surface, borderColor: p.rule, borderWidth: 1 }]}>
      {children}
    </View>
  )
}
export function Section({
  title,
  children,
  action,
  press,
}: {
  title: string
  children: ReactNode
  action?: string
  press?: () => void
}) {
  return (
    <View style={{ gap: 10 }}>
      <Heading {...{ title, action, press }} />
      <Surface>{children}</Surface>
    </View>
  )
}
export function Line({ inset = 16 }: { inset?: number }) {
  const p = usePalette()
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.rule, marginLeft: inset }} />
}
export function Fact({ label, value }: { label: string; value?: string | number | null }) {
  const stacked = useStacked()
  if (value == null || value === '') return null
  return (
    <View style={[s.inset, stacked ? { gap: 4 } : s.row]}>
      <Label style={stacked ? {} : { flexGrow: 1 }}>{label}</Label>
      <Label
        muted
        selectable
        style={[
          { fontSize: 16, fontVariant: ['tabular-nums'] },
          !stacked && { flexShrink: 1, textAlign: 'right' },
        ]}
      >
        {value}
      </Label>
    </View>
  )
}
export const Empty = ({ children }: { children: ReactNode }) => (
  <Label muted style={s.inset}>
    {children}
  </Label>
)
export function number(n: number) {
  return String(Number(n.toFixed(n >= 100 ? 0 : n > 0 && n < 1 ? 2 : 1)))
}
export function bytes(n: number | null) {
  if (n == null) return '—'
  let u = 0
  while (n >= 1000 && u < 4) {
    n /= 1000
    u++
  }
  return number(n) + ' ' + ['B', 'KB', 'MB', 'GB', 'TB'][u]
}
export function elapsed(sec: number | null) {
  if (sec == null) return null
  const min = Math.max(0, Math.floor(sec / 60))
  return min >= 1440
    ? Math.floor(min / 1440) + 'd ' + Math.floor((min % 1440) / 60) + 'h'
    : min >= 60
      ? Math.floor(min / 60) + 'h ' + (min % 60) + 'm'
      : min > 0
        ? min + ' min'
        : '<1 min'
}
export const clock = (ts: number) =>
  new Date(ts * 1000).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
