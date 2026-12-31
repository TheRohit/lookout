const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
const text = (v: unknown) => (typeof v === 'string' ? v : '')
const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
const rows = (v: unknown) => {
  // Empty Lua arrays can be encoded as {}.
  if (Array.isArray(v)) return v.map(record)
  if (v && typeof v === 'object' && !Object.keys(v).length) return []
  throw Error('Report unavailable')
}
export function parseDiagnostics(raw: unknown) {
  return rows(record(raw).checks)
    .filter((c) => text(c.label))
    .map((c, i) => ({
      id: text(c.id) || String(i),
      label: text(c.label),
      summary: text(c.summary),
      status: text(c.status),
      fix: text(record(c.fix).text),
      detail: text(c.detail),
      affects: Array.isArray(c.affects) ? c.affects.map(text).filter(Boolean).join(', ') : '',
    }))
}
export function parseDestinations(raw: unknown) {
  const data = record(raw)
  const levels = record(data.levels)
  // Accept no destination URLs, request headers, tokens or server error texts.
  return rows(data.sinks).map((sink, i) => {
    const s = record(sink.status)
    return {
      id: text(sink.id) || String(i),
      label: text(sink.label) || 'Destination',
      level: text(levels[text(sink.level)]),
      enabled: sink.enabled === true,
      mark:
        sink.type === 'metrics'
          ? 'prometheus'
          : sink.type === 'libsql' &&
              /(^|\.)turso\.(io|tech)$/i.test(text(sink.host) || (sink.id === 'turso' ? 'turso.io' : ''))
            ? 'turso'
            : null,
      metrics: sink.type === 'metrics',
      interval: number(sink.interval),
      queued: number(s.queued_rows),
      dropped: number(s.dropped),
      last: number(s.last_ok),
      retry: number(s.next_retry),
      failures: number(s.fails) ?? 0,
    }
  })
}
export function demoChecks() {
  return parseDiagnostics({
    checks: [
      { label: 'Internet', status: 'ok', summary: 'The router is online.' },
      { label: 'Local network', status: 'ok', summary: 'All eight connected devices have an address.' },
      { label: 'Wi-Fi', status: 'ok', summary: 'Three radios are serving Home.' },
      { label: 'DNS', status: 'ok', summary: 'The router is recording DNS requests.' },
      {
        label: 'Hardware offload',
        status: 'degraded',
        summary: 'Some per-app traffic totals are estimates.',
        affects: ['Live connections', 'Insights'],
        fix: { text: 'Check the software and hardware offload settings if you need exact counts.' },
      },
    ],
  })
}
export function demoSync() {
  return parseDestinations({
    sinks: [
      {
        id: 'home',
        label: 'Home archive',
        level: 'totals',
        enabled: true,
        interval: 900,
        status: { queued_rows: 0, dropped: 0, last_ok: Math.floor(Date.now() / 1000) - 120 },
      },
    ],
    levels: { totals: 'Totals only' },
  })
}

function version(value: unknown) {
  const v = text(value)
  return /^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(v) ? v : null
}

function newer(candidate: string, current: string) {
  const a = candidate.split('.').map(Number)
  const b = current.split('.').map(Number)
  return (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) > 0
}

// Only include notes for the release being offered. Treat remote notes as
// plain text, with the same size limits as the router's changelog reader.
function releaseNotes(raw: unknown, latest: string) {
  if (!Array.isArray(raw)) return []
  const release = raw
    .slice(0, 6)
    .map(record)
    .find((r) => r.version === latest)
  if (!release) return []
  const lines = [release.intro]
  if (Array.isArray(release.sections)) {
    for (const section of release.sections.slice(0, 12).map(record)) {
      lines.push(section.p)
      if (Array.isArray(section.items)) lines.push(...section.items.slice(0, 12))
    }
  }
  return lines
    .map((line) =>
      text(line)
        .slice(0, 400)
        .replace(/\*\*|`/g, '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(Boolean)
    .slice(0, 12)
}

const progress = new Map([
  ['download', 'Downloading update'],
  ['install', 'Installing update'],
  ['start', 'Restarting Lookout'],
  ['rollback', 'Restoring previous version'],
])
const failures = new Map([
  ['download', 'The router couldn’t download or verify the update.'],
  ['install', 'The router couldn’t install the update.'],
  ['start', 'Lookout couldn’t start after the update.'],
  ['busy', 'Another installation was in progress.'],
  ['stopped', 'The update stopped before it finished.'],
  ['spawn', 'The router couldn’t start the update.'],
  ['kind', 'This installation requires a manual update.'],
])

function installJob(raw: unknown) {
  const j = record(raw)
  const id = text(j.id)
  const from = version(j.from)
  const to = version(j.to)
  if (!/^[a-zA-Z0-9-]{1,64}$/.test(id) || !from || !to || typeof j.done !== 'boolean') return null
  const steps = Array.isArray(j.steps) ? j.steps.slice(0, 8).map(record) : []
  const active = steps.find((step) => step.status === 'running')
  const ok = j.done && j.ok === true
  // Never forward installer output, raw reasons, shell commands or technical details.
  return {
    id,
    from,
    to,
    done: j.done,
    ok,
    rolledBack: j.done && !ok && j.rolled_back === true,
    step: j.done ? null : (progress.get(text(active?.id)) ?? 'Updating Lookout'),
    failure: j.done && !ok ? (failures.get(text(j.error)) ?? 'The update didn’t finish.') : null,
  }
}

export type UpdateReport = ReturnType<typeof parseUpdate>

export function parseUpdate(raw: unknown) {
  const data = record(raw)
  const current = data.current === 'dev' ? 'dev' : version(data.current)
  if (!current) throw Error('Version unavailable')
  const candidate = version(data.latest)
  const latest =
    current !== 'dev' && data.newer === true && candidate && newer(candidate, current) ? candidate : null
  const install = record(data.install)
  const job = installJob(install.job)
  const running = record(install.job).done === false || install.why === 'running'
  const failed = job?.done && !job.ok && job.to === (latest ?? current)
  const canCheck = current !== 'dev' && data.status !== 'dev' && !running
  // A failed check can retain a cached version. Require a successful check
  // and explicit permission from this router before offering installation.
  const canInstall =
    canCheck &&
    !!latest &&
    data.status === 'ok' &&
    install.can === true &&
    !install.why &&
    (install.job == null || !!job)
  const status = running
    ? 'Installing update'
    : data.status === 'error'
      ? 'Last check failed'
      : failed
        ? job.rolledBack && current === job.from
          ? 'Previous version restored'
          : 'Installation failed'
        : current === 'dev' || data.status === 'dev'
          ? 'Development build'
          : data.status === 'never'
            ? 'Not checked yet'
            : latest
              ? 'Update available'
              : data.status === 'ok' && data.newer === false
                ? 'Up to date'
                : 'Status unavailable'
  let reason: string | null = null
  if (latest && !running && !canInstall) {
    if (data.status !== 'ok') reason = 'Check for updates again before installing.'
    else if (install.why === 'setup') reason = 'Finish setting up Lookout before updating.'
    else if (install.why === 'kind') reason = 'This installation requires a manual update.'
    else reason = 'This router hasn’t confirmed it can install the update.'
  }
  const checked = number(data.checked)
  return {
    current,
    status,
    latest,
    checked: checked && Number.isFinite(new Date(checked * 1000).getTime()) ? checked : null,
    running,
    canCheck,
    canInstall,
    reason,
    notes: latest ? releaseNotes(data.notes, latest) : [],
    job,
  }
}
export function demoUpdate() {
  return parseUpdate({
    current: '2.0.0',
    status: 'ok',
    newer: false,
    checked: Math.floor(Date.now() / 1000) - 3600,
  })
}
