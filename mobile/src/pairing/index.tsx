import { connectionFormWidth } from '@/ui/adaptive'
import { finishConnection } from '@/ui/navigation'
import { RouteMark } from '@/onboarding/services'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, AppState, Linking, ScrollView, TextInput, View } from 'react-native'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { fetch } from 'expo/fetch'
import { getNetworkStateAsync, NetworkStateType } from 'expo-network'
import { router, Stack, useIsFocused, useLocalSearchParams } from 'expo-router'
import Svg, { Path } from 'react-native-svg'
import { Close } from '@/onboarding/close'
import { option } from '@/onboarding/routes'
import { accessToken, signIn } from '@/access'
import { prepare } from '@/connection/profiles'
import { report, useLibrary } from '@/connection/provider'
import { AppIcon, Heading, Label, Line, s, Surface, usePalette } from '@/ui/core'
import Action from '@/ui/action'
import Primary from '@/ui/primary'
import { OpenDashboard } from '@/ui/access-button'
import { type Invitation, pairedNetwork, PairingError, parsePairing, redeem, withPairing } from './pair'

function Scanner({ found }: { found: (invitation: Invitation) => void }) {
  const p = usePalette()
  const [permission, request, recheck] = useCameraPermissions()
  const [failed, setFailed] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const [active, setActive] = useState(AppState.currentState === 'active')
  const focused = useIsFocused()
  const captured = useRef(false)
  const prompted = useRef(false)
  const [promptFinished, setPromptFinished] = useState(false)
  // Reaching the scanner is an explicit action. Never prompt on welcome or on resume.
  useEffect(() => {
    if (
      !focused ||
      !active ||
      prompted.current ||
      permission?.status !== 'undetermined' ||
      !permission.canAskAgain
    )
      return
    prompted.current = true
    void request()
      .catch(() => setFailed(true))
      .finally(() => setPromptFinished(true))
  }, [active, focused, permission, request])

  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      setActive(state === 'active')
      if (state === 'active') void recheck().catch(() => setFailed(true))
    })
    return () => listener.remove()
  }, [recheck])

  function scan({ data }: { data: string }) {
    if (captured.current) return
    try {
      const invitation = parsePairing(data)
      captured.current = true
      found(invitation)
    } catch {
      setInvalid(true)
    }
  }

  const camera = permission?.granted && !failed
  return (
    <>
      <Close />
      {camera ? (
        <View style={{ gap: 12 }}>
          <View
            style={[
              s.group,
              {
                width: '100%',
                maxWidth: 380,
                alignSelf: 'center',
                aspectRatio: 1,
                backgroundColor: '#101114',
              },
            ]}
          >
            {focused && active && (
              <CameraView
                style={{ flex: 1 }}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={scan}
                onMountError={() => setFailed(true)}
              />
            )}
            <Svg
              viewBox="0 0 300 300"
              width="100%"
              height="100%"
              pointerEvents="none"
              style={{ position: 'absolute' }}
            >
              <Path
                fillRule="evenodd"
                fill="#000"
                fillOpacity={0.37}
                d="M0 0H300V300H0Z M55 40H245Q260 40 260 55V245Q260 260 245 260H55Q40 260 40 245V55Q40 40 55 40Z"
              />
              <Path
                d="M76 40H55Q40 40 40 55V76M40 224V245Q40 260 55 260H76M224 260H245Q260 260 260 245V224M260 76V55Q260 40 245 40H224"
                fill="none"
                stroke="white"
                strokeWidth={4}
                strokeLinecap="round"
              />
            </Svg>
          </View>
          {invalid ? (
            <Label accessibilityRole="alert" style={{ color: p.bad, textAlign: 'center' }}>
              That isn’t a Lookout code. Point the camera at the code on your dashboard.
            </Label>
          ) : (
            <Label muted style={{ textAlign: 'center' }}>
              Fit the whole code inside the frame.
            </Label>
          )}
        </View>
      ) : (
        <View style={{ alignItems: 'center', gap: 12, paddingTop: 18 }}>
          <AppIcon name={{ ios: 'qrcode.viewfinder', android: 'qr_code_scanner' }} size={62} color={p.ink} />
          <Label
            accessibilityRole="header"
            style={{ fontWeight: '700', fontSize: 28, lineHeight: 36, textAlign: 'center' }}
          >
            {failed ? 'Camera unavailable' : 'Find your pairing code'}
          </Label>
          <Label muted style={{ textAlign: 'center', maxWidth: 345 }}>
            {failed
              ? 'Enter the dashboard address and access key to connect without a camera.'
              : 'A one-time code gives this device read-only access without sharing your dashboard key.'}
          </Label>
        </View>
      )}
      {!failed && (
        <View style={{ gap: 19, paddingHorizontal: 6 }}>
          {[
            ['Open Lookout on another device', 'In Settings, go to Access & security, then Remote access.'],
            ['Choose Pair phone', 'Pick the address you use at home or away.'],
            ['Select Show code', 'Scan it within one minute. You can always create a new code.'],
          ].map(([title, detail], i) => (
            <View key={title} style={[s.row, { alignItems: 'flex-start' }]}>
              <View
                style={{
                  borderRadius: 24,
                  backgroundColor: p.surface,
                  minWidth: 32,
                  minHeight: 32,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Label style={{ fontWeight: '600', color: p.ink }}>{i + 1}</Label>
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Label style={{ fontWeight: '600' }}>{title}</Label>
                <Label muted>{detail}</Label>
              </View>
            </View>
          ))}
        </View>
      )}
      <View style={{ gap: 12 }}>
        {!failed &&
          (!permission ||
          (permission.status === 'undetermined' && permission.canAskAgain && !promptFinished) ? (
            <ActivityIndicator />
          ) : (
            !permission.granted && (
              <>
                {!permission.canAskAgain && <Label muted>Allow camera access for Lookout in Settings.</Label>}
                <Primary
                  icon="camera"
                  title={permission.canAskAgain ? 'Allow camera access' : 'Open settings'}
                  press={() =>
                    permission.canAskAgain
                      ? void request().catch(() => setFailed(true))
                      : void Linking.openSettings().catch(() => setFailed(true))
                  }
                />
              </>
            )
          ))}
        <Primary secondary={!failed} title="Enter address and key" press={() => router.replace('/connect')} />
      </View>
    </>
  )
}

function Confirm({ invitation, again }: { invitation: Invitation; again: () => void }) {
  const { library, commit } = useLibrary()
  const p = usePalette()
  const [addNew, setAddNew] = useState(false)
  const { attach } = useLocalSearchParams<{ attach?: string }>()
  const target = library.items.find((n) => n.credential.access === 'readonly' && n.id === attach)
  const existing = addNew ? undefined : (target ?? pairedNetwork(library, invitation))
  const [name, setName] = useState(existing?.name ?? '')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<PairingError>()
  const pending = useRef<AbortController | null>(null)
  // Keep a redeemed credential only until save succeeds, so a storage failure
  // can be retried without replaying the one-time code.
  const redeemed = useRef<string | null>(null)
  const { via, origin } = invitation
  const alternate = (['local', 'tailscale', 'cloudflare'] as const)
    .filter((k) => k !== via)
    .map((k) => existing?.[k])
    .filter(Boolean)
  const cloud = via === 'cloudflare'
  const newCode = failure && ['expired', 'storage', 'connection'].includes(failure.code)

  useEffect(
    () => () => {
      pending.current?.abort()
      redeemed.current = null
    },
    [],
  )

  async function pair() {
    if (pending.current) return
    const controller = (pending.current = new AbortController())
    const { signal } = controller
    setBusy(true)
    try {
      if (!redeemed.current) {
        let token = cloud ? await accessToken(origin) : null
        if (signal.aborted) return
        if (cloud && (!token || failure?.code === 'access')) {
          await signIn(origin)
          if (signal.aborted) return
          token = await accessToken(origin)
        }
        const wifi = via === 'local' && (await getNetworkStateAsync()).type === NetworkStateType.WIFI
        const key = await redeem(invitation, { request: fetch, signal, wifi, token })
        if (signal.aborted) return
        redeemed.current = key
      }
      const item = existing
        ? { ...existing, name: name.trim() || 'Home' }
        : prepare({ name, [via]: origin, key: redeemed.current })
      await commit({ put: withPairing(item, invitation, redeemed.current) })
      if (signal.aborted) return
      finishConnection(library.selected, item.id)
    } catch (error) {
      if (signal.aborted) return
      if (error instanceof PairingError) setFailure(error)
      else report(error)
    } finally {
      pending.current = null
      if (!signal.aborted) setBusy(false)
    }
  }

  return (
    <>
      <Stack.Screen options={{ gestureEnabled: !busy, title: 'Check the address' }} />
      {!busy && <Close />}
      <View style={{ gap: 12, alignItems: 'center', paddingTop: 12 }}>
        <RouteMark via={via} size={46} />
        <Heading title={option[via].label} />
        <Label selectable style={{ fontSize: 19, lineHeight: 25, fontWeight: '500', textAlign: 'center' }}>
          {origin}
        </Label>
        <Label muted style={{ textAlign: 'center', maxWidth: 330 }}>
          Pair only if this matches the dashboard you opened. This device will have read-only access.
        </Label>
      </View>
      <View style={{ gap: 8 }}>
        {origin.startsWith('http:') && (
          <Label style={{ color: p.amber }}>
            This connection is unencrypted. Pair only on your own Wi-Fi.
          </Label>
        )}
        {cloud && <Label muted>You may need to sign in through your browser before pairing.</Label>}
        {existing && (
          <Label muted>
            {target && !target[via] ? 'Add this address to' : 'Update the pairing for'} {existing.name}.
          </Label>
        )}
        {alternate.length > 0 && (
          <Label muted>Check that this is the same router as {alternate.join(', ')}.</Label>
        )}
      </View>
      <Surface>
        <Label muted style={{ padding: 16 }}>
          Network name
        </Label>
        <Line />
        <TextInput
          accessibilityLabel="Network name"
          maxLength={60}
          value={name}
          onChangeText={setName}
          placeholder="Home"
          placeholderTextColor={p.secondary}
          editable={!busy}
          returnKeyType="done"
          style={[s.inset, { fontSize: 17, color: p.ink }]}
        />
      </Surface>
      {failure && (
        <Label accessibilityRole="alert" style={{ color: p.bad }}>
          {failure.message}
        </Label>
      )}
      <Primary
        title={
          busy
            ? 'Pairing…'
            : newCode
              ? 'Scan new code'
              : failure?.code === 'access'
                ? 'Sign in with browser'
                : existing
                  ? 'Update pairing'
                  : 'Pair phone'
        }
        busy={busy}
        press={newCode ? again : pair}
      />
      {cloud && !busy && (
        <Surface>
          <OpenDashboard origin={origin} />
        </Surface>
      )}
      {existing && !newCode && !busy && (
        <Action
          title="Add as a separate network"
          press={() => {
            setAddNew(true)
            setName('')
          }}
        />
      )}
      {!newCode && !busy && <Action title="Scan another code" press={again} />}
    </>
  )
}

export default function PairPhone() {
  const [invitation, setInvitation] = useState<Invitation>()
  const p = usePalette()
  return (
    <ScrollView
      key={invitation ? 'confirm' : 'scanner'}
      contentInsetAdjustmentBehavior="automatic"
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: p.bg }}
      contentContainerStyle={[s.content, { paddingBottom: 36, maxWidth: connectionFormWidth }]}
    >
      {invitation ? (
        <Confirm invitation={invitation} again={() => setInvitation(undefined)} />
      ) : (
        <Scanner found={setInvitation} />
      )}
    </ScrollView>
  )
}
