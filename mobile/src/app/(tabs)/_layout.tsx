import { Platform, View, useWindowDimensions } from 'react-native'
import { TabRail } from '@/ui/tab-rail'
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
        <View key="tabs" style={{ flex: 1 }}>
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
            <NativeTabs.Trigger name="(home)">
              <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
              <NativeTabs.Trigger.Icon src={require('../../icons/tabs/dash.png')} renderingMode="template" />
            </NativeTabs.Trigger>
            <NativeTabs.Trigger name="devices">
              <NativeTabs.Trigger.Label>Devices</NativeTabs.Trigger.Label>
              <NativeTabs.Trigger.Icon
                src={require('../../icons/tabs/clients.png')}
                renderingMode="template"
              />
            </NativeTabs.Trigger>
            <NativeTabs.Trigger name="wifi">
              <NativeTabs.Trigger.Label>Wi-Fi</NativeTabs.Trigger.Label>
              <NativeTabs.Trigger.Icon
                src={require('../../icons/tabs/radios.png')}
                renderingMode="template"
              />
            </NativeTabs.Trigger>
            <NativeTabs.Trigger name="insights">
              <NativeTabs.Trigger.Label>Insights</NativeTabs.Trigger.Label>
              <NativeTabs.Trigger.Icon src={require('../../icons/tabs/ins.png')} renderingMode="template" />
            </NativeTabs.Trigger>
            <NativeTabs.Trigger name="more">
              <NativeTabs.Trigger.Label>More</NativeTabs.Trigger.Label>
              <NativeTabs.Trigger.Icon sf="ellipsis" md="more_horiz" />
            </NativeTabs.Trigger>
          </NativeTabs>
        </View>
      </View>
    </DashboardBoundary>
  )
}
