import { SignalStrength } from './signal-strength'
import { keepUnits, rateDirection, combinedRate } from './measurements'
import { Pressable, View } from 'react-native'
import { useLibrary } from '@/connection/provider'
import { router } from 'expo-router'
import { DeviceMark } from '@/icons'
import type { Device } from '@/model'
import { Label, AppIcon, elapsed, number, s, usePalette, useStacked } from './core'

export function DeviceRow({
  device: d,
  now,
  signal = false,
  totalTraffic = false,
}: {
  device: Device
  now: number
  signal?: boolean
  totalTraffic?: boolean
}) {
  const { source } = useLibrary()
  const p = usePalette(),
    stack = useStacked()
  const connection =
    d.link === 'wifi' ? (d.band ? d.band + ' GHz' : 'Wi-Fi') : d.link === 'wired' ? 'Ethernet' : d.ip
  const caption = d.private
    ? d.online
      ? 'Private'
      : 'Private · Offline'
    : d.online
      ? [
          d.blocked ? 'Blocked' : d.me ? 'This phone' : null,
          connection,
          !d.me && !d.blocked ? d.apps[0] : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : d.lastSeen
        ? 'Last seen ' + elapsed(now - d.lastSeen) + ' ago'
        : 'Offline'
  const { rate, prefix } = totalTraffic
    ? { rate: combinedRate(d), prefix: '' }
    : rateDirection(d.downMbps, d.upMbps)
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        source.selectDevice(d.mac)
        router.push('/device')
      }}
      style={({ pressed }) => [
        s.row,
        s.inset,
        { backgroundColor: pressed ? p.soft : p.surface, minHeight: 66, paddingVertical: 10 },
      ]}
    >
      <View
        style={{
          width: 38,
          height: 38,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <DeviceMark device={d} size={38} />
        {d.blocked && (
          <View
            style={{
              position: 'absolute',
              bottom: -3,
              right: -3,
              backgroundColor: p.surface,
              borderRadius: 8,
            }}
          >
            <AppIcon name={{ ios: 'minus.circle.fill', android: 'block' }} color={p.bad} size={15} />
          </View>
        )}
      </View>
      <View style={[{ flex: 1 }, stack ? { gap: 4 } : s.row]}>
        <View style={{ flex: stack ? undefined : 1, gap: 4 }}>
          <Label numberOfLines={2} style={{ fontWeight: '500', fontSize: 16, lineHeight: 21 }}>
            {d.name}
          </Label>
          {!!caption && (
            <Label muted style={{ fontSize: 14, lineHeight: 19 }} numberOfLines={stack ? 2 : 1}>
              {keepUnits(caption)}
            </Label>
          )}
        </View>
        {!d.private &&
          (signal
            ? d.signalDbm != null && <SignalStrength value={d.signalDbm} />
            : rate != null && (
                <Label
                  style={{
                    fontVariant: ['tabular-nums'],
                    fontWeight: '500',
                    fontSize: 14,
                    color: rate ? p.ink : p.secondary,
                  }}
                >
                  {prefix + number(rate) + '\u00a0Mbps'}
                </Label>
              ))}
      </View>
      <AppIcon name={{ ios: 'chevron.right', android: 'chevron_right' }} color={p.tertiary} size={12} />
    </Pressable>
  )
}
