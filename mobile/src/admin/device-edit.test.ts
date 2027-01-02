import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseState } from '../model/index.ts'
import { deviceTypes } from '../model/web-identity.js'
import { createTransport } from '../transport/index.ts'
import { deviceEdit, encodeIcon, iconUri, validName } from './device-edit.ts'

const mac = '02:00:5e:00:00:01'
const state = {
  ts: 1700000000,
  schema: 2,
  interval_s: 2,
  wan: {},
  router: {},
  devices: [{ mac, host: 'living-room' }],
}
// The router's 48 × 48 test image.
const png =
  'iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAAZElEQVR4nO3PMQ0AIADAMCQhC_0YABEcDcmO_d2Ya5-fGxrQgAY0oAENaEADGtCABjSgAQ1oQAMa0IAGNKABDWhAAxrQgAY0oAENaEADGtCABjSgAQ1oQAMa0IAGNKABDWjAaxeV0NJLd7ddhAAAAABJRU5ErkJggg=='

test('every selectable type is a router type and choosing one preserves automatic naming', () => {
  const schema = JSON.parse(
    readFileSync(new URL('../../../docs/schema/state.v2.schema.json', import.meta.url), 'utf8'),
  )
  assert.deepEqual(Object.keys(deviceTypes).sort(), schema.$defs.device_type.enum.sort())
  const item = parseState(state).devices[0]
  assert.equal(item.name, 'living room')
  assert.equal(item.customName, '')
  assert.equal(deviceEdit(item, { name: '', type: 'auto' }), undefined)
  for (const type of Object.keys(deviceTypes))
    assert.deepEqual(deviceEdit(item, { name: '', type })?.body, { mac, name: '', device_type: type })
  assert.equal(deviceEdit(item, { name: 'new', type: '__proto__' }), undefined)
})

test('omitting artwork and clearing it send distinct commands, private devices only rename', () => {
  const record = { mac, name: 'Study', device_type: 'camera' }
  const device = parseState({ ...state, offline: [record] }).offline[0]
  assert.equal(device.customType, 'camera')
  assert.deepEqual(deviceEdit(device, { name: ' Desk ', type: 'camera' })?.body, { mac, name: 'Desk' })
  assert.deepEqual(deviceEdit(device, { name: '', type: 'auto', icon: '' })?.body, {
    mac,
    name: '',
    device_type: 'auto',
    icon: '',
  })
  const hidden = parseState({ ...state, devices: [{ ...record, private: true }] }).devices[0]
  assert.equal(hidden.customType, null)
  assert.deepEqual(deviceEdit(hidden, { name: 'Desk', type: 'tv', icon: png })?.body, { mac, name: 'Desk' })
})

test('Unicode name limits and icon validation match the router wire format', () => {
  assert.ok(validName('é'.repeat(20)))
  for (const bad of ['é'.repeat(21), 'hello\nworld', '<name>', '"']) assert.ok(!validName(bad))
  const base64 = Buffer.from(png, 'base64url').toString('base64')
  assert.equal(encodeIcon(base64), png)
  assert.equal(iconUri(png), 'data:image/png;base64,' + base64)
  for (const bad of ['not an image', 'x' + png.slice(1), png.slice(0, -1), png.repeat(100)]) {
    assert.throws(() => encodeIcon(bad))
    assert.equal(deviceEdit(parseState(state).devices[0], { name: '', type: 'phone', icon: bad }), undefined)
  }
})

test('one authenticated request saves the icon, type and name together', async () => {
  const command = deviceEdit(parseState(state).devices[0], { name: 'Den', type: 'tv', icon: png })!
  const requests: unknown[] = []
  const client = createTransport(
    { tailscale: 'https://home.tail.ts.net', key: 'dashboard' },
    {
      fetch: async (url, init) => {
        if (url.includes('op=state')) return Response.json(state)
        requests.push([new URL(url).searchParams.get('op'), JSON.parse(init.body!)])
        return Response.json({ ok: true })
      },
    },
  )
  await client.state({ wifi: false })
  await client.command('tailscale', command)
  assert.deepEqual(requests, [['rename', { mac, name: 'Den', device_type: 'tv', icon: png }]])
})
