import { View } from 'react-native'
import { Choices } from '@/network/layout'
import { Label, s } from '@/ui/core'
import { Dashboard } from '@/ui/dashboard'
import { router, Stack } from 'expo-router'
import { useLibrary, useReading } from '@/connection/provider'
import { Page } from '@/ui/connection-state'
import { Fact, Line, Section, Surface } from '@/ui/core'
import { Permission, Row, useAdmin } from '@/admin/controls'
import { AppUpdates } from '@/ui/app-updates'
import { SoftwareUpdate } from '@/admin/update'
import Setting from '@/admin/switch'

const resolvers = {
  isp: 'Automatic',
  google: 'Google (8.8.8.8)',
  cloudflare: 'Cloudflare (1.1.1.1)',
  custom: 'Custom',
}
const providers = ['isp', 'cloudflare', 'google'] as const

export default function Settings() {
  const { snapshot: d, via } = useReading()
  const { current } = useLibrary()
  const admin = useAdmin()
  const dashboard = via && current?.[via]
  return (
    <Page>
      <Stack.Title>Settings</Stack.Title>
      {d && (
        <>
          <Section title={d.router.ap ? 'Access point' : 'Router'}>
            {d.admin.dns && (
              <>
                {d.admin.dns.editable && admin.enabled ? (
                  <View style={[s.row, s.inset, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
                    <Label>DNS provider</Label>
                    <Choices
                      preferMenu
                      label="DNS provider"
                      labels={providers.map((id) => resolvers[id])}
                      value={resolvers[d.admin.dns.provider]}
                      change={(label) => {
                        const provider = providers.find((id) => resolvers[id] === label)
                        if (!provider || provider === d.admin.dns?.provider) return
                        admin.confirm({
                          title: 'Change DNS for this network?',
                          detail:
                            (provider === 'isp'
                              ? 'Use DNS servers from your internet provider.'
                              : 'Send DNS lookups to ' + label + '.') +
                            ' This affects every device using the router for DNS.' +
                            (d.admin.dns?.provider === 'custom'
                              ? ' This replaces your custom settings.'
                              : ''),
                          confirm: 'Change DNS',
                          success: 'DNS provider changed.',
                          command: { op: 'dns_provider', body: { provider } },
                        })
                      }}
                    />
                  </View>
                ) : (
                  <Row
                    title="DNS provider"
                    value={resolvers[d.admin.dns.provider]}
                    detail={!d.admin.dns.editable ? 'Managed by the router’s DNS service.' : undefined}
                  />
                )}
                <Line />
              </>
            )}

            <Fact label="Model" value={d.router.model || d.router.name} />
            <Fact label="Firmware" value={d.performance.firmware} />
            {!admin.paired && <SoftwareUpdate />}
          </Section>
          {(d.admin.domains != null || d.admin.updates != null || d.admin.performance != null) && (
            <>
              <Section title="Preferences">
                {d.admin.performance != null && (
                  <>
                    <Setting
                      title="Performance monitoring"
                      detail="Keep processor and memory readings by service."
                      value={d.admin.performance}
                      enabled={admin.enabled}
                      change={(performance) =>
                        admin.confirm({
                          title: performance
                            ? 'Start performance monitoring?'
                            : 'Stop performance monitoring?',
                          detail: performance
                            ? 'The router will collect usage by service.'
                            : 'Service charts and process readings will stop updating.',
                          confirm: performance ? 'Start' : 'Stop',
                          success: performance ? 'Monitoring enabled.' : 'Monitoring stopped.',
                          command: { op: 'features', body: { performance } },
                        })
                      }
                    />
                    {(d.admin.domains != null || d.admin.updates != null) && <Line />}
                  </>
                )}
                {d.admin.domains != null && (
                  <Setting
                    title="Site lists by device"
                    detail="Keep the sites each device looks up."
                    value={d.admin.domains}
                    enabled={admin.enabled}
                    change={(on) =>
                      admin.confirm({
                        command: { op: 'features', body: { per_device_domains: on } },
                        title: on ? 'Keep site lists by device?' : 'Stop keeping site lists?',
                        detail: on
                          ? 'This will store the domain names each device looks up.'
                          : 'App totals are still kept.',
                        confirm: on ? 'Turn on' : 'Turn off',
                        success: on ? 'Site lists enabled.' : 'Site lists disabled.',
                      })
                    }
                  />
                )}
                {d.admin.domains != null && d.admin.updates != null && <Line />}
                {d.admin.updates != null && (
                  <Setting
                    title="Automatic update checks"
                    detail="Look for new versions of Lookout."
                    value={d.admin.updates}
                    enabled={admin.enabled}
                    change={(on) =>
                      admin.confirm({
                        command: { op: 'features', body: { update_check: on } },
                        title: on ? 'Check for updates?' : 'Stop checking for updates?',
                        detail: 'You choose when to install a release.',
                        confirm: on ? 'Turn on' : 'Turn off',
                        success: on ? 'Update checks enabled.' : 'Update checks disabled.',
                      })
                    }
                  />
                )}
              </Section>
            </>
          )}
          <Permission admin={admin} />
          {!admin.simulated && (dashboard || !admin.paired) && (
            <Surface>
              {current && !admin.paired && (
                <>
                  <Row
                    navigation
                    title="Edit network"
                    detail={current.name}
                    icon={{ ios: 'server.rack', android: 'dns' }}
                    onPress={() => router.navigate({ pathname: '/connect', params: { id: current.id } })}
                  />
                  {dashboard && <Line />}
                </>
              )}
              <Dashboard page="settings" title="All router settings" />
            </Surface>
          )}
        </>
      )}
      <AppUpdates />
    </Page>
  )
}
