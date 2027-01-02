import { useConfirmation } from '@/admin/confirmation'
import { isReadOnly } from '@/transport'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, View } from 'react-native'
import { useIsFocused } from 'expo-router'
import { useLibrary, useReading } from '@/connection/provider'
import { parseUpdate, type UpdateReport } from '@/admin/reports'
import { updateProgress, type Watch } from '@/admin/update-watch'
import { isUnconfirmed } from '@/transport/admin'
import { Close } from '@/onboarding/close'
import { Page } from '@/ui/connection-state'
import { Fact, Label, Line, Section, Surface, s } from '@/ui/core'
import Action from '@/ui/action'
import Primary from '@/ui/primary'

export default function Update() {
  const { current } = useLibrary()
  return (
    <Page sheet>
      <Close label="Close" />
      {current && !isReadOnly(current) && <UpdateDetails key={current.id} />}
    </Page>
  )
}

function UpdateDetails() {
  const confirmOnce = useConfirmation()
  const {
    current,
    source: { session },
  } = useLibrary()
  const { snapshot, scope } = useReading()
  const focused = useIsFocused()
  const ready = focused && !!scope
  const [reply, setReply] = useState<{ scope?: number; report: UpdateReport }>()
  const setData = (report: UpdateReport) => setReply({ scope, report })
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState<'check' | 'install'>()
  const [revision, setRevision] = useState(0)
  const writing = useRef(false)
  const watch = useRef<Watch | undefined>(undefined)
  const data = reply && (reply.scope === scope || watch.current) ? reply.report : undefined
  const [watching, setWatching] = useState(false)
  const [unreachable, setUnreachable] = useState(false)

  useEffect(() => {
    if (!session || !ready || pending) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function read() {
      try {
        const raw = await session!.query('update', {}, controller.signal)
        if (controller.signal.aborted || writing.current) return
        const report = parseUpdate(raw)
        const result = updateProgress(report, watch.current, Date.now())
        watch.current = result.watch
        setWatching(!!result.watch)
        setUnreachable(false)
        setData(report)
        if (result.message) setMessage(result.message)
      } catch {
        if (controller.signal.aborted || writing.current) return
        setUnreachable(true)
      }
      if (watch.current) {
        const elapsed = Date.now() - watch.current.started
        timer = setTimeout(read, elapsed > 300_000 ? 15_000 : 2_000)
      }
    }
    void read()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [session, ready, scope, pending, revision])

  async function run(target?: string) {
    if (!ready || !session || writing.current || watch.current) return
    writing.current = true
    setMessage('')
    setPending(target ? 'install' : 'check')
    try {
      if (target) {
        await session.command({ op: 'update_install', version: target, body: {} })
        watch.current = { target, started: Date.now() }
        setWatching(true)
      } else {
        const raw = await session.command({ op: 'update_check', body: {} })
        setData(parseUpdate(raw))
      }
    } catch (cause) {
      if (target && isUnconfirmed(cause)) {
        watch.current = { target, started: Date.now() }
        setWatching(true)
      } else {
        setMessage(cause instanceof Error ? cause.message : 'Couldn’t reach the router.')
      }
    } finally {
      writing.current = false
      setPending(undefined)
      // A lost response may mean an install started. Only read its status.
      setRevision((n) => n + 1)
    }
  }
  function confirm(target: string) {
    Alert.alert(
      'Install Lookout ' + target + '?',
      'Lookout on ' +
        current?.name +
        ' will restart. You may lose the connection briefly. Keep the router powered on.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Install', onPress: confirmOnce(() => void run(target)) },
      ],
    )
  }

  if (!snapshot) return null
  if (unreachable && !watching)
    return (
      <Surface>
        <Action
          title="Try again"
          detail="Couldn’t read the installed version."
          press={() => setRevision((n) => n + 1)}
        />
      </Surface>
    )
  if (!data) return ready ? <ActivityIndicator /> : null
  const target = data.latest
  const progress =
    pending === 'check'
      ? 'Checking for updates…'
      : pending === 'install'
        ? 'Starting update…'
        : watching
          ? unreachable || !ready
            ? 'Waiting for Lookout to reconnect…'
            : (data.job?.step ?? 'Verifying installed version…')
          : null
  const failure = data.job?.to === (target ?? data.current) && data.job?.failure
  return (
    <>
      <Surface>
        <Fact label="Installed" value={data.current} />
        <Line />
        {progress ? (
          <View accessibilityLiveRegion="polite" style={[s.row, s.inset]}>
            <ActivityIndicator />
            <Label style={{ flex: 1 }}>{progress}</Label>
          </View>
        ) : (
          <>
            <Fact label={target ? 'Lookout ' + target : 'Status'} value={data.status} />
            {!!data.checked && (
              <Fact label="Last checked" value={new Date(data.checked * 1000).toLocaleString()} />
            )}
          </>
        )}
      </Surface>
      {!progress && !!(message || data.reason || failure) && (
        <Label accessibilityLiveRegion="polite" muted>
          {message || data.reason || failure}
        </Label>
      )}
      {!progress && ready && session && data.canInstall && target && (
        <Primary title="Install update" press={() => confirm(target)} />
      )}
      {!progress && ready && session && data.canCheck && (
        <Primary secondary title="Check now" press={() => void run()} />
      )}
      {!progress && target && data.notes.length > 0 && (
        <Section title="What’s new">
          <View style={[s.inset, { gap: 14 }]}>
            {data.notes.map((note, index) => (
              <Label key={index} selectable>
                {note}
              </Label>
            ))}
          </View>
        </Section>
      )}
    </>
  )
}
