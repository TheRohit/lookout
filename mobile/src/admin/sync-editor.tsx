import { useRef, useState, type ComponentRef } from 'react'
import { View } from 'react-native'
import { Choices } from '@/network/choices'
import { EditField } from '@/ui/edit-sheet-field'
import { EditSheet } from '@/ui/edit-sheet'
import { Label, usePalette } from '@/ui/core'
import {
  draftOf,
  draftProblem,
  kindOf,
  kinds,
  levelAllowed,
  levelOf,
  levels,
  moved,
  saveCommand,
  scheduleName,
  schedules,
  type Destination,
  type Draft,
  type SyncCommand,
  type SyncView,
} from './sync-command'

type Save = Extract<SyncCommand, { op: 'sync_apply' }>

function Field({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Label>{title}</Label>
      {children}
    </View>
  )
}

// Add a destination, or change one. Secrets are typed here and sent once; a saved one is never
// shown, only replaced.
export function SyncEditor({
  view,
  saved,
  ap,
  enabled,
  cancel,
  submit,
}: {
  view: SyncView
  saved?: Destination
  ap: boolean
  enabled: boolean
  cancel: () => void
  submit: (command: Save, draft: Draft) => void
}) {
  const p = usePalette()
  const [draft, setDraft] = useState(() => draftOf(saved))
  const [touched, setTouched] = useState(false)
  const set = (change: Partial<Draft>) => {
    setTouched(true)
    setDraft((d) => ({ ...d, ...change }))
  }
  const url = useRef<ComponentRef<typeof EditField>>(null)
  const token = useRef<ComponentRef<typeof EditField>>(null)
  const kind = kindOf(draft.type)
  const metrics = draft.type === 'metrics'
  const webhook = draft.type === 'webhook'
  const secret = webhook ? 'Shared secret' : 'Token'
  const replaced = moved(draft, saved)
  const problem = draftProblem(draft, view, saved, ap)
  const command = saveCommand(draft, view, saved, ap)
  const offered = levels.filter((l) => levelAllowed(l.level, view, saved, ap))
  const intervals = schedules.some((x) => x.seconds === draft.interval)
    ? schedules
    : [...schedules, { seconds: draft.interval, name: scheduleName(draft.interval) }]
  return (
    <EditSheet
      title={saved ? 'Edit ' + saved.label : 'Add destination'}
      cancel={cancel}
      confirm={() => command && submit(command, draft)}
      disabled={!command || !enabled}
    >
      {(save) => (
        <>
          {!saved && (
            <Choices
              label="Kind of destination"
              labels={kinds.map((k) => k.name)}
              value={kind.name}
              change={(name) => {
                const type = kinds.find((k) => k.name === name)?.type
                if (type)
                  set({
                    type,
                    level: type === 'metrics' ? 'totals' : draft.level,
                  })
              }}
            />
          )}
          <Label muted>{kind.about}</Label>
          <Field title="Name">
            <EditField
              accessibilityLabel="Name"
              autoFocus={!!saved}
              value={draft.label}
              onChangeText={(label) => set({ label })}
              maxLength={40}
              placeholder={kind.label}
              returnKeyType={metrics ? 'done' : 'next'}
              submitBehavior={metrics ? 'blurAndSubmit' : 'submit'}
              onSubmitEditing={metrics ? save : () => url.current?.focus()}
            />
          </Field>
          {!metrics && (
            <>
              <Field title={webhook ? 'Webhook address' : 'Database address'}>
                <EditField
                  ref={url}
                  accessibilityLabel={webhook ? 'Webhook address' : 'Database address'}
                  autoCapitalize="none"
                  keyboardType="url"
                  textContentType="URL"
                  selectTextOnFocus={false}
                  value={draft.url}
                  onChangeText={(value) => set({ url: value })}
                  maxLength={300}
                  placeholder={webhook ? 'https://example.com/lookout' : 'libsql://your-db.example.com'}
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => token.current?.focus()}
                />
              </Field>
              <Field title={secret}>
                <EditField
                  ref={token}
                  accessibilityLabel={secret}
                  secureTextEntry
                  autoCapitalize="none"
                  autoComplete="off"
                  textContentType="none"
                  value={draft.token}
                  onChangeText={(value) => set({ token: value })}
                  maxLength={4096}
                  placeholder={
                    saved?.hasToken
                      ? replaced
                        ? 'Type it again for the new address'
                        : 'Saved. Type a new one to replace it.'
                      : webhook
                        ? 'Signs every batch'
                        : 'The database’s auth token'
                  }
                  onSubmitEditing={webhook ? undefined : save}
                />
              </Field>
              {webhook && (
                <Field title="Extra header (optional)">
                  <EditField
                    accessibilityLabel="Extra header, optional"
                    secureTextEntry
                    autoCapitalize="none"
                    autoComplete="off"
                    textContentType="none"
                    value={draft.header}
                    onChangeText={(header) => set({ header })}
                    maxLength={300}
                    placeholder={
                      saved?.headerName && !replaced ? saved.headerName + ': (saved)' : 'Name: value'
                    }
                    onSubmitEditing={save}
                  />
                </Field>
              )}
              <Field title="Included data">
                <Choices
                  preferMenu
                  label="Included data"
                  labels={offered.map((l) => l.name)}
                  value={levelOf(draft.level).name}
                  change={(name) => {
                    const level = levels.find((l) => l.name === name)?.level
                    if (level) set({ level })
                  }}
                />
                <Label muted>{levelOf(draft.level).about}</Label>
              </Field>
              <Field title="Upload schedule">
                <Choices
                  preferMenu
                  label="Upload schedule"
                  labels={intervals.map((x) => x.name)}
                  value={scheduleName(draft.interval)}
                  change={(name) => {
                    const interval = intervals.find((x) => x.name === name)?.seconds
                    if (interval) set({ interval })
                  }}
                />
              </Field>
            </>
          )}
          {problem && touched && (
            <Label accessibilityLiveRegion="polite" style={{ color: p.bad }}>
              {problem}
            </Label>
          )}
        </>
      )}
    </EditSheet>
  )
}
