export const captureMime = 'application/vnd.tcpdump.pcap'
// actions.lua limits tcpdump to 30,000 records with a 256-byte snapshot.
const limit = 24 + 30000 * (16 + 256)

export async function captureBytes(
  response: Pick<Response, 'status' | 'headers'> & Partial<Pick<Response, 'body'>>,
  check: () => void,
) {
  const invalid = new Error('Capture unavailable')
  const length = Number(response.headers.get('content-length'))
  if (
    response.status !== 200 ||
    response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== captureMime ||
    length > limit ||
    !response.body
  )
    throw invalid
  const reader = response.body.getReader()
  const blocks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const part = await reader.read()
      check()
      if (part.done) break
      size += part.value.length
      if (size > limit) throw invalid
      blocks.push(part.value)
    }
  } catch (error) {
    await reader.cancel().catch(() => {})
    throw error
  } finally {
    reader.releaseLock()
  }
  if (size < 24 || (length && length !== size)) throw invalid
  const data = new Uint8Array(size)
  let offset = 0
  for (const block of blocks) {
    data.set(block, offset)
    offset += block.length
  }
  const view = new DataView(data.buffer)
  const magic = view.getUint32(0)
  const little = magic === 0xd4c3b2a1 || magic === 0x4d3cb2a1
  if (!little && magic !== 0xa1b2c3d4 && magic !== 0xa1b23c4d) throw invalid
  // A newer capture can replace a file while it is being downloaded.
  for (let i = 24; i < size;) {
    if (i + 16 > size) throw invalid
    const n = view.getUint32(i + 8, little)
    if (n > 256 || i + 16 + n > size) throw invalid
    i += 16 + n
  }
  return data
}

// The router looks up the interface by MAC when a device has only IPv6.
export function captureTarget(mac: string, ip: string | null) {
  return ip && !ip.includes(':') ? { mac, ip } : { mac }
}
