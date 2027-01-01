import { finishConnection } from '@/ui/navigation'
import { RouteMark } from '@/onboarding/services'
import { useEffect, useRef, useState } from 'react'
import { Alert, ScrollView, View } from 'react-native'
import { fetch } from 'expo/fetch'
import { getNetworkStateAsync, NetworkStateType } from 'expo-network'
import { Stack, useLocalSearchParams } from 'expo-router'
import { accessToken, setupAvailable, setupTunnel, signIn } from '@/access'
import { SetupWarning, signInAfterSetup } from '@/access/setup'
import { SetupRequired } from '@/access/oauth'
import { prepare, type Network } from '@/connection/profiles'
import { report, useLibrary } from '@/connection/provider'
import { createTransport, TransportError, type Via } from '@/transport'
import { directDestination, option, routes, type Draft } from '@/onboarding/routes'
import { Close } from '@/onboarding/close'
import NetworkForm from '@/ui/network-form'
import { Label, Line, s, Surface, usePalette } from '@/ui/core'
import { OpenDashboard } from '@/ui/access-button'
import Primary from '@/ui/primary'

export default function Connect() {
  const { library, commit } = useLibrary()
  const { id, via: requested, mode } = useLocalSearchParams<{ id?: string; via?: Via; mode?: string }>()
  const existing = library.items.find((n) => n.id === id)
  const [paired] = useState(() => !!(existing?.paired || existing?.pairedKeys))
  const upgrade = mode === 'upgrade' && id === library.selected && paired
  const [review, setReview] = useState<Network>()
  const [via, select] = useState<Via>(() =>
    upgrade && requested && routes.includes(requested) && existing?.[requested]
      ? requested
      : (routes.find((route) => (existing ? existing[route] : requested === route)) ?? 'local'),
  )
  const [initial, setInitial] = useState<Draft>(() => ({
    name: existing?.name ?? '',
    local: existing?.local ?? '',
    tailscale: existing?.tailscale ?? '',
    cloudflare: existing?.cloudflare ?? '',
    key: '',
  }))
  const [busy, setBusy] = useState(false)
  const [settingUp, setSettingUp] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const mounted = useRef(true)
  const [failure, setFailure] = useState<{ error: Error; item: Network; via: Via }>()
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      pending.current?.abort()
    }
  }, [])
  const p = usePalette()
  const keepKey = !!existing && !initial.key.trim()
  function submit(draft: Draft, selected: Via) {
    if (pending.current) return
    try {
      const keep = existing && !draft.key.trim()
      const item = prepare({ ...draft, key: keep ? existing.key : draft.key }, existing?.id)
      if (keep) {
        if (routes.some((route) => item[route] !== existing[route]))
          throw Error('Enter the dashboard key to use a new address, or pair again from that address.')
        item.paired = existing.paired
        item.pairedKeys = existing.pairedKeys
      }
      if (directDestination(draft, selected, !!existing && !upgrade)) {
        void connect(item, selected)
        return
      }
      setFailure(undefined)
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
    finishConnection(library.selected, item.id)
  }

  async function connect(item: Network, via: Via, deferred = false, setup = false) {
    if (!mounted.current || pending.current) return
    const address = item[via]!
    // A replacement key must work before discarding any paired credentials.
    const replacingPair = paired && !item.paired && !item.pairedKeys
    const trustedHttp = replacingPair && address.startsWith('http:')
    const verify = replacingPair || (!address.startsWith('http:') && !keepKey && !deferred)
    const retryAccess =
      failure?.error instanceof TransportError &&
      failure.error.code === 'access' &&
      failure.item[via] === address
    setFailure(undefined)
    const controller = (pending.current = new AbortController())
    const { signal } = controller
    setBusy(true)
    try {
      // Verify only the address the user chose, never try a secondary host here.
      // For local HTTP, only the explicit trusted Wi-Fi review action gets here.
      if (verify) {
        if (via === 'cloudflare' && (retryAccess || !(await accessToken(address)))) {
          if (signal.aborted) return
          if (setup) {
            setSettingUp(true)
            await setupTunnel(address, signal)
            if (signal.aborted) return
            setSettingUp(false)
            await signInAfterSetup(address, signal, signIn)
          } else await signIn(address)
        }
        if (signal.aborted) return
        const wifi = via === 'local' && (await getNetworkStateAsync()).type === NetworkStateType.WIFI
        const client = createTransport(
          { key: item.key, [via]: address },
          { fetch, getAccessToken: accessToken },
        )
        await client.state({ signal, wifi, allowHttp: trustedHttp })
      }
      if (!signal.aborted) await save(item)
    } catch (error) {
      if (
        error instanceof SetupRequired &&
        (existing || via !== 'cloudflare' || setup || !(await setupAvailable(signal)))
      ) {
        error = new Error(
          setup ? 'The change may take a moment. Try signing in again shortly.' : error.message,
        )
      }
      if (signal.aborted && error instanceof SetupWarning)
        Alert.alert('Review browser sign-in', error.message)
      if (!signal.aborted)
        setFailure({ error: error instanceof Error ? error : new Error('Please try again.'), item, via })
    } finally {
      pending.current = null
      if (!signal.aborted) {
        setSettingUp(false)
        setBusy(false)
      }
    }
  }

  const error = failure?.error
  const feedback = settingUp ? (
    <Label accessibilityRole="alert" accessibilityLiveRegion="polite">
      Setting up browser sign-in…
    </Label>
  ) : (
    failure && (
      <View style={{ gap: 12 }}>
        <Label accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ color: p.bad }}>
          {failure.error.message}
        </Label>
        {error instanceof SetupRequired && (
          <Primary
            secondary
            title="Set up browser sign-in"
            press={() => {
              const host = failure.item.cloudflare!
              Alert.alert(
                'Enable sign-in for ' + new URL(host).hostname + '?',
                'Choose one account you manage. Setup can read account settings and edit all protected apps in it. Lookout will only update this hostname, then request removal of setup access.',
                [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Continue', onPress: () => connect(failure.item, 'cloudflare', false, true) },
                ],
              )
            }}
          />
        )}
        {!paired && error instanceof TransportError && ['timeout', 'offline'].includes(error.code) && (
          <Primary
            secondary
            title="Save anyway"
            press={() =>
              Alert.alert('Save without checking?', 'Lookout will try these addresses again after saving.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Save', onPress: () => connect(failure.item, failure.via, true) },
              ])
            }
          />
        )}
        {failure.via === 'cloudflare' && (
          <Surface>
            <OpenDashboard origin={failure.item.cloudflare!} />
          </Surface>
        )}
      </View>
    )
  )
  const title = review
    ? 'Review network'
    : upgrade
      ? 'Add dashboard key'
      : existing
        ? 'Edit network'
        : requested === via
          ? option[via].title
          : 'Add network'
  return (
    <>
      <Stack.Screen options={{ title, gestureEnabled: !busy }} />
      {!busy && (
        <Close
          back={
            review
              ? () => {
                  setFailure(undefined)
                  setReview(undefined)
                }
              : undefined
          }
        />
      )}
      {review ? (
        <Review
          item={review}
          via={via}
          keepKey={keepKey}
          replacingPair={paired && !keepKey}
          busy={busy}
          connect={() => connect(review, via)}
          feedback={feedback}
        />
      ) : (
        <NetworkForm
          initial={initial}
          initialVia={via}
          editing={!!existing}
          upgrade={upgrade}
          guided={!existing && requested === via}
          submit={submit}
          busy={busy}
          feedback={feedback}
          changed={() => setFailure(undefined)}
        />
      )}
    </>
  )
}

function Review({
  item,
  via,
  keepKey,
  replacingPair,
  busy,
  connect,
  feedback,
}: {
  item: Network
  via: Via
  keepKey: boolean
  replacingPair: boolean
  busy: boolean
  connect: () => void
  feedback: React.ReactNode
}) {
  const p = usePalette()
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const cleartext = item[via]!.startsWith('http:')
  const cloud = via === 'cloudflare'
  return (
    <ScrollView
      ref={scroll}
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: p.sheet }}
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
            {cleartext && replacingPair
              ? 'Lookout will send your key unencrypted to this address. Verify only on Wi-Fi you trust.'
              : 'The local address is unencrypted. You’ll need to confirm trusted Wi-Fi before using it.'}
          </Label>
        )}
      </View>
      <View style={{ gap: 12 }}>
        <Primary
          busy={busy}
          title={
            busy
              ? 'Connecting…'
              : keepKey
                ? 'Save changes'
                : cleartext
                  ? replacingPair
                    ? 'Verify on trusted Wi-Fi'
                    : 'Save network'
                  : cloud
                    ? 'Sign in and connect'
                    : 'Connect'
          }
          press={connect}
        />
        {!!feedback && <View onLayout={() => scroll.current?.scrollToEnd()}>{feedback}</View>}
      </View>
    </ScrollView>
  )
}
