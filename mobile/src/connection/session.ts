import { commandPolicy, isUnconfirmed } from '../transport/operations.ts'
import { mergeLog, routerWindow, type LogEvent } from '../network/events-log.ts'
import { withUploads } from './samples.ts'
import { deviceImages } from './device-images.ts'
import { parseState, type Snapshot } from '../model/index.ts'
import {
  retryDelay,
  TransportError,
  type Via,
  type Command,
  type Query,
  type createTransport,
} from '../transport/index.ts'

// Stable across ordinary polls, unique even if the same route comes back.
let nextScope = 0

export type Reading = {
  scope?: number
  activity?: readonly LogEvent[]
  snapshot?: Snapshot
  via?: Via
  error?: TransportError
  stale?: boolean
  refreshing?: boolean
}

function fresh(reading: Reading) {
  return reading.snapshot && reading.via && !reading.error && !reading.stale && !reading.refreshing
}

type Client = ReturnType<typeof createTransport>

// A single reader owns the timer, revision and abort controller for all visible views.
// Network notifications can overtake both the initial network lookup and a state request.
export class Session {
  readonly images?: ReturnType<typeof deviceImages>
  private timer?: ReturnType<typeof setTimeout>
  private request?: AbortController
  private polling?: Promise<void>
  private erasing?: symbol
  private active = false
  private http = false
  private failures = 0
  private wifi = false
  private connected = true
  private reading: Reading = {}

  private client: Client
  private publish: (value: Reading) => void
  constructor(client: Client, publish: (value: Reading) => void) {
    this.client = client
    this.publish = publish
    if (!client.paired) this.images = deviceImages(client.query)
  }

  private invalidate() {
    if (this.reading.scope !== undefined) {
      this.reading = { ...this.reading, scope: undefined }
      this.publish(this.reading)
    }
  }

  private cancel() {
    this.invalidate()
    clearTimeout(this.timer)
    this.request?.abort()
    this.request = undefined
    this.polling = undefined
    this.images?.connect(undefined)
    if (this.erasing) {
      this.erasing = undefined
      this.reading = {}
      this.publish(this.reading)
    }
  }

  pause() {
    this.active = false
    this.http = false
    this.cancel()
    this.client.reset()
  }

  private connectedRoute(erase?: symbol) {
    const { via, scope } = this.reading
    // Only an erase already draining its final poll may use a retired scope.
    const allowed = erase === this.erasing && (erase ? fresh(this.reading) : scope)
    if (!this.active || !this.connected || !via || !allowed) {
      throw new Error('Wait for a fresh reading from this router and try again.')
    }
    return via
  }

  async query(op: Query, params: Record<string, string>, signal: AbortSignal) {
    const { scope } = this.reading
    const result = await this.client.query(this.connectedRoute(), op, params, signal)
    if (signal.aborted || scope !== this.reading.scope) {
      throw Error('The connection changed. Reload this report.')
    }
    return result
  }

  async command(action: Command) {
    const via = this.connectedRoute()
    // Even a partial erase may have removed local files. Never retain the
    // previous reading after a history request, including on timeout.
    const { effect } = commandPolicy(action.op)
    if (effect === 'erase') {
      // The router removes state.json before it acknowledges a reset. A
      // poll at that point would see a 503 and abort the pending POST.
      // Drain a read already in progress, since aborting it invalidates
      // the authenticated route. Never follow a route change to erase.
      const erase = (this.erasing = Symbol())
      this.invalidate()
      clearTimeout(this.timer)
      try {
        if (this.polling) await this.polling
        if (this.connectedRoute(erase) !== via) throw new Error('The connection changed. Try again.')
        return await this.client.command(via, action)
      } finally {
        // A lifecycle change cancels this operation and owns the next read.
        if (this.erasing === erase) {
          this.erasing = undefined
          this.reading = {}
          this.refresh()
        }
      }
    }
    if ('via' in action && action.via !== via)
      throw new Error('The connection changed. Check the server again.')
    const scope = this.reading.scope
    const result = await this.client.command(via, action).catch((error) => {
      if (effect !== 'none' && isUnconfirmed(error) && this.reading.scope === scope) this.refresh()
      throw error
    })
    // A consent challenge has not committed the command yet.
    if (
      effect !== 'none' &&
      this.active &&
      this.reading.scope === scope &&
      !(result && typeof result === 'object' && 'need_consent' in result)
    )
      this.refresh()
    return result
  }

  resume(wifi: boolean, connected: boolean) {
    this.cancel()
    this.client.reset()
    this.failures = 0
    this.http = false
    this.wifi = wifi
    this.connected = connected
    this.active = true
    this.startPoll()
  }

  refresh(confirm = false) {
    if (!this.active || this.erasing) return
    if (confirm && this.wifi) this.http = true
    this.cancel()
    this.client.reset()
    this.update({ refreshing: true })
    this.startPoll(true)
  }

  private update(change: Reading) {
    const next = { ...this.reading, ...change }
    next.scope =
      fresh(next) && !this.erasing
        ? ((next.via === this.reading.via ? this.reading.scope : undefined) ?? ++nextScope)
        : undefined
    this.reading = next
    this.publish(this.reading)
  }

  private startPoll(force = false) {
    if (this.active && !this.erasing) this.polling = this.poll(force)
  }

  private async poll(force: boolean) {
    const controller = new AbortController()
    this.request = controller
    const { signal } = controller
    let delay: number
    try {
      if (!this.connected) throw new TransportError('offline')
      const result = await this.client.state({ signal, wifi: this.wifi, allowHttp: this.http, force })
      if (signal.aborted) return
      if (result.via !== 'local') this.http = false
      const snapshot = result.raw
        ? withUploads(parseState(result.raw), this.reading.snapshot)
        : this.reading.snapshot
      if (!snapshot) throw new TransportError('invalid')
      this.failures = 0
      this.images?.connect(result.stale ? undefined : result.via)
      if (
        !this.reading.scope ||
        result.raw ||
        this.reading.error ||
        this.reading.refreshing ||
        result.stale !== this.reading.stale ||
        result.via !== this.reading.via
      ) {
        // Keep the overflow only while this authenticated reading lives. A
        // revoke, erase or source change clears it with the rest of the state.
        let activity: readonly LogEvent[] = snapshot.events
        if (
          snapshot.events.length >= routerWindow &&
          this.reading.activity &&
          result.via === this.reading.via
        ) {
          const hidden = new Set(
            [...snapshot.devices, ...snapshot.offline].filter((d) => d.private).map((d) => d.mac),
          )
          activity = mergeLog(this.reading.activity, snapshot.events, (who) => hidden.has(who))
        }
        this.update({
          activity,
          snapshot,
          via: result.via,
          stale: result.stale,
          error: undefined,
          refreshing: false,
        })
      }
      delay = result.delayMs
    } catch (cause) {
      if (signal.aborted) return
      this.http = false
      const error = cause instanceof TransportError ? cause : new TransportError('invalid')
      this.images?.connect(undefined)
      this.client.reset()
      // Never keep displaying a snapshot after a revocation or an expired login.
      if (!['timeout', 'offline', 'invalid'].includes(error.code)) this.reading = {}
      this.update({ error, refreshing: false })
      if (!this.connected || !['timeout', 'offline', 'invalid'].includes(error.code)) return
      delay = retryDelay(++this.failures)
    }
    if (!signal.aborted && !this.erasing) this.timer = setTimeout(() => this.startPoll(), delay)
  }
}
