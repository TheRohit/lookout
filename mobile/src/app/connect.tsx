import { RouteMark } from '@/onboarding/services'
import { useEffect, useRef, useState } from 'react'
import { Alert, ScrollView, View } from 'react-native'
import { fetch } from 'expo/fetch'
import { getNetworkStateAsync, NetworkStateType } from 'expo-network'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { accessToken, signIn } from '@/access'
import { prepare, type Network } from '@/connection/profiles'
import { report, useLibrary } from '@/connection/provider'
import { createTransport, normalizeOrigin, TransportError, type Via } from '@/transport'
import { option, routes, type Draft } from '@/onboarding/routes'
import { Close } from '@/onboarding/close'
import NetworkForm from '@/ui/network-form'
import { Label, Line, s, Surface, usePalette } from '@/ui/core'
import { OpenDashboard } from '@/ui/access-button'
import Primary from '@/ui/primary'

export default function Connect() {
  const { library, commit } = useLibrary()
  const { id, via: requested } = useLocalSearchParams<{ id?: string; via?: string }>()
  const existing = library.items.find((n) => n.id === id)
  const [review, setReview] = useState<Network>()
  const [via, select] = useState<Via>(
    () => routes.find((route) => (existing ? existing[route] : requested === route)) ?? 'local',
  )
  const [initial, setInitial] = useState<Draft>(() => ({
    name: existing?.name ?? '',
    local: existing?.local ?? '',
    tailscale: existing?.tailscale ?? '',
    cloudflare: existing?.cloudflare ?? '',
    key: '',
  }))
  function submit(draft: Draft, selected: Via) {
    try {
      if (!draft[selected].trim()) throw Error(option[selected].error)
      for (const route of routes) {
        if (!draft[route].trim()) continue
        try {
          normalizeOrigin(route, draft[route])
        } catch {
          throw Error(option[route].error)
        }
      }
      const keep = existing && !draft.key.trim()
      const item = prepare({ ...draft, key: keep ? existing.key : draft.key }, existing?.id)
      if (keep) {
        if (routes.some((route) => item[route] !== existing[route]))
          throw Error('Enter the dashboard key to use a new address, or pair again from that address.')
        item.paired = existing.paired
        item.pairedKeys = existing.pairedKeys
      }
      setInitial(draft)
      select(selected)
      setReview(item)
    } catch (error) {
      report(error)
    }
  }
  async function save(item: Network) {
    const items = existing
      ? library.items.map((n) => (n.id === item.id ? item : n))
      : [...library.items, item]
    await commit({ items, selected: item.id })
    router.dismissAll()
  }
  return (
    <>
      <Stack.Screen
        options={{ title: review ? 'Review network' : existing ? 'Edit network' : 'Add network' }}
      />
      {review ? (
        <Review
          item={review}
          via={via}
          save={save}
          keepKey={!!existing && !initial.key.trim()}
          edit={() => setReview(undefined)}
        />
      ) : (
        <>
          <Close />
          <NetworkForm initial={initial} initialVia={via} editing={!!existing} submit={submit} />
        </>
      )}
    </>
  )
}

function Review({
  item,
  via,
  save,
  keepKey,
  edit,
}: {
  item: Network
  via: Via
  save: (item: Network) => Promise<void>
  keepKey: boolean
  edit: () => void
}) {
  const p = usePalette()
  const [busy, setBusy] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const [failure, setFailure] = useState<Error>()
  const address = item[via]!
  const cleartext = address.startsWith('http:')
  const cloud = via === 'cloudflare'
  const verify = !cleartext && !keepKey
  const offerSave = failure instanceof TransportError && ['timeout', 'offline'].includes(failure.code)
  useEffect(() => () => pending.current?.abort(), [])

  async function connect(deferred = false) {
    if (pending.current) return
    const controller = (pending.current = new AbortController())
    const { signal } = controller
    setBusy(true)
    try {
      // Verify only the address the user chose, never try a secondary host here.
      // A cleartext key stays on-device until Session has foreground Wi-Fi consent.
      if (verify && !deferred) {
        if (
          cloud &&
          ((failure instanceof TransportError && failure.code === 'access') || !(await accessToken(address)))
        ) {
          if (signal.aborted) return
          await signIn(address)
        }
        if (signal.aborted) return
        const wifi = via === 'local' && (await getNetworkStateAsync()).type === NetworkStateType.WIFI
        const client = createTransport(
          { key: item.key, [via]: address },
          { fetch, getAccessToken: accessToken },
        )
        await client.state({ signal, wifi })
      }
      if (!signal.aborted) await save(item)
    } catch (error) {
      if (!signal.aborted) setFailure(error instanceof Error ? error : new Error('Please try again.'))
    } finally {
      pending.current = null
      if (!signal.aborted) setBusy(false)
    }
  }
  return (
    <>
      <Stack.Screen options={{ gestureEnabled: !busy }} />
      {!busy && <Close back={edit} />}
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        style={{ backgroundColor: p.bg }}
        contentContainerStyle={[s.content, { paddingBottom: 36, maxWidth: 500 }]}
      >
        <View style={{ alignItems: 'center', gap: 10, paddingTop: 12 }}>
          <RouteMark via={via} size={46} />
          <Label
            accessibilityRole="header"
            style={{ fontSize: 30, lineHeight: 39, fontWeight: '700', textAlign: 'center' }}
          >
            {item.name}
          </Label>
          <Label muted style={{ textAlign: 'center' }}>
            {item.paired ? 'Read-only access' : 'Administrator access'}
          </Label>
        </View>
        <View style={{ gap: 12 }}>
          <Surface>
            {[via, ...routes.filter((route) => route !== via && item[route])].map((route, index) => (
              <View key={route}>
                {!!index && <Line />}
                <View style={[s.inset, { gap: 4 }]}>
                  <Label muted>{option[route].label}</Label>
                  <Label selectable style={{ fontWeight: '500' }}>
                    {item[route]}
                  </Label>
                </View>
              </View>
            ))}
          </Surface>
          {!keepKey && (
            <Label muted>
              Check that every address belongs to this router. Lookout uses the same dashboard key for each.
            </Label>
          )}
          {item.local?.startsWith('http:') && (
            <Label muted style={{ color: p.amber }}>
              The local address is unencrypted. You’ll need to confirm trusted Wi-Fi before using it.
            </Label>
          )}
        </View>
        <View style={{ gap: 12 }}>
          {failure && (
            <Label accessibilityRole="alert" style={{ color: p.bad }}>
              {failure.message}
            </Label>
          )}
          <Primary
            busy={busy}
            title={
              busy
                ? 'Connecting…'
                : keepKey
                  ? 'Save changes'
                  : cleartext
                    ? 'Save network'
                    : cloud
                      ? 'Sign in and connect'
                      : 'Connect'
            }
            press={() => connect()}
          />
          {offerSave && (
            <Primary
              busy={busy}
              secondary
              title="Save anyway"
              press={() =>
                Alert.alert(
                  'Save without checking?',
                  'Lookout will try these addresses again after saving.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Save', onPress: () => connect(true) },
                  ],
                )
              }
            />
          )}
          {!busy && cloud && (
            <Surface>
              <OpenDashboard origin={address} />
            </Surface>
          )}
        </View>
      </ScrollView>
    </>
  )
}
