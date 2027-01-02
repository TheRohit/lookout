import { versionPattern } from '../../ota/native.mjs'

export function newerBuild(candidate: string, current: string) {
  const parse = (version: string) => {
    if (!versionPattern.test(version)) throw Error('Invalid mobile version')
    return version.split('.').map(Number)
  }
  const next = parse(candidate)
  const installed = parse(current)
  for (let i = 0; i < next.length; i++) {
    if (next[i] !== installed[i]) return next[i] > installed[i]
  }
  return false
}

// A failed native lookup must leave compatible signed updates usable.
export async function checkNative(
  request: (signal: AbortSignal) => Promise<{ ok: boolean; text(): Promise<string> }>,
  installed: string,
) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10000)
  try {
    const response = await request(controller.signal)
    if (!response.ok) return null
    const version = (await response.text()).trim()
    return { newer: newerBuild(version, installed), version }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
