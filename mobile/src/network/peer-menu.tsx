import { View } from 'react-native'
import { useIsFocused } from 'expo-router'
import { useLibrary, useReading } from '@/connection/provider'
import { Row, type useAdmin } from '@/admin/controls'
import { Label, Line, Section, elapsed, s, usePalette } from '@/ui/core'
import { apProblem } from './ap-command'
import { peerCommand, type Peer } from './peers'

export function PeerMenu({ admin }: { admin: ReturnType<typeof useAdmin> }) {
  const { source } = useLibrary()
  const { snapshot, via } = useReading()
  const focused = useIsFocused()
  const p = usePalette()
  const rows = snapshot?.neighbors?.peers
  if (!snapshot || !rows?.length || !focused) return null
  const enabled = admin.enabled && !!via
  function confirm(peer: Peer, action: string) {
    if (!enabled) return
    const command = peerCommand(peer)
    const detail = peer.confirmed
      ? 'Remove the dashboard at ' + peer.url + ' from this router’s menu?'
      : (peer.replace ? 'Replace ' + peer.replace + ' with ' : 'Add ') +
        peer.url +
        '? Check this address on the other box first. Lookout can’t verify its identity.'
    admin.confirm({
      command,
      title: action + '?',
      detail,
      confirm: action,
      destructive: peer.confirmed,
      success: 'Menu change requested. The list updates when the router applies it.',
      onStart() {
        // Removal sends no URL. Recheck the address shown to the owner.
        const current = source.get().snapshot
        if (!current?.neighbors?.peers.some((p) => p.id === peer.id && p.url === peer.url))
          throw Error('The dashboard address changed. Review it and try again.')
        const problem = apProblem(current, command)
        if (problem) throw Error(problem)
      },
    })
  }
  const more = snapshot.neighbors?.more ?? 0
  return (
    <Section title="Other Lookouts">
      <View style={[s.inset, { gap: 6 }]}>
        <Label muted>
          Check each address on the device before adding it to the dashboard menu. Names alone don’t identify
          a device.
        </Label>
        {more > 0 && (
          <Label muted>
            Found {more} more nearby. Remove an unused entry to make room.{' '}
            {more > 8 ? 'The latest eight are shown below.' : ''}
          </Label>
        )}
      </View>
      {rows.map((peer) => {
        const action = peer.confirmed ? 'Remove from menu' : peer.replace ? 'Use this address' : 'Add to menu'
        const quiet = !peer.lastSeen || snapshot.ts - peer.lastSeen > 600
        const description = [
          peer.mode === 'router' ? 'Router' : peer.mode === 'ap' ? 'Access point' : null,
          peer.model,
          peer.missing
            ? 'No longer found'
            : peer.unlisted
              ? 'Outside discovery list'
              : quiet
                ? 'Not answering'
                : null,
          peer.confirmed && !peer.missing ? 'In menu' : null,
          peer.lastSeen ? 'Last seen ' + elapsed(snapshot.ts - peer.lastSeen) + ' ago' : null,
        ]
          .filter(Boolean)
          .join(' · ')
        return (
          <View key={peer.id + '@' + peer.url}>
            <Line />
            <View style={[s.inset, { gap: 4, paddingBottom: admin.paired ? 14 : 0 }]}>
              <Label style={{ fontWeight: '600' }}>{peer.name}</Label>
              <Label>{peer.url}</Label>
              {!!description && <Label muted>{description}</Label>}
              {peer.replace ? (
                <Label style={{ color: p.amber }}>
                  In the menu at {peer.replace}. Check which address is yours.
                </Label>
              ) : (
                peer.sameId && (
                  <Label style={{ color: p.amber }}>
                    Another address has the same ID. Check which one is yours.
                  </Label>
                )
              )}
            </View>
            {!admin.paired && (
              <Row
                title={action}
                danger={peer.confirmed}
                disabled={!enabled}
                onPress={() => confirm(peer, action)}
              />
            )}
          </View>
        )
      })}
    </Section>
  )
}
