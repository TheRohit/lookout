import { useRef, useState, type ComponentRef } from 'react'
import { View } from 'react-native'
import type { NodeInfo, Snapshot } from '@/model'
import { EditField } from '@/ui/edit-sheet-field'
import { EditSheet } from '@/ui/edit-sheet'
import { Label, usePalette } from '@/ui/core'
import { apProblem, type ApCommand } from './ap-command'

export type EditPoint = { kind: 'add' } | { kind: 'rename' | 'address'; node: NodeInfo & { apId: string } }
export function ApEditor({
  edit,
  data,
  enabled,
  cancel,
  submit,
}: {
  edit: EditPoint
  data: Snapshot
  enabled: boolean
  cancel: () => void
  submit: (cmd: ApCommand) => void
}) {
  const p = usePalette()
  const [name, setName] = useState(edit.kind === 'add' ? '' : edit.node.name)
  const [address, setAddress] = useState(edit.kind === 'add' ? '' : (edit.node.ip ?? ''))
  const addressField = useRef<ComponentRef<typeof EditField>>(null)
  const clean = name.trim(),
    addr = address.trim()
  const title =
    edit.kind === 'add'
      ? 'Add access point'
      : edit.kind === 'address'
        ? 'Change address'
        : 'Rename access point'
  const command: ApCommand =
    edit.kind === 'add'
      ? { op: 'ap_add', body: { name: clean, addr } }
      : edit.kind === 'address'
        ? { op: 'ap_addr', body: { id: edit.node.apId, addr } }
        : { op: 'ap_rename', body: { id: edit.node.apId, name: clean } }
  const problem = apProblem(data, command)
  const missing = (edit.kind !== 'address' && !clean) || (edit.kind !== 'rename' && !addr)
  const unchanged =
    (edit.kind === 'rename' && clean === edit.node.name) || (edit.kind === 'address' && addr === edit.node.ip)
  return (
    <EditSheet
      title={title}
      cancel={cancel}
      confirm={() => submit(command)}
      disabled={!!problem || unchanged || !enabled}
    >
      {(save) => (
        <>
          {edit.kind !== 'address' && (
            <View style={{ gap: 8 }}>
              <Label>Name</Label>
              <EditField
                accessibilityLabel="Name"
                autoFocus
                value={name}
                onChangeText={setName}
                maxLength={48}
                returnKeyType={edit.kind === 'add' ? 'next' : 'done'}
                submitBehavior={edit.kind === 'add' ? 'submit' : 'blurAndSubmit'}
                onSubmitEditing={edit.kind === 'add' ? () => addressField.current?.focus() : save}
                placeholder="Upstairs"
              />
            </View>
          )}
          {edit.kind !== 'rename' && (
            <View style={{ gap: 8 }}>
              <Label>IPv4 address</Label>
              <EditField
                ref={addressField}
                accessibilityLabel="IPv4 address"
                autoFocus={edit.kind === 'address'}
                keyboardType="numbers-and-punctuation"
                value={address}
                onChangeText={setAddress}
                placeholder="192.168.1.20"
                onSubmitEditing={save}
              />
            </View>
          )}
          {problem && !missing ? (
            <Label accessibilityLiveRegion="polite" style={{ color: p.bad }}>
              {problem}
            </Label>
          ) : (
            <Label muted>
              {edit.kind === 'rename'
                ? 'This name appears in your network map and activity log.'
                : 'Use the local address shown on the access point’s settings page.'}
            </Label>
          )}
        </>
      )}
    </EditSheet>
  )
}
