import { useEffect, useMemo, useState } from 'react'
import { useLibrary, useReading } from '@/connection/provider'
import { useRouterReport, rawReport } from '@/network/report'
import { combine, period, readArchive } from './archive'
import { obj, num } from './parse'

// Keep one selected range per mounted screen. Only the recent map probe
// refreshes automatically. A map refresh must not re-fetch a year of records.
export function useHistory(length: number, map: boolean) {
  const { source } = useLibrary()
  const { scope, snapshot } = useReading()
  const recent = useRouterReport(map ? 'map' : 'ins', rawReport)
  const { data, ready } = recent
  const span = useMemo(() => period(data, length), [data, length])
  const from = span?.from
  const end = span?.end
  const usb = obj(data).archive === true
  const cloud = !!snapshot?.cloudHistory && length > (num(obj(data).local_days) ?? 35)
  const needed = !!source.session && length > 35 && (usb || cloud) && !!from
  const [archive, setArchive] = useState<{
    source: typeof source
    scope: typeof scope
    from: string
    result: Awaited<ReturnType<typeof readArchive>>
  }>()
  useEffect(() => {
    // A reset or erase invalidates snapshots. Do not revive an earlier
    // archive while its replacement is being fetched for the same range.
    setArchive(undefined)
    const session = source.session
    if (!ready || !needed || !session || !from || !end) return
    const controller = new AbortController()
    void readArchive(
      (op, params, signal) => session.query(op, params, signal),
      controller.signal,
      from,
      end,
      usb,
      cloud,
      map,
    )
      .then((result) => {
        if (!controller.signal.aborted) setArchive({ source, scope, from, result })
      })
      .catch(() => {
        // Aborting a range change or leaving the screen discards that request.
        if (!controller.signal.aborted)
          setArchive({ source, scope, from, result: { days: {}, out: [], incomplete: true } })
      })
    return () => controller.abort()
  }, [needed, ready, source, scope, from, end, usb, cloud, map])
  const older =
    ready && needed && archive?.source === source && archive.scope === scope && archive.from === from
      ? archive.result
      : undefined
  const report = useMemo(
    () => (data && from && end ? combine(data, older, from, end) : data),
    [data, older, from, end],
  )
  return {
    ...recent,
    data: report,
    from,
    end,
    canExport: ready && (!needed || (!!older && !older.incomplete)),
    pending: ready && needed && !older,
    incomplete: older?.incomplete,
  }
}
