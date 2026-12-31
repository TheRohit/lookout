import { WebGlyph } from '@/icons'
import { Permission, Row, useAdmin } from '@/admin/controls'
import { ApEditor, type EditPoint } from '@/network/ap-editor'
import type { NodeInfo } from '@/model'
import { Dashboard } from '@/ui/dashboard'
import { useState } from 'react'
import { View } from 'react-native'
import { useReading } from '@/connection/provider'
import { Page } from '@/ui/connection-state'
import { Heading, Fact, Label, Surface, s, usePalette, elapsed, clock, number } from '@/ui/core'
import { branches, stateName } from '@/network/graph'
import { DeviceRows, Disclosure } from '@/network/layout'

export default function AccessPoints() {
  const { snapshot: d } = useReading(),
    p = usePalette()
  const [focus, setFocus] = useState<string>()
  const admin = useAdmin()
  const [edit, setEdit] = useState<EditPoint>()
  const [cleanup, setCleanup] = useState<string>()
  if (!d) return <Page />
  const canManage = !d.router.ap && !admin.paired
  function controls(node: NodeInfo) {
    if (!canManage || node.self || !node.apId) return null
    const id = node.apId
    const point = { ...node, apId: id }
    return (
      <>
        <Row
          disabled={!admin.enabled}
          title="Rename"
          icon={{ ios: 'pencil', android: 'edit' }}
          onPress={() => setEdit({ kind: 'rename', node: point })}
        />
        <Row
          disabled={!admin.enabled}
          title="Change address"
          icon={{ ios: 'network', android: 'router' }}
          onPress={() => setEdit({ kind: 'address', node: point })}
        />
        <Row
          disabled={!admin.enabled}
          title="Remove access point"
          danger
          icon={{ ios: 'trash', android: 'delete' }}
          onPress={() =>
            admin.confirm({
              command: { op: 'ap_remove', body: { id } },
              title: 'Remove ' + node.name + '?',
              confirm: 'Remove',
              destructive: true,
              detail:
                node.source === 'lookout'
                  ? 'The device stays visible under its own name.'
                  : 'Lookout stops monitoring this access point. Its own settings stay unchanged.',
              success: node.name + ' removed.',
              onSuccess: (r) => {
                if (r && typeof r === 'object' && 'removal' in r && typeof r.removal === 'string')
                  setCleanup(r.removal)
              },
            })
          }
        />
      </>
    )
  }
  const rows = branches(d),
    points = rows.filter((g) => !g.node.self),
    full = points.filter((g) => g.node.apId).length >= 8
  return (
    <Page>
      <View style={{ gap: 6 }}>
        <Heading
          title={
            points.length
              ? points.filter((g) => g.node.state === 'ok').length +
                ' of ' +
                points.length +
                ' access points online'
              : 'No additional access points'
          }
        />
        <Label muted>
          {points.length
            ? 'Your router and its connected access points.'
            : 'Connect an access point on the router to see its radios and clients here.'}
        </Label>
      </View>
      <Permission admin={admin} />
      {!!cleanup && (
        <Surface>
          <View style={[s.inset, { gap: 10 }]}>
            <Label style={{ fontWeight: '600' }}>Remove the remaining sign-in</Label>
            <Label muted>
              Review this command from your router before running it on the removed access point.
            </Label>
            <Label selectable>{cleanup}</Label>
          </View>
          <Row title="Done" onPress={() => setCleanup(undefined)} />
        </Surface>
      )}
      {canManage && (
        <Surface>
          <Row
            title="Add access point"
            detail={full ? 'Remove a saved access point to add another.' : undefined}
            icon={{ ios: 'plus.circle.fill', android: 'add_circle' }}
            disabled={!admin.enabled || full}
            onPress={() => setEdit({ kind: 'add' })}
          />
        </Surface>
      )}
      {edit && canManage && (
        <ApEditor
          edit={edit}
          data={d}
          enabled={admin.enabled}
          cancel={() => setEdit(undefined)}
          submit={(command) => {
            setEdit(undefined)
            if (command.op === 'ap_remove') return
            const add = command.op === 'ap_add'
            const detail =
              command.op === 'ap_add'
                ? command.body.name + ' will be monitored at ' + command.body.addr + '.'
                : command.op === 'ap_addr'
                  ? 'Lookout will check ' + command.body.addr + ' for this access point.'
                  : 'The access point will appear as ' + command.body.name + '.'
            admin.confirm({
              command,
              title: add
                ? 'Add access point?'
                : command.op === 'ap_addr'
                  ? 'Change address?'
                  : 'Rename access point?',
              detail,
              confirm: add ? 'Add' : 'Save',
              success: add ? 'Access point added.' : 'Access point updated.',
            })
          }}
        />
      )}
      {rows.map(({ node, devices, radios, parent }) => (
        <Surface key={node.id}>
          <Disclosure
            title={node.name}
            description={[node.self ? 'This router' : stateName(node.state), node.ip]
              .filter(Boolean)
              .join(' · ')}
            leading={
              <WebGlyph
                name={node.self ? 'gw' : 'ap'}
                size={27}
                color={node.state === 'ok' ? p.ink : p.amber}
              />
            }
            expanded={(focus ?? points[0]?.node.id ?? rows[0].node.id) === node.id}
            onPress={() =>
              setFocus((focus ?? points[0]?.node.id ?? rows[0].node.id) === node.id ? '' : node.id)
            }
          >
            <Fact label="Model" value={node.model ?? (node.self ? d.router.model : null)} />
            <Fact label="Firmware" value={node.firmware ?? (node.self ? d.performance.firmware : null)} />
            <Fact
              label="Uptime"
              value={elapsed(node.uptimeSeconds ?? (node.self ? d.router.uptimeSeconds : null))}
            />
            {parent && (
              <Fact label="Uplink" value={[parent.name, node.parentPort].filter(Boolean).join(' · ')} />
            )}
            {node.latencyMs != null && <Fact label="Response" value={number(node.latencyMs) + ' ms'} />}
            {!!node.lastOk && node.state !== 'ok' && (
              <Fact
                label="Last online"
                value={new Date(node.lastOk * 1000).toLocaleDateString() + ' · ' + clock(node.lastOk)}
              />
            )}
            {node.ports.map((port) => (
              <Fact
                key={port.name}
                label={port.name}
                value={
                  port.up
                    ? [
                        port.uplink ? 'Uplink' : port.count != null ? port.count + ' connected' : 'Up',
                        port.speed != null ? port.speed + ' Mbps' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : 'Unused'
                }
              />
            ))}
            {radios.map((r) => (
              <Fact
                key={r.id}
                label={r.band ? r.band + ' GHz' : r.id}
                value={[r.ssid, r.channel ? 'Ch ' + r.channel : null].filter(Boolean).join(' · ')}
              />
            ))}
            {controls(node)}
            {!!devices.length && <Label style={[s.inset, { fontWeight: '600' }]}>Connected devices</Label>}
            <DeviceRows items={devices} now={d.ts} />
          </Disclosure>
        </Surface>
      ))}
      {!admin.simulated && !d.router.ap && (
        <Surface>
          <Dashboard page="access-points" title="Set up device sharing" />
        </Surface>
      )}
    </Page>
  )
}
