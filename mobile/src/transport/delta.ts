// docs/schema.md, "Only what changed". Keep a single raw snapshot so that
// entries the collector didn't send, including chart gaps, can be shared.
type Fields = Record<string, unknown>
function record(value: unknown): value is Fields {
  return !!value && typeof value === 'object' && !Array.isArray(value) && !Object.hasOwn(value, '__proto__')
}

export function stateId(doc: Fields) {
  const ts = doc.ts
  const uptime = record(doc.router) && doc.router.uptime_s
  return Number.isSafeInteger(ts) && Number.isSafeInteger(uptime) ? ts + '-' + uptime : undefined
}

// Subpatches change members of an object (link) or existing positions in a
// fixed-length list (flows). Removal or resizing requires a full replacement.
function patchMember(value: unknown, changes: unknown) {
  if (!record(changes)) return null
  if (record(value)) return { ...value, ...changes }
  if (!Array.isArray(value)) return null
  const next = value.slice()
  for (const index of Object.keys(changes)) {
    if (!/^(0|[1-9]\d*)$/.test(index) || +index >= next.length) return null
    next[+index] = changes[index]
  }
  return next
}

function patchList(current: unknown, changes: unknown): Fields[] | null {
  if (!Array.isArray(current) || !record(changes)) return null
  const { set = {}, merge = {}, sub = {}, order } = changes
  if (!record(set) || !record(merge) || !record(sub) || (order !== undefined && !Array.isArray(order)))
    return null

  const byMac = new Map<string, Fields>()
  for (const row of current) {
    if (!record(row) || typeof row.mac !== 'string' || byMac.has(row.mac)) return null
    byMac.set(row.mac, row)
  }
  const next: Fields[] = []
  const seen = new Set<string>()
  for (const mac of order ?? byMac.keys()) {
    if (typeof mac !== 'string' || seen.has(mac)) return null
    seen.add(mac)
    const base = Object.hasOwn(set, mac) ? set[mac] : byMac.get(mac)
    if (!record(base) || base.mac !== mac) return null
    const fields = Object.hasOwn(merge, mac) ? merge[mac] : undefined
    const members = Object.hasOwn(sub, mac) ? sub[mac] : undefined
    if (fields === undefined && members === undefined) {
      next.push(base)
      continue
    }
    if (fields !== undefined && !record(fields)) return null
    const row = { ...base, ...fields }
    if (members !== undefined) {
      if (!record(members)) return null
      for (const key of Object.keys(members)) {
        const updated = patchMember(row[key], members[key])
        if (!updated) return null
        row[key] = updated
      }
    }
    if (row.mac !== mac) return null
    next.push(row)
  }
  for (const part of [set, merge, sub]) for (const mac of Object.keys(part)) if (!seen.has(mac)) return null
  return next
}

export function applyDelta(doc: Fields, delta: unknown): Fields | null {
  if (!record(delta) || delta.delta !== 1 || !delta.from || delta.from !== stateId(doc)) return null
  const { set = {}, merge = {}, lists = {}, del = [] } = delta
  if (!record(set) || !record(merge) || !record(lists) || !Array.isArray(del)) return null
  // Only a full response can identify the viewing phone.
  if (Object.hasOwn(set, 'you') || Object.hasOwn(merge, 'you')) return null
  const next = { ...doc, ...set }
  for (const key of Object.keys(merge)) {
    const old = next[key]
    const changes = merge[key]
    if (!record(old) || !record(changes)) return null
    next[key] = { ...old, ...changes }
  }
  for (const key of Object.keys(lists)) {
    if (key !== 'devices' && key !== 'offline') return null
    const rows = patchList(next[key], lists[key])
    if (!rows) return null
    next[key] = rows
  }
  for (const key of del) {
    if (typeof key !== 'string' || key === 'you') return null
    delete next[key]
  }
  return typeof delta.to === 'string' && stateId(next) === delta.to ? next : null
}

// The viewer's address is added by the API, not the collector. Ask for
// another full document sooner while the router is still learning our MAC.
export function refreshAfter(doc: Fields) {
  return record(doc.you) && doc.you.mac ? 300_000 : 30_000
}
