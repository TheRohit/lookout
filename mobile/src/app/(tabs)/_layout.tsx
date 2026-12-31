import { DashboardBoundary } from '@/ui/dashboard-boundary'
import { NativeTabs } from 'expo-router/native-tabs'
import { usePalette } from '@/ui/core'

import { useLibrary } from '@/connection/provider'
import Welcome from '@/ui/welcome'

export default function Tabs() {
  const { current } = useLibrary()
  const p = usePalette()
  if (!current) return <Welcome />
  return (
    <DashboardBoundary key={current.id}>
      <NativeTabs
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
          <NativeTabs.Trigger.Icon src={require('../../icons/tabs/clients.png')} renderingMode="template" />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="wifi">
          <NativeTabs.Trigger.Label>Wi-Fi</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon src={require('../../icons/tabs/radios.png')} renderingMode="template" />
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
    </DashboardBoundary>
  )
}
