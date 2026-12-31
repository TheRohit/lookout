/// <reference types="node" />
import test from 'node:test'
import assert from 'node:assert/strict'
import { demoState } from '../model/index.ts'
import { editDemo } from '../admin/state.ts'
import { apProblem } from './ap-command.ts'

test('access points accept private hosts only and use managed ids', () => {
  const d = demoState()
  const check = (addr: string, name = 'Study') => apProblem(d, { op: 'ap_add', body: { name, addr } })
  for (const addr of ['192.168.1.1', '192.168.1.2', '10.0.256.0', '10.1.2.03', '172.32.0.1', '127.0.0.1'])
    assert.ok(check(addr))
  for (const name of ["Bad'name", 'x'.repeat(49), 'é'.repeat(25), '<>']) assert.ok(check('10.1.2.4', name))
  assert.equal(check('172.20.0.2'), null)
  assert.ok(apProblem(d, { op: 'ap_remove', body: { id: 'self' } }))
})

test('demo can manage access points and cleans up removed radio assignments', () => {
  const d = demoState()
  const updated = editDemo(d, { op: 'ap_add', body: { name: 'Study', addr: '192.168.1.42' } })
  const id = updated.nodes.at(-1)?.apId
  assert.ok(id)
  const renamed = editDemo(updated, { op: 'ap_rename', body: { id, name: 'Desk' } })
  const moved = editDemo(renamed, { op: 'ap_addr', body: { id, addr: '192.168.1.45' } })
  assert.equal(moved.nodes.at(-1)?.name, 'Desk')
  assert.equal(moved.nodes.at(-1)?.ip, '192.168.1.45')
  const removed = editDemo(moved, { op: 'ap_remove', body: { id: '1a2b3c4d' } })
  assert.equal(removed.nodes.length, d.nodes.length)
  assert.ok(!removed.devices.some((x) => x.node === '1a2b3c4d'))
  assert.ok(!removed.radios.some((x) => x.node === '1a2b3c4d'))
})
