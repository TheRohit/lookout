import { captureBytes, captureMime } from './capture.ts'
import { parseUpdate } from '../admin/reports.ts'
import type { Via } from './profile.ts'
import {
  type Command,
  type Query,
  type Policy,
  commandPolicy,
  queryPolicy,
  accept,
  RequestError,
  Unconfirmed,
  errors,
  unavailable,
  readOnly,
} from './operations.ts'
import { exchange, ExchangeError, type ClientOptions } from './exchange.ts'
export { isUnconfirmed, type Command, type Query } from './operations.ts'

// The active state route is the only authority for dashboard requests. Never
// automatically resend a POST, even to another address of the same router.
export function dashboard(
  options: ClientOptions,
  paired: boolean,
  current: (via: Via) => string | undefined,
  cookie: (origin: string) => string,
) {
  let saving = false
  let scope = new AbortController()
  function reset() {
    scope.abort()
    scope = new AbortController()
  }
  async function request(
    via: Via,
    policy: Policy,
    params: URLSearchParams,
    signal?: AbortSignal,
    command?: Command,
  ) {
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
    // Cloud history can be queued while the collector reads the configured destination.
    const { binary, queued: queuedRead } = policy
    const timeout = binary ? 120000 : command || queuedRead ? 80000 : 20000
    try {
      return await exchange(
        {
          via,
          origin,
          client: options,
          cookie: cookie(origin),
          signal,
          timeout,
          reset: scope.signal,
          current: () => current(via) === origin,
          binary: binary ? captureMime : undefined,
        },
        async ({ send, check, pause }) => {
          const body = command && JSON.stringify(command.body, (_k, v) => (v === null ? undefined : v))
          let path = policy.path ?? '/api/x?' + params
          let job: string | undefined
          let jobSeen = false
          for (let attempt = 0; attempt <= 40; attempt++) {
            const { response, data } = await send(path, attempt === 0 ? body : undefined)
            const { status } = response
            if (binary) {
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
                if (error instanceof ExchangeError) throw error
                throw new RequestError('The capture is incomplete or invalid. Try downloading it again.')
              }
            }
            if (job) {
              // The collector can take a moment to create a job after acknowledging it.
              if (!jobSeen && status === 404 && attempt < 40) {
                await pause(1500)
                continue
              }
              jobSeen = true
              if (status !== 200 || data?.id !== job || typeof data.done !== 'boolean')
                throw new Unconfirmed()
              if (data.done) {
                if (data.ok !== true)
                  throw new RequestError(
                    policy.job === 'remote'
                      ? 'The router couldn’t complete the change. Check the remote service status.'
                      : 'The router couldn’t complete the VPN change. Check the connection status.',
                  )
                return { ok: true }
              }
              if (data.auth_url || data.needs_url)
                throw new RequestError('Open Remote access on the dashboard to finish signing in.')
              await pause(1500)
              continue
            }
            if (
              status === 202 &&
              policy.job &&
              !data?.error &&
              typeof data?.job === 'string' &&
              /^[a-z0-9-]{1,64}$/i.test(data.job)
            ) {
              job = data.job
              path = '/api/remote/job?id=' + job
              continue
            }
            if (
              status === 202 &&
              (command || queuedRead) &&
              typeof data?.queued === 'string' &&
              /^[a-z0-9-]{1,64}$/i.test(data.queued)
            ) {
              path = '/api/x?' + new URLSearchParams({ op: 'result', id: data.queued })
              await pause(1500)
              continue
            }
            return accept(policy, !!command, status, data)
          }
          throw new Unconfirmed()
        },
      )
    } catch (error) {
      if (error instanceof RequestError) throw error
      if (error instanceof ExchangeError) {
        if (error.code === 'access' || error.code === 'invalid')
          throw new RequestError('Sign in to the dashboard again.')
        if (!command && error.code === 'aborted') throw new RequestError(unavailable)
      }
      throw command ? new Unconfirmed() : new RequestError('Couldn’t reach the dashboard.')
    }
  }
  async function query(via: Via, op: Query, params: Record<string, string>, signal: AbortSignal) {
    if (Object.keys(params).some((name) => name.toLowerCase() === 'op')) throw new RequestError(unavailable)
    return request(via, queryPolicy(op), new URLSearchParams({ op, ...params }), signal)
  }
  async function command(via: Via, action: Command) {
    const policy = commandPolicy(action.op)
    if (policy.job === 'remote' && via !== 'local')
      throw new RequestError('Connect locally to manage remote services.')
    if (saving) throw new RequestError(errors.busy)
    saving = true
    try {
      if (action.op === 'update_install') {
        const report = parseUpdate(
          await request(via, queryPolicy('update'), new URLSearchParams({ op: 'update' })),
        )
        if (!report.canInstall || report.latest !== action.version)
          throw new RequestError('Check for updates again before installing.')
      }
      return await request(via, policy, new URLSearchParams({ op: action.op }), undefined, action)
    } finally {
      saving = false
    }
  }
  return { reset, command, query }
}
