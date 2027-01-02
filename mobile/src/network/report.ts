import { useCallback, useEffect, useMemo, useState } from 'react'
import { AppState } from 'react-native'
import { useIsFocused } from 'expo-router'
import { useLibrary, useReading } from '@/connection/provider'
import { isReadOnly, type Query } from '@/transport'

// A result belongs to a single foreground reading interval. Changing route,
// losing a snapshot, or retrying invalidates it before the next effect runs.
export function useRouterReport<T>(op: Query | 'map', parse: (raw: unknown) => T) {
  const { source, current } = useLibrary()
  const { scope: interval, snapshot } = useReading()
  const focused = useIsFocused()
  const [active, setActive] = useState(AppState.currentState === 'active')
  const [attempt, retry] = useState(0)
  const reload = useCallback(() => retry((n) => n + 1), [])
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (value) => setActive(value === 'active'))
    return () => subscription.remove()
  }, [])
  const limited = isReadOnly(current)
  const session = source.session
  const disabled = op === 'perf' && snapshot?.admin.performance === false
  const visible = focused && active
  const ready = !disabled && visible && !!interval && !limited
  const scope = useMemo(
    () => ({ source, interval, op, parse, ready, attempt }),
    [source, interval, op, parse, ready, attempt],
  )
  const [reply, setReply] = useState<{
    scope: typeof scope
    signal: AbortSignal
    data?: T
    failed?: boolean
  }>()
  useEffect(() => {
    if (!session || !scope.ready) {
      setReply(undefined)
      return
    }
    const abort = new AbortController()
    const signal = abort.signal
    let timer: ReturnType<typeof setTimeout>
    const run = async () => {
      try {
        const raw = await session.query(op === 'map' ? 'ins' : op, op === 'map' ? { map: '1' } : {}, signal)
        if (signal.aborted) return
        setReply({ scope, signal, data: parse(raw) })
        if (op === 'perf' && raw && typeof raw === 'object' && 'disabled' in raw && raw.disabled) return
        if (op === 'perf' || op === 'map') timer = setTimeout(run, op === 'perf' ? 10000 : 30000)
      } catch {
        if (!signal.aborted) setReply({ scope, signal, failed: true })
      }
    }
    void run()
    return () => {
      abort.abort()
      clearTimeout(timer)
    }
  }, [scope, session, op, parse])
  const result = ready && reply?.scope === scope ? reply : undefined
  function assertCurrent() {
    if (!result || result.failed || result.signal.aborted || source.get().scope !== interval)
      throw Error('The connection changed. Review this action again.')
  }
  return { data: result?.data, visible, ready, limited, failed: !!result?.failed, reload, assertCurrent }
}

export const rawReport = (raw: unknown) => raw
