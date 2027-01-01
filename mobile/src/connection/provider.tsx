import {
  createContext,
  use,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { ActivityIndicator, Alert, AppState, Button, Text, View } from 'react-native'
import { useIsFocused, useTheme } from 'expo-router'
import { fetch } from 'expo/fetch'
import * as Net from 'expo-network'
import * as SplashScreen from 'expo-splash-screen'
import { accessToken } from '@/access'
import { createTransport, TransportError } from '@/transport'
import { demoState, type Snapshot } from '@/model'
import { demo, load, save, type Library, type Network } from './profiles'
import { Session, type Reading } from './session'

function reader(network?: Network) {
  const listeners = new Set<() => void>()
  let device: string | undefined
  let value: Reading = network === demo ? { snapshot: demoState() } : {}
  let session: Session | undefined
  if (network && network !== demo) {
    try {
      const client = createTransport(network, { fetch, getAccessToken: accessToken })
      session = new Session(client, (next) => {
        value = next
        listeners.forEach((listener) => listener())
      })
    } catch (error) {
      // A previously accepted address may no longer pass validation after an update.
      value = { error: error instanceof TransportError ? error : new TransportError('address') }
    }
  }
  return {
    session,
    applyDemo(update: (previous: Snapshot) => Snapshot) {
      if (network !== demo || !value.snapshot) return
      value = { snapshot: update(value.snapshot) }
      listeners.forEach((listener) => listener())
    },
    get: () => value,
    selectDevice(mac: string) {
      device = mac
    },
    device: () => device,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

function observe(session: Session) {
  let running = AppState.currentState !== 'background'
  let version = 0
  function resume(state: Net.NetworkState) {
    version++
    if (running) session.resume(state.type === Net.NetworkStateType.WIFI, state.isConnected !== false)
  }
  function check() {
    const id = ++version
    Net.getNetworkStateAsync()
      .catch(() => ({}))
      .then((state) => {
        if (version === id) resume(state)
      })
  }
  const network = Net.addNetworkStateListener(resume)
  const app = AppState.addEventListener('change', (state) => {
    // iOS also goes inactive for temporary system overlays, including permission prompts.
    if (state === 'background') {
      running = false
      session.pause()
    } else if (!running && state === 'active') {
      running = true
      check()
    }
  })
  if (running) check()
  return () => {
    running = false
    network.remove()
    app.remove()
    session.pause()
  }
}

type Store = {
  library: Library
  current?: Network
  commit: (next: Library) => Promise<void>
  source: ReturnType<typeof reader>
}
const Context = createContext<Store | null>(null)
export function useLibrary() {
  const context = use(Context)
  if (!context) throw Error('Missing network provider')
  return context
}

const idle = () => () => {}
const blank: Reading = {}
const hidden = () => blank
export function useReading() {
  const { source } = useLibrary()
  const focused = useIsFocused()
  return useSyncExternalStore(focused ? source.subscribe : idle, source.get, hidden)
}

export function useDeviceImage(mac: string): string | undefined {
  const images = useLibrary().source.session?.images
  return useSyncExternalStore(
    images?.subscribe ?? idle,
    () => images?.get(mac),
    () => undefined,
  )
}

export function Provider({ children }: { children: ReactNode }) {
  const { colors } = useTheme()
  const [library, setLibrary] = useState<Library>()
  const [failed, setFailed] = useState(false)
  const saving = useRef(false)
  const current = library?.items.find((n) => n.id === library.selected)
  const source = useMemo(() => reader(current), [current])
  useEffect(() => source.session && observe(source.session), [source])
  const ready = !!library || failed
  useEffect(() => {
    if (!ready) return
    const frame = requestAnimationFrame(() => SplashScreen.hide())
    return () => cancelAnimationFrame(frame)
  }, [ready])
  useEffect(() => {
    if (failed) return
    let active = true
    // A stalled keychain read must leave a way to retry without replacing any profiles.
    const timeout = setTimeout(() => {
      active = false
      setFailed(true)
    }, 5000)
    load().then(
      (saved) => {
        clearTimeout(timeout)
        if (active) setLibrary(saved)
      },
      () => {
        clearTimeout(timeout)
        if (active) setFailed(true)
      },
    )
    return () => {
      clearTimeout(timeout)
      active = false
    }
  }, [failed])
  async function commit(next: Library) {
    if (!library || saving.current) throw Error('Please wait for the previous change.')
    saving.current = true
    try {
      await save(next, library)
      setLibrary(next)
    } catch {
      throw Error('Couldn’t save your networks. Unlock your device and try again.')
    } finally {
      saving.current = false
    }
  }
  if (!library)
    return (
      <View
        style={{
          flex: 1,
          justifyContent: 'center',
          alignItems: 'center',
          padding: 28,
          gap: 12,
          backgroundColor: colors.background,
        }}
      >
        {failed ? (
          <>
            <Text
              accessibilityRole="header"
              style={{ color: colors.text, fontSize: 24, fontWeight: '700', textAlign: 'center' }}
            >
              Couldn’t open saved networks
            </Text>
            <Text
              style={{ color: colors.text, textAlign: 'center', fontSize: 17, lineHeight: 24, maxWidth: 360 }}
            >
              Unlock your device and try again.
            </Text>
            <Button title="Try again" onPress={() => setFailed(false)} />
          </>
        ) : (
          <ActivityIndicator />
        )}
      </View>
    )
  return <Context value={{ library, current, commit, source }}>{children}</Context>
}

export function report(error: unknown) {
  Alert.alert('Lookout', error instanceof Error ? error.message : 'Please try again.')
}
