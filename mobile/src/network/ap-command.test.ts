/// <reference types="node" />
import test from 'node:test'
import assert from 'node:assert/strict'
import { demoState } from '../model/demo.ts'
import { apProblem, apWrites, apErrors } from './ap-command.ts'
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

test('changes validate the saved access point and its new address', () => {
  const d = demoState()
  const id = '1a2b3c4d'
  assert.equal(apProblem(d, { op: 'ap_rename', body: { id, name: 'Desk' } }), null)
  assert.equal(apProblem(d, { op: 'ap_rename', body: { id, name: '<>' } }), apErrors.name)
  assert.equal(apProblem(d, { op: 'ap_addr', body: { id, addr: '192.168.1.45' } }), null)
  assert.equal(apProblem(d, { op: 'ap_addr', body: { id, addr: '8.8.8.8' } }), apErrors.addr)
  assert.equal(apProblem(d, { op: 'ap_remove', body: { id } }), null)
})

test('linking commands require a listed access point', () => {
  const d = demoState()
  for (const op of ['ap_check', 'ap_setup', 'ap_pair', 'ap_unlink'] as const) {
    assert.ok(Object.hasOwn(apWrites, op))
    assert.equal(apProblem(d, { op, body: { id: 'ffffffff' } }), apErrors.gone)
  }
  assert.ok(apProblem(d, { op: 'ap_probe', body: { addr: '8.8.8.8' } }))
  const id = '1a2b3c4d'
  assert.equal(apProblem(d, { op: 'ap_setup', body: { id } }), null)
})

test('the selected link overrides the last source of radio readings', () => {
  assert.equal(apLink({ source: 'ubus', via: 'ping' }), null)
  assert.equal(apLink({ source: 'ubus', via: 'lookout' }), 'lookout')
  assert.equal(apLink({ source: 'feed' }), 'lookout')
  assert.equal(apLink({ source: 'ubus' }), 'ubus')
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
