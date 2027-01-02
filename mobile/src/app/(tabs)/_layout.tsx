import { Platform, View, useWindowDimensions } from 'react-native'
import { PaneLayout } from '@/ui/panes'
import { TabRail, destinations } from '@/ui/tab-rail'
import { showRail } from '@/ui/adaptive'
import { DashboardBoundary } from '@/ui/dashboard-boundary'
import { NativeTabs } from 'expo-router/native-tabs'
import { usePalette } from '@/ui/core'

import { useLibrary } from '@/connection/provider'
import Welcome from '@/ui/welcome'

export default function Tabs() {
  const { current } = useLibrary()
  const p = usePalette()
  const { width, height, fontScale } = useWindowDimensions()
  const android = Platform.OS === 'android'
  const rail = android && showRail(width, height, fontScale)
  if (!current) return <Welcome />
  return (
    <DashboardBoundary key={current.id}>
      <View style={{ flex: 1, flexDirection: 'row' }}>
        {rail && <TabRail />}
        <PaneLayout key="tabs">
          {/* Keep the native iPad tab bar above the panes. A floating sidebar can cover the first chart. */}
          <NativeTabs
            hidden={rail}
            backgroundColor={android ? p.surface : undefined}
            indicatorColor={p.soft}
            labelVisibilityMode="labeled"
            tintColor={p.ink}
            iconColor={{ default: p.secondary, selected: p.ink }}
            labelStyle={{ default: { color: p.secondary }, selected: { color: p.ink, fontWeight: '700' } }}
            minimizeBehavior="never"
          >
            {destinations.map(([href, label, image]) => (
              <NativeTabs.Trigger key={href} name={href === '/' ? '(home)' : href.slice(1)}>
                <NativeTabs.Trigger.Label>{label}</NativeTabs.Trigger.Label>
                {image ? (
                  <NativeTabs.Trigger.Icon src={image} renderingMode="template" />
                ) : (
                  <NativeTabs.Trigger.Icon sf="ellipsis" md="more_horiz" />
                )}
              </NativeTabs.Trigger>
            ))}
          </NativeTabs>
        </PaneLayout>
      </View>
    </DashboardBoundary>
  )
}
