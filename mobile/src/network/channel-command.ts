// POST op=chan_set (docs/schema.md, "Changing a channel"). The router answers
// { ok, ch, width?, restore?, eta_s } before the radio goes down.
export type ChannelCommand = {
  op: 'chan_set'
  body: { band: '2.4' | '5'; ch?: number; width?: number; restore?: true }
}
export const channelErrors: Record<string, string> = {
  radar: 'The radar channels aren’t usable yet. Try again 30 minutes after the last radar event.',
  busy: 'The radio is still settling from the last change. Try again in a minute.',
  stale: 'The channel reading is old. Refresh this page and try again.',
  unsupported: 'This router can’t change channels from Lookout.',
  channel: 'The router doesn’t allow that channel.',
  width: 'The router doesn’t allow that width.',
  band: 'This router has no radio on that band.',
  failed: 'The router didn’t make the change. Your Wi-Fi is as it was.',
}
export const channelWrites = {
  chan_set: { errors: channelErrors },
} as const
