import { WebGlyph } from '@/icons'
import { Permission, Row, useAdmin } from '@/admin/controls'
import { ApEditor, type EditPoint } from '@/network/ap-editor'
import type { NodeInfo, Snapshot } from '@/model'
import { Dashboard } from '@/ui/dashboard'
import { useLayoutEffect, useRef, useState } from 'react'
import { AppState, View } from 'react-native'
import { useIsFocused } from 'expo-router'
import { useLibrary, useReading } from '@/connection/provider'
import { Page } from '@/ui/connection-state'
import { bytes, Heading, Fact, Label, Line, Surface, s, usePalette, elapsed, clock, number } from '@/ui/core'
import { branches, stateName } from '@/network/graph'
import { DeviceRows, Disclosure } from '@/network/layout'
import { apLink, parseCommand, parseProbe, protectReply } from '@/network/ap-link'
import { apProblem, type ApVia } from '@/network/ap-command'
import { homeAddress, peerText } from '@/network/peers'
import { PeerMenu } from '@/network/peer-menu'

function specifications(d: Snapshot, node: NodeInfo, hasRadios: boolean) {
  const extra = d.neighbors?.nodes.get(node.id)
  const total = node.self ? d.performance.total : extra?.total
  const available =
    node.self && total && d.performance.used !== null ? total - d.performance.used : extra?.available
  const via = apLink(node)
  return (
    <>
      <Fact label="One-minute load" value={node.self ? d.performance.load : extra?.load} />
      {!!total && available != null && (
        <Fact
          label="Memory"
          value={number((100 * (total - available)) / total) + '% used · ' + bytes(available) + ' available'}
        />
      )}
      {!hasRadios && <Fact label="Radios" value={extra?.radios} />}
      <Fact label="Wi-Fi devices" value={extra?.stations} />
      {!node.self && (
        <>
          <Fact
            label="Device checks"
            value={
              via === 'ubus'
                ? 'Shared device list'
                : via === 'lookout'
                  ? 'Lookout on this access point'
                  : 'Online checks only'
            }
          />
          {extra?.transport && (
            <Fact
              label="Link privacy"
              value={extra.transport === 'ssh' ? 'Private SSH link' : 'Unencrypted HTTP over your network'}
            />
          )}
          {extra?.live && (
            <Fact
              label="Joins and leaves"
              value={
                extra.live === 'on'
                  ? 'Live'
                  : extra.live === 'needs_permission'
                    ? 'Sign in again'
                    : 'Periodic checks'
              }
            />
          )}
          <Fact label="System version" value={extra?.os} />
          {extra?.storage != null && <Fact label="Free storage" value={bytes(extra.storage)} />}
        </>
      )}
    </>
  )
}

function safeNode(node: NodeInfo): NodeInfo {
  return {
    ...node,
    ip: homeAddress(node.ip) ? node.ip : null,
    name: peerText(node.name) ? node.name : node.self ? 'This router' : 'Access point',
    model: peerText(node.model) ? node.model : null,
  }
}

export default function AccessPoints() {
  const { snapshot: d, via, stale, error } = useReading(),
    p = usePalette()
  const [sharing, showSharing] = useState<string>()
  const [focus, setFocus] = useState<string>()
  const admin = useAdmin()
  const [edit, setEdit] = useState<EditPoint>()
  const [cleanup, setCleanup] = useState<string>()
  // Setup commands carry a secret. They live in this screen's state only.
  const [setup, setSetup] = useState<{
    id: string
    name: string
    via: ApVia
    command: string
  }>()
  const [probed, setProbed] = useState<{ id: string; addr: string; text: string }>()
  const { source } = useLibrary()
  const focused = useIsFocused()
  const generation = useRef(0)
  useLayoutEffect(() => {
    function clear() {
      generation.current++
      setSetup(undefined)
      setCleanup(undefined)
    }
    clear()
    setEdit(undefined)
    setProbed(undefined)
    showSharing(undefined)
    setFocus(undefined)
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') clear()
    })
    const blur = AppState.addEventListener('blur', clear)
    return () => {
      generation.current++
      subscription.remove()
      blur.remove()
    }
  }, [source, focused, via, stale, error])
  if (!d) return <Page />
  const canManage = !d.router.ap && !admin.paired
  function confirm(proposal: Parameters<typeof admin.confirm>[0]) {
    admin.confirm({
      ...proposal,
      ...protectReply(
        () => generation.current,
        () => AppState.currentState === 'active',
        proposal.onSuccess,
      ),
    })
  }
  function controls(node: NodeInfo, data: Snapshot) {
    if (!canManage || node.self || !node.apId) return null
    const id = node.apId
    const point = { ...node, apId: id }
    const link = apLink(node)
    const addr = node.ip
    const start = (via: ApVia) =>
      confirm({
        command: {
          op: via === 'lookout' ? 'ap_pair' : 'ap_setup',
          body: { id },
        },
        title:
          via === 'lookout'
            ? 'Install Lookout on ' + node.name + '?'
            : 'Share devices from ' + node.name + '?',
        detail:
          'Your router prepares a command for you to run on the access point. Nothing changes on the access point until you run it.',
        confirm: 'Get command',
        success: 'Setup command ready.',
        onSuccess: (r) => {
          const command = parseCommand(r, 'command')
          if (command) setSetup({ id, name: node.name, via, command })
        },
      })
    return (
      <>
        {!admin.simulated && (
          <Disclosure
            title="Device sharing"
            description={
              link
                ? 'Check or change how devices are shared.'
                : 'Read devices connected to this access point.'
            }
            expanded={sharing === id}
            onPress={() => showSharing(sharing === id ? undefined : id)}
          >
            {link && (
              <Row
                disabled={!admin.enabled}
                title="Check now"
                detail="Read this access point’s devices again."
                icon={{ ios: 'arrow.clockwise', android: 'refresh' }}
                onPress={() =>
                  confirm({
                    command: { op: 'ap_check', body: { id, via: link } },
                    title: 'Check ' + node.name + ' now?',
                    detail: 'Your router asks this access point for its connected devices.',
                    confirm: 'Check',
                    success: 'Asked ' + node.name + '. Results appear here shortly.',
                  })
                }
              />
            )}
            {!!addr && !apProblem(data, { op: 'ap_probe', body: { addr } }) && (
              <Row
                disabled={!admin.enabled}
                title="Check what it runs"
                detail={probed?.id === id && probed.addr === addr ? probed.text : undefined}
                icon={{ ios: 'magnifyingglass', android: 'search' }}
                onPress={() =>
                  confirm({
                    command: { op: 'ap_probe', body: { addr } },
                    title: 'Check ' + node.name + '?',
                    detail:
                      'Your router opens the settings page at ' +
                      addr +
                      ' without signing in. This takes a few seconds.',
                    confirm: 'Check',
                    success: 'Checked ' + node.name + '.',
                    onSuccess: (r) => {
                      const probe = parseProbe(r)
                      setProbed({ id, addr, text: probe?.text ?? 'The router couldn’t tell what this runs.' })
                    },
                  })
                }
              />
            )}
            <Row
              disabled={!admin.enabled}
              title={link === 'ubus' ? 'Show setup command again' : 'Share its devices'}
              detail={link === 'ubus' ? undefined : 'For access points that run OpenWrt.'}
              icon={{ ios: 'person.2', android: 'group' }}
              onPress={() => start('ubus')}
            />
            <Row
              disabled={!admin.enabled}
              title={link === 'lookout' ? 'Show install command again' : 'Install Lookout on it'}
              detail={link === 'lookout' ? undefined : 'Also shows its wired ports and uplink.'}
              icon={{ ios: 'arrow.down.circle', android: 'download' }}
              onPress={() => start('lookout')}
            />
            {link && (
              <Row
                disabled={!admin.enabled}
                title="Stop sharing devices"
                danger
                icon={{ ios: 'xmark.circle', android: 'cancel' }}
                onPress={() =>
                  confirm({
                    command: { op: 'ap_unlink', body: { id } },
                    title: 'Stop sharing devices from ' + node.name + '?',
                    confirm: 'Stop sharing',
                    destructive: true,
                    detail:
                      'Your router keeps checking that it’s online, and deletes the sign-in it saved for it.',
                    success: node.name + ' no longer shares its devices.',
                    onSuccess: (r) => {
                      if (setup?.id === id) setSetup(undefined)
                      const removal = parseCommand(r, 'removal')
                      if (removal) setCleanup(removal)
                    },
                  })
                }
              />
            )}
          </Disclosure>
        )}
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
            confirm({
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
                if (setup?.id === id) setSetup(undefined)
                const removal = parseCommand(r, 'removal')
                if (removal) setCleanup(removal)
              },
            })
          }
        />
      </>
    )
  }
  const rows = branches({ ...d, nodes: d.nodes.map(safeNode) }),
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
      {!!setup && canManage && focused && !stale && !error && d.nodes.some((n) => n.apId === setup.id) && (
        <Surface>
          <View style={[s.inset, { gap: 10 }]}>
            <Label style={{ fontWeight: '600' }}>Finish setting up {setup.name}</Label>
            <Label muted>
              Run this command on the access point over SSH, then check the connection. Keep this command
              private. It disappears when you leave this screen.
            </Label>
            <Label selectable>{setup.command}</Label>
          </View>
          <Row
            disabled={!admin.enabled}
            title="Check connection"
            detail="After the command finishes on the access point."
            icon={{ ios: 'checkmark.circle', android: 'check_circle' }}
            onPress={() =>
              confirm({
                command: {
                  op: 'ap_check',
                  body: { id: setup.id, via: setup.via },
                },
                title: 'Check ' + setup.name + '?',
                detail: 'Your router starts reading this access point’s devices with the new link.',
                confirm: 'Check',
                success: 'Asked ' + setup.name + '. Its devices appear here once it answers.',
                onSuccess: () => setSetup(undefined),
              })
            }
          />
          <Row title="Hide command" onPress={() => setSetup(undefined)} />
        </Surface>
      )}
      {!!cleanup && canManage && focused && !stale && !error && (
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
            if (command.op !== 'ap_add' && command.op !== 'ap_addr' && command.op !== 'ap_rename') return
            const add = command.op === 'ap_add'
            const detail =
              command.op === 'ap_add'
                ? command.body.name + ' will be monitored at ' + command.body.addr + '.'
                : command.op === 'ap_addr'
                  ? 'Lookout will check ' + command.body.addr + ' for this access point.'
                  : 'The access point will appear as ' + command.body.name + '.'
            confirm({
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
      <Surface>
        {rows.map(({ node, devices, radios, parent }, index) => (
          <View key={node.id}>
            {!!index && <Line />}
            <Disclosure
              title={node.name}
              description={[
                node.self ? 'This router' : node.state === 'ok' ? null : stateName(node.state),
                node.ip,
              ]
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
              {specifications(d, node, radios.length > 0)}
              {parent && (
                <Fact label="Uplink" value={[parent.name, node.parentPort].filter(Boolean).join(' · ')} />
              )}
              {node.latencyMs != null && <Fact label="Response" value={number(node.latencyMs) + ' ms'} />}
              {!!node.lastPoll && apLink(node) && (
                <Fact label="Devices checked" value={new Date(node.lastPoll * 1000).toLocaleString()} />
              )}
              {!!node.lastOk && !node.self && (
                <Fact
                  label="Last answer"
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
                  value={[
                    r.ssid,
                    r.channel ? 'Ch ' + r.channel : null,
                    r.widthMHz ? r.widthMHz + ' MHz' : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />
              ))}
              {controls(node, d)}
              {!!devices.length && <Label style={[s.inset, { fontWeight: '600' }]}>Connected devices</Label>}
              <DeviceRows items={devices} now={d.ts} />
            </Disclosure>
          </View>
        ))}
      </Surface>
      <PeerMenu admin={admin} />
      {!admin.simulated && !d.router.ap && (
        <Surface>
          <Dashboard page="access-points" title="Set up device sharing" />
        </Surface>
      )}
    </Page>
  )
}
