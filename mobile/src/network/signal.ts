import type { Device } from '../model/index.ts'

export function weakClients(devices: Device[]) {
  return devices.filter(
    (device) => device.link === 'wifi' && device.signalDbm != null && device.signalDbm < -67,
  )
}
