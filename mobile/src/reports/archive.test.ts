import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as drain } from 'node:timers/promises'
import { combine, period, readArchive } from './archive.ts'
import { reliability, csv } from './reliability.ts'
import { dailyCsv, dailyDevices, deviceCsv } from './usage.ts'
import { parseState } from '../model/index.ts'
import { days } from './parse.ts'
import { createTransport } from '../transport/index.ts'

const from = '2026-01-01',
  end = '2026-12-31'
const signal = new AbortController().signal

test('long ranges use calendar dates, never a count of nonempty days', () => {
  const data = { days: { '2024-03-01': {}, '2024-03-32': {}, '2023-06-04': {} } }
  assert.deepEqual(period(data, 7), { from: '2024-02-24', end: '2024-03-01' })
  assert.deepEqual(period(data, 365), { from: '2023-03-03', end: '2024-03-01' })
  assert.equal(period(data, 0), undefined)
  assert.equal(period({}, 30), undefined)
})

test('USB pagination takes priority over the database, then recent reports win and outages are counted once', async () => {
  const requests: string[] = []
  const archive = await readArchive(
    async (op, params) => {
      requests.push(op + ' ' + params.from)
      if (op === 'history')
        return { days: { [from]: { rx: 12 }, '2026-01-03': { rx: 20 } }, out: [[10, 20, 'power']] }
      if (params.from === from) return { days: { [from]: { rx: 14 } }, next: '2026-02-01' }
      return {
        days: { '2026-02-10': { rx: 70 }, [end]: { rx: 80 }, '2027-01-01': { rx: 123 } },
        out: [[10, 20, 'power']],
      }
    },
    signal,
    from,
    end,
    true,
    true,
    false,
  )
  assert.deepEqual(requests, ['history 2026-01-01', 'ins_archive 2026-01-01', 'ins_archive 2026-02-01'])
  assert.equal(archive.incomplete, false)
  const combined = combine({ days: { [end]: { rx: 94 } }, out: [[10, 23, 'power']] }, archive, from, end)
  assert.deepEqual(
    days(combined).map((d) => d.rx),
    [14, 20, 70, 94],
  )
  assert.deepEqual(combined.out, [[10, 23, 'power']])
})

test('archive reads are bounded, cancellable and keep partial results if the drive goes away', async () => {
  let count = 0
  const partial = await readArchive(
    async (op) => {
      if (op === 'history') throw Error('Offline')
      count++
      return {
        days: { [from]: { geo: { v: 2, c: { IN: 2 }, o: {}, dg: { private: 1 } }, dev: { secret: {} } } },
        next: from,
      }
    },
    signal,
    from,
    end,
    true,
    true,
    true,
  )
  assert.equal(count, 1)
  assert.equal(partial.incomplete, true)
  assert.deepEqual(partial.days[from], { geo: { v: 2, c: { IN: 2 }, o: {} } })
  const abort = new AbortController()
  await assert.rejects(
    readArchive(
      async () => {
        count++
        abort.abort()
        return { days: {}, next: '2026-02-01' }
      },
      abort.signal,
      from,
      end,
      true,
      false,
      false,
    ),
  )
  assert.equal(count, 2)
})

test('reliability weights answers by sample count, ignores gaps and clips outages to the selected range', () => {
  const start = new Date(from + 'T00:00:00').getTime() / 1000
  const result = reliability(
    {
      days: { a: { p: [30, 80], pn: [3, 4], pl: [0, 1] }, b: {}, c: { p: [0], pn: [0], pl: [2] } },
      out: [
        [start - 100, start - 2, 'power'],
        [start - 10, start + 60, 'reboot'],
        [start + 850, start + 900, 'power'],
      ],
      down: [start + 360, 'drop', 'uplink'],
    },
    from,
    start + 540,
  )
  assert.equal(result.observed, 2)
  assert.equal(result.ms, 110 / 7)
  assert.equal(result.loss, 30)
  assert.deepEqual(
    result.outages.map((o) => [o.cause, o.end - o.start]),
    [
      ['Main router offline', 180],
      ['Restart', 60],
    ],
  )
  const blank = reliability({ days: { a: { pn: [0] } } }, from, start)
  assert.equal(blank.ms, null)
  assert.equal(blank.loss, null)
})

test('CSV exports keep zeros, escape user-supplied cells, and exclude unknown and private devices', () => {
  const raw = { days: { [from]: { rx: 0, dev: { A: { h: [5] }, b: { h: [10] }, c: { h: [20] } } } } }
  const devices = new Map([
    ['a', { name: '  =foo,"123"', private: false }],
    ['b', { name: 'Hidden', private: true }],
  ])
  const visible = dailyDevices(raw, from, devices)
  const data = deviceCsv(from, visible, devices)
  assert.deepEqual(
    visible.map((row) => row.id),
    ['c', 'a'],
  )
  assert.match(data, /"'  =foo,""123""",5,5/)
  assert.equal(data.trim().split('\r\n').length, 2)
  assert.equal(data.includes('Hidden'), false)
  assert.match(dailyCsv(days(raw), raw), /"2026-01-01",0,,,\r\n$/)
  assert.equal(csv([['@bad', 'test\nname', 1, null]]), '"\'@bad","test\nname",1,\r\n')
})

test('the router can queue history without changing request method or leaking credentials', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const requests: string[] = []
  const client = createTransport(
    { local: '192.168.1.1', key: 'test' },
    {
      fetch: async (url, init) => {
        const { searchParams } = new URL(url)
        const op = searchParams.get('op')!
        if (op === 'state') return Response.json({ ts: 1234, schema: 2, router: {} })
        assert.equal(init.method ?? 'GET', 'GET')
        assert.equal(init.headers.Cookie, 'lookout_key=test')
        requests.push(op)
        if (op === 'ins') return Response.json({ error: 'no insights yet' }, { status: 404 })
        if (op === 'history') return Response.json({ queued: '1-history' }, { status: 202 })
        assert.equal(searchParams.get('id'), '1-history')
        return Response.json({ days: { [from]: { rx: 50 } } })
      },
    },
  )
  await client.state({ wifi: true, allowHttp: true })
  const result = client.query('local', 'history', { from }, signal)
  await drain()
  t.mock.timers.tick(1500)
  assert.deepEqual(await result, { days: { [from]: { rx: 50 } } })
  assert.deepEqual(await client.query('local', 'ins', {}, signal), { days: {}, out: [] })
  assert.deepEqual(requests, ['history', 'result', 'ins'])
})

test('only enabled history sources qualify for remote history reads', () => {
  const eligible = (sync: unknown) =>
    parseState({ schema: 2, ts: 1789911601, interval_s: 2, router: {}, wan: {}, sync }).cloudHistory
  assert.equal(eligible(undefined), false)
  assert.equal(eligible({ on: false }), false)
  assert.equal(eligible({ on: true }), true)
  assert.equal(eligible({ sinks: [{ type: 'webhook', on: true }] }), false)
  assert.equal(eligible({ sinks: [{ type: 'libsql', on: true }] }), true)
})

test('outage windows use local midnights across daylight saving changes', () => {
  const day = '2026-03-08'
  const start = new Date(day + 'T00:00:00').getTime() / 1000
  const end = new Date('2026-03-09T00:00:00').getTime() / 1000
  const result = reliability(
    {
      out: [
        [start - 5, start + 60, 'drop'],
        [end - 60, end + 300, 'power'],
        [end, end + 120, 'reboot'],
      ],
    },
    day,
    end + 1000,
    day,
  )
  assert.deepEqual(
    result.outages.map((o) => [o.start, o.end]),
    [
      [end - 60, end],
      [start, start + 60],
    ],
  )
})
