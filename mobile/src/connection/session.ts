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
    this.images?.connect(undefined)
  }

  pause() {
    this.active = false
    this.http = false
    this.cancel()
    this.client.reset()
  }

  private connectedRoute() {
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
    const result = await this.client.command(via, action)
    // Update reports have their own status endpoint. Keep the live route
    // available for monitoring the install, including immediately after POST.
    if (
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
    void this.poll()
  }

  refresh(confirm = false) {
    if (!this.active) return
    if (confirm && this.wifi) this.http = true
    this.cancel()
    this.client.reset()
    this.update({ refreshing: true })
    void this.poll(true)
  }

  private update(change: Reading) {
    this.reading = { ...this.reading, ...change }
    this.publish(this.reading)
  }

  private async poll(force = false) {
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
        this.update({ snapshot, via: result.via, stale: result.stale, error: undefined, refreshing: false })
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
    if (!signal.aborted) this.timer = setTimeout(() => void this.poll(), delay)
  }
}
