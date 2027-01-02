import { Fragment, useEffect, useState, useRef } from 'react'
import { Pressable, TextInput, View } from 'react-native'
import * as SecureStore from 'expo-secure-store'
import { useLibrary } from '@/connection/provider'
import { demo } from '@/connection/profiles'
import { country } from '@/network/globe'
import world from '@/network/world.json'
import { AppIcon, Empty, Label, Line, s, usePalette } from '@/ui/core'
import Action from '@/ui/action'

const codes = Object.keys(world.names).sort((a, b) => country(a).localeCompare(country(b)))

export function useHomeCountry(detected: string | null) {
  const { current } = useLibrary()
  const key = current && current !== demo ? 'lookout.map.home.' + current.id : ''
  const [stored, setStored] = useState<{ key: string; value: string; failed?: boolean }>()
  const selected = stored?.key === key ? stored.value : ''
  const saving = useRef(false)
  useEffect(() => {
    if (!key) return
    let active = true
    void SecureStore.getItemAsync(key)
      .then((value) => {
        if (active && value && codes.includes(value)) {
          setStored((prev) => (prev?.key === key ? prev : { key, value }))
        }
      })
      .catch(() => {
        if (active) setStored((prev) => (prev?.key === key ? prev : { key, value: '', failed: true }))
      })
    return () => {
      active = false
    }
  }, [key])
  async function select(value: string) {
    if (saving.current) return
    setStored({ key, value })
    if (!key) return
    saving.current = true
    try {
      if (value)
        await SecureStore.setItemAsync(key, value, {
          keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        })
      else await SecureStore.deleteItemAsync(key)
    } catch {
      setStored((prev) => (prev?.key === key ? { key, value, failed: true } : prev))
    } finally {
      saving.current = false
    }
  }
  const home = selected || detected
  return { home, selected, select, failed: stored?.key === key && stored.failed, detected }
}

export function CountryPicker({ choice }: { choice: ReturnType<typeof useHomeCountry> }) {
  const p = usePalette()
  const [open, toggle] = useState(false)
  const [filter, setFilter] = useState('')
  const q = filter.trim().toLowerCase()
  const matches = open ? codes.filter((code) => country(code).toLowerCase().includes(q)) : []
  const exact = q.toUpperCase()
  const results = (
    codes.includes(exact) ? [exact, ...matches.filter((code) => code !== exact)] : matches
  )
  const shown = results.slice(0, 8)
  function choose(code: string) {
    toggle(false)
    setFilter('')
    void choice.select(code)
  }
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => {
          toggle(!open)
          setFilter('')
        }}
        style={({ pressed }) => [s.row, s.inset, { opacity: pressed ? 0.6 : 1, flexWrap: 'wrap' }]}
      >
        <Label style={{ flexGrow: 1 }}>Home country</Label>
        <View style={[s.row, { gap: 6, flexShrink: 1 }]}>
          <Label style={{ color: p.link, flexShrink: 1 }}>
            {choice.home ? country(choice.home) : 'Choose country'}
          </Label>
          <AppIcon
            size={16}
            color={p.link}
            name={
              open
                ? { ios: 'chevron.up', android: 'expand_less' }
                : { ios: 'chevron.down', android: 'expand_more' }
            }
          />
        </View>
      </Pressable>
      {choice.failed && <Empty>Couldn’t access your saved country. Choose it again to retry.</Empty>}
      {open && (
        <>
          <Line />
          <View style={[s.row, s.inset, { gap: 8 }]}>
            <AppIcon name={{ ios: 'magnifyingglass', android: 'search' }} size={18} color={p.secondary} />
            <TextInput
              style={{ flex: 1, color: p.ink, fontSize: 17, minHeight: 42 }}
              value={filter}
              onChangeText={setFilter}
              accessibilityLabel="Search countries"
              placeholder="Search countries"
              placeholderTextColor={p.secondary}
              autoCorrect={false}
              maxLength={80}
              clearButtonMode="while-editing"
            />
          </View>
          {!q && (
            <>
              <Line />
              <Action
                title="Automatic"
                detail={
                  choice.detected ? country(choice.detected) : 'Use the country reported by your router'
                }
                selected={!choice.selected}
                press={() => choose('')}
              />
            </>
          )}
          {!shown.length && <Empty>No matching countries.</Empty>}
          {shown.map((code) => (
            <Fragment key={code}>
              <Line />
              <Action title={country(code)} selected={choice.selected === code} press={() => choose(code)} />
            </Fragment>
          ))}
          {results.length > shown.length && (
            <Label muted style={s.inset}>{q ? 'Keep typing to narrow the list.' : 'Search to find more countries.'}</Label>
          )}
        </>
      )}
    </>
  )
}
