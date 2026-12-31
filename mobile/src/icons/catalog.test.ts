/// <reference types="node" />
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

// Keep drift visible in the ordinary test run without requiring a native build or rasterizer.
for (const script of ['sync-icons', 'sync-identity']) {
  test(script + ' matches the dashboard sources', () => {
    const file = new URL('../../scripts/' + script + '.mjs', import.meta.url)
    execFileSync(process.execPath, [fileURLToPath(file), '--check'])
  })
}
