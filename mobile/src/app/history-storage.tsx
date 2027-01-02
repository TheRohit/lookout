import { Permission, useAdmin } from '@/admin/controls'
import { HistoryStorage } from '@/admin/history-storage'
import Setting from '@/admin/switch'
import { useReading } from '@/connection/provider'
import { Page } from '@/ui/connection-state'
import { Label, Section } from '@/ui/core'

export default function HistorySettings() {
  const { snapshot: d } = useReading()
  const admin = useAdmin()
  return (
    <Page>
      {d && (
        <>
          {d.admin.domains != null && (
            <Section title="Recording">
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
            </Section>
          )}
          <HistoryStorage data={d} admin={admin} />
          {!d.admin.storage &&
            !d.savedDays.length &&
            d.admin.domains == null &&
            (admin.paired || admin.simulated) && (
              <Label muted>History settings are unavailable for this network.</Label>
            )}
          <Permission admin={admin} />
        </>
      )}
    </Page>
  )
}
