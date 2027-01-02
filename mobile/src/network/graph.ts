import type { Snapshot, NodeInfo } from '@/model'

export function branches(d: Snapshot) {
  const root = d.nodes.find((node) => node.self) ?? {
    id: 'self',
    name: d.router.name,
    model: d.router.model,
    self: true,
    ip: null,
    firmware: d.performance.firmware,
    uptimeSeconds: d.router.uptimeSeconds,
    parent: null,
    parentPort: null,
    ports: [],
    state: 'ok',
    latencyMs: null,
    lastOk: null,
  }
  const ordered: { node: NodeInfo; depth: number; parent: NodeInfo | null }[] = []
  const seen = new Set<string>()
  function visit(node: NodeInfo, depth: number, parent: NodeInfo | null) {
    if (seen.has(node.id)) return
    seen.add(node.id)
    ordered.push({ node, depth, parent })
    for (const child of d.nodes) {
      if (!child.self && (child.parent === node.id || (!child.parent && node.self)))
        visit(child, depth + 1, node)
    }
  }
  visit(root, 0, null)
  // A stale or cyclic parent reference cannot make a whole branch disappear.
  for (const node of d.nodes) if (!seen.has(node.id)) visit(node, 0, null)
  return ordered.map((row) => ({
    ...row,
    devices: d.devices.filter((device) =>
      device.node ? device.node === row.node.id : row.node.self && device.link !== 'unknown',
    ),
    radios: d.radios.filter((r) => (r.node ? r.node === row.node.id : row.node.self)),
  }))
}
export const stateName = (value: string) => {
  const values: Record<string, string> = {
    ok: 'Online',
    down: 'Offline',
    stale: 'Last known devices',
    auth: 'Sign in again',
    setup: 'Setup needed',
    moved: 'Address changed',
    wrong_key: 'Verify identity',
    no_ssh: 'Private link unavailable',
    invalid: 'Unreadable response',
    old: 'Update access point',
    newer: 'Update router',
    unknown: 'Awaiting reply',
    up: 'Connected',
    disabled: 'Off',
    https_only: 'Secure address required',
  }
  return Object.hasOwn(values, value) ? values[value] : value.replaceAll('_', ' ')
}

// Radio IDs are scoped to a node. Group clients once rather than scanning
// the entire device list again for every access point and radio.
export function groupRadios(radios: Snapshot['radios'], clients: Snapshot['devices']) {
  type Slots = Map<string, Snapshot['devices'] | null>
  function group() {
    return { radios: [] as Snapshot['radios'], byId: new Map() as Slots, byBand: new Map() as Slots }
  }
  const groups = new Map<string | null, ReturnType<typeof group>>()
  for (const radio of radios) {
    const entry = groups.get(radio.node) ?? group()
    groups.set(radio.node, entry)
    const rows: Snapshot['devices'] = []
    entry.radios.push(radio)
    entry.byId.set(radio.id, rows)
    // A missing radio ID only has a safe fallback on a single-radio band.
    if (radio.band) entry.byBand.set(radio.band, entry.byBand.has(radio.band) ? null : rows)
  }
  for (const client of clients) {
    if (client.link !== 'wifi') continue
    const group = groups.get(client.node)
    if (!group) continue
    const list = client.radio
      ? group.byId.get(client.radio)
      : client.band
        ? group.byBand.get(client.band)
        : null
    list?.push(client)
  }
  return groups
}
