import { useEffect, useRef, useState } from 'react'
import { AppState, View } from 'react-native'
import { useIsFocused } from 'expo-router'
import Svg, { Path, Rect } from 'react-native-svg'
import { Row } from '@/admin/controls'
import { useLibrary, useReading } from '@/connection/provider'
import { Label, s } from '@/ui/core'
import { invitationGraphic } from './invite'

type Ticket = ReturnType<typeof invitationGraphic> & { expires: number }

export function InviteRow({ disabled }: { disabled: boolean }) {
  const { source, current } = useLibrary()
  const { via, error, stale, snapshot } = useReading()
  const focused = useIsFocused()
  const [ticket, setTicket] = useState<Ticket>()
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const serial = useRef(0)
  const origin = via && current?.[via]
  const ready = !!(focused && !error && !stale && snapshot && origin)
  function hide() {
    serial.current++
    setTicket(undefined)
    setPending(false)
    setNotice('')
  }
  useEffect(() => {
    hide()
    const change = AppState.addEventListener('change', (state) => {
      if (state !== 'active') hide()
    })
    const blur = AppState.addEventListener('blur', hide)
    return () => {
      serial.current++
      change.remove()
      blur.remove()
    }
  }, [source, via, origin, ready])
  useEffect(() => {
    if (!ticket) return
    const timer = setTimeout(
      () => {
        setTicket(undefined)
        setNotice('Code expired. Create a new one to try again.')
      },
      Math.max(0, ticket.expires - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [ticket])
  async function create() {
    if (
      disabled ||
      pending ||
      !ready ||
      !via ||
      !origin ||
      !source.session ||
      AppState.currentState !== 'active'
    )
      return
    const token = ++serial.current
    setPending(true)
    setNotice('')
    const expires = Date.now() + 60000
    try {
      const result = await source.session.command({ op: 'mobile_invite', body: {} })
      if (token !== serial.current || AppState.currentState !== 'active') return
      const graphic = invitationGraphic(via, origin, result)
      if (expires <= Date.now()) throw Error()
      setTicket({ ...graphic, expires })
    } catch {
      if (token === serial.current)
        setNotice('Couldn’t create a code. Check the connection and router version.')
    } finally {
      if (token === serial.current) setPending(false)
    }
  }
  return (
    <>
      <Row
        title={ticket ? 'Hide pairing code' : pending ? 'Creating code…' : 'Pair another phone'}
        icon={{ ios: 'qrcode', android: 'qr_code' }}
        detail={
          notice ||
          (ticket
            ? 'In Lookout on the other phone, scan this code within a minute. It works once.'
            : 'Give read-only access through the current address.')
        }
        disabled={!ticket && (pending || disabled || !ready)}
        onPress={ticket ? hide : create}
      />
      {ready && ticket && (
        <View style={[s.inset, { alignItems: 'center', gap: 10 }]}>
          <View style={{ width: '100%', maxWidth: 280, aspectRatio: 1 }}>
            <Svg
              width="100%"
              height="100%"
              viewBox={'0 0 ' + ticket.size + ' ' + ticket.size}
              accessible
              accessibilityLabel="One-time read-only pairing code"
            >
              <Rect width={ticket.size} height={ticket.size} fill="white" />
              <Path d={ticket.path} fill="black" />
            </Svg>
          </View>
          <Label muted>{origin}</Label>
        </View>
      )}
    </>
  )
}
