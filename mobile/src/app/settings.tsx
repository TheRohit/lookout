import { Dashboard } from '@/ui/dashboard'
import { router, Stack } from 'expo-router'
import { useLibrary, useReading } from '@/connection/provider'
import { Page } from '@/ui/connection-state'
import { Fact, Line, Section, Surface } from '@/ui/core'
import { Permission, Row, useAdmin } from '@/admin/controls'
import { SoftwareUpdate } from '@/admin/update'
import Setting from '@/admin/switch'

export default function Settings() {
  const { snapshot: d } = useReading()
  const { current } = useLibrary()
  const admin = useAdmin()
  return (
    <Page>
      <Stack.Title>Settings</Stack.Title>
      <Surface>
        <Row
          title={current?.name ?? 'Networks'}
          detail="Switch networks or edit your connection"
          icon={{ ios: 'server.rack', android: 'dns' }}
          onPress={() => router.push('/networks')}
        />
      </Surface>
      {d && (
        <>
          <Section title="Access and security">
            {!d.router.ap && (
              <>
                <Row
                  title="Ad blocker"
                  icon={{ ios: 'shield.lefthalf.filled', android: 'shield' }}
                  value={d.admin.protection ? (d.admin.protection.on ? 'On' : 'Off') : 'Unavailable'}
                  onPress={() => router.push('/protection')}
                />
                <Line inset={50} />
              </>
            )}
            <Row
              title="Remote access"
              icon={{ ios: 'network', android: 'language' }}
              onPress={() => router.push('/remote')}
            />
            <Line inset={50} />
            <Row
              title="Cloud sync"
              icon={{ ios: 'icloud', android: 'cloud' }}
              onPress={() => router.push('/sync')}
            />
          </Section>
          <Section title={d.router.ap ? 'Access point' : 'Router'}>
            <Fact label="Model" value={d.router.model || d.router.name} />
            <Fact label="Firmware" value={d.performance.firmware} />
            {!admin.paired && (
              <>
                <SoftwareUpdate />
                <Line inset={50} />
              </>
            )}
            <Row
              title="Diagnostics"
              icon={{ ios: 'stethoscope', android: 'monitor_heart' }}
              onPress={() => router.push('/diagnostics')}
            />
          </Section>
          {(d.admin.domains != null || d.admin.updates != null) && (
            <>
              <Section title="Preferences">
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
          {!admin.simulated && (
            <Surface>
              <Dashboard page="settings" title="All router settings" />
            </Surface>
          )}
        </>
      )}
    </Page>
  )
}
