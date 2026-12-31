import { parseUpdate } from '../admin/reports.ts'
import { apWrites, apErrors, type ApCommand } from '../network/ap-command.ts'
import type { Via } from './index.ts'

const reads = [
  'channels',
  'device_icons',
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
  | ApCommand
  | { op: 'rename'; body: { mac: string; name: string } }
  | { op: 'block' | 'unblock'; body: { mac: string } }
  | { op: 'device_privacy'; body: { mac: string; enabled: boolean } }
  | { op: 'vpn_device'; body: { mac: string; via?: string } }
  | { op: 'features'; body: { per_device_domains?: boolean; update_check?: boolean } }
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

const writes: Record<Command['op'], true> = {
  ...apWrites,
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
  fetch: (url: string, init: Request) => Promise<Pick<Response, 'status' | 'headers' | 'json'>>
  getAccessToken?: (origin: string) => Promise<string | null>
}

const uncertain = 'Couldn’t confirm the change. Check the router before trying again.'
const unavailable = 'Refresh the network and wait for a current reading.'
const readOnly = 'A dashboard key is required for this action.'
const errors: Record<string, string> = {
  '16 rooms at most': 'Remove a room before adding another.',
  reading: 'Take another signal reading.',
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
    const controller = new AbortController()
    const cancel = () => controller.abort()
    signal?.addEventListener('abort', cancel)
    requests.add(controller)
    const deadline = setTimeout(cancel, command ? 80000 : 20000)
    const check = () => {
      if (controller.signal.aborted || current(via) !== origin)
        throw new RequestError(command ? uncertain : unavailable)
    }
    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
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
      for (let attempt = 0; attempt <= 40; attempt++) {
        check()
        const response = await options.fetch(origin + '/api/x?' + params.toString(), init)
        const { status } = response
        if ((status >= 300 && status < 400) || response.headers.get('content-type')?.includes('text/html')) {
          throw new RequestError('Sign in to the dashboard again.')
        }
        const data = await response.json().catch(() => null)
        check()
        if (
          status === 202 &&
          command &&
          typeof data?.queued === 'string' &&
          /^[a-z0-9-]{1,64}$/i.test(data.queued)
        ) {
          params = new URLSearchParams({ op: 'result', id: data.queued })
          init.method = 'GET'
          delete init.body
          await new Promise((resolve) => setTimeout(resolve, 1500))
          continue
        }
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
        if (status !== 200 || !data || typeof data !== 'object' || data.error) {
          if (
            command &&
            Object.hasOwn(apWrites, command.op) &&
            typeof data?.error === 'string' &&
            Object.hasOwn(apErrors, data.error)
          )
            throw new RequestError(apErrors[data.error])
          if (typeof data?.error === 'string' && Object.hasOwn(errors, data.error))
            throw new RequestError(errors[data.error])
          if (status === 401 || status === 403) throw new RequestError('Sign in to the dashboard again.')
          if (status === 400) throw new RequestError('The router declined this request. Check your settings.')
          throw new RequestError(command ? uncertain : 'The router could not provide these details.')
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
