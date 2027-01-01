import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Snapshot } from '../model/index.ts'
import {
  editDemoVpn,
  parseVpnDetails,
  vpnActions,
  vpnEdit,
  vpnDraft,
  vpnErrors,
  vpnProblem,
  vpnStatus,
  vpnWrites,
  type VpnTunnel,
} from './vpn-command.ts'

const tunnel = (extra: Partial<VpnTunnel> = {}): VpnTunnel => ({
  id: 'c1',
  name: 'Studio',
  state: 'up',
  server: 'studio.example.net',
  ip: '10.8.0.2',
  downMbps: 1,
  upMbps: 1,
  rxBytes: 1,
  txBytes: 1,
  count: 1,
  since: 10,
  handshake: 20,
  fallback: 'block',
  kind: 'wireguard',
  owned: true,
  dns: false,
  dns4: ['10.8.0.1'],
  ...extra,
})
const reading = (t: VpnTunnel) =>
  ({
    ts: 100,
    vpn: [t],
    devices: [{ mac: 'aa', tunnelId: 'c1', vpn: 'Studio' }],
    offline: [],
  }) as unknown as Snapshot

test('reads connection details from the router reading', () => {
  assert.deepEqual(
    parseVpnDetails({
      kind: 'exit',
      owned: false,
      dns: true,
      dns4: ['1.1.1.1', '01.2.3.4', 5, '9.9.9.9', '8.8.8.8'],
      why: 'ts_off',
      dev: 'tailscale0',
    }),
    {
      kind: 'exit',
      owned: false,
      dns: true,
      dns4: ['1.1.1.1', '9.9.9.9'],
      why: 'ts_off',
      device: 'tailscale0',
      endpoint: undefined,
    },
  )
  assert.deepEqual(parseVpnDetails({ kind: 'other', dns: 1 }), {
    kind: undefined,
    owned: undefined,
    dns: undefined,
    dns4: undefined,
    why: undefined,
    device: undefined,
    endpoint: undefined,
  })
})

test('sends only the choices that changed', () => {
  const t = tunnel()
  assert.equal(vpnEdit(t, vpnDraft(t)), null)
  assert.deepEqual(vpnEdit(t, { ...vpnDraft(t), name: ' Office ', down: 'direct' }), {
    op: 'vpn_conn',
    body: { id: 'c1', name: 'Office', down: 'direct' },
  })
  assert.deepEqual(vpnEdit(t, { ...vpnDraft(t), dns: true, dns4: '10.8.0.1 9.9.9.9' }), {
    op: 'vpn_conn',
    body: { id: 'c1', dns4: ['10.8.0.1', '9.9.9.9'], dns: true },
  })
  // Without DNS in the reading, the DNS choice is never written.
  const bare = tunnel({ dns: undefined, dns4: undefined })
  assert.equal(vpnEdit(bare, { ...vpnDraft(bare), dns: true, dns4: '1.1.1.1' }), null)
})

test('refuses edits the router would refuse', () => {
  const d = reading(tunnel())
  const conn = (body: object) => ({ op: 'vpn_conn', body: { id: 'c1', ...body } }) as const
  assert.equal(vpnProblem(d, conn({ name: 'Office 2' })), null)
  for (const name of ['', ' x', "Dad's", '<b>', '…', 'x'.repeat(33)])
    assert.equal(vpnProblem(d, conn({ name })), vpnErrors.name, name)
  assert.equal(vpnProblem(d, conn({ dns4: ['1.1.1.1', '2.2.2.2', '3.3.3.3'] })), vpnErrors.dns4)
  assert.equal(vpnProblem(d, conn({ dns4: ['256.1.1.1'] })), vpnErrors.dns4)
  assert.equal(vpnProblem(d, conn({ dns: true, dns4: [] })), vpnErrors.dns4)
  assert.equal(vpnProblem(d, conn({ dns: true })), null)
  assert.equal(vpnProblem(d, { op: 'vpn_conn', body: { id: 'c9', name: 'x' } }), vpnErrors.vpn_gone)
  const outside = reading(tunnel({ owned: false, kind: 'tunnel' }))
  assert.equal(vpnProblem(outside, { op: 'vpn_job', body: { verb: 'restart', id: 'c1' } }), vpnErrors.outside)
  assert.equal(vpnProblem(outside, { op: 'vpn_job', body: { verb: 'disable', id: 'c1' } }), null)
})

test('offers only actions the router allows', () => {
  const verbs = (t: VpnTunnel) => vpnActions(t, 1).map((a) => a.verb)
  assert.deepEqual(verbs(tunnel()), ['restart', 'disable'])
  assert.deepEqual(verbs(tunnel({ state: 'off' })), ['enable'])
  assert.deepEqual(verbs(tunnel({ owned: false, kind: 'tunnel' })), ['disable'])
  assert.deepEqual(verbs(tunnel({ owned: false, kind: 'exit', state: 'down', why: 'other_exit' })), [
    'restart',
    'disable',
  ])
  assert.deepEqual(verbs(tunnel({ owned: false, kind: 'exit', state: 'down', why: 'ts_off' })), ['disable'])
  assert.deepEqual(verbs(tunnel({ state: 'missing' })), ['disable'])
  assert.match(vpnActions(tunnel(), 2)[1].detail, /2 devices have no internet/)
  assert.match(vpnActions(tunnel({ fallback: 'direct' }), 1)[1].detail, /device uses the normal connection/)
  assert.ok(Object.keys(vpnWrites).every((op) => op === 'vpn_conn' || op === 'vpn_job'))
})

test('describes each state in plain words', () => {
  assert.equal(vpnStatus(tunnel()), 'Connected')
  assert.equal(
    vpnStatus(tunnel({ state: 'down', kind: 'exit', why: 'ts_off' })),
    'Tailscale is off on this router',
  )
  assert.equal(vpnStatus(tunnel({ state: 'down', owned: false })), 'The tunnel is not running')
  assert.equal(vpnStatus(tunnel({ state: 'new' })), 'Status unknown')
})

test('edits the demo connection', () => {
  const d = reading(tunnel())
  const renamed = editDemoVpn(d, {
    op: 'vpn_conn',
    body: { id: 'c1', name: 'Office', down: 'direct', dns: true },
  })
  assert.equal(renamed.vpn[0].name, 'Office')
  assert.equal(renamed.vpn[0].fallback, 'direct')
  assert.equal((renamed.vpn[0] as VpnTunnel).dns, true)
  assert.equal(renamed.devices[0].vpn, 'Office')
  const off = editDemoVpn(d, {
    op: 'vpn_job',
    body: { verb: 'disable', id: 'c1' },
  })
  assert.equal(off.vpn[0].state, 'off')
  assert.equal(editDemoVpn(off, { op: 'vpn_job', body: { verb: 'enable', id: 'c1' } }).vpn[0].state, 'up')
  assert.equal(editDemoVpn(d, { op: 'vpn_conn', body: { id: 'c1', name: '<b>' } }), d)
})
