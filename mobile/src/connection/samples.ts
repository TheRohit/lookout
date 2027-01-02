import type { Snapshot } from '../model/index.ts'

// The router sends a rolling download series but only the latest upload rate.
// Keep the upload samples aligned to the router clock. Never connect missing polls.
export function withUploads(next: Snapshot, previous?: Snapshot) {
  const count = next.spark.length
  if (!count || next.sparkUp?.length === count) return next
  const up = Array<number | null>(count).fill(null)
  const step = next.intervalSeconds
  if (previous?.sparkUp && previous.intervalSeconds === step && previous.ts <= next.ts) {
    const elapsed = Math.round((next.ts - previous.ts) / step)
    for (let i = 0; i < previous.sparkUp.length; i++) {
      const index = count - previous.sparkUp.length + i - elapsed
      if (index >= 0 && index < count) up[index] = previous.sparkUp[i]
    }
  }
  up[count - 1] = next.upMbps
  return { ...next, sparkUp: up }
}
