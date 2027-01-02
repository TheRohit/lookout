import { createContext, use, useLayoutEffect, useState, type ReactNode } from 'react'
import { Alert, Appearance } from 'react-native'
import * as SecureStore from 'expo-secure-store'
import { AppearanceMenu } from './appearance-menu'

const key = 'lookout.appearance'
const modes = { System: 'auto', Light: 'light', Dark: 'dark' } as const
type Mode = keyof typeof modes
const isMode = (value: string | null): value is Mode => !!value && Object.hasOwn(modes, value)
const Preference = createContext<{ mode: Mode; change: (value: string) => void } | null>(null)

// Override the native appearance as well as the palette so sheets, menus,
// keyboard, tab bar and navigation chrome follow the same choice.
export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<Mode>(() => {
    try {
      const saved = SecureStore.getItem(key)
      return isMode(saved) ? saved : 'System'
    } catch {
      return 'System'
    }
  })
  useLayoutEffect(() => {
    Appearance.setColorScheme(modes[mode])
  }, [mode])

  function change(next: string) {
    if (!isMode(next) || next === mode) return
    try {
      SecureStore.setItem(key, next, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY })
      setMode(next)
    } catch {
      Alert.alert('Couldn’t save appearance', 'Try choosing the appearance again.')
    }
  }
  return <Preference value={{ mode, change }}>{children}</Preference>
}

export function AppearanceSetting() {
  const preference = use(Preference)
  if (!preference) return null
  return <AppearanceMenu options={Object.keys(modes)} value={preference.mode} change={preference.change} />
}
