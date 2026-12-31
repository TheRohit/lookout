/// <reference types="node" />
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readServices, serviceState } from './remote-status.ts'

test('remote service states distinguish process status from a verified login policy', () => {
  const state = readServices({
    tailscale: { running: true, state: 'NeedsMachineAuth' },
    cloudflare: { installed: true, running: true, connections: 4, verified: true },
  })
  assert.equal(serviceState(state.tailscale), 'Waiting for approval')
  assert.equal(serviceState(state.cloudflare), 'Running')
  assert.equal(serviceState({ ...state.cloudflare, connections: 0 }), 'No connections')
  assert.equal(serviceState(readServices({ tailscale: { running: 'yes' } }).tailscale), 'Unknown')
})
