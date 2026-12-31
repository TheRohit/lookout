import { Destination } from '@/ui/destination'
import { useAdmin } from '@/admin/controls'
import { Dashboard } from '@/ui/dashboard'
import { useState } from 'react'
import { useReading } from '@/connection/provider'
import { Page } from '@/ui/connection-state'
import { AppIcon, Empty, Fact, Heading, Label, Surface, bytes, s, usePalette, elapsed } from '@/ui/core'
import { Rates } from '@/ui/traffic'
import { DeviceRows, Disclosure } from '@/network/layout'
import { stateName } from '@/network/graph'
import { View } from 'react-native'

export default function VPN() {
  const { snapshot: d } = useReading(),
    p = usePalette()
  const [selected, setSelected] = useState<string>()
  const admin = useAdmin()
  if (!d) return <Page />
  const assigned = [...d.devices, ...d.offline].filter((item) => item.tunnelId)
  return (
    <Page>
      {!d.vpn.length ? (
        <Surface>
          <Empty>
            {d.router.ap
              ? 'Open the main router to inspect VPN routing.'
              : 'No VPN connections are configured on this router.'}
          </Empty>
        </Surface>
      ) : (
        <>
          <View style={{ gap: 5 }}>
            <Heading
              title={assigned.length + (assigned.length === 1 ? ' device' : ' devices') + ' assigned'}
            />
            <Label muted>
              {d.vpn.filter((v) => v.state === 'up').length} of {d.vpn.length} tunnels connected
            </Label>
          </View>
          {d.vpn.map((t) => {
            const open = (selected ?? d.vpn[0].id) === t.id
            const devices = assigned.filter((item) => item.tunnelId === t.id)
            return (
              <Surface key={t.id}>
                <Disclosure
                  title={t.name}
                  expanded={open}
                  onPress={() => setSelected(open ? '' : t.id)}
                  description={[stateName(t.state), t.server].filter(Boolean).join(' · ')}
                  leading={
                    <AppIcon
                      name={{ ios: 'lock.shield', android: 'vpn_lock' }}
                      size={30}
                      color={t.state === 'up' ? p.good : p.amber}
                    />
                  }
                >
                  {(t.downMbps !== null || t.upMbps !== null) && (
                    <View style={s.inset}>
                      <Rates down={t.downMbps} up={t.upMbps} />
                    </View>
                  )}
                  <Fact label="Address" value={t.ip} />
                  {t.state === 'up' && !!t.since && (
                    <Fact label="Connected for" value={elapsed(d.ts - t.since)} />
                  )}
                  {!!t.handshake && (
                    <Fact label="Last handshake" value={elapsed(d.ts - t.handshake) + ' ago'} />
                  )}
                  {t.rxBytes !== null && <Fact label="Received" value={bytes(t.rxBytes)} />}
                  {t.txBytes !== null && <Fact label="Sent" value={bytes(t.txBytes)} />}
                  {t.fallback && (
                    <Fact
                      label="If disconnected"
                      value={
                        t.fallback === 'block'
                          ? 'Block traffic'
                          : t.fallback === 'direct'
                            ? 'Use direct connection'
                            : t.fallback
                      }
                    />
                  )}
                  <DeviceRows items={devices} now={d.ts} />
                  {!devices.length && <Empty>No devices are assigned to this VPN.</Empty>}
                </Disclosure>
              </Surface>
            )
          })}
        </>
      )}
      {d.admin.vpn && !!d.vpn.length && !admin.paired && (
        <Surface>
          <Destination
            title="Choose a device"
            detail="Change VPN"
            href="/devices"
            icon={{ ios: 'laptopcomputer.and.iphone', android: 'devices' }}
          />
        </Surface>
      )}
      {!admin.simulated && (
        <Surface>
          <Dashboard page="vpn" title="Manage VPN connections" />
        </Surface>
      )}
    </Page>
  )
}
