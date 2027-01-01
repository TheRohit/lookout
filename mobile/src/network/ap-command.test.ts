/// <reference types="node" />
import test from 'node:test'
import assert from 'node:assert/strict'
import { demoState } from '../model/index.ts'
import { editDemo } from '../admin/state.ts'
import { apProblem, apWrites, apErrors, editDemoAp } from './ap-command.ts'
import { apLink, parseCommand, parseProbe } from './ap-link.ts'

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

test('linking commands require a listed access point and never change saved settings in the demo', () => {
  const d = demoState()
  for (const op of ['ap_check', 'ap_setup', 'ap_pair', 'ap_unlink'] as const) {
    assert.ok(Object.hasOwn(apWrites, op))
    assert.equal(apProblem(d, { op, body: { id: 'ffffffff' } }), apErrors.gone)
  }
  assert.ok(apProblem(d, { op: 'ap_probe', body: { addr: '8.8.8.8' } }))
  const id = '1a2b3c4d'
  assert.equal(apProblem(d, { op: 'ap_setup', body: { id } }), null)
  assert.equal(editDemoAp(d, { op: 'ap_setup', body: { id } }), d)
  assert.equal(editDemoAp(d, { op: 'ap_probe', body: { addr: '192.168.1.42' } }), d)
  const unlinked = editDemoAp(d, { op: 'ap_unlink', body: { id } })
  const node = unlinked.nodes.find((n) => n.apId === id)
  assert.ok(node)
  assert.equal(apLink(node), null)
  assert.ok(!unlinked.devices.some((x) => x.node === id))
  const linked = editDemoAp(unlinked, { op: 'ap_check', body: { id, via: 'lookout' } })
  assert.equal(apLink(linked.nodes.find((n) => n.apId === id)!), 'lookout')
})

test('probe and command results are accepted only in known shapes', () => {
  assert.equal(parseProbe({ ok: true, runs: 'openwrt' })?.canShare, true)
  assert.equal(parseProbe({ ok: true, runs: 'luci' })?.canShare, false)
  assert.equal(parseProbe({ ok: true, runs: 'luci' })?.canInstall, true)
  assert.equal(parseProbe({ ok: true, runs: 'none' })?.canInstall, false)
  for (const bad of [null, {}, { runs: 7 }, { runs: 'toString' }]) assert.equal(parseProbe(bad), null)
  assert.equal(parseCommand({ ok: true, command: 'sh -c "x"' }, 'command'), 'sh -c "x"')
  assert.equal(parseCommand({ ok: true, removal: 'rm x' }, 'removal'), 'rm x')
  for (const bad of [
    {},
    { command: '' },
    { command: ' ' },
    { command: 'a\u0007b' },
    { command: 3 },
    { command: 'x'.repeat(8193) },
  ])
    assert.equal(parseCommand(bad, 'command'), null)
})
