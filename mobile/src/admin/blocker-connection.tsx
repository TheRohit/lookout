import { useConfirmation } from '@/admin/confirmation'
import { useEffect, useRef, useState } from 'react'
import { Alert, AppState, View } from 'react-native'
import { useLibrary } from '@/connection/provider'
import type { Via } from '@/transport'
import { isUnconfirmed } from '@/transport/admin'
import { Label, Line, Section, s, usePalette } from '@/ui/core'
import { EditField } from '@/ui/edit-sheet-field'
import { EditSheet } from '@/ui/edit-sheet'
import { Row } from './controls'
import { blockerStatus, credentialIssue, type BlockerAction } from './settings-command'

type Status = ReturnType<typeof blockerStatus>
type Login = Extract<BlockerAction, { action: 'connect' }>

function ConnectionForm({
  initial,
  cancel,
  submit,
}: {
  initial: string
  cancel: () => void
  submit: (login: Login) => void
}) {
  const p = usePalette()
  const [address, setAddress] = useState(initial)
  const [user, setUser] = useState('')
  const [password, setPassword] = useState('')
  const url = address.trim()
  const issue = credentialIssue(url, user, password)
  return (
    <EditSheet
      title="Connect DNS blocker"
      disabled={!!issue}
      cancel={cancel}
      confirm={() => submit({ action: 'connect', url, user, password })}
    >
      {(done) => (
        <>
          <Label muted>
            Use the web address your router can reach. The router verifies and saves the login.
          </Label>
          <View style={{ gap: 6 }}>
            <Label>Server address</Label>
            <EditField
              accessibilityLabel="Server address"
              placeholder="https://dns.home.arpa"
              autoCapitalize="none"
              autoComplete="off"
              keyboardType="url"
              value={address}
              onChangeText={setAddress}
              maxLength={280}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Label>Username</Label>
            <EditField
              accessibilityLabel="Username"
              autoCapitalize="none"
              autoComplete="off"
              value={user}
              onChangeText={setUser}
              maxLength={129}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Label>Password</Label>
            <EditField
              accessibilityLabel="Password"
              autoCapitalize="none"
              autoComplete="off"
              textContentType="none"
              secureTextEntry
              value={password}
              onChangeText={setPassword}
              maxLength={513}
              onSubmitEditing={done}
            />
          </View>
          {url && issue ? <Label style={{ color: p.bad }}>{issue}</Label> : null}
        </>
      )}
    </EditSheet>
  )
}

function summary(data: Status) {
  if (data.state === 'interrupted') return 'Finish setup on the dashboard before connecting.'
  if (data.state === 'unavailable') return data.reason || 'The saved server is unavailable.'
  if (data.state === 'managed') return 'This router already manages the blocker.'
  if (data.state === 'unsupported') return 'This router can’t connect to an external blocker.'
  if (data.state === 'detected') return data.reason || 'A server was detected on the router.'
  if (data.state === 'absent') return 'Connect an existing server to view its protection and blocklists.'
  return [
    data.protection != null && (data.protection ? 'Protection on' : 'Protection off'),
    data.filtering != null && (data.filtering ? 'Filtering on' : 'Filtering off'),
    data.lists != null && data.lists.toLocaleString() + (data.lists === 1 ? ' list' : ' lists'),
    data.rules != null && data.rules.toLocaleString() + (data.rules === 1 ? ' rule' : ' rules'),
  ]
    .filter(Boolean)
    .join(' · ')
}

// Checking a saved login can count toward the server's failure limit. Only
// contact the router on a deliberate tap, never on a snapshot refresh.
export function BlockerConnection({ via, enabled }: { via: Via; enabled: boolean }) {
  const confirmOnce = useConfirmation()
  const { current, source } = useLibrary()
  const [data, setData] = useState<Status>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<BlockerAction['action']>()
  const [editing, setEditing] = useState(false)
  const active = useRef(true)
  const saving = useRef(false)
  const secure = current?.[via]?.startsWith('https://')
  const saved = data?.state === 'connected' || data?.state === 'unavailable'
  const canConnect = saved || data?.state === 'absent' || data?.state === 'detected'
  useEffect(() => {
    active.current = true
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'background') setEditing(false)
    })
    return () => {
      active.current = false
      listener.remove()
    }
  }, [])

  async function request(body: BlockerAction) {
    if (!enabled || !active.current || saving.current || !source.session) return
    saving.current = true
    setBusy(body.action)
    setError('')
    try {
      const response = await source.session.command({ op: 'adguard_connection', via, body })
      if (active.current) setData(blockerStatus(response))
    } catch (cause) {
      if (!active.current) return
      if (isUnconfirmed(cause) || body.action === 'status') setData(undefined)
      setError(cause instanceof Error ? cause.message : 'Couldn’t check the connection.')
    } finally {
      saving.current = false
      if (active.current) setBusy(undefined)
    }
  }
  function confirm(login: Login) {
    setEditing(false)
    if (!active.current) return
    Alert.alert(
      saved ? 'Replace the saved connection?' : 'Connect to this server?',
      login.url +
        '\nYour router will verify and save the login for read-only checks. DNS settings won’t change.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Verify and connect', onPress: confirmOnce(() => void request(login)) },
      ],
    )
  }
  const pending =
    busy === 'status' ? 'Checking connection…' : busy === 'connect' ? 'Verifying login…' : 'Disconnecting…'
  return (
    <>
      <Section
        title="External DNS blocker"
        immediate
        action={data && !data.authPaused && enabled && !busy ? 'Refresh' : undefined}
        press={() => void request({ action: 'status' })}
      >
        {busy ? (
          <Row title={pending} />
        ) : !data ? (
          <Row
            title="Check connection"
            detail={error || 'View protection and blocklists without changing DNS.'}
            disabled={!enabled}
            onPress={() => void request({ action: 'status' })}
          />
        ) : (
          <>
            <Row
              title={data.url || (saved ? 'Saved connection' : 'Read-only connection')}
              value={data.version || undefined}
              detail={summary(data)}
            />
            {!!error && (
              <Label accessibilityLiveRegion="polite" style={s.inset}>
                {error}
              </Label>
            )}
            {canConnect && (
              <>
                <Line />
                {secure ? (
                  <Row
                    title={saved ? 'Reconnect' : 'Connect existing server'}
                    disabled={!enabled}
                    onPress={() => setEditing(true)}
                  />
                ) : (
                  <Row
                    title="Use an HTTPS dashboard"
                    detail="Switch to a secure connection before entering a login."
                  />
                )}
              </>
            )}
            {saved && (
              <>
                <Line />
                <Row
                  title="Disconnect"
                  danger
                  disabled={!enabled}
                  onPress={() =>
                    Alert.alert(
                      'Disconnect this server?',
                      'Remove the saved login from the router. DNS and filtering will keep working.',
                      [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Disconnect',
                          style: 'destructive',
                          onPress: confirmOnce(() => void request({ action: 'disconnect' })),
                        },
                      ],
                    )
                  }
                />
              </>
            )}
          </>
        )}
      </Section>
      {editing && secure && enabled && (
        <ConnectionForm initial={data?.url || ''} cancel={() => setEditing(false)} submit={confirm} />
      )}
    </>
  )
}
