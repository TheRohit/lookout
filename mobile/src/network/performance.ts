// perf v1 reports current counters in bytes. The history rings use KiB.
// Available is a separate kernel estimate and needn't equal cache plus free.
type Fields = Record<string, unknown>
const record = (value: unknown): value is Fields =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const size = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null

export function memoryBreakdown(input: unknown) {
  if (!record(input) || input.v !== 1 || input.disabled || input.pending || !record(input.mem)) return null
  const m = input.mem
  const total = size(m.total),
    available = size(m.avail),
    free = size(m.free),
    cache = size(m.cache)
  const services = size(m.services),
    files = size(m.files),
    core = size(m.core)
  if (
    !total ||
    available === null ||
    free === null ||
    cache === null ||
    services === null ||
    files === null ||
    core === null ||
    Math.max(available, free, cache, services, files, core) > total
  )
    return null
  const details: [string, number][] = []
  for (const [key, label] of [
    ['buffers', 'Buffers'],
    ['cached', 'Cached pages'],
    ['slab', 'Kernel objects'],
    ['sreclaim', 'Reclaimable'],
    ['sunreclaim', 'Non-reclaimable'],
  ]) {
    const value = size(m[key])
    if (value && value <= total) details.push([label, value])
  }
  const swap = size(m.swap_total),
    unused = size(m.swap_free)
  if (swap && unused !== null && unused <= swap) details.push(['Swap used', swap - unused])
  return { total, available, free, cache, services, files, core, details }
}

export function processSummary(id: string, count: number | null, listed: number) {
  if (id === 'net') return 'The router handles packets directly. Its memory use is included in Core system.'
  if (!listed) return 'No processes were listed for this service.'
  if (count !== null && Number.isSafeInteger(count) && count > listed)
    return 'Showing the busiest ' + listed + ' of ' + count + ' processes.'
  return listed === 1 ? '1 process' : listed + ' processes'
}
