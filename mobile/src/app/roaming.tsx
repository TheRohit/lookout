import { FlatList } from 'react-native'
import { useLibrary, useReading } from '@/connection/provider'
import { FeedRow } from '@/network/feed'
import { Notice, Page, Refresh } from '@/ui/connection-state'
import { Empty, Label, Line, s, usePalette } from '@/ui/core'

export default function Roaming() {
  const { snapshot: d, preview } = useReading()
  const { source } = useLibrary()
  const p = usePalette()
  if (!d) return <Page />

  const devices = new Map([...d.devices, ...d.offline].map((device) => [device.mac, device]))
  const nodes = new Map(d.nodes.map((node) => [node.id, node.name]))
  const place = (id: string) => (id === 'self' ? 'this router' : (nodes.get(id) ?? 'a previous access point'))
  const rows = [...d.roaming].sort((a, b) => b.ts - a.ts)
  return (
    <FlatList
      data={rows}
      keyExtractor={(row, i) => row.mac + '-' + row.ts + '-' + i}
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: p.bg }}
      contentContainerStyle={[s.content, { gap: 0 }]}
      refreshControl={source.session ? <Refresh /> : undefined}
      ListHeaderComponent={
        <>
          <Notice />
          {!!rows.length && rows.length < (d.moves ?? 0) && (
            <Label muted style={{ paddingVertical: 12 }}>
              Details available for {rows.length} of {d.moves} moves today.
            </Label>
          )}
        </>
      }
      ListEmptyComponent={
        <Empty>
          {preview
            ? 'Move details will appear when the router reconnects.'
            : d.moves
              ? 'The router has no saved details for today’s moves.'
              : 'No devices have moved between access points today.'}
        </Empty>
      }
      ItemSeparatorComponent={() => <Line inset={44} />}
      renderItem={({ item }) => {
        const device = devices.get(item.mac)
        return (
          <FeedRow
            now={d.ts}
            device={device}
            item={{
              ts: item.ts,
              mac: item.mac,
              kind: 'roam',
              source: device?.name ?? item.mac,
              text:
                'From ' +
                place(item.from) +
                ' to ' +
                place(item.to) +
                (item.band ? ' · ' + item.band + ' GHz' : ''),
            }}
          />
        )
      }}
    />
  )
}
