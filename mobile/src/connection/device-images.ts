import { iconUri, validIcon } from '../admin/device-edit.ts'
import type { createTransport, Via } from '../transport/index.ts'

// Match K.device_icon and the aggregate limit in actions.lua. Only the router's
// 48 × 48 PNG format can become an image source, never a URL from the response.
function parseImages(data: unknown) {
  const images = new Map<string, string>()
  const icons = data && typeof data === 'object' && 'icons' in data ? data.icons : null
  if (!icons || typeof icons !== 'object' || Array.isArray(icons)) return images
  let remaining = 256 * 1024
  for (const [mac, png] of Object.entries(icons)) {
    if (!/^([a-f\d]{2}:){5}[a-f\d]{2}$/i.test(mac) || typeof png !== 'string' || !validIcon(png)) continue
    remaining -= png.length
    if (remaining < 0) break
    images.set(mac.toLowerCase(), iconUri(png))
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

  // Reuse the session's successful poll as a clock. No background timer and
  // no reads when the last device row has left the screen.
  let nextRefresh = 0
  async function load() {
    if (!via || request || (images && Date.now() < nextRefresh) || !listeners.size) return
    const controller = new AbortController()
    request = controller
    const data = await query(via, 'device_icons', {}, controller.signal).catch(() => null)
    if (controller.signal.aborted) return
    request = undefined
    nextRefresh = Date.now() + 60_000
    if (data == null && images) return
    const next = parseImages(data)
    const changed =
      (images?.size ?? 0) !== next.size || [...next].some(([mac, uri]) => images?.get(mac) !== uri)
    images = next
    if (changed) listeners.forEach((listener) => listener())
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
      if (route === via) return void load()
      cancel()
      via = route
      const changed = images?.size
      images = undefined
      if (changed) listeners.forEach((listener) => listener())
      void load()
    },
  }
}
