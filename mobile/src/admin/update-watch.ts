import type { UpdateReport } from './reports.ts'

export type Watch = { target: string | null; started: number }

// The install response only acknowledges the request. During a restart the job
// file can disappear, so only the version served by the router confirms success.
export function updateProgress(data: UpdateReport, watch: Watch | undefined, now: number) {
  const target = data.job?.to ?? data.latest
  const waiting = watch ?? (data.running ? { target, started: now } : undefined)
  if (!waiting) return {}
  if (data.running) return { watch: waiting.target ? waiting : { ...waiting, target } }
  if (data.job?.done && !data.job.ok && data.job.to === waiting.target) return {}
  if (data.current === waiting.target) return { message: 'Lookout ' + data.current + ' is installed.' }
  if (now - waiting.started < 60_000) return { watch: waiting }
  return { message: 'Couldn’t verify the update. Check the installed version before trying again.' }
}
