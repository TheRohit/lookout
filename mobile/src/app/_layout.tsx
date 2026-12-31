import { useMemo } from 'react'
import { usePalette } from '@/ui/core'
import { Platform, useColorScheme, useWindowDimensions } from 'react-native'
import { Stack } from 'expo-router/stack'
import { ThemeProvider, DarkTheme, DefaultTheme, type NativeStackNavigationOptions } from 'expo-router'
import { useNetworkDetents } from '@/onboarding/network-detents'
import { Provider, useLibrary } from '@/connection/provider'

// A glance leaves the originating list in place. Native scrolling expands
// the sheet for the remaining controls without a second navigation step.
function sheet(compact?: number): NativeStackNavigationOptions {
  if (Platform.OS !== 'ios') return { presentation: 'modal' }
  return {
    presentation: 'formSheet',
    sheetAllowedDetents: compact ? [compact, 1] : [1],
    sheetGrabberVisible: true,
    sheetExpandsWhenScrolledToEdge: true,
    headerShadowVisible: false,
    headerBackVisible: false,
    headerTitleStyle: { fontWeight: '600', fontSize: 17 },
    scrollEdgeEffects: { top: 'soft', bottom: 'soft' },
  }
}

function Screens() {
  const { current, library } = useLibrary()
  const networks = useNetworkDetents(library.items.length)
  const { height, fontScale } = useWindowDimensions()
  // Leave the compact sheet at the end of the traffic overview. Give
  // large type and short windows the full sheet from the start.
  const compact = height > 700 && fontScale < 1.2
  return (
    <Stack screenOptions={{ headerBackButtonDisplayMode: 'minimal' }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Protected guard={!!current}>
        <Stack.Screen name="topology" options={{ title: 'Topology' }} />
        <Stack.Screen name="live" options={{ title: 'Live connections' }} />
        <Stack.Screen name="locations" options={{ title: 'Destinations' }} />
        <Stack.Screen name="vpn" options={{ title: 'VPN' }} />
        <Stack.Screen name="performance" options={{ title: 'Performance' }} />
        <Stack.Screen name="activity" options={{ title: 'Activity' }} />
        <Stack.Screen name="access-points" options={{ title: 'Access points' }} />
        <Stack.Screen name="settings" options={{ title: 'Settings' }} />
        <Stack.Protected guard={!current?.paired && !current?.pairedKeys}>
          <Stack.Screen
            name="update"
            options={{ title: 'Lookout update', ...sheet(compact ? 0.65 : undefined) }}
          />
        </Stack.Protected>
        <Stack.Screen name="protection" options={{ title: 'Ad blocking' }} />
        <Stack.Screen name="coverage" options={{ title: 'Wi-Fi coverage' }} />
        <Stack.Screen name="channels" options={{ title: 'Channels' }} />
        <Stack.Screen name="remote" options={{ title: 'Remote access' }} />
        <Stack.Screen name="sync" options={{ title: 'Cloud sync' }} />
        <Stack.Screen name="diagnostics" options={{ title: 'Diagnostics' }} />
        <Stack.Screen name="history" options={{ title: 'Daily usage' }} />
        <Stack.Screen name="device" options={{ title: 'Device', ...sheet(compact ? 0.55 : undefined) }} />
        <Stack.Screen name="networks" options={{ title: 'Networks', ...sheet(), ...networks }} />
      </Stack.Protected>

      <Stack.Screen name="scan" options={{ ...sheet(), title: 'Pair phone' }} />
      <Stack.Screen name="connect" options={{ ...sheet(), title: 'Add network' }} />
    </Stack>
  )
}

export default function Layout() {
  const dark = useColorScheme() === 'dark'
  const p = usePalette()
  const theme = useMemo(() => {
    const base = dark ? DarkTheme : DefaultTheme
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: p.ink,
        background: p.bg,
        card: p.surface,
        text: p.ink,
        border: p.rule,
      },
    }
  }, [dark, p])
  return (
    <ThemeProvider value={theme}>
      <Provider>
        <Screens />
      </Provider>
    </ThemeProvider>
  )
}
