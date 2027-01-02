export const deviceTypes: Readonly<Record<string, string>>
export function classify(device: {
  mac: string
  host: string | null
  name: string | null
  device_type: string | null
  apps: [string, ...unknown[]][]
  mdns: {
    name: string | null
    model: string | null
    maker: string | null
    category: number | null
    services: string[]
  }
}): { ic: string; brand: string | null }
