import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  draftOf,
  draftProblem,
  editDemoSync,
  origin,
  parseSync,
  pauseCommand,
  removeCommand,
  resumeCommand,
  saveCommand,
  saveOutcome,
  status,
  syncErrors,
  syncWrites,
  testCommand,
  testOutcome,
  withConsent,
} from './sync-command.ts'

const secret = 'tok_SECRET_do_not_show'
const report = {
  per_device_domains: false,
  queue_mb: 4,
  sinks: [
    {
      id: 'turso',
      label: 'Archive',
      type: 'libsql',
      url: 'turso://home.turso.io',
      level: 'devices',
      interval: 900,
      enabled: true,
      has_token: true,
      token: secret,
      token_file: '/etc/lookout/turso.token',
      status: {
        fails: 2,
        err: '1700000000 HTTP 401 ' + secret,
        queued_rows: 12,
        next_retry: 1700000600,
      },
    },
    {
      id: 'hook',
      label: 'Home webhook',
      type: 'webhook',
      url: 'https://hooks.example.com/lookout',
      level: 'full',
      interval: 300,
      enabled: false,
      has_token: true,
      header_name: 'Authorization',
      header: 'Authorization: Bearer ' + secret,
    },
    {
      id: 'prom',
      type: 'metrics',
      level: 'totals',
      enabled: true,
      has_token: true,
    },
    { id: 'bad id', type: 'libsql' },
    { id: 'other', type: 'ftp' },
  ],
}
const view = parseSync(report)
const [db, hook, prom] = view.destinations

test('the report keeps settings and delivery state but no secret, header value or server text', () => {
  assert.deepEqual(
    view.destinations.map((d) => d.id),
    ['turso', 'hook', 'prom'],
  )
  assert.ok(!JSON.stringify(view).includes(secret))
  assert.equal(db.mark, 'turso')
  assert.equal(db.reason, 'The destination refused the token.')
  assert.deepEqual(status(db), { tone: 'warn', text: 'Last delivery failed' })
  assert.equal(hook.headerName, 'Authorization')
  assert.deepEqual(status(hook), { tone: 'off', text: 'Paused' })
  assert.equal(prom.label, 'Prometheus metrics')
  assert.equal(prom.url, '')
  assert.deepEqual(parseSync({ sinks: {} }).destinations, [])
  assert.throws(() => parseSync({ error: 'key' }))
})

test('only the three sync writes exist and each known refusal has plain copy', () => {
  assert.deepEqual(Object.keys(syncWrites).sort(), ['sync_apply', 'sync_remove', 'sync_test'])
  for (const message of Object.values(syncErrors)) assert.match(message, /^[A-Z].*\.$/)
  assert.ok(syncErrors.secret_again)
})

test('pausing sends only the id, resuming and testing reuse saved settings without a secret', () => {
  assert.deepEqual(pauseCommand(db), {
    op: 'sync_apply',
    body: { sink: { id: 'turso', enabled: false } },
  })
  assert.deepEqual(resumeCommand(hook), {
    op: 'sync_apply',
    body: {
      sink: {
        id: 'hook',
        label: 'Home webhook',
        type: 'webhook',
        level: 'full',
        enabled: true,
        url: 'https://hooks.example.com/lookout',
        interval: 300,
      },
    },
  })
  assert.deepEqual(resumeCommand(prom).body.sink, {
    id: 'prom',
    label: 'Prometheus metrics',
    type: 'metrics',
    level: 'totals',
    enabled: true,
  })
  const probe = testCommand(db)
  assert.equal(probe.op, 'sync_test')
  assert.ok(!('token' in probe.body))
  assert.deepEqual(removeCommand(db), {
    op: 'sync_remove',
    body: { id: 'turso', forget_queue: true },
  })
})

test('an edit is sent only when something changed and keeps the destination paused or running', () => {
  const draft = draftOf(hook)
  assert.equal(draft.token, '')
  assert.equal(saveCommand(draft, view, hook), undefined)
  const renamed = saveCommand({ ...draft, label: ' Office hook ' }, view, hook)
  assert.equal(renamed?.body.sink.enabled, false)
  assert.equal('label' in renamed!.body.sink && renamed.body.sink.label, 'Office hook')
  assert.ok(!('token' in renamed!.body))
  assert.ok(!('header' in renamed!.body.sink))
  const replaced = saveCommand({ ...draft, token: 'new-secret', header: 'X-Key: abc' }, view, hook)
  assert.equal(replaced?.body.token, 'new-secret')
  assert.equal('header' in replaced!.body.sink && replaced.body.sink.header, 'X-Key: abc')
  assert.equal(saveCommand({ ...draft, type: 'libsql', label: 'x' }, view, hook), undefined)
})

test('a saved secret never follows a destination to a new address', () => {
  assert.equal(origin('turso://Home.turso.io'), origin('https://home.turso.io:443/v2'))
  assert.notEqual(origin('https://a.example.com'), origin('https://a.example.com:8443'))
  const elsewhere = { ...draftOf(db), url: 'libsql://other.example.com' }
  assert.equal(draftProblem(elsewhere, view, db), 'The address changed. Enter the database token again.')
  assert.equal(saveCommand(elsewhere, view, db), undefined)
  assert.equal(saveCommand({ ...elsewhere, token: 'fresh' }, view, db)?.body.token, 'fresh')
  assert.ok(saveCommand({ ...draftOf(db), url: 'https://home.turso.io/v2' }, view, db))
})

test('a new destination is checked like the router checks it and gets a unique id', () => {
  const draft = {
    ...draftOf(),
    label: 'Turso',
    url: 'libsql://db.example.com',
    token: 'abc',
  }
  assert.deepEqual(saveCommand(draft, view)?.body, {
    sink: {
      id: 'turso_2',
      label: 'Turso',
      type: 'libsql',
      level: 'totals',
      enabled: true,
      url: 'libsql://db.example.com',
      interval: 3600,
    },
    token: 'abc',
  })
  assert.equal(saveCommand({ ...draft, label: '' }, view)?.body.sink.id, 'database')
  const problems: [Partial<typeof draft>, RegExp][] = [
    [{ token: '' }, /Enter the database token/],
    [{ token: 'a b' }, /Remove the spaces/],
    [{ url: '' }, /Enter the address/],
    [{ url: 'ftp://db.example.com' }, /turso:\/\//],
    [{ url: 'https://db.example.com/$(id)' }, /Remove the spaces and quotes/],
    [{ url: 'https://db.example.com:70000' }, /Check the destination address/],
    [{ label: 'Bob\'s "db"' }, /without quotes/],
    [{ level: 'full' }, /site lists/],
    [{ interval: 30 }, /schedule/],
  ]
  for (const [change, expected] of problems) {
    assert.match(draftProblem({ ...draft, ...change }, view) ?? '', expected)
    assert.equal(saveCommand({ ...draft, ...change }, view), undefined)
  }
  const webhook = {
    ...draft,
    type: 'webhook' as const,
    url: 'https://example.com/in',
  }
  assert.match(draftProblem({ ...webhook, header: 'Host: x' }, view) ?? '', /sets that header/)
  assert.match(draftProblem({ ...webhook, header: 'no colon' }, view) ?? '', /Name: value/)
  assert.match(draftProblem({ ...webhook, url: 'turso://example.com' }, view) ?? '', /https:\/\//)
  // A destination that already includes sites keeps that level while site lists are off.
  assert.ok(saveCommand({ ...draftOf(hook), label: 'Renamed' }, view, hook))
  const metrics = saveCommand({ ...draft, type: 'metrics', level: 'full', url: '', token: '' }, view)
  assert.deepEqual(metrics?.body, {
    sink: {
      id: 'turso_2',
      label: 'Turso',
      type: 'metrics',
      level: 'totals',
      enabled: true,
    },
  })
})

test('a save may need consent first and returns only a token the router just generated', () => {
  assert.deepEqual(saveOutcome({ ok: true, detail: 'Saved.' }), {
    state: 'saved',
  })
  assert.deepEqual(saveOutcome({ ok: true, token: 'ab'.repeat(16) }), {
    state: 'saved',
    token: 'ab'.repeat(16),
  })
  assert.deepEqual(saveOutcome({ ok: true, token: '<b>' + secret }), {
    state: 'saved',
  })
  assert.deepEqual(saveOutcome({ ok: false, need_consent: 'sync_migrate', detail: 'x' }), {
    state: 'consent',
  })
  assert.equal(saveOutcome({ ok: false, need_consent: 'other' }), null)
  const first = resumeCommand(db)
  assert.deepEqual(withConsent(first).body, {
    ...first.body,
    consents: ['sync_migrate'],
  })
  assert.ok(!('consents' in first.body))
})

test('a test result never repeats what the destination’s server said', () => {
  const leak = 'Couldn’t reach the database: <html>' + secret + '</html>. Check the address and the token.'
  const failed = testOutcome('libsql', { ok: false, detail: leak })
  assert.deepEqual(failed, {
    ok: false,
    text: 'Couldn’t connect. Check the address and the token.',
  })
  assert.equal(
    testOutcome('webhook', {
      ok: false,
      status: 403,
      detail: 'The receiver answered HTTP 403.',
    }).text,
    'The destination refused the shared secret.',
  )
  assert.equal(testOutcome('libsql', { ok: true, detail: secret, layout: 'current' }).text, 'Connected.')
  assert.equal(
    testOutcome('metrics', {
      ok: true,
      scrape: 'scrape_configs:\n  - job_name: lookout',
    }).ok,
    true,
  )
  assert.equal(testOutcome('metrics', { ok: true, scrape: 'x'.repeat(900) }).ok, false)
  assert.equal(testOutcome('webhook', null).ok, false)
})

test('demo edits change only the example list', () => {
  const paused = editDemoSync(view, pauseCommand(db))
  assert.equal(paused.destinations[0].enabled, false)
  assert.equal(view.destinations[0].enabled, true)
  assert.equal(editDemoSync(paused, resumeCommand(db)).destinations[0].enabled, true)
  assert.deepEqual(
    editDemoSync(view, removeCommand(hook)).destinations.map((d) => d.id),
    ['turso', 'prom'],
  )
  const added = saveCommand({ ...draftOf(), label: 'New', url: 'https://db.example.com', token: 't' }, view)!
  const next = editDemoSync(view, added, 1700000000)
  assert.equal(next.destinations.length, 4)
  assert.ok(!JSON.stringify(next).includes('"t"'))
  assert.equal(editDemoSync(view, testCommand(db)), view)
})
