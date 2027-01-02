import { useConfirmation } from '@/admin/confirmation'
import { useLayoutEffect, useRef, useState } from 'react'
import { Alert, Platform } from 'react-native'
import { File, Paths } from 'expo-file-system'
import { isAvailableAsync, shareAsync } from 'expo-sharing'
import { useLibrary, useReading, report } from '@/connection/provider'
import { Row } from '@/admin/controls'
import { captureMime, captureTarget } from '@/transport/capture'
import type { Device } from '@/model'
import type { Via } from '@/transport'

export function CaptureRow({ device, enabled }: { device: Device; enabled: boolean }) {
  const confirmOnce = useConfirmation()
  const { source } = useLibrary()
  const { via } = useReading()
  const { mac, ip } = device
  const [remaining, setRemaining] = useState<number>()
  const [busy, setBusy] = useState(false)
  const active = useRef<AbortController | null>(null)
  const pending = useRef(false)
  useLayoutEffect(() => {
    const controller = new AbortController()
    active.current = controller
    pending.current = false
    setRemaining(undefined)
    setBusy(false)
    return () => controller.abort()
  }, [source, mac, ip, via])

  function current(route: Via, signal: AbortSignal) {
    const r = source.get()
    return (
      !signal.aborted &&
      r.via === route &&
      !!r.scope &&
      r.snapshot?.canCapture &&
      r.snapshot.devices.some((d) => d.mac === mac && d.ip === ip && d.online && !d.private && !d.upstream)
    )
  }

  async function start(route: Via, signal: AbortSignal) {
    if (pending.current || !source.session || !current(route, signal)) return
    pending.current = true
    setBusy(true)
    try {
      const result = await source.session.command({
        op: 'capture',
        via: route,
        body: captureTarget(mac, ip),
      })
      if (signal.aborted) return
      const delay = Number((result as { ready_in?: unknown }).ready_in)
      const seconds = Number.isInteger(delay) && delay >= 30 && delay <= 90 ? delay : 31
      const end = Date.now() + seconds * 1000
      setRemaining(seconds)
      const timer = setInterval(() => {
        const left = Math.max(0, Math.ceil((end - Date.now()) / 1000))
        setRemaining(left)
        if (!left) clearInterval(timer)
      }, 1000)
      signal.addEventListener('abort', () => clearInterval(timer), { once: true })
    } catch (e) {
      if (!signal.aborted) report(e)
    } finally {
      if (!signal.aborted) {
        pending.current = false
        setBusy(false)
      }
    }
  }

  async function share(route: Via, signal: AbortSignal) {
    if (pending.current || !source.session || !current(route, signal)) return
    pending.current = true
    setBusy(true)
    let file: File | undefined
    try {
      if (!(await isAvailableAsync())) throw Error('Sharing is unavailable on this device.')
      if (!current(route, signal)) return
      const bytes = await source.session.query('pcap', { mac }, signal)
      if (!current(route, signal)) return
      if (!(bytes instanceof Uint8Array)) throw Error('The router didn’t return a capture.')
      if (bytes.length === 24) throw Error('No packets were recorded. Try again while the device is active.')
      file = new File(Paths.cache, 'lookout-' + Date.now() + '.pcap')
      await file.write(bytes)
      if (current(route, signal))
        await shareAsync(file.uri, { mimeType: captureMime, dialogTitle: 'Share capture' })
    } catch (e) {
      if (!signal.aborted) report(e)
    } finally {
      const remove = () => {
        try {
          if (file?.exists) file.delete()
        } catch {
          /* Cache already reclaimed. */
        }
      }
      if (Platform.OS === 'android') setTimeout(remove, 60000)
      else remove()
      if (!signal.aborted) {
        pending.current = false
        setBusy(false)
      }
    }
  }

  function confirm() {
    const signal = active.current?.signal
    if (!via || !signal || !enabled) return
    Alert.alert(
      'Capture traffic for ' + device.name + '?',
      'The router records 30 seconds of traffic, replacing its previous capture. The file may contain private data. Only share it with someone you trust.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Start capture', onPress: confirmOnce(() => void start(via, signal)) },
      ],
    )
  }
  if (remaining === 0)
    return (
      <>
        <Row
          title={busy ? 'Preparing capture…' : 'Share capture'}
          detail="PCAP file · May contain private data"
          disabled={busy || !enabled}
          onPress={() => via && active.current && void share(via, active.current.signal)}
        />
        <Row title="Capture again" disabled={busy || !enabled} onPress={confirm} />
      </>
    )
  return (
    <Row
      title={
        remaining ? 'Recording · ' + remaining + ' s left' : busy ? 'Starting capture…' : 'Capture traffic'
      }
      detail={remaining ? 'Stay on this screen to save the file.' : 'Record 30 seconds for troubleshooting.'}
      disabled={busy || !enabled || !!remaining}
      onPress={confirm}
    />
  )
}
