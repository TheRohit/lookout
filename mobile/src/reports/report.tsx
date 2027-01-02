import { useRouterReport } from '@/network/report'
import { ActivityIndicator, View } from 'react-native'
import { AddDashboardKey } from '@/admin/controls'
import type { Query } from '@/transport'
import { useReading } from '@/connection/provider'
import Action from '@/ui/action'
import { Label, Surface, s } from '@/ui/core'

export function useReport<T>(op: Query, parse: (raw: unknown) => T) {
  const { snapshot } = useReading()
  const { visible, ready, limited, failed, data, reload, assertCurrent } = useRouterReport(op, parse)
  const enabled = ready && data !== undefined
  const notice = !snapshot ? null : limited ? (
    <Surface>
      <AddDashboardKey detail="Your paired connection doesn’t include this report." />
    </Surface>
  ) : failed ? (
    <Surface>
      <Label style={s.inset}>This router couldn’t provide the report.</Label>
      <Action title="Try again" press={reload} />
    </Surface>
  ) : !enabled && ready ? (
    <View style={{ padding: 24 }}>
      <ActivityIndicator />
    </View>
  ) : null
  return { visible, failed, ready, data, notice, reload, enabled, assertCurrent }
}
