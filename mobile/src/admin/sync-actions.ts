import { useRef, useState } from 'react'
import { Alert } from 'react-native'
import { report, useLibrary } from '@/connection/provider'
import { useAdmin } from './controls'
import { editDemoSync, type SyncCommand, type SyncView } from './sync-command'

type Proposal = {
  command: SyncCommand
  // Without a title the action runs at once: testing a destination changes nothing on the router.
  title?: string
  detail?: string
  confirm?: string
  destructive?: boolean
  success: string
  // Return another proposal when the router asks for one more confirmation before it saves.
  onResult?: (result: unknown) => Proposal | void
}

// One write at a time, each confirmed first. In the demo, edits apply to the in-memory example.
export function useSyncActions(reload: () => void, editDemo: (edit: (view: SyncView) => SyncView) => void) {
  const admin = useAdmin()
  const { source } = useLibrary()
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const saving = useRef(false)
  const enabled = admin.enabled && !pending
  async function apply(proposal: Proposal) {
    if (saving.current) return
    saving.current = true
    setPending(true)
    setMessage('')
    let next: Proposal | undefined
    try {
      let result: unknown = { ok: true }
      if (admin.simulated) editDemo((view) => editDemoSync(view, proposal.command))
      else if (source.session) result = await source.session.command(proposal.command)
      else throw new Error('Reconnect to the router before making changes.')
      next = proposal.onResult?.(result) ?? undefined
      if (!next) setMessage(proposal.success)
      if (!admin.simulated && proposal.command.op !== 'sync_test') reload()
    } catch (error) {
      report(error)
      // A save that could not be confirmed may still have happened.
      if (!admin.simulated && proposal.command.op !== 'sync_test') reload()
    } finally {
      saving.current = false
      setPending(false)
    }
    if (next) ask(next)
  }
  function run(proposal: Proposal) {
    if (!enabled || saving.current) return
    if (!proposal.title) return void apply(proposal)
    ask(proposal)
  }
  function ask(proposal: Proposal) {
    Alert.alert(
      proposal.title ?? '',
      (proposal.detail ?? '') + (admin.simulated ? ' This changes only the demo.' : ''),
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: proposal.confirm ?? 'Save',
          style: proposal.destructive ? 'destructive' : 'default',
          onPress: () => void apply(proposal),
        },
      ],
    )
  }
  return { ...admin, enabled, pending, message, run }
}
