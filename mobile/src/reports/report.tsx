import { useState, useEffect, useCallback } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { router, useIsFocused } from 'expo-router'
import type { Query } from '@/transport'
import { demo } from '@/connection/profiles'
import { useLibrary, useReading } from '@/connection/provider'
import Action from '@/ui/action'
import { Label, Surface, s } from '@/ui/core'

// Refresh the secondary report when returning to a view or pulling to refresh.
// State ticks don't re-fetch the report or interrupt gestures.
export function useReport<T>(op: Query, parse: (raw: unknown) => T, example: () => T) {
  const { source, current } = useLibrary()
  const { snapshot, error, stale, via, refreshing } = useReading()
  const focused = useIsFocused()
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion((v) => v + 1), [])
  const [result, setResult] = useState<{ source: typeof source; data?: T; failed?: boolean }>()
  const enabled = !!snapshot && !error && !stale && !refreshing
  const preview = current === demo
  const limited = !!(current?.paired || current?.pairedKeys)
  useEffect(() => {
    if (!focused || !enabled || limited) return
    if (preview) {
      setResult({ source, data: example() })
      return
    }
    const controller = new AbortController()
    setResult((old) => (old?.failed ? undefined : old))
    source.session
      ?.query(op, {}, controller.signal)
      .then((raw) => {
        if (!controller.signal.aborted) setResult({ source, data: parse(raw) })
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ source, failed: true })
      })
    return () => controller.abort()
  }, [focused, enabled, source, op, preview, limited, parse, example, version, via])
  const loaded = result?.source === source && snapshot ? result : undefined
  const notice = !snapshot ? null : limited ? (
    <Surface>
      <Label style={s.inset}>
        This report requires the dashboard key. Your paired connection has read-only access to the network
        overview.
      </Label>
      <Action title="Manage networks" press={() => router.push('/networks')} />
    </Surface>
  ) : loaded?.failed ? (
    <Surface>
      <Label style={s.inset}>This router couldn’t provide the report.</Label>
      <Action title="Try again" press={reload} />
    </Surface>
  ) : !loaded && enabled ? (
    <View style={{ padding: 24 }}>
      <ActivityIndicator />
    </View>
  ) : null
  return { data: loaded?.data, notice, preview, reload, enabled }
}
