import { useLayoutEffect, useRef, useState } from 'react'
import { Alert, Platform, Pressable } from 'react-native'
import { File, Paths } from 'expo-file-system'
import { isAvailableAsync, shareAsync } from 'expo-sharing'
import { useLibrary } from '@/connection/provider'
import { AppIcon, Label, s, touch } from '@/ui/core'

type ShareProps = { name: string; content: () => string; label: string }
export function ShareCsv(props: ShareProps) {
  return <ShareReport {...props} format="csv" />
}

export function ShareReport({ name, content, label, format }: ShareProps & { format: 'csv' | 'json' }) {
  const { source } = useLibrary()
  const busy = useRef(false)
  const active = useRef<typeof source | null>(null)
  useLayoutEffect(() => {
    active.current = source
    return () => {
      active.current = null
    }
  }, [source])
  const [sharing, setSharing] = useState(false)
  async function share() {
    if (busy.current) return
    busy.current = true
    setSharing(true)
    const reading = source.get()
    const current = () => {
      const latest = source.get()
      return (
        active.current === source &&
        latest.via === reading.via &&
        !!latest.snapshot &&
        !latest.stale &&
        !latest.error &&
        !latest.refreshing
      )
    }
    let file: File | undefined
    try {
      if (!(await isAvailableAsync())) throw Error('Unavailable')
      if (!current()) return
      file = new File(Paths.cache, 'lookout-' + name + '-' + Date.now() + '.' + format)
      await file.write(content())
      if (!current()) return
      await shareAsync(file.uri, {
        mimeType: format === 'json' ? 'application/json' : 'text/csv',
        UTI: format === 'json' ? 'public.json' : 'public.comma-separated-values-text',
        dialogTitle: label,
      })
    } catch {
      if (current())
        Alert.alert('Couldn’t share this report', 'Check that file sharing is available and try again.')
    } finally {
      // The Android chooser may return before the destination opens the file.
      const remove = () => {
        try {
          if (file?.exists) file.delete()
        } catch {
          /* Temporary cache may already have been reclaimed. */
        }
      }
      if (Platform.OS === 'android') setTimeout(remove, 60000)
      else remove()
      busy.current = false
      setSharing(false)
    }
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={sharing}
      onPress={share}
      style={({ pressed }) => [s.row, { minHeight: touch, gap: 6, opacity: pressed || sharing ? 0.5 : 1 }]}
    >
      <AppIcon name={{ ios: 'square.and.arrow.up', android: 'share' }} size={18} />
      <Label style={{ fontSize: 15, fontWeight: '500' }}>{format.toUpperCase()}</Label>
    </Pressable>
  )
}
