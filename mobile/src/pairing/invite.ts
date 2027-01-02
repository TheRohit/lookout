import qrCode from 'qrcode-generator'
import { parsePairing } from './pair.ts'
import type { Via } from '../transport/index.ts'

// Encode only the current origin and the ephemeral, read-only invitation.
// Never serialize a stored profile, route token or dashboard key.
export function invitationGraphic(via: Via, origin: string, result: unknown) {
  const code = (result as { code?: unknown } | null)?.code
  const invitation = parsePairing(JSON.stringify({ lookout: 1, via, origin, code }))
  const qr = qrCode(0, 'M')
  qr.addData(JSON.stringify(invitation))
  qr.make()
  const n = qr.getModuleCount()
  let path = ''
  // One path for the whole code, with a four-module quiet zone.
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!qr.isDark(y, x)) continue
      const left = x
      while (x + 1 < n && qr.isDark(y, x + 1)) x++
      path += 'M' + (left + 4) + ' ' + (y + 4) + 'h' + (x - left + 1) + 'v1H' + (left + 4) + 'Z'
    }
  }
  return { path, size: n + 8 }
}
