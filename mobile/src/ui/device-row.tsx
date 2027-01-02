import { SignalStrength } from './signal-strength'
import { formatMbps, keepUnits, rateDirection, combinedRate } from './measurements'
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
  select,
  selected,
}: {
  device: Device
  now: number
  signal?: boolean
  totalTraffic?: boolean
  select?: (mac: string) => void
  selected?: boolean
}) {
  const { source } = useLibrary()
  const p = usePalette(),
    stack = useStacked()
  const connection =
    d.link === 'wifi' ? (d.band ? d.band + ' GHz' : 'Wi-Fi') : d.link === 'wired' ? 'Ethernet' : d.ip
  // Keep visited domains in the detail view.
  const app = d.using?.active.find((service) => service.kind === 'app')?.name
  const caption = d.private
    ? d.online
      ? 'Private'
      : 'Private · Offline'
    : d.online
      ? [d.blocked ? 'Blocked' : d.me ? 'This device' : null, connection, !d.blocked ? app : null]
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
      accessibilityState={{ selected }}
      onPress={() => {
        if (select) return select(d.mac)
        source.selectDevice(d.mac)
        router.navigate('/device')
      }}
      style={({ pressed }) => [
        s.row,
        s.inset,
        { backgroundColor: pressed || selected ? p.soft : p.surface, minHeight: 66, paddingVertical: 10 },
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
            <Label muted style={{ fontSize: 14, lineHeight: 19 }} numberOfLines={2}>
              {keepUnits(caption)}
            </Label>
          )}
          {signal && !d.private && d.retryPct != null && d.retryPct >= 10 && (
            <Label style={{ color: p.amber, fontSize: 14, lineHeight: 19 }}>
              Wi-Fi retries · {number(d.retryPct)}%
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
                  {prefix + formatMbps(rate) + '\u00a0Mbps'}
                </Label>
              ))}
      </View>
      {!select && (
        <AppIcon name={{ ios: 'chevron.right', android: 'chevron_right' }} color={p.tertiary} size={12} />
      )}
      {select && (
        <View style={{ width: 16 }}>
          {selected && <AppIcon name={{ ios: 'checkmark', android: 'check' }} color={p.ink} size={16} />}
        </View>
      )}
    </Pressable>
  )
}
