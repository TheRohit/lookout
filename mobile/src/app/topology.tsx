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
        {groups.map(({ node, depth, devices, radios, parent }, index) => {
          const level = Math.min(3, depth)
          const selected = node.id === active.node.id
          // Draw through the entire measured row, including taller wrapped names.
          // A line continues only if this branch has a later sibling.
          const levels = Array.from({ length: level }, (_, i) => i + 1)
          return (
            <View key={node.id} style={{ paddingVertical: 5 }}>
              {levels.map((column) => {
                const sibling = groups.slice(index + 1).find((other) => Math.min(other.depth, 3) <= column)
                const continues = sibling && Math.min(sibling.depth, 3) === column
                const left = column * 20 + 8
                return (
                  <View
                    key={column}
                    pointerEvents="none"
                    style={{ position: 'absolute', top: -5, bottom: 0, left, width: 12 }}
                  >
                    {continues && (
                      <View
                        style={{
                          position: 'absolute',
                          top: 0,
                          bottom: 0,
                          width: 1,
                          backgroundColor: p.tertiary,
                        }}
                      />
                    )}
                    {column === level && (
                      <View
                        style={{
                          height: '50%',
                          borderLeftWidth: 1,
                          borderBottomWidth: 1,
                          borderBottomLeftRadius: 8,
                          borderColor: p.tertiary,
                        }}
                      />
                    )}
                  </View>
                )
              })}
              {index === 0 && (
                <View
                  style={{
                    position: 'absolute',
                    top: -16,
                    left: 28,
                    height: 22,
                    width: 1,
                    backgroundColor: p.tertiary,
                  }}
                />
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => select(node.id)}
                style={({ pressed }) => [
                  s.row,
                  s.inset,
                  s.group,
                  {
                    marginLeft: level ? level * 20 + 18 : 0,
                    backgroundColor: pressed ? p.press : p.surface,
                    borderWidth: 1,
                    borderColor: selected ? p.blue : p.rule,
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
                  {(node.self || node.state !== 'ok' || radios.length > 0) && (
                    <Label muted>
                      {[
                        node.self ? 'This router' : node.state === 'ok' ? null : stateName(node.state),
                        radios.length
                          ? radios.length + ' ' + (radios.length === 1 ? 'radio' : 'radios')
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Label>
                  )}
                  {parent && !parent.self && <Label muted>via {parent.name}</Label>}
                </View>
                <Label muted style={s.number}>
                  {devices.length} {devices.length === 1 ? 'device' : 'devices'}
                </Label>
              </Pressable>
            </View>
          )
        })}
      </View>
      <Section title={active.node.name} action="Access points" press={() => router.navigate('/access-points')}>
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
