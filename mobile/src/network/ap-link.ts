import type { NodeInfo } from '../model/index.ts'
import type { ApVia } from './ap-command.ts'

// How the router reads an access point's devices, from the snapshot's source.
export function apLink(node: Pick<NodeInfo, 'source' | 'via'>): ApVia | null {
  if (node.via) return node.via === 'ping' ? null : node.via
  return node.source === 'ubus'
    ? 'ubus'
    : node.source === 'feed' || node.source === 'lookout'
      ? 'lookout'
      : null
}

const runs: Record<string, string> = {
  openwrt: 'Runs OpenWrt. The router can read its device list after you run a setup command on it.',
  luci: 'Runs OpenWrt, but its device list isn’t available over the web. Install Lookout on it instead.',
  https: 'Its settings page is HTTPS only, so the router can’t read its device list.',
  other: 'It has a settings page, but not one the router can read devices from.',
  none: 'No settings page answered at this address. The router can still check that it’s online.',
}
export type Probe = {
  runs: string
  text: string
  canShare: boolean
  canInstall: boolean
}
export function parseProbe(result: unknown): Probe | null {
  const value = result && typeof result === 'object' && 'runs' in result ? result.runs : null
  if (typeof value !== 'string' || !Object.hasOwn(runs, value)) return null
  return {
    runs: value,
    text: runs[value],
    canShare: value === 'openwrt',
    canInstall: value === 'openwrt' || value === 'luci',
  }
}

// Setup and removal commands carry a secret or its hash. Keep them in screen
// state only: never in storage, logs, the clipboard or navigation params.
const shell = /^[\x20-\x7e\n]{1,8192}$/
export function parseCommand(result: unknown, field: 'command' | 'removal'): string | null {
  if (!result || typeof result !== 'object' || !(field in result)) return null
  const value = (result as Record<string, unknown>)[field]
  return typeof value === 'string' && shell.test(value) && value.trim() ? value : null
}

// A system confirmation dialog can blur the Android window before a command
// is sent. Only invalidate a reply for changes since the actual submission.
export function protectReply(epoch: () => number, active: () => boolean, show?: (reply: unknown) => void) {
  let token: number | undefined
  return {
    onStart() {
      token = epoch()
    },
    onSuccess(reply: unknown) {
      if (token === epoch() && active()) show?.(reply)
    },
  }
}
