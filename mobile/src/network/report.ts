import { useEffect, useState } from 'react'
import { AppState } from 'react-native'
import { useIsFocused } from 'expo-router'
import { useLibrary, useReading } from '@/connection/provider'
import { demo } from '@/connection/profiles'

// Only the foreground screen keeps the more expensive service and map probes alive.
export function useReport(op: 'ins' | 'perf', example: unknown) {
  const { source, current } = useLibrary()
  const { error, stale, snapshot, refreshing } = useReading()
  const focused = useIsFocused()
  const [active, setActive] = useState(AppState.currentState === 'active')
  const [reply, setReply] = useState<{ source: typeof source; data?: unknown; failed?: boolean }>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (value) => setActive(value === 'active'))
    return () => subscription.remove()
  }, [])
  const limited = current?.paired
  const session = source.session
  const ready = focused && active && !!snapshot && !limited && !error && !stale && !refreshing
  useEffect(() => {
    if (!session || !ready) return
    const abort = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function run() {
      try {
        const data = await session!.query(op, op === 'ins' ? { map: '1' } : {}, abort.signal)
        if (abort.signal.aborted) return
        setReply({ source, data })
        timer = setTimeout(run, op === 'perf' ? 10000 : 30000)
      } catch {
        if (!abort.signal.aborted) setReply({ source, failed: true })
      }
    }
    void run()
    return () => {
      abort.abort()
      clearTimeout(timer)
    }
  }, [op, ready, session, source, attempt])
  const valid = reply?.source === source && !!snapshot
  return {
    data: current === demo ? example : valid ? reply.data : undefined,
    limited,
    failed: valid && reply.failed,
    reload: () => {
      setReply(undefined)
      retry((n) => n + 1)
    },
  }
}
