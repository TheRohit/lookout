import { connectionFormWidth } from '@/ui/adaptive'
import { isReadOnly } from '@/transport'
import { useSplit } from './panes'
import { maxPageWidth, pageInset, showRail } from './adaptive'
import { Platform, RefreshControl, ScrollView, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import type { ReactNode } from 'react'
import { useLibrary, useReading } from '@/connection/provider'
import { BrowserSignIn, OpenDashboard } from './access-button'
import { Label, s, Surface, Toolbar, usePalette } from './core'
import { LastReading } from './reading-status'
import { ReadingPlaceholder } from './reading-placeholder'
import Action from './action'
import Primary from './primary'

export function Notice({ home, title }: { home?: boolean; title?: string } = {}) {
  const p = usePalette()
  const { current, source } = useLibrary()
  const { error, stale, snapshot, refreshing } = useReading()
  if (!current) return null
  if (!snapshot && !error)
    return title === 'More' ? null : <ReadingPlaceholder page={home ? 'Home' : title} />
  if (!error && !stale) return null
  const local = current.local?.startsWith('http://')
  if (source.session && local && error?.code === 'confirm') {
    return (
      <View style={{ gap: 16, width: '100%', maxWidth: connectionFormWidth, alignSelf: 'center' }}>
        <View style={{ gap: 6 }} accessibilityLiveRegion="polite">
          {snapshot && !home && <LastReading ts={snapshot.ts} />}
          <Label accessibilityRole="header" style={{ fontWeight: '600', fontSize: 21, lineHeight: 28 }}>
            Trust this Wi-Fi?
          </Label>
          <Label muted>
            Your key will be sent to <Label selectable>{current.local}</Label> without encryption. Only
            connect on Wi-Fi you trust.
          </Label>
        </View>
        <Primary
          title={refreshing ? 'Connecting…' : 'Connect on trusted Wi-Fi'}
          busy={refreshing}
          press={() => source.session?.refresh(true)}
        />
      </View>
    )
  }
  if (snapshot) return home ? null : <LastReading ts={snapshot.ts} />
  return (
    <Surface>
      <View style={[s.inset, { gap: 6 }]} accessibilityLiveRegion="polite">
        <Label style={{ fontWeight: '600', color: p.ink }}>
          {error?.code === 'key' && isReadOnly(current)
            ? 'This device no longer has access.'
            : error?.message}
        </Label>
      </View>
      {error?.code === 'access' && current.cloudflare && (
        <>
          <BrowserSignIn origin={current.cloudflare} />
          <OpenDashboard origin={current.cloudflare} />
        </>
      )}
      {source.session && local && error && error.code !== 'key' && (
        <Action
          title="Connect on trusted Wi-Fi"
          detail={current.local + ' · Unencrypted'}
          press={() => source.session?.refresh(true)}
        />
      )}
      {error?.code === 'key' && isReadOnly(current) && (
        <Action title="Pair again" press={() => router.push('/scan')} />
      )}
      {source.session && error?.code !== 'confirm' && error?.code !== 'access' && error?.code !== 'key' && (
        <Action title={refreshing ? 'Refreshing…' : 'Try again'} press={() => source.session?.refresh()} />
      )}
      <Action title="Manage networks" press={() => router.push('/networks')} />
    </Surface>
  )
}

export function Refresh() {
  const { source } = useLibrary()
  const { refreshing } = useReading()
  return <RefreshControl refreshing={!!refreshing} onRefresh={() => source.session?.refresh()} />
}

export function Page({
  keyboardInsets = true,
  title,
  columns,
  children,
  embedded,
  sheet,
  home,
  tabActive,
}: {
  keyboardInsets?: boolean
  tabActive?: boolean
  columns?: boolean
  home?: boolean
  title?: string
  children?: ReactNode
  embedded?: boolean
  sheet?: boolean
}) {
  const { source } = useLibrary()
  const p = usePalette()
  const wide = useSplit()
  const window = useWindowDimensions()
  const insets = useSafeAreaInsets()
  // The side rail replaces the Android tab bar, so only the gesture area needs clearing.
  const rail = Platform.OS === 'android' && showRail(window.width, window.height, window.fontScale)
  return (
    <ScrollView
      scrollsToTop={tabActive ?? true}
      nestedScrollEnabled={sheet}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets={keyboardInsets}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[
        s.content,
        wide && columns && { maxWidth: maxPageWidth, paddingHorizontal: pageInset },
        rail && { paddingBottom: insets.bottom + 32 },
        sheet && { paddingBottom: Math.max(36, insets.bottom + 16), paddingTop: 10, gap: 18 },
      ]}
      style={{ backgroundColor: sheet ? p.sheet : p.bg }}
      refreshControl={tabActive !== false && !sheet && !embedded && source.session ? <Refresh /> : undefined}
    >
      {title && <Toolbar title={title} home={home} />}
      {!embedded && <Notice home={home} title={title} />}
      {children}
    </ScrollView>
  )
}
