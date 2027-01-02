import { useEffect, useState } from 'react'
import { AppState } from 'react-native'
import { useIsFocused } from 'expo-router'
import { useLibrary, useReading } from '@/connection/provider'
import { demo } from '@/connection/profiles'

// Only the foreground screen keeps the more expensive service and map probes alive.
export function useReport(op: 'ins' | 'map' | 'perf', example: unknown) {
  const { source, current } = useLibrary()
  const { error, stale, snapshot, refreshing, via } = useReading()
  const focused = useIsFocused()
  const [active, setActive] = useState(AppState.currentState === 'active')
  const [reply, setReply] = useState<{
    source: typeof source
    via: typeof via
    data?: unknown
    failed?: boolean
  }>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (value) => setActive(value === 'active'))
    return () => subscription.remove()
  }, [])
  // A history erase can run on another screen while this one is mounted.
  // Never bring an old report back when the user returns.
  const visible = focused && !!snapshot
  useEffect(() => {
    if (!visible) setReply(undefined)
  }, [visible])
  const limited = !!(current?.paired || current?.pairedKeys)
  const session = source.session
  const disabled = op === 'perf' && snapshot?.admin.performance === false
  const ready = !disabled && focused && active && !!snapshot && !limited && !error && !stale && !refreshing
  useEffect(() => {
    if (!session || !ready) return
    const abort = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function run() {
      try {
        const data = await session!.query(
          op === 'map' ? 'ins' : op,
          op === 'map' ? { map: '1' } : {},
          abort.signal,
        )
        if (abort.signal.aborted) return
        setReply({ source, via, data })
        if (op === 'perf' && (data as { disabled?: boolean })?.disabled) return
        if (op !== 'ins') timer = setTimeout(run, op === 'perf' ? 10000 : 30000)
      } catch {
        if (!abort.signal.aborted) setReply({ source, via, failed: true })
      }
    }
    void run()
    return () => {
      abort.abort()
      clearTimeout(timer)
    }
  }, [op, ready, session, source, attempt, via])
  const valid = reply?.source === source && reply.via === via && !!snapshot && !limited
  return {
    data: disabled ? undefined : current === demo ? example : valid ? reply.data : undefined,
    ready,
    limited,
    failed: valid && reply.failed,
    reload: () => {
      setReply(undefined)
      retry((n) => n + 1)
    },
  }
}
