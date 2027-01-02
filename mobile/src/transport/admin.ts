import { settingsWrites, settingsErrors, type SettingsCommand } from '../admin/settings-command.ts'
import { captureBytes, captureMime } from './capture.ts'
import { syncWrites, syncErrors, type SyncCommand } from '../admin/sync-command.ts'
import { vpnWrites, vpnErrors, type VpnCommand } from '../admin/vpn-command.ts'
import { channelWrites, channelErrors, type ChannelCommand } from '../network/channel-command.ts'
import { parseUpdate } from '../admin/reports.ts'
import { apWrites, apErrors, type ApCommand } from '../network/ap-command.ts'
import type { Via } from './index.ts'

const reads = [
  'remote_status',
  'channels',
  'device_icons',
  'pcap',
  'wifi',
  'day',
  'sync',
  'remote',
  'doctor',
  'ins',
  'perf',
  'history',
  'ins_archive',
  'update',
] as const
export type Query = (typeof reads)[number]
export type Command =
  | { op: 'remote_connect' | 'remote_disconnect'; body: { kind: 'tailscale' | 'cloudflare' } }
  | { op: 'remote_verify'; body: { kind: 'cloudflare' } }
  | SettingsCommand
  | { op: 'capture'; via: Via; body: { mac: string; ip?: string } }
  | ApCommand
  | VpnCommand
  | SyncCommand
  | ChannelCommand
  | { op: 'geo_update' | 'mobile_invite'; body: Record<string, never> }
  | { op: 'dns_provider'; body: { provider: 'google' | 'cloudflare' | 'isp' } }
  | { op: 'erase_history'; body: { mac: string } }
  | { op: 'rename'; body: { mac: string; name: string; device_type?: string; icon?: string } }
  | { op: 'block' | 'unblock'; body: { mac: string } }
  | { op: 'device_privacy'; body: { mac: string; enabled: boolean } }
  | { op: 'vpn_device'; body: { mac: string; via?: string } }
  | { op: 'features'; body: { performance?: boolean; per_device_domains?: boolean; update_check?: boolean } }
  | { op: 'update_check'; body: Record<string, never> }
  | { op: 'update_install'; version: string; body: Record<string, never> }
  | { op: 'adblock'; body: { on: boolean } }
  | { op: 'adblock_update' | 'mobile_revoke'; body: Record<string, never> }
  | { op: 'adblock_allow'; body: { domain: string; allow: boolean } }
  | { op: 'adblock_deny'; body: { domain: string; block: boolean } }
  | {
      op: 'wifi_save'
      body: {
        room: string
        band: string
        sig: number
        link: number | null
        rt: number | null
        dev: string
        node?: string
      }
    }
  | { op: 'wifi_del'; body: { room: string } }

const servicePaths = {
  remote_connect: 'connect',
  remote_disconnect: 'disconnect',
  remote_verify: 'verify',
} as const

const writes: Record<Command['op'], true> = {
  ...apWrites,
  ...settingsWrites,
  capture: true,
  ...vpnWrites,
  ...syncWrites,
  ...channelWrites,
  remote_connect: true,
  remote_disconnect: true,
  remote_verify: true,
  mobile_invite: true,
  geo_update: true,
  dns_provider: true,
  erase_history: true,
  mobile_revoke: true,
  rename: true,
  block: true,
  unblock: true,
  device_privacy: true,
  vpn_device: true,
  features: true,
  update_check: true,
  update_install: true,
  adblock: true,
  adblock_update: true,
  adblock_allow: true,
  adblock_deny: true,
  wifi_save: true,
  wifi_del: true,
}
type Request = {
  headers: Record<string, string>
  method?: 'GET' | 'POST'
  body?: string
  signal: AbortSignal
  credentials: 'omit'
  redirect: 'manual'
}
export type ClientOptions = {
  fetch: (
    url: string,
    init: Request,
  ) => Promise<Pick<Response, 'status' | 'headers' | 'json'> & Partial<Pick<Response, 'body'>>>
  getAccessToken?: (origin: string) => Promise<string | null>
}

const uncertain = 'Couldn’t confirm the change. Check the router before trying again.'
const unavailable = 'Refresh the network and wait for a current reading.'
const readOnly = 'A dashboard key is required for this action.'
const errors: Record<string, string> = {
  geo_unpublished: 'A verified map download isn’t available yet.',
  geo_failed: 'Couldn’t download map data. Check the router’s connection and free space.',
  dns_write: 'Couldn’t save the DNS provider. Check the router’s DNS settings.',
  erase_days_incomplete: 'Some daily history couldn’t be erased. Check the router before trying again.',
  dns_unsupported: 'DNS is managed outside Lookout.',
  dns_adguard_readonly: 'The current DNS service doesn’t allow changes.',
  erase_incomplete: 'Some history couldn’t be erased. Check the router before trying again.',
  '16 rooms at most': 'Remove a room before adding another.',
  reading: 'Take another signal reading.',
  device_icon: 'Choose another image for this device.',
  device_type: 'This router doesn’t recognize that device type.',
  icons_full: 'Remove another custom device icon to make room on this router.',
  busy: 'Another change is in progress.',
  update_failed: 'The router couldn’t check for updates. Try again later.',
  update_running: 'An update is already in progress.',
  update_no_update: 'This router already runs the latest release.',
  update_kind: 'This installation needs to be updated manually.',
  update_setup: 'Finish setting up Lookout before updating.',
  update_dev: 'Development builds cannot update automatically.',
  update_spawn: 'The router couldn’t start the installer.',
  vpn_not_ready: 'Finish setting up this connection in VPN before routing devices through it.',
  vpn_gone: 'This VPN connection was removed. Refresh the network and choose another.',
  vpn_full: 'Remove a device from VPN before assigning another.',
  vpn_unsupported: 'This router does not support VPN routing.',
  key: 'Check your dashboard key.',
  storage_write: 'The router couldn’t save this change. Check its free space.',
  op: 'Update Lookout on your router to use this feature.',
}
class RequestError extends Error {}

export function isUnconfirmed(error: unknown) {
  return error instanceof RequestError && error.message === uncertain
}

// The active state route is the only authority for dashboard requests. Never
// automatically resend a POST, even to another address of the same router.
export function dashboard(
  options: ClientOptions,
  paired: boolean,
  current: (via: Via) => string | undefined,
  cookie: (origin: string) => string,
) {
  let saving = false
  const requests = new Set<AbortController>()
  function reset() {
    for (const controller of requests) controller.abort()
    requests.clear()
  }
  async function request(via: Via, params: URLSearchParams, signal?: AbortSignal, command?: Command) {
    if (paired) throw new RequestError(readOnly)
    const origin = current(via)
    if (!origin || signal?.aborted) throw new RequestError(unavailable)
    if (
      command?.op === 'adguard_connection' &&
      command.body.action === 'connect' &&
      (via !== command.via || !origin.startsWith('https://'))
    )
      throw new RequestError('Use an HTTPS dashboard and check the connection again.')
    if (command?.op === 'capture' && command.via !== via) throw new RequestError(unavailable)
    const binary = !command && params.get('op') === 'pcap'
    const controller = new AbortController()
    const cancel = () => controller.abort()
    signal?.addEventListener('abort', cancel)
    requests.add(controller)
    // Cloud history can be queued while the collector reads the configured destination.
    const queuedRead = !command && params.get('op') === 'history'
    const deadline = setTimeout(cancel, binary ? 120000 : command || queuedRead ? 80000 : 20000)
    const check = () => {
      if (controller.signal.aborted || current(via) !== origin)
        throw new RequestError(command ? uncertain : unavailable)
    }
    try {
      const headers: Record<string, string> = {
        Accept: binary ? captureMime : 'application/json',
        'Cache-Control': 'no-store',
        Cookie: cookie(origin),
      }
      if (via === 'cloudflare') {
        const token = await options.getAccessToken?.(origin)
        if (!token || /\s/.test(token)) throw new RequestError('Sign in to your protected tunnel again.')
        headers.Authorization = 'Bearer ' + token
      }
      const init: Request = { headers, signal: controller.signal, credentials: 'omit', redirect: 'manual' }
      if (command) {
        init.method = 'POST'
        headers['Content-Type'] = 'application/json'
        headers['X-Lookout'] = '1'
        init.body = JSON.stringify(command.body, (_k, v) => (v === null ? undefined : v))
      }
      const service =
        command && Object.hasOwn(servicePaths, command.op)
          ? servicePaths[command.op as keyof typeof servicePaths]
          : null
      let path = service
        ? '/api/remote/' + service
        : params.get('op') === 'remote_status'
          ? '/api/remote/status'
          : '/api/x?' + params
      let job: string | undefined
      let jobSeen = false
      for (let attempt = 0; attempt <= 40; attempt++) {
        check()
        const response = await options.fetch(origin + path, init)
        const { status } = response
        if ((status >= 300 && status < 400) || response.headers.get('content-type')?.includes('text/html')) {
          throw new RequestError('Sign in to the dashboard again.')
        }
        if (binary) {
          check()
          if (status === 401 || status === 403) throw new RequestError('Sign in to the dashboard again.')
          if (status === 404)
            throw new RequestError(
              'No capture is available. Check that the device is active and start a new capture.',
            )
          try {
            const bytes = await captureBytes(response, check)
            check()
            return bytes
          } catch (error) {
            if (error instanceof RequestError) throw error
            throw new RequestError('The capture is incomplete or invalid. Try downloading it again.')
          }
        }
        const data = await response.json().catch(() => null)
        check()
        if (job) {
          // The collector can take a moment to create a job after acknowledging it.
          if (!jobSeen && status === 404 && attempt < 40) {
            await new Promise((resolve) => setTimeout(resolve, 1500))
            continue
          }
          jobSeen = true
          if (status !== 200 || data?.id !== job || typeof data.done !== 'boolean')
            throw new RequestError(uncertain)
          if (data.done) {
            if (data.ok !== true)
              throw new RequestError(
                service
                  ? 'The router couldn’t complete the change. Check the remote service status.'
                  : 'The router couldn’t complete the VPN change. Check the connection status.',
              )
            return { ok: true }
          }
          if (data.auth_url || data.needs_url)
            throw new RequestError('Open Remote access on the dashboard to finish signing in.')
          await new Promise((resolve) => setTimeout(resolve, 1500))
          continue
        }
        if (
          status === 202 &&
          (service || command?.op === 'vpn_job') &&
          !data?.error &&
          typeof data?.job === 'string' &&
          /^[a-z0-9-]{1,64}$/i.test(data.job)
        ) {
          job = data.job
          path = '/api/remote/job?id=' + job
          init.method = 'GET'
          delete init.body
          continue
        }
        if (
          status === 202 &&
          (command || queuedRead) &&
          typeof data?.queued === 'string' &&
          /^[a-z0-9-]{1,64}$/i.test(data.queued)
        ) {
          path = '/api/x?' + new URLSearchParams({ op: 'result', id: data.queued })
          init.method = 'GET'
          delete init.body
          await new Promise((resolve) => setTimeout(resolve, 1500))
          continue
        }
        if (status === 404 && params.get('op') === 'ins' && data?.error === 'no insights yet')
          return { days: {}, out: [] }
        // The router returns the report itself for a manual check. A failed
        // check has both status and error, and can still describe an active job.
        if (
          status === 200 &&
          (command?.op === 'update_check' || (!command && params.get('op') === 'update')) &&
          typeof data?.current === 'string' &&
          typeof data.newer === 'boolean' &&
          typeof data.status === 'string' &&
          (!data.error || data.status === 'error')
        )
          return data as unknown
        if (command && Object.hasOwn(syncWrites, command.op)) {
          if (status === 200 && !data?.error && data?.ok === false) {
            if (command.op === 'sync_test') return data as unknown
            if (command.op === 'sync_apply' && data.need_consent === 'sync_migrate')
              return { ok: false, need_consent: 'sync_migrate' }
          }
          if (status === 400 || data?.ok === false) {
            for (const key of [data?.error, data?.detail]) {
              if (typeof key === 'string' && Object.hasOwn(syncErrors, key))
                throw new RequestError(syncErrors[key])
            }
            throw new RequestError(
              'The router declined the destination settings. Check the address and credentials.',
            )
          }
        }
        if (status !== 200 || !data || typeof data !== 'object' || data.error) {
          if (command && typeof data?.error === 'string') {
            for (const [ops, messages] of [
              [apWrites, apErrors],
              [settingsWrites, settingsErrors],
              [vpnWrites, vpnErrors],
              [channelWrites, channelErrors],
            ] as const) {
              if (Object.hasOwn(ops, command.op) && Object.hasOwn(messages, data.error))
                throw new RequestError(messages[data.error])
            }
          }
          if (typeof data?.error === 'string' && Object.hasOwn(errors, data.error))
            throw new RequestError(errors[data.error])
          if (status === 401 || status === 403) throw new RequestError('Sign in to the dashboard again.')
          if (status === 400) throw new RequestError('The router declined this request. Check your settings.')
          throw new RequestError(command ? uncertain : 'The router could not provide these details.')
        }
        if (command?.op === 'mobile_invite') {
          if (typeof data.code !== 'string' || !/^[a-f0-9]{32}$/.test(data.code))
            throw new RequestError(uncertain)
          return { code: data.code }
        }
        if (command?.op === 'update_check') throw new RequestError(errors.update_failed)
        if (command?.op === 'update_install' && (typeof data.id !== 'string' || !data.id))
          throw new RequestError(uncertain)
        if (
          command &&
          !(command.op === 'wifi_save' || command.op === 'wifi_del' ? data.rooms != null : data.ok === true)
        )
          throw new RequestError(uncertain)
        return data as unknown
      }
      throw new RequestError(uncertain)
    } catch (error) {
      if (error instanceof RequestError) throw error
      throw new RequestError(command ? uncertain : 'Couldn’t reach the dashboard.')
    } finally {
      clearTimeout(deadline)
      signal?.removeEventListener('abort', cancel)
      requests.delete(controller)
    }
  }
  async function query(via: Via, op: Query, params: Record<string, string>, signal: AbortSignal) {
    if (!reads.includes(op) || Object.keys(params).some((name) => name.toLowerCase() === 'op'))
      throw new RequestError(unavailable)
    return request(via, new URLSearchParams({ op, ...params }), signal)
  }
  async function command(via: Via, action: Command) {
    // A remote connection must never be used to turn off its own access path.
    if (Object.hasOwn(servicePaths, action.op) && via !== 'local')
      throw new RequestError('Connect locally to manage remote services.')
    if (saving) throw new RequestError(errors.busy)
    if (!Object.hasOwn(writes, action.op)) throw new RequestError(unavailable)
    saving = true
    try {
      // The router installs the release in its latest report and takes no
      // version argument. Recheck after confirmation, on this exact route.
      if (action.op === 'update_install') {
        const report = parseUpdate(await request(via, new URLSearchParams({ op: 'update' })))
        if (!report.canInstall || report.latest !== action.version)
          throw new RequestError('Check for updates again before installing.')
      }
      return await request(via, new URLSearchParams({ op: action.op }), undefined, action)
    } finally {
      saving = false
    }
  }
  return { reset, command, query }
}
