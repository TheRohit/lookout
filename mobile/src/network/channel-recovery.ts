import { isUnconfirmed } from '../transport/operations.ts'
import { channelErrors, type ChannelCommand } from './channel-command.ts'
import {
  SETTLE,
  changeProblem,
  follow,
  landed,
  settling,
  span,
  target,
  type Band,
  type Change,
  type ChannelDoc,
  type ChannelRadio,
} from './channel-plan.ts'

type Previous = Change & { radio: string; ch: number; width: number; until: number }
type Recovery = {
  last?: ChannelDoc
  sent?: Change
  pending: boolean
  uncertain: boolean
  back: Partial<Record<Band, Previous>>
}
type Sender = { command(action: ChannelCommand): Promise<unknown> }

// A poll is scheduled only after a reply or failure. In particular a slow
// request must be allowed to finish, even when the radio is restarting.
export function channelTimers(
  visible: boolean,
  active: boolean,
  poll: boolean,
  tick: () => void,
  reload: () => void,
) {
  if (!visible) return
  tick()
  const clock = setInterval(tick, active ? 1000 : 15000)
  const read = poll ? setTimeout(reload, active ? 8000 : 30000) : undefined
  return () => {
    clearInterval(clock)
    clearTimeout(read)
  }
}

// Only a new reading can establish that the radio is back where it
// started. A cached pre-switch survey can outlive the settling timer.
function observe(state: Recovery, reading: ChannelDoc, now: number): Recovery {
  const last = follow(reading, state.last, state.sent ?? null, now)!
  const back = { ...state.back }
  for (const radio of reading.radios) {
    const prior = back[radio.band]
    if (!prior || state.pending || radio.gone) continue
    if (
      prior.radio !== radio.id ||
      (now >= prior.until && reading.t != null && reading.t >= prior.until && landed(prior, radio))
    )
      delete back[radio.band]
  }
  let sent = last.change ?? undefined
  const radio = reading.radios.find((r) => r.band === sent?.band)
  // A settled survey without the requested channel cannot confirm the
  // POST. Retain the return path if the radio is still missing, but let
  // the other band be managed again.
  if (
    state.uncertain &&
    sent &&
    sent === state.sent &&
    !landed(sent, radio) &&
    reading.t != null &&
    !settling(sent, Math.min(reading.t, now))
  )
    sent = undefined
  const uncertain = state.uncertain && sent === state.sent && !!sent && !landed(sent, radio)
  return { ...state, last: { ...last, change: reading.change }, sent, uncertain, back }
}

export function returnChoice(state: Recovery, radio: ChannelRadio) {
  const prior = state.back[radio.band]
  if (!prior || prior.radio !== radio.id || radio.gone) return
  const body: ChannelCommand['body'] = { band: radio.band, ch: prior.ch }
  if (radio.band === '5') body.width = prior.width
  return { body, at: prior.at, until: prior.until }
}

export function channelView(state: Recovery, reading: ChannelDoc | undefined, now: number) {
  const doc = follow(reading, state.last, state.sent ?? null, now)
  const change = doc?.change
  const active = !!change && settling(change, now)
  const waiting = !!change && (!reading || reading.t == null || reading.t < change.at)
  const locked = state.pending || state.uncertain || active || waiting || !reading
  return { doc, active, waiting, locked }
}

const number = (value: unknown, fallback: number | null) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback

function createRecovery() {
  let state: Recovery = { pending: false, uncertain: false, back: {} }
  const listeners = new Set<() => void>()
  function publish(next: Recovery) {
    state = next
    listeners.forEach((listener) => listener())
  }

  async function apply(session: Sender, doc: ChannelDoc, body: ChannelCommand['body'], at: number) {
    const radio = doc.radios.find((r) => r.band === body.band)
    if (!radio || channelView(state, doc, at).locked) throw Error(channelErrors.busy)
    const problem = changeProblem(doc, radio, body, at)
    if (problem) throw Error(problem)
    const t = target(radio, body)
    const before = state
    const sent = { at, band: radio.band, ch: t.ch, width: t.width, restore: t.restore, eta: t.dfs ? 90 : 30 }
    // Publish before awaiting the one POST. Leaving this screen must not
    // unlock a second switch or discard the radio that is about to vanish.
    publish({ ...state, last: doc, sent, pending: true, uncertain: false })
    let reply: Record<string, unknown> | undefined
    let uncertain = false
    try {
      reply = (await session.command({ op: 'chan_set', body })) as Record<string, unknown>
    } catch (error) {
      if (!isUnconfirmed(error)) {
        publish(before)
        throw error
      }
      uncertain = true
    }
    const change = {
      ...sent,
      ch: number(reply?.ch, sent.ch),
      width: number(reply?.width, sent.width),
      eta: number(reply?.eta_s, sent.eta) ?? sent.eta,
    }
    const back = { ...state.back }
    if (!t.restore) {
      back[radio.band] = {
        ...change,
        radio: radio.id,
        ch: span(radio.band, radio.channel, radio.width)[0],
        width: radio.width,
        until: at + change.eta + SETTLE,
      }
    }
    // A fresh survey may already have arrived while the POST was pending.
    const next = { ...state, sent: change, pending: false, uncertain, back }
    publish(observe(next, state.last ?? doc, at))
  }

  return {
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    read: (reading: ChannelDoc, now: number) => publish(observe(state, reading, now)),
    apply,
  }
}

// The profile object remains stable across screen and network switches.
// Replacing or removing it drops the survey and both bands' return choices.
const networks = new WeakMap<object, ReturnType<typeof createRecovery>>()
export function channelRecovery(profile: object) {
  let recovery = networks.get(profile)
  if (!recovery) {
    recovery = createRecovery()
    networks.set(profile, recovery)
  }
  return recovery
}
