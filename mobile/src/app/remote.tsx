import { InviteRow } from '@/pairing/invite-row'
import { WebGlyph } from '@/icons'
import { useEffect, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { useIsFocused } from 'expo-router'
import { useLibrary, useReading } from '@/connection/provider'
import { useAdmin, Row, Permission } from '@/admin/controls'
import { Label, Line, Section, Surface, Fact, bytes, s } from '@/ui/core'
import { Dashboard } from '@/ui/dashboard'
import { Destination } from '@/ui/destination'
import { BrowserSignIn } from '@/ui/access-button'
import { Page } from '@/ui/connection-state'
import { option } from '@/onboarding/routes'
import { RouteMark, ServiceMark } from '@/onboarding/services'
import { readServices, serviceActions, serviceState, type Services } from '@/onboarding/remote-status'

const paths = ['tailscale', 'cloudflare'] as const

function RouterServices() {
  const { source } = useLibrary()
  const session = source.session
  const { snapshot, via, error, stale, refreshing } = useReading()
  const focused = useIsFocused()
  const admin = useAdmin()
  const ready = focused && !!session && !!snapshot && !error && !stale && !refreshing
  const [details, setDetails] = useState<Services>()
  const [message, fail] = useState('')
  const [reload, retry] = useState(0)
  useEffect(() => {
    setDetails(undefined)
    fail('')
    if (!ready || !session) return
    const request = new AbortController()
    session
      .query('remote_status', {}, request.signal)
      .catch((err) => {
        if (request.signal.aborted) throw err
        return session.query('remote', {}, request.signal)
      })
      .then(readServices)
      .then((value) => {
        if (!request.signal.aborted) setDetails(value)
      })
      .catch((err) => {
        if (!request.signal.aborted) fail(err instanceof Error ? err.message : 'Couldn’t check the router.')
      })
    return () => request.abort()
  }, [ready, session, via, reload])
  if (!ready) return null
  if (message)
    return (
      <Surface>
        <Row title="Check services again" detail={message} onPress={() => retry(reload + 1)} />
      </Surface>
    )
  if (!details) return <ActivityIndicator accessibilityLabel="Checking remote services" />
  return (
    <>
      <Section title="Router services" immediate action="Refresh" press={() => retry((n) => n + 1)}>
        {paths.map((path, i) => {
          const service = details[path]
          return (
            <View key={path}>
              {!!i && <Line inset={0} />}
              <View style={[s.inset, s.row]}>
                <ServiceMark service={path} />
                <View style={{ flex: 1, gap: 4 }}>
                  <Label style={{ fontWeight: '600' }}>
                    {path === 'tailscale' ? 'Private VPN' : 'Web tunnel'}
                  </Label>
                  <Label muted>
                    {serviceState(service)}
                    {service.version ? ' · ' + service.version : ''}
                  </Label>
                </View>
              </View>
              {path === 'tailscale' ? (
                <>
                  <Fact label="Hostname" value={service.name} />
                  <Fact label="VPN address" value={service.ip4 ?? service.ip6} />
                </>
              ) : (
                <>
                  <Fact label="Connections" value={service.connections} />
                  <Fact label="Hostname" value={service.hostname} />
                  {service.managed && (
                    <Fact
                      label="Sign-in check"
                      value={
                        service.verify === 'exposed'
                          ? 'Public access detected'
                          : service.verified
                            ? 'Verified on last check'
                            : 'Unconfirmed'
                      }
                    />
                  )}
                </>
              )}
              {service.rss_kb != null && <Fact label="Memory" value={bytes(service.rss_kb * 1024)} />}
              {via === 'local' &&
                serviceActions(path, service).map((verb) => {
                  const name = path === 'tailscale' ? 'private VPN' : 'web tunnel'
                  const stop = verb === 'disconnect',
                    check = verb === 'verify'
                  const title = check ? 'Check tunnel sign-in' : (stop ? 'Turn off ' : 'Turn on ') + name
                  return (
                    <Row
                      key={verb}
                      title={title}
                      disabled={!admin.enabled}
                      icon={
                        check
                          ? { ios: 'checkmark.shield', android: 'verified_user' }
                          : { ios: 'power', android: 'power_settings_new' }
                      }
                      onPress={() =>
                        admin.confirm({
                          title: title + '?',
                          command: check
                            ? { op: 'remote_verify', body: { kind: 'cloudflare' } }
                            : { op: stop ? 'remote_disconnect' : 'remote_connect', body: { kind: path } },
                          detail: check
                            ? 'The router will check whether the public hostname requires sign-in. A paused tunnel starts for this check and stays on if verified.'
                            : stop
                              ? 'Anyone using this service to reach the router will be disconnected.'
                              : 'This will restore remote access with the saved settings.',
                          confirm: check ? 'Check' : stop ? 'Turn off' : 'Turn on',
                          destructive: stop,
                          success: check
                            ? 'Tunnel sign-in verified.'
                            : stop
                              ? 'Service turned off.'
                              : 'Service turned on.',
                        })
                      }
                    />
                  )
                })}
            </View>
          )
        })}
      </Section>
      <Permission admin={admin} />
    </>
  )
}

export default function Remote() {
  const { current } = useLibrary()
  const { via, error, stale, snapshot } = useReading()
  const admin = useAdmin()
  if (!current) return null
  const live = !!snapshot && !!via && !error && !stale
  const management = !admin.paired && !admin.simulated
  return (
    <Page>
      <View style={{ gap: 12, paddingHorizontal: 4 }}>
        <View style={[s.row, { alignItems: 'flex-start' }]}>
          {via ? <RouteMark via={via} size={28} /> : <WebGlyph name="network" size={28} />}
          <View style={{ flex: 1, gap: 4 }}>
            <Label accessibilityRole="header" style={{ fontSize: 23, lineHeight: 29, fontWeight: '700' }}>
              {admin.simulated ? 'Try remote access' : live ? 'Using ' + option[via].tab : 'This device'}
            </Label>
            <Label muted selectable>
              {admin.simulated
                ? 'Connect a real router to check its remote services.'
                : live
                  ? current[via]
                  : current.name}
            </Label>
          </View>
        </View>
      </View>
      {management && <RouterServices />}
      <Section title="Connect away from home">
        {paths.map((path, i) => (
          <View key={path}>
            {!!i && <Line />}
            <View style={[s.inset, s.row, { alignItems: 'flex-start' }]}>
              <ServiceMark service={path} />
              <View style={{ flex: 1, gap: 5 }}>
                <Label style={{ fontWeight: '600' }}>{option[path].label}</Label>
                <Label muted>
                  {path === 'tailscale'
                    ? 'Join the same private network as your router. Use its secure .ts.net address.'
                    : 'Protect the entire dashboard hostname with browser sign-in. A running tunnel alone can still be public.'}
                </Label>
                {current[path] && <Label selectable>{current[path]}</Label>}
              </View>
            </View>
          </View>
        ))}
        {current.cloudflare && error?.code !== 'access' && (
          <>
            <Line />
            <BrowserSignIn origin={current.cloudflare} />
          </>
        )}
        <Line />
        {admin.paired ? (
          <Destination
            title="Pair another address"
            href={{ pathname: '/scan', params: { attach: current.id } }}
            icon={{ ios: 'qrcode.viewfinder', android: 'qr_code_scanner' }}
          />
        ) : (
          <Destination
            title="Edit saved addresses"
            href={{ pathname: '/connect', params: { id: current.id } }}
            icon={{ ios: 'pencil', android: 'edit' }}
          />
        )}
      </Section>
      {admin.paired && (
        <Label muted>
          On the dashboard, choose Pair phone for each additional address. Paired phones can only view network
          data.
        </Label>
      )}
      {!admin.simulated && (
        <Surface>
          <Dashboard page="remote" title="Configure remote access" />
        </Surface>
      )}
      {management && (
        <>
          <Section title="Paired phones">
            <InviteRow key={current.id + via} disabled={!admin.enabled} />
            <Line />
            <Row
              title="Revoke paired phones"
              detail="Disconnect every device paired by code and cancel unused codes. Dashboard keys stay valid."
              danger
              disabled={!admin.enabled}
              onPress={() =>
                admin.confirm({
                  command: { op: 'mobile_revoke', body: {} },
                  title: 'Revoke all paired phones?',
                  detail:
                    'Every device paired to ' +
                    current.name +
                    ' by code will need a new code. Unused codes will expire immediately.',
                  confirm: 'Revoke all',
                  destructive: true,
                  success: 'Paired phones and unused codes have been revoked.',
                })
              }
            />
          </Section>
          <Permission admin={admin} />
        </>
      )}
    </Page>
  )
}
