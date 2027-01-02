import type { Device } from '../model/index.ts'
import { deviceTypes } from '../model/web-identity.js'
import type { Command } from '../transport/admin.ts'

type Rename = Extract<Command, { op: 'rename' }>
type Draft = { name: string; type: string; icon?: string }

export function validName(name: string) {
  return !/[<>"\x00-\x1f\x7f]/.test(name) && new TextEncoder().encode(name).length <= 40
}

export function deviceEdit(device: Device, draft: Draft): Rename | undefined {
  const name = draft.name.trim()
  if (!validName(name)) return
  // The router always writes name, even when only the icon changes. An automatic name must stay blank.
  const body: Rename['body'] = { mac: device.mac, name }
  if (!device.private) {
    if (draft.type !== (device.customType ?? 'auto')) {
      if (draft.type !== 'auto' && !Object.hasOwn(deviceTypes, draft.type)) return
      body.device_type = draft.type
    }
    if (draft.icon !== undefined) {
      if (draft.icon && !validIcon(draft.icon)) return
      body.icon = draft.icon
    }
  }
  if (name === device.customName && body.device_type === undefined && body.icon === undefined) return
  return { op: 'rename', body }
}

// The spool accepts one 48 × 48 PNG in URL-safe base64 including padding.
export function validIcon(png: string) {
  return (
    png.length >= 80 &&
    png.length <= 13312 &&
    png.length % 4 === 0 &&
    /^iVBORw0KGgoAAAANSUhEUgAAADAAAAAw[\w-]+={0,2}$/.test(png)
  )
}

export function encodeIcon(base64: string) {
  const png = base64.replace(/\+/g, '-').replace(/\//g, '_')
  if (!validIcon(png)) throw new Error('Invalid device icon')
  return png
}

export function iconUri(png: string) {
  return 'data:image/png;base64,' + png.replace(/-/g, '+').replace(/_/g, '/')
}
