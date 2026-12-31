/// <reference types="node" />
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hasAlternates, routes, visibleDraft } from './routes.ts'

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
