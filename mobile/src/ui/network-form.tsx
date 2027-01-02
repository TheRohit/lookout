import { connectionFormWidth } from '@/ui/adaptive'
import { useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { Keyboard, Linking, Pressable, ScrollView, Share, View, type TextInput } from 'react-native'
import { callback } from '@/access/oauth'
import { Choices } from '@/network/choices'
import { report } from '@/connection/provider'
import {
  fieldIssue,
  pastedAddress,
  formState,
  hasAlternates,
  option,
  routes,
  type Draft,
} from '@/onboarding/routes'
import { RouteMark } from '@/onboarding/services'
import type { Via } from '@/transport'
import { AppIcon, Label, s, touch, usePalette } from './core'
import { EditField } from './edit-sheet-field'
import Primary from './primary'

const guide = {
  local: [
    'HTTPS — Paste the address you use in your browser. If it shows a certificate warning, check the hostname and certificate with your network administrator.',
    'Local IP — For HTTP, enter a private IP such as 192.168.1.1. Lookout uses port 8080 unless you specify another port.',
  ],
  tailscale: [
    'On the dashboard, open Settings → Access & security → Remote access. Set up Tailscale with Dashboard enabled.',
    'Install Tailscale on this device, sign in to the same network and connect.',
    'Paste the dashboard address ending in .ts.net below.',
  ],
  cloudflare: [
    'In the Cloudflare dashboard, go to Zero Trust → Access controls → Applications. Edit the application that protects your whole dashboard hostname.',
    'In Advanced settings, enable Managed OAuth and dynamic client registration. Allow this return address and save.',
    'Paste the protected hostname below. Use your dashboard access key here. Keep the tunnel token on the router.',
  ],
}

function Disclosure({ title, open, toggle }: { title: string; open: boolean; toggle: () => void }) {
  const p = usePalette()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      onPress={toggle}
      style={({ pressed }) => [s.row, { minHeight: touch, gap: 6, opacity: pressed ? 0.55 : 1 }]}
    >
      <Label style={{ fontSize: 16, color: p.link, flexShrink: 1 }}>{title}</Label>
      <AppIcon
        name={
          open
            ? { ios: 'chevron.up', android: 'expand_less' }
            : { ios: 'chevron.down', android: 'expand_more' }
        }
        size={16}
        color={p.link}
      />
    </Pressable>
  )
}

type FormProps = {
  initial: Draft
  editing: boolean
  upgrade: boolean
  guided: boolean
  initialVia: Via
  busy: boolean
  feedback: ReactNode
  changed: () => void
  submit: (draft: Draft, via: Via) => void
}

export default function NetworkForm({
  initial,
  initialVia,
  submit,
  editing,
  upgrade,
  guided,
  busy,
  feedback,
  changed,
}: FormProps) {
  const [draft, setDraft] = useState(initial)
  const [via, select] = useState(initialVia)
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const [all, expand] = useState(hasAlternates(initial, initialVia) || (!!initial.name && !editing))
  const [issue, flag] = useState<ReturnType<typeof fieldIssue>>()
  const fields = useRef<Partial<Record<keyof Draft, ComponentRef<typeof TextInput> | null>>>({})
  const [help, explain] = useState(false)
  const p = usePalette()
  const { visible, expanded, lockedOpen, direct, action } = formState(draft, via, editing && !upgrade, all)
  const route = option[via]

  function proceed() {
    if (busy) return
    const problem = fieldIssue(visible, via, editing && !upgrade)
    flag(problem)
    if (problem) {
      fields.current[problem.field]?.focus()
      return
    }
    Keyboard.dismiss()
    submit(visible, via)
  }

  function field(id: keyof Draft, label: string, hint: string, note?: string) {
    const address = id !== 'key' && id !== 'name'
    return (
      <View style={{ gap: 6 }} key={id}>
        <Label style={{ fontWeight: '500' }}>{label}</Label>
        <EditField
          ref={(input) => {
            fields.current[id] = input
          }}
          style={{ borderColor: issue?.field === id ? p.bad : p.mutedPlot }}
          editable={!busy}
          value={draft[id]}
          placeholder={hint}
          accessibilityLabel={label}
          autoCapitalize={id === 'name' ? 'words' : 'none'}
          maxLength={id === 'name' ? 60 : undefined}
          secureTextEntry={id === 'key'}
          textContentType={id === 'key' ? 'password' : 'none'}
          keyboardType={address ? 'url' : 'default'}
          selectionColor={p.link}
          selectTextOnFocus={false}
          returnKeyType={id === via ? 'next' : 'done'}
          onSubmitEditing={id === via ? () => fields.current.key?.focus() : undefined}
          onChangeText={(value) => {
            changed()
            flag(undefined)
            const next =
              address && value.length > 1 && value.length !== draft[id].length + 1
                ? pastedAddress(id, value)
                : value
            setDraft((current) => ({ ...current, [id]: next }))
          }}
        />
        {issue?.field === id && (
          <Label accessibilityRole="alert" accessibilityLiveRegion="polite" muted style={{ color: p.bad }}>
            {issue.message}
          </Label>
        )}
        {!!note && <Label muted>{note}</Label>}
      </View>
    )
  }

  return (
    <ScrollView
      ref={scroll}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      keyboardDismissMode="interactive"
      contentContainerStyle={[s.content, { maxWidth: connectionFormWidth, paddingTop: 22, paddingBottom: 48, gap: 18 }]}
      style={{ backgroundColor: p.sheet }}
    >
      {upgrade ? (
        <View style={{ gap: 6 }}>
          <Label style={{ fontWeight: '600' }}>{initial.name}</Label>
          <Label muted selectable>
            {initial[via]}
          </Label>
        </View>
      ) : (
        <>
          {!guided && (
            <Choices
              label="Connection"
              labels={routes.map((route) => option[route].tab)}
              value={route.tab}
              change={(label) => {
                const next = routes.find((item) => option[item].tab === label)
                if (next && !busy) {
                  changed()
                  flag(undefined)
                  explain(false)
                  select(next)
                }
              }}
            />
          )}
          <View>
            <View style={[s.row, { alignItems: 'flex-start' }]}>
              <RouteMark via={via} size={38} />
              <View style={{ flex: 1 }}>
                <Label>{route.help}</Label>
                <Disclosure
                  title={via === 'cloudflare' ? 'Tunnel setup' : 'Find your address'}
                  open={help}
                  toggle={() => explain(!help)}
                />
              </View>
            </View>
            {help && (
              <View style={{ gap: 12, paddingTop: 6 }}>
                {guide[via].map((step, index) => (
                  <View key={step} style={[s.row, { alignItems: 'flex-start' }]}>
                    {via !== 'local' && (
                      <Label muted style={s.number}>
                        {index + 1}.
                      </Label>
                    )}
                    <View style={{ flex: 1, gap: 6 }}>
                      <Label muted>{step}</Label>
                      {via === 'cloudflare' && index === 1 && (
                        <View>
                          <Label selectable>{callback}</Label>
                          <Pressable
                            accessibilityRole="button"
                            style={{ justifyContent: 'center', minHeight: touch }}
                            onPress={() => Share.share({ message: callback }).catch(report)}
                          >
                            <Label style={{ color: p.link }}>Share return address</Label>
                          </Pressable>
                        </View>
                      )}
                    </View>
                  </View>
                ))}
                {via === 'cloudflare' && (
                  <Pressable
                    accessibilityRole="link"
                    style={[s.row, { minHeight: touch, gap: 6 }]}
                    onPress={() =>
                      Linking.openURL('https://dash.cloudflare.com/?to=/:account/tunnels').catch(() =>
                        report(Error('Couldn’t open tunnel settings.')),
                      )
                    }
                  >
                    <Label style={{ color: p.link }}>Open tunnel settings</Label>
                    <AppIcon
                      name={{ ios: 'arrow.up.right', android: 'open_in_new' }}
                      color={p.link}
                      size={16}
                    />
                  </Pressable>
                )}
              </View>
            )}
          </View>
          {field(via, 'Dashboard address', route.hint)}
        </>
      )}
      {field(
        'key',
        'Dashboard access key',
        editing && !upgrade ? 'Keep existing key' : '',
        editing && !upgrade
          ? 'Leave blank to keep your key. Changing an address requires the dashboard key.'
          : 'Use the key you sign in with. To find it, run “lookout key” on your router.',
      )}
      {editing && !upgrade && field('name', 'Network name', 'Home')}
      {!upgrade && expanded && (
        <View style={{ gap: 10 }}>
          {lockedOpen ? (
            <Label style={{ fontWeight: '600' }}>
              {editing ? 'Other addresses' : 'Network name and other addresses'}
            </Label>
          ) : (
            <Disclosure
              title={editing ? 'Other addresses' : 'Network name and other addresses'}
              open
              toggle={() => {
                if (!busy) {
                  changed()
                  flag(undefined)
                  expand(false)
                }
              }}
            />
          )}
          {!editing && field('name', 'Network name (optional)', 'Home')}
          {routes
            .filter((route) => route !== via)
            .map((route) =>
              field(route, option[route].label + ' (optional)', option[route].hint, option[route].help),
            )}
        </View>
      )}
      <View style={{ gap: 12 }}>
        {direct && !upgrade && (
          <Label muted style={{ textAlign: 'center' }} selectable>
            {direct}
          </Label>
        )}
        <Primary
          busy={busy}
          title={busy ? 'Connecting…' : upgrade && direct ? 'Add dashboard key' : action}
          press={proceed}
        />
        {!!feedback && <View onLayout={() => scroll.current?.scrollToEnd()}>{feedback}</View>}
      </View>
      {!upgrade && !expanded && (
        <Disclosure
          title={editing ? 'Other addresses' : 'Network name and other addresses'}
          open={false}
          toggle={() => {
            if (!busy) {
              changed()
              expand(true)
            }
          }}
        />
      )}
    </ScrollView>
  )
}
