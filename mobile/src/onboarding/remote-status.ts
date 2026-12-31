type Service = {
  state?: string
  version?: string
  installed?: boolean
  running?: boolean
  name?: string
  ip4?: string
  ip6?: string
  rss_kb?: number
  connections?: number
}

function parseService(raw: unknown): Service {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const data = raw as Record<string, unknown>
  const text = (value: unknown) => (typeof value === 'string' && value.length > 0 ? value : undefined)
  const bool = (value: unknown) => (typeof value === 'boolean' ? value : undefined)
  const count = (value: unknown) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
  return {
    installed: bool(data.installed),
    running: bool(data.running),
    state: text(data.state),
    version: text(data.version),
    name: text(data.name),
    ip4: text(data.ip4),
    ip6: text(data.ip6),
    rss_kb: count(data.rss_kb),
    connections: count(data.connections),
  }
}

export function readServices(raw: unknown) {
  if (!raw || typeof raw !== 'object') throw Error('The router returned no service details.')
  const response = raw as Record<string, unknown>
  return { tailscale: parseService(response.tailscale), cloudflare: parseService(response.cloudflare) }
}
export type Services = ReturnType<typeof readServices>

// op=remote reports process and transport state. It cannot verify a tunnel's
// authentication policy. Never describe a running tunnel as protected here.
export function serviceState(service: Service) {
  if (service.installed === false) return 'Not installed'
  if (service.running === false) return 'Off'
  switch (service.state) {
    case 'NeedsLogin':
      return 'Sign-in needed'
    case 'NeedsMachineAuth':
      return 'Waiting for approval'
    case 'Stopped':
      return 'Off'
    case 'Starting':
      return 'Starting'
    case 'Running':
      return 'Connected'
  }
  if (service.connections === 0) return 'No connections'
  if (service.running) return 'Running'
  return 'Unknown'
}
