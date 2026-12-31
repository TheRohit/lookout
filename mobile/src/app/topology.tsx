import { WebGlyph } from '@/icons'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { router } from 'expo-router'
import { useReading } from '@/connection/provider'
import { Page } from '@/ui/connection-state'
import { Label, Section, usePalette, s, Empty } from '@/ui/core'
import { branches, stateName } from '@/network/graph'
import { DeviceRows } from '@/network/layout'

export default function Topology() {
  const { snapshot: d } = useReading(),
    p = usePalette()
  const [key, select] = useState<string>()
  if (!d) return <Page />
  const groups = branches(d)
  const active = groups.find((n) => n.node.id === key) ?? groups[0]
  const assigned = new Set(groups.flatMap((row) => row.devices))
  const unassigned = d.devices.filter((device) => !assigned.has(device))
  return (
    <Page>
      <View>
        <View style={[s.row, { paddingHorizontal: 16, paddingBottom: 16 }]}>
          <WebGlyph name="globe" color={d.online === false ? p.bad : p.ink} size={26} />
          <Label style={{ flex: 1, fontWeight: '600' }}>
            {d.router.ap ? 'Gateway' : (d.isp ?? 'Internet')}
          </Label>
          <Label muted>
            {d.online === false ? 'Offline' : d.latencyMs != null ? Math.round(d.latencyMs) + ' ms' : ''}
          </Label>
        </View>
        {groups.map(({ node, depth, devices, radios, parent }) => {
          const inset = Math.min(3, depth) * 20
          const selected = node.id === active.node.id
          return (
            <View key={node.id} style={{ marginLeft: inset, paddingVertical: 5 }}>
              <View
                style={{
                  position: 'absolute',
                  top: -16,
                  left: depth ? 8 : 28,
                  height: depth ? 64 : 22,
                  width: depth ? 21 : 0,
                  borderColor: p.secondary,
                  borderLeftWidth: 1,
                  borderBottomWidth: 1,
                  borderBottomLeftRadius: depth ? 9 : 0,
                }}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => select(node.id)}
                style={({ pressed }) => [
                  s.row,
                  s.inset,
                  s.group,
                  {
                    marginLeft: depth ? 18 : 0,
                    backgroundColor: pressed ? p.rule : p.surface,
                    borderWidth: 1.5,
                    borderColor: selected ? p.ink : p.rule,
                  },
                ]}
              >
                <WebGlyph
                  name={node.self ? 'gw' : 'ap'}
                  color={node.state === 'down' ? p.bad : selected ? p.ink : p.secondary}
                  size={23}
                />
                <View style={{ flex: 1, gap: 4 }}>
                  <Label style={{ fontWeight: '600' }}>{node.name}</Label>
                  <Label muted>
                    {[
                      node.self ? 'This router' : stateName(node.state),
                      radios.length ? radios.length + ' ' + (radios.length === 1 ? 'radio' : 'radios') : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Label>
                  {parent && !parent.self && <Label muted>via {parent.name}</Label>}
                </View>
                <Label
                  style={[s.number, { fontSize: 24, lineHeight: 32 }]}
                  accessibilityLabel={devices.length + ' devices'}
                >
                  {devices.length}
                </Label>
              </Pressable>
            </View>
          )
        })}
      </View>
      <Section title={active.node.name} action="Access points" press={() => router.push('/access-points')}>
        <DeviceRows items={active.devices} now={d.ts} />
        {!active.devices.length && <Empty>No devices are reported here.</Empty>}
      </Section>
      {!!unassigned.length && (
        <Section title="Connection unknown">
          <DeviceRows items={unassigned} now={d.ts} />
        </Section>
      )}
    </Page>
  )
}
