import { useState } from 'react'
import { Linking } from 'react-native'
import { signIn } from '@/access'
import { report, useLibrary } from '@/connection/provider'
import Action from './action'

export function BrowserSignIn({ origin }: { origin: string }) {
  const { source } = useLibrary()
  const [busy, setBusy] = useState(false)
  async function start() {
    if (busy) return
    setBusy(true)
    try {
      await signIn(origin)
      source.session?.refresh()
    } catch (error) {
      report(error)
    } finally {
      setBusy(false)
    }
  }
  return <Action press={start} title={busy ? 'Signing in…' : 'Sign in with browser'} />
}
export function OpenDashboard({ origin }: { origin: string }) {
  return (
    <Action
      press={() => Linking.openURL(origin).catch(() => report(Error('Couldn’t open this address.')))}
      title="Open dashboard in browser"
      detail={origin}
    />
  )
}
