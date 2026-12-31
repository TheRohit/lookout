import { Pressable, View, useWindowDimensions } from 'react-native'
import { AppIcon, Label, number, s, usePalette } from '@/ui/core'
import type { Share } from './distribution'

export function DistributionStrip({
  shares,
  total,
  count,
  selected,
  choose,
}: {
  shares: Share[]
  total: number
  count: string
  selected?: string
  choose: (id?: string) => void
}) {
  const p = usePalette()
  const { width, fontScale } = useWindowDimensions()
  const stack = (Math.min(width, 760) - 36) / fontScale < 325
  const colors = [p.plot, p.tertiary, p.mutedPlot]
  const groups = shares.map((share, i) => ({
    ...share,
    color: colors[i],
    onPress: () => choose(selected === share.id ? undefined : share.id),
    chosen: selected === share.id,
  }))
  const rate = total < 0.01 ? '<0.01' : number(total)
  return (
    <View style={{ gap: 4 }}>
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 4 }]}>
        <View
          accessible
          accessibilityLabel={rate + ' megabits per second of measured downloads and uploads'}
          style={{ flexDirection: 'row', alignItems: 'baseline', gap: 5 }}
        >
          <Label style={[s.number, { fontSize: 26, lineHeight: 34, letterSpacing: -0.6 }]}>{rate}</Label>
          <Label muted>Mbps combined</Label>
        </View>
        {selected ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={6}
            onPress={() => choose()}
            style={[s.row, { gap: 5 }]}
          >
            <Label style={{ fontSize: 15 }}>Show all</Label>
            <AppIcon name={{ ios: 'xmark.circle.fill', android: 'cancel' }} color={p.tertiary} size={17} />
          </Pressable>
        ) : (
          <Label muted style={{ fontSize: 14 }}>
            {count}
          </Label>
        )}
      </View>
      <View style={{ flexDirection: 'row', gap: 2, paddingVertical: 5 }}>
        {groups.map((g) => (
          <Pressable
            key={g.id}
            accessible={false}
            hitSlop={{ top: 6, bottom: 6 }}
            onPress={g.onPress}
            style={({ pressed }) => ({
              flexGrow: g.fraction,
              backgroundColor: g.color,
              borderRadius: 3,
              height: 13,
              opacity: pressed || (selected && !g.chosen) ? 0.28 : 1,
            })}
          />
        ))}
      </View>
      <View style={stack ? undefined : [s.row, { gap: 8 }]}>
        {groups.map((g) => (
          <Pressable
            key={g.id}
            accessibilityRole="button"
            accessibilityState={{ selected: g.chosen }}
            accessibilityLabel={g.name + ', ' + g.percent + ' of measured device traffic'}
            accessibilityHint={g.chosen ? 'Show all devices' : 'Filter the list by this traffic'}
            onPress={g.onPress}
            style={({ pressed }) => [
              s.row,
              {
                minHeight: 44,
                gap: 6,
                flex: stack ? undefined : g.id === 'others' ? 0.8 : 1,
                alignItems: stack ? 'center' : 'flex-start',
                opacity: pressed ? 0.55 : 1,
              },
            ]}
          >
            <View
              style={{
                width: 9,
                height: 9,
                borderRadius: 5,
                marginTop: stack ? 0 : 6,
                backgroundColor: g.color,
              }}
            />
            <View style={[{ flex: 1, gap: 4 }, stack && s.row]}>
              <Label
                numberOfLines={stack ? 2 : 1}
                style={{ flex: stack ? 1 : undefined, fontSize: 14, lineHeight: 20 }}
              >
                {g.name}
              </Label>
              <Label
                style={[
                  s.number,
                  { fontSize: 15, lineHeight: 20, color: !selected || g.chosen ? p.ink : p.secondary },
                ]}
              >
                {g.percent}
              </Label>
            </View>
          </Pressable>
        ))}
      </View>
    </View>
  )
}
