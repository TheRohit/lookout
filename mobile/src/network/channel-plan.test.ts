/// <reference types="node" />
import test from 'node:test'
import assert from 'node:assert/strict'
import { channelErrors, channelWrites } from './channel-command.ts'
import {
  changeDemo,
  changeProblem,
  choices,
  demoChannels,
  follow,
  neighbours,
  parseChannels,
  progress,
  radarUntil,
  review,
  span,
  target,
  verdict,
} from './channel-plan.ts'

const now = 1_800_000_000
const five = [36, 40, 44, 48, 52, 56, 60, 64, 149, 153, 157, 161]
const raw = (extra: Record<string, unknown> = {}, radio: Record<string, unknown> = {}) => ({
  v: 1,
  t: now,
  can_change: true,
  radios: [
    {
      id: 'radio0',
      band: '5',
      channel: 36,
      width_mhz: 80,
      width_set_mhz: 80,
      widths_mhz: [20, 40, 80, 160],
      allowed: five.map((ch) => ({
        ch,
        dfs: ch >= 52 && ch <= 64 ? true : undefined,
      })),
      busy: {
        36: 40,
        40: 42,
        44: 45,
        48: 41,
        52: 20,
        56: 22,
        60: 18,
        64: 21,
        149: 12,
        153: 9,
        157: 11,
        161: 8,
      },
      nets: [
        {
          bssid: '02:aa:bb:cc:dd:01',
          ssid: 'Loft',
          ch: 44,
          width_mhz: 80,
          signal_dbm: -58,
        },
        { bssid: '06:aa:bb:cc:dd:01', ch: 44, width_mhz: 80, signal_dbm: -58 },
        {
          bssid: '02:11:22:33:44:55',
          ssid: 'Far',
          ch: 157,
          width_mhz: 20,
          signal_dbm: -80,
        },
      ],
      ...radio,
    },
  ],
  radar_week: {},
  ...extra,
})

test('the channels document parses with empty Lua lists and bad rows left out', () => {
  const d = parseChannels({
    ...raw(),
    radios: [...raw().radios, { id: 'x', band: '6', channel: 5, width_mhz: 20 }, {}],
  })
  assert.equal(d.radios.length, 1)
  assert.equal(d.canChange, true)
  assert.deepEqual(d.radar, [])
  assert.equal(d.radios[0].busy[149], 12)
  assert.deepEqual(parseChannels({ radios: {}, unsupported: true }).radios, [])
  assert.equal(parseChannels(null).canChange, false)
})

test('blocks, twin names and overlap follow the dashboard planner', () => {
  assert.deepEqual(span('5', 44, 80), [36, 40, 44, 48])
  assert.deepEqual(span('5', 36, 160), [36, 40, 44, 48, 52, 56, 60, 64])
  assert.deepEqual(span('5', 165, 80), [165])
  assert.deepEqual(span('2.4', 11, 40, true), [7, 11])
  const r = parseChannels(raw()).radios[0]
  const seen = neighbours(r)
  assert.equal(seen.length, 2)
  assert.deepEqual([seen[0].name, seen[0].extra, seen[0].overlaps], ['Loft', 1, true])
  assert.equal(seen[1].overlaps, false)
  const all = choices(r)
  assert.deepEqual(
    all.map((c) => c.ch + '/' + c.width),
    ['36/160', '36/80', '52/80', '149/80'],
  )
  assert.equal(all.find((c) => c.current)?.ch, 36)
  assert.equal(all[0].busy, 45)
  assert.equal(all[0].dfs, true)
})

test('the verdict moves for a clear gain, and stays without a reading', () => {
  const d = parseChannels(raw())
  const v = verdict(d, d.radios[0])
  assert.equal(v.stay, false)
  assert.deepEqual([v.best?.ch, v.best?.width], [149, 80])
  const unread = parseChannels(raw({}, { busy: { 149: 5 } }))
  assert.equal(verdict(unread, unread.radios[0]).unread, true)
  // Radar three times in a week takes the radar choices out.
  const noisy = parseChannels(
    raw(
      {
        radar_week: [1, 2, 3].map((n) => ({
          at: now - n * 86400,
          radio: 'radio0',
        })),
      },
      {
        busy: {
          36: 60,
          40: 60,
          44: 60,
          48: 60,
          52: 5,
          56: 5,
          60: 5,
          64: 5,
          149: 30,
          153: 30,
          157: 30,
          161: 30,
        },
      },
    ),
  )
  assert.equal(verdict(noisy, noisy.radios[0]).best?.ch, 149)
  const two = parseChannels(
    raw(
      {},
      {
        band: '2.4',
        channel: 6,
        width_mhz: 20,
        width_set_mhz: 20,
        widths_mhz: {},
        allowed: [1, 6, 11].map((ch) => ({ ch })),
        busy: { 1: 38, 6: 45, 11: 30 },
        nets: [],
      },
    ),
  )
  assert.equal(verdict(two, two.radios[0]).best?.ch, 11)
  two.radios[0].busy[11] = 40
  assert.equal(verdict(two, two.radios[0]).stay, true)
})

test('a change is refused here for the reasons the router refuses it', () => {
  const d = parseChannels(raw())
  const r = d.radios[0]
  const check = (body: Parameters<typeof changeProblem>[2], doc = d, at = now) =>
    changeProblem(doc, doc.radios[0], body, at)
  assert.equal(check({ band: '5', ch: 149, width: 80 }), null)
  assert.equal(check({ band: '5', ch: 100, width: 80 }), channelErrors.channel)
  assert.equal(check({ band: '5', ch: 149, width: 30 }), channelErrors.width)
  assert.equal(check({ band: '5', ch: 149, width: 80 }, d, now + 601), channelErrors.stale)
  assert.equal(
    check({ band: '5', ch: 149, width: 80 }, parseChannels(raw({ can_change: undefined }))),
    channelErrors.unsupported,
  )
  const recent = parseChannels(raw({ change: { at: now - 60, band: '5', ch: 36, width: 80, eta_s: 30 } }))
  assert.equal(check({ band: '5', ch: 149, width: 80 }, recent), channelErrors.busy)
  const radar = parseChannels(raw({ radar_week: [{ at: now - 600, radio: 'radio0', ch: 52 }] }))
  assert.equal(radarUntil(radar, radar.radios[0], now), now + 1200)
  assert.equal(check({ band: '5', ch: 52, width: 80 }, radar), channelErrors.radar)
  assert.equal(check({ band: '5', ch: 149, width: 80 }, radar), null)
  const old = parseChannels(raw({ radar_week: [{ at: now - 1790, radio: 'radio0' }] }))
  assert.equal(check({ band: '5', ch: 52, width: 80 }, old, now + 20), null)
  const barred = parseChannels(raw({}, { allowed: five.map((ch) => ({ ch, barred: ch === 56 })) }))
  assert.equal(check({ band: '5', ch: 52, width: 80 }, barred), channelErrors.radar)
  // Restore goes back to the set channel and width.
  const narrow = parseChannels(raw({}, { width_mhz: 80, width_set_mhz: 160, channel_set: 'auto' }))
  assert.deepEqual(
    target(narrow.radios[0], { band: '5', restore: true }).channels,
    [36, 40, 44, 48, 52, 56, 60, 64],
  )
  assert.equal(target(r, { band: '5', ch: 149 }).width, 80)
  assert.deepEqual(Object.keys(channelWrites), ['chan_set'])
})

test('the review says what stops, for how long, and how to go back', () => {
  const r = parseChannels(raw()).radios[0]
  const plain = review(r, { band: '5', ch: 149, width: 80 }, 3, false)
  assert.equal(plain.title, 'Switch 5 GHz to 149–161 at 80 MHz?')
  assert.match(plain.detail, /Now on 36–48 at 80 MHz/)
  assert.match(plain.detail, /3 devices on 5 GHz lose Wi-Fi for about 30 seconds/)
  assert.match(plain.detail, /go back to 36–48 at 80 MHz/)
  assert.doesNotMatch(plain.detail, /This device/)
  const radar = review(r, { band: '5', ch: 36, width: 160 }, 0, true)
  assert.equal(radar.eta, 90)
  assert.match(radar.detail, /listens for radar/)
  assert.match(radar.detail, /This device is one of them/)
  assert.match(radar.detail, /drops back to 80 MHz/)
  const narrow = parseChannels(raw({}, { width_set_mhz: 160 })).radios[0]
  assert.equal(review(narrow, { band: '5', restore: true }, 1, false).confirm, 'Restore')
})

test('a sent change is followed until the radio lands or does not move', () => {
  const before = parseChannels(raw())
  const sent = {
    at: now,
    band: '5',
    ch: 149,
    width: 80,
    restore: false,
    eta: 30,
  }
  // The radio is missing while it restarts: the reading before is held.
  const away = follow(parseChannels(raw({ radios: {} })), before, sent, now + 10)!
  assert.equal(away.radios[0].gone, true)
  assert.equal(progress(away, '5', now + 10), 'switching')
  assert.equal(
    changeProblem(away, away.radios[0], { band: '5', ch: 52, width: 80 }, now + 10),
    channelErrors.busy,
  )
  // No reading at all (this device lost Wi-Fi): keep the last one.
  assert.equal(progress(follow(undefined, before, sent, now + 20)!, '5', now + 20), 'switching')
  const there = follow(parseChannels(raw({}, { channel: 153 })), before, sent, now + 40)!
  assert.equal(progress(there, '5', now + 40), 'done')
  assert.equal(progress(follow(before, before, sent, now + 200)!, '5', now + 200), 'kept')
  // The router's newer change wins over the one sent from here.
  const newer = parseChannels(raw({ change: { at: now + 5, band: '5', ch: 52, width: 80, eta_s: 90 } }))
  assert.equal(follow(newer, before, sent, now + 6)!.change?.ch, 52)
  assert.equal(follow(undefined, undefined, null, now), undefined)
})

test('the example network changes in memory only and can go back', () => {
  const d = demoChannels(now)
  assert.equal(verdict(d, d.radios[0]).best?.ch, 149)
  const moved = changeDemo(d, { band: '5', ch: 149, width: 80 }, now)
  assert.equal(moved.radios[0].channel, 149)
  assert.equal(progress(moved, '5', now + 1), 'done')
  assert.equal(changeDemo(moved, { band: '5', ch: 36, width: 80 }, now + 100).radios[0].channel, 36)
  assert.equal(changeDemo(d, { band: '5', ch: 100, width: 80 }, now), d)
})
