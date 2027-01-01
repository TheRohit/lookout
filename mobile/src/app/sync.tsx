import { useCallback, useState, useEffect } from 'react'
import { AppState, View } from 'react-native'
import { AppTile } from '@/icons'
import { Permission, Row } from '@/admin/controls'
import Setting from '@/admin/switch'
import { useSyncActions } from '@/admin/sync-actions'
import { SyncEditor } from '@/admin/sync-editor'
import {
  demoSyncView,
  kindOf,
  levelOf,
  parseSync,
  pauseCommand,
  removeCommand,
  resumeCommand,
  saveOutcome,
  scheduleName,
  status,
  testCommand,
  testOutcome,
  withConsent,
  type Destination,
  type SyncCommand,
  type SyncView,
} from '@/admin/sync-command'
import { useIsFocused } from 'expo-router'
import { useLibrary, useReading } from '@/connection/provider'
import { Disclosure } from '@/network/layout'
import { useReport } from '@/reports/report'
import { Page } from '@/ui/connection-state'
import { Dashboard } from '@/ui/dashboard'
import { AppIcon, Fact, Heading, Label, Line, Surface, s, usePalette } from '@/ui/core'

type Save = Extract<SyncCommand, { op: 'sync_apply' }>
// Shown once, after a test or after the router generates a Prometheus token.
type Result = { title: string; text: string; code?: string; bad?: boolean }

export default function Sync() {
  const { data, notice, preview, reload } = useReport('sync', parseSync, demoSyncView)
  const { snapshot } = useReading()
  const p = usePalette()
  const [example, setExample] = useState<SyncView>()
  const view = preview ? (example ?? data) : data
  const editDemo = useCallback(
    (edit: (v: SyncView) => SyncView) => setExample((v) => edit(v ?? demoSyncView())),
    [],
  )
  const actions = useSyncActions(reload, editDemo)
  const [open, setOpen] = useState<string>()
  const [edit, setEdit] = useState<{ saved?: Destination }>()
  const [result, setResult] = useState<Result>()
  const { source } = useLibrary()
  const focused = useIsFocused()
  useEffect(() => {
    function hide() {
      setResult(undefined)
      setEdit(undefined)
    }
    hide()
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') hide()
    })
    const blur = AppState.addEventListener('blur', hide)
    return () => {
      subscription.remove()
      blur.remove()
    }
  }, [source, focused])
  const ap = !!snapshot?.router.ap
  const list = view?.destinations ?? []
  const on = list.filter((d) => d.enabled).length

  // Saving or resuming a database can find an older table layout. The router changes nothing
  // until the owner agrees to rebuild the tables.
  function save(command: Save, name: string, title: string, detail: string, success: string) {
    const finish = (raw: unknown) => {
      const outcome = saveOutcome(raw)
      if (outcome?.state === 'saved' && outcome.token)
        setResult({
          title: 'Prometheus token',
          text: 'Prometheus sends this as a bearer token. Copy it now. It is shown only once.',
          code: outcome.token,
        })
      if (outcome?.state !== 'consent') return
      return {
        command: withConsent(command),
        title: 'Upgrade ' + name + '’s tables?',
        detail:
          'This database uses an older table layout. Saving rebuilds three tables in one step. Export the database first.',
        confirm: 'Upgrade and save',
        success,
        onResult: (again: unknown) => {
          finish(again)
        },
      }
    }
    setResult(undefined)
    actions.run({
      command,
      title,
      detail,
      confirm: 'Save',
      success,
      onResult: finish,
    })
  }

  function controls(d: Destination) {
    const metrics = d.type === 'metrics'
    return (
      <>
        <Setting
          title="Send data"
          detail={
            d.enabled
              ? metrics
                ? 'Prometheus can read this router’s figures.'
                : 'Pausing keeps the settings. New data won’t be queued.'
              : 'Paused. Nothing is sent.'
          }
          value={d.enabled}
          enabled={actions.enabled}
          change={(value) => {
            if (value)
              return save(
                resumeCommand(d),
                d.label,
                'Resume ' + d.label + '?',
                metrics
                  ? 'Prometheus can read this router’s figures again.'
                  : 'The router starts sending ' +
                      levelOf(d.level).name.toLowerCase() +
                      ' data within a minute.',
                d.label + ' resumed.',
              )
            setResult(undefined)
            actions.run({
              command: pauseCommand(d),
              title: 'Pause ' + d.label + '?',
              detail:
                'Nothing is sent until you resume it. Its settings and saved secret stay on the router.',
              confirm: 'Pause',
              success: d.label + ' paused.',
            })
          }}
        />
        <Line />
        <Row
          title={metrics ? 'Show scrape config' : 'Test connection'}
          icon={
            metrics
              ? { ios: 'doc.text', android: 'description' }
              : { ios: 'bolt.horizontal', android: 'sync_alt' }
          }
          disabled={!actions.enabled}
          onPress={() => {
            setResult(undefined)
            actions.run({
              command: testCommand(d),
              success: '',
              onResult: (raw) => {
                const outcome = actions.simulated
                  ? {
                      ok: true,
                      text: 'The demo doesn’t contact a real destination.',
                    }
                  : testOutcome(d.type, raw)
                setResult({
                  title: outcome.scrape
                    ? 'Scrape config'
                    : outcome.ok
                      ? d.label + ' works'
                      : 'Couldn’t connect to ' + d.label,
                  text: outcome.text,
                  code: outcome.scrape,
                  bad: !outcome.ok,
                })
              },
            })
          }}
        />
        <Line />
        <Row
          title="Edit settings"
          icon={{ ios: 'pencil', android: 'edit' }}
          disabled={!actions.enabled}
          onPress={() => setEdit({ saved: d })}
        />
        <Line />
        <Row
          title="Remove destination"
          detail={d.legacy ? 'Save this destination once from the dashboard before removing it.' : undefined}
          danger
          icon={{ ios: 'trash', android: 'delete' }}
          disabled={!actions.enabled || d.legacy}
          onPress={() => {
            setResult(undefined)
            actions.run({
              command: removeCommand(d),
              title: 'Remove ' + d.label + '?',
              detail:
                (d.queued
                  ? 'The router stops sending to it and discards ' +
                    d.queued.toLocaleString() +
                    ' queued records.'
                  : 'The router stops sending to it and forgets its saved secret.') +
                ' Data already delivered stays where it is.',
              confirm: 'Remove',
              destructive: true,
              success: d.label + ' removed.',
            })
          }}
        />
      </>
    )
  }

  return (
    <Page>
      {notice}
      {view && (
        <View style={{ gap: 6 }}>
          <Heading
            title={
              list.length
                ? on + ' of ' + list.length + (list.length === 1 ? ' destination' : ' destinations') + ' on'
                : 'No sync destinations'
            }
          />
          <Label muted>
            {list.length
              ? 'Each destination gets a copy of the data you choose for it.'
              : 'Add a destination to back up history or share data with your own tools.'}
          </Label>
        </View>
      )}
      {view && !actions.paired && <Permission admin={actions} />}
      {result && focused && snapshot && !actions.paired && (
        <Surface>
          <View style={[s.inset, { gap: 8 }]} accessibilityLiveRegion="polite">
            <View style={[s.row, { gap: 8, alignItems: 'flex-start' }]}>
              <AppIcon
                size={18}
                name={
                  result.bad
                    ? {
                        ios: 'exclamationmark.triangle.fill',
                        android: 'warning',
                      }
                    : { ios: 'checkmark.circle.fill', android: 'check_circle' }
                }
                color={result.bad ? p.amber : p.good}
              />
              <Label style={{ flex: 1, fontWeight: '600' }}>{result.title}</Label>
            </View>
            <Label muted>{result.text}</Label>
            {!!result.code && <Label selectable>{result.code}</Label>}
          </View>
          <Line />
          <Row title="Done" onPress={() => setResult(undefined)} />
        </Surface>
      )}
      {view?.destinations.map((d) => {
        const state = status(d)
        const expanded = (open ?? list[0].id) === d.id
        return (
          <Surface key={d.id}>
            <Disclosure
              title={d.label}
              description={[kindOf(d.type).name, state.text].join(' · ')}
              expanded={expanded}
              onPress={() => setOpen(expanded ? '' : d.id)}
              leading={
                d.mark ? (
                  <AppTile sync name={d.mark} />
                ) : (
                  <AppIcon
                    size={24}
                    name={
                      state.tone === 'warn'
                        ? {
                            ios: 'exclamationmark.icloud',
                            android: 'cloud_off',
                          }
                        : { ios: 'icloud', android: 'cloud' }
                    }
                    color={state.tone === 'off' ? p.secondary : state.tone === 'warn' ? p.amber : p.ink}
                  />
                )
              }
            >
              {!!d.reason && d.enabled && (
                <>
                  <Label style={s.inset}>
                    {d.reason} The router keeps the data and tries again
                    {d.retry ? ' at ' + new Date(d.retry * 1000).toLocaleTimeString() : ' soon'}.
                  </Label>
                  <Line />
                </>
              )}
              <Fact label="Included" value={levelOf(d.level).name} />
              {d.type !== 'metrics' && (
                <>
                  {!!d.interval && <Fact label="Schedule" value={scheduleName(d.interval)} />}
                  {!!d.last && (
                    <Fact
                      label="Last sent"
                      value={new Date(d.last * 1000).toLocaleString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    />
                  )}
                  <Fact label="Queued records" value={d.queued?.toLocaleString()} />
                  {!!d.dropped && <Fact label="Dropped" value={d.dropped.toLocaleString()} />}
                </>
              )}
              {!actions.paired && (
                <>
                  <Line />
                  {controls(d)}
                </>
              )}
            </Disclosure>
          </Surface>
        )
      })}
      {view && !actions.paired && (
        <Surface>
          <Row
            title="Add destination"
            detail="A database, a webhook or Prometheus."
            icon={{ ios: 'plus.circle.fill', android: 'add_circle' }}
            disabled={!actions.enabled}
            onPress={() => setEdit({})}
          />
        </Surface>
      )}
      {view && edit && !actions.paired && (
        <SyncEditor
          view={view}
          saved={edit.saved}
          ap={ap}
          enabled={actions.enabled}
          cancel={() => setEdit(undefined)}
          submit={(command, draft) => {
            const saved = edit.saved
            setEdit(undefined)
            const sink = command.body.sink
            const name = 'label' in sink ? sink.label : (saved?.label ?? '')
            const kind = kindOf(draft.type)
            save(
              command,
              name,
              saved ? 'Save changes to ' + saved.label + '?' : 'Add ' + name + '?',
              saved
                ? saved.enabled
                  ? 'The new settings apply from the next upload.'
                  : 'It stays paused until you resume it.'
                : draft.type === 'metrics'
                  ? 'The router creates a token for Prometheus and shows it once.'
                  : 'The router starts sending ' +
                    levelOf(draft.level).name.toLowerCase() +
                    ' data to this ' +
                    kind.name.toLowerCase() +
                    ' within a minute.',
              saved ? name + ' saved.' : name + ' added.',
            )
          }}
        />
      )}
      {view && (
        <Label muted>
          Each destination can queue up to {view.queueMb ?? 4} MB on the router. When full, the oldest records
          are dropped first.
        </Label>
      )}
      {!preview && (
        <Surface>
          <Dashboard page="sync" title="Preview the data on the dashboard" />
        </Surface>
      )}
    </Page>
  )
}
