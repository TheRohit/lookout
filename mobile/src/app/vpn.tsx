import { showAllDevices } from '@/ui/navigation'
import { Destination } from '@/ui/destination'
import { Permission, useAdmin } from '@/admin/controls'
import { ConnectionControls } from '@/admin/vpn-connection'
import { ForwardNotice } from '@/admin/vpn'
import { fallbackName, vpnKind, vpnStatus, type VpnTunnel } from '@/admin/vpn-command'
import { Dashboard } from '@/ui/dashboard'
import { Fragment, useState } from 'react'
import { useReading } from '@/connection/provider'
import { Page } from '@/ui/connection-state'
import { AppIcon, Empty, Fact, Heading, Label, Line, Surface, bytes, s, usePalette, elapsed } from '@/ui/core'
import { Rates } from '@/ui/traffic'
import { DeviceRow } from '@/ui/device-row'
import { Disclosure } from '@/network/layout'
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
          <Permission admin={admin} />
          {d.vpn.map((t: VpnTunnel) => {
            const open = (selected ?? d.vpn[0].id) === t.id
            const devices = assigned.filter((item) => item.tunnelId === t.id)
            return (
              <Surface key={t.id}>
                <Disclosure
                  title={t.name}
                  expanded={open}
                  onPress={() => setSelected(open ? '' : t.id)}
                  description={[vpnStatus(t), t.server].filter(Boolean).join(' · ')}
                  leading={
                    <AppIcon
                      name={{ ios: 'lock.shield', android: 'vpn_lock' }}
                      size={30}
                      color={t.state === 'up' ? p.good : t.state === 'off' ? p.tertiary : p.amber}
                    />
                  }
                >
                  {(t.downMbps !== null || t.upMbps !== null) && (
                    <View style={s.inset}>
                      <Rates down={t.downMbps} up={t.upMbps} />
                    </View>
                  )}
                  <Fact label="Type" value={vpnKind(t)} />
                  <Fact label="Endpoint" value={t.endpoint} />
                  <Fact label="Address" value={t.ip} />
                  <Fact label="Interface" value={t.device} />
                  {t.state === 'up' && !!t.since && (
                    <Fact label="Connected for" value={elapsed(d.ts - t.since)} />
                  )}
                  {!!t.handshake && (
                    <Fact label="Last handshake" value={elapsed(d.ts - t.handshake) + ' ago'} />
                  )}
                  {t.rxBytes !== null && <Fact label="Received" value={bytes(t.rxBytes)} />}
                  {t.txBytes !== null && <Fact label="Sent" value={bytes(t.txBytes)} />}
                  <Fact label="If disconnected" value={fallbackName(t.fallback) ?? t.fallback} />
                  {t.dns !== undefined && (
                    <Fact
                      label="Name lookups"
                      value={t.dns && t.dns4?.length ? 'Through VPN, ' + t.dns4.join(', ') : 'This router'}
                    />
                  )}
                  <Line />
                  {devices.map((item, i) => (
                    <Fragment key={item.mac}>
                      {!!i && <Line inset={66} />}
                      <DeviceRow device={item} now={d.ts} />
                      <ForwardNotice item={item} active={t.state !== 'off'} />
                    </Fragment>
                  ))}
                  {!devices.length && <Empty>No devices are assigned to this VPN.</Empty>}
                  <ConnectionControls data={d} tunnel={t} assigned={devices.length} admin={admin} />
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
            press={() => showAllDevices('vpn')}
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
