/// <reference types="node" />
import test from 'node:test'
import assert from 'node:assert/strict'
import { memoryBreakdown, processSummary } from './performance.ts'
import { services } from './reports.ts'

const mem = {
  total: 1000000,
  avail: 470000,
  free: 0,
  cache: 500000,
  files: 5000,
  services: 400000,
  core: 95000,
}
test('memory uses current byte counts, independently of available estimates and optional swap', () => {
  const m = memoryBreakdown({
    v: 1,
    mem: {
      ...mem,
      buffers: 4000,
      cached: 503000,
      slab: 20000,
      sreclaim: 1000,
      sunreclaim: 19000,
      swap_total: 3000,
      swap_free: 3000,
    },
  })
  const { avail, ...parts } = mem
  assert.deepEqual(m, {
    ...parts,
    available: avail,
    details: [
      ['Buffers', 4000],
      ['Cached pages', 503000],
      ['Kernel objects', 20000],
      ['Reclaimable', 1000],
      ['Non-reclaimable', 19000],
      ['Swap used', 0],
    ],
  })
  assert.deepEqual(memoryBreakdown({ v: 1, mem: { ...mem, swap_total: 400 } })?.details, [])
})
test('missing and invalid reports never become zero memory readings', () => {
  for (const patch of [{ v: 2 }, { pending: true }, { disabled: true }, { mem: null }])
    assert.equal(memoryBreakdown({ v: 1, mem, ...patch }), null)
  for (const patch of [
    { total: 0 },
    { free: -1 },
    { files: 0.1 },
    { core: Infinity },
    { avail: mem.total + 1 },
    { cache: '0' },
    { services: null },
  ])
    assert.equal(memoryBreakdown({ v: 1, mem: { ...mem, ...patch } }), null)
})
test('services disclose limited process lists, kernel work and absent process readings', () => {
  const top = [
    { pid: 17, name: 'hostapd', cpu_pct: 0, mem_bytes: 8192, arguments: 'secret' },
    { pid: 17, name: 'duplicate' },
    { pid: -1, name: 'invalid' },
  ]
  const [wifi] = services({ v: 1, groups: [{ id: 'wifi', top, n: 4 }] })
  assert.deepEqual(wifi.top, [{ pid: 17, name: 'hostapd', cpu: 0, memory: 8192 }])
  assert.match(processSummary(wifi.id, wifi.count, wifi.top.length), /1 of 4/)
  assert.match(processSummary('net', null, 0), /Core system/)
  assert.match(processSummary('sys', 1, 0), /No processes/)
})
