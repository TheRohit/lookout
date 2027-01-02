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

export type Reading = {
  activity?: readonly LogEvent[]
  snapshot?: Snapshot
  via?: Via
  error?: TransportError
  stale?: boolean
  refreshing?: boolean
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

  private cancel() {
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
    if (erase !== this.erasing) throw new Error('Wait for a fresh reading from this router and try again.')
    const { via, error, snapshot, stale, refreshing } = this.reading
    if (!this.active || !this.connected || !snapshot || error || stale || refreshing || !via) {
      throw new Error('Wait for a fresh reading from this router and try again.')
    }
    return via
  }

  async query(op: Query, params: Record<string, string>, signal: AbortSignal) {
    return this.client.query(this.connectedRoute(), op, params, signal)
  }

  async command(action: Command) {
    const via = this.connectedRoute()
    // Even a partial erase may have removed local files. Never retain the
    // previous reading after a history request, including on timeout.
    if (action.op === 'erase_history' || action.op === 'reset_all') {
      // The router removes state.json before it acknowledges a reset. A
      // poll at that point would see a 503 and abort the pending POST.
      // Drain a read already in progress, since aborting it invalidates
      // the authenticated route. Never follow a route change to erase.
      const erase = (this.erasing = Symbol())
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
    // This operation returns its own read-only report. It never changes DNS
    // or the live snapshot. Never send a login on a fallback route.
    if (action.op === 'adguard_connection') {
      if (action.via !== via) throw new Error('The connection changed. Check the server again.')
      return this.client.command(via, action)
    }
    const result = await this.client.command(via, action)
    // Update reports have their own status endpoint. Keep the live route
    // available for monitoring the install, including immediately after POST.
    if (
      action.op !== 'sync_test' &&
      action.op !== 'mobile_invite' &&
      action.op !== 'update_check' &&
      action.op !== 'update_install' &&
      this.active &&
      this.reading.via === via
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
    this.reading = { ...this.reading, ...change }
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
