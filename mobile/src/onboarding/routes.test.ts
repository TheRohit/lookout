/// <reference types="node" />
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  pastedAddress,
  fieldIssue,
  directDestination,
  formState,
  hasAlternates,
  routes,
  visibleDraft,
} from './routes.ts'

const draft = {
  name: 'Home',
  local: '192.168.1.1',
  tailscale: 'home.network.ts.net',
  cloudflare: 'home.example.com',
  key: 'test',
}

test('only explicitly visible addresses are sent to manual connection review', () => {
  for (const via of routes) {
    const selected = visibleDraft(draft, via, false)
    assert.equal(selected[via], draft[via])
    assert.equal(hasAlternates(selected, via), false)
    assert.equal(selected.key, draft.key)
    assert.deepEqual(visibleDraft(draft, via, true), draft)
    assert.equal(hasAlternates(draft, via), true)
  }
})

test('one new HTTPS address can be verified directly with its actual destination visible', () => {
  for (const [via, input, origin] of [
    ['local', 'HTTPS://Router.Home.Arpa:8443/', 'https://router.home.arpa:8443'],
    ['local', 'https://192.168.1.1', 'https://192.168.1.1'],
    ['tailscale', 'router.example.ts.net', 'https://router.example.ts.net'],
    ['cloudflare', 'home.example.com', 'https://home.example.com'],
  ] as const) {
    const fields = { ...draft, [via]: input }
    const single = visibleDraft(fields, via, false)
    assert.equal(directDestination(single, via, false), origin)
    assert.equal(directDestination(single, via, true), undefined)
    assert.equal(directDestination(fields, via, false), undefined)
  }
})

test('no direct connect for HTTP, malformed addresses, temporary tunnels or route mismatches', () => {
  for (const [via, input] of [
    ['local', '192.168.1.1'],
    ['local', 'http://192.168.1.1:8080'],
    ['local', 'https://key@router.local'],
    ['local', 'https://router.local/?key=x'],
    ['cloudflare', 'test.trycloudflare.com'],
    ['cloudflare', 'home.example.com:8080'],
    ['tailscale', 'vpn.example.com'],
    ['tailscale', 'router.ts.net.example.com'],
  ] as const) {
    assert.equal(
      directDestination(visibleDraft({ ...draft, [via]: input }, via, false), via, false),
      undefined,
    )
  }
})

test('editing preserves the original address when switching methods, while a new form ignores hidden drafts', () => {
  const edit = formState({ ...draft, cloudflare: '' }, 'tailscale', true, false)
  assert.equal(edit.expanded, true)
  assert.equal(edit.visible.local, draft.local)
  assert.equal(edit.action, 'Review network')
  const fresh = formState(draft, 'cloudflare', false, false)
  assert.equal(fresh.expanded, false)
  assert.equal(fresh.visible.local, '')
  assert.equal(fresh.action, 'Sign in and connect')
  const multiple = formState(draft, 'cloudflare', false, true)
  assert.equal(multiple.lockedOpen, true)
  assert.equal(multiple.action, 'Review network')
  const cleared = formState({ ...draft, local: '', tailscale: '' }, 'cloudflare', false, true)
  assert.equal(cleared.lockedOpen, false)
  assert.equal(cleared.action, 'Sign in and connect')
  assert.equal(formState(draft, 'local', false, false).action, 'Review network')
})

test('pasted dashboard links keep only the validated origin in the draft', () => {
  assert.equal(
    pastedAddress('local', 'https://Router.home.arpa:8443/index.html#live'),
    'https://router.home.arpa:8443',
  )
  assert.equal(
    pastedAddress('cloudflare', 'https://home.example.com/?tab=dns#activity'),
    'https://home.example.com',
  )
  assert.equal(
    pastedAddress('tailscale', 'https://router.example.ts.net/devices'),
    'https://router.example.ts.net',
  )
  for (const input of [
    'http://home.example.com/',
    'https://user@home.example.com/',
    'https://bad.example\\@home.example.com/',
    'https://tmp.trycloudflare.com/index.html',
  ]) {
    assert.equal(pastedAddress('cloudflare', input), input)
    assert.equal(fieldIssue({ ...draft, cloudflare: input }, 'cloudflare', false)?.field, 'cloudflare')
  }
})

test('validation identifies the field to correct before a connection can start', () => {
  assert.equal(fieldIssue({ ...draft, local: '' }, 'local', false)?.field, 'local')
  assert.equal(fieldIssue({ ...draft, tailscale: 'http://vpn' }, 'local', false)?.field, 'tailscale')
  assert.equal(fieldIssue({ ...draft, key: ' ' }, 'local', false)?.field, 'key')
  assert.equal(fieldIssue({ ...draft, key: '' }, 'local', true), undefined)
  assert.equal(fieldIssue({ ...draft, key: 'x'.repeat(257) }, 'local', true)?.field, 'key')
})
