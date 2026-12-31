import type { createTransport, Via } from '../transport/index.ts'

// Match K.device_icon and the aggregate limit in actions.lua. Only the router's
// 48 × 48 PNG format can become an image source, never a URL from the response.
function parseImages(data: unknown) {
  const images = new Map<string, string>()
  const icons = data && typeof data === 'object' && 'icons' in data ? data.icons : null
  if (!icons || typeof icons !== 'object' || Array.isArray(icons)) return images
  let remaining = 256 * 1024
  for (const [mac, png] of Object.entries(icons)) {
    if (
      !/^([a-f\d]{2}:){5}[a-f\d]{2}$/i.test(mac) ||
      typeof png !== 'string' ||
      png.length < 80 ||
      png.length > 13312 ||
      png.length % 4 !== 0 ||
      !/^iVBORw0KGgoAAAANSUhEUgAAADAAAAAw[\w-]+={0,2}$/.test(png)
    )
      continue
    remaining -= png.length
    if (remaining < 0) break
    images.set(mac.toLowerCase(), 'data:image/png;base64,' + png.replace(/-/g, '+').replace(/_/g, '/'))
  }
  return images
}

// One in-memory collection per connected route, separate from live readings.
// An empty response or an older router without this endpoint keeps the defaults.
export function deviceImages(query: ReturnType<typeof createTransport>['query']) {
  const listeners = new Set<() => void>()
  let via: Via | undefined
  let request: AbortController | undefined
  let images: Map<string, string> | undefined

  async function load() {
    if (!via || request || images || !listeners.size) return
    const controller = new AbortController()
    request = controller
    const data = await query(via, 'device_icons', {}, controller.signal).catch(() => null)
    if (controller.signal.aborted) return
    request = undefined
    images = parseImages(data)
    if (images.size) listeners.forEach((listener) => listener())
  }

  function cancel() {
    request?.abort()
    request = undefined
  }

  return {
    get: (mac: string) => images?.get(mac.toLowerCase()),
    subscribe(listener: () => void) {
      listeners.add(listener)
      void load()
      return () => {
        listeners.delete(listener)
        if (!listeners.size) cancel()
      }
    },
    connect(route?: Via) {
      if (route === via) return
      cancel()
      via = route
      const changed = images?.size
      images = undefined
      if (changed) listeners.forEach((listener) => listener())
      void load()
    },
  }
}
