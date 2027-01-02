import { useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, View } from 'react-native'
import { useIsFocused } from 'expo-router'
import { useLibrary, useReading } from '@/connection/provider'
import { Label, s, touch, usePalette } from './core'

export function ReadingAge({ ts }: { ts: number }) {
  const focused = useIsFocused()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!focused) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [focused, ts])
  const minutes = Math.floor((now / 1000 - ts) / 60)
  if (minutes < -1 || minutes >= 1440) return <>{new Date(ts * 1000).toLocaleString()}</>
  return (
    <>
      {minutes < 1 ? 'Just now' : minutes < 60 ? minutes + ' min ago' : Math.floor(minutes / 60) + ' hr ago'}
    </>
  )
}

export function ReadingAction() {
  const { source } = useLibrary()
  const { error, refreshing } = useReading()
  const p = usePalette()
  if (error?.code === 'confirm') return null
  if (!error || refreshing)
    return (
      <View style={{ minHeight: touch, minWidth: touch, justifyContent: 'center' }}>
        <ActivityIndicator accessibilityLabel="Updating reading" color={p.secondary} size="small" />
      </View>
    )
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={error.message}
      onPress={() => source.session?.refresh()}
      style={({ pressed }) => ({
        minHeight: touch,
        minWidth: touch,
        justifyContent: 'center',
        opacity: pressed ? 0.55 : 1,
      })}
    >
      <Label style={{ color: p.link, fontWeight: '500' }}>Retry</Label>
    </Pressable>
  )
}

export function LastReading({ ts }: { ts: number }) {
  const { error, refreshing } = useReading()
  return (
    <View style={[s.row, { justifyContent: 'space-between' }]}>
      <Label muted style={{ flexShrink: 1 }} accessibilityLiveRegion="polite">
        {error && error.code !== 'confirm' && !refreshing ? 'Can’t refresh' : 'Last reading'} ·{' '}
        <ReadingAge ts={ts} />
      </Label>
      <ReadingAction />
    </View>
  )
}
