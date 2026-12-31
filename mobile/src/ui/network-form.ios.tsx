import { useState } from 'react'
import {
  Button,
  Form,
  Host,
  Section,
  SecureField,
  Text,
  TextField,
  useNativeState,
  Picker,
} from '@expo/ui/swift-ui'
import {
  accessibilityLabel,
  autocorrectionDisabled,
  keyboardType,
  pickerStyle,
  tint,
  tag,
  textInputAutocapitalization,
  textContentType,
  frame,
  font,
  labelsHidden,
} from '@expo/ui/swift-ui/modifiers'
import { usePalette } from './core'
import { hasAlternates, option, routes, visibleDraft, type FormProps } from '@/onboarding/routes'
import type { Via } from '@/transport'

const url = [autocorrectionDisabled(true), keyboardType('url'), textInputAutocapitalization('never')]
export default function NetworkForm({ initial, initialVia, submit, editing }: FormProps) {
  const p = usePalette()
  const [via, select] = useState(initialVia)
  const [all, expand] = useState(hasAlternates(initial, initialVia))
  const name = useNativeState(initial.name)
  const local = useNativeState(initial.local)
  const tailscale = useNativeState(initial.tailscale)
  const cloudflare = useNativeState(initial.cloudflare)
  const key = useNativeState(initial.key)
  const addresses = { local, tailscale, cloudflare }
  function field(route: Via) {
    const choice = option[route]
    return (
      <TextField
        key={route}
        text={addresses[route]}
        placeholder={choice.hint}
        modifiers={[...url, accessibilityLabel(choice.label)]}
      />
    )
  }
  return (
    <Host style={{ flex: 1 }}>
      <Form>
        <Section title="Dashboard address" footer={<Text>{option[via].help}</Text>}>
          <Picker
            label="Connection"
            selection={via}
            onSelectionChange={select}
            modifiers={[pickerStyle('segmented'), labelsHidden()]}
          >
            {routes.map((route) => (
              <Text key={route} modifiers={[tag(route)]}>
                {option[route].tab}
              </Text>
            ))}
          </Picker>
          {field(via)}
        </Section>
        <Section title="Network name">
          <TextField
            text={name}
            placeholder="Home"
            maxLength={60}
            modifiers={[accessibilityLabel('Network name')]}
          />
        </Section>
        <Section
          title="Dashboard access key"
          footer={
            <Text>
              {editing
                ? 'Leave this blank to keep your key. Changing an address requires the dashboard key.'
                : 'Use the key you enter to sign in to Lookout. It grants full dashboard access.'}
            </Text>
          }
        >
          <SecureField
            text={key}
            placeholder={editing ? 'Keep existing key' : 'Access key'}
            modifiers={[textContentType('password'), accessibilityLabel('Dashboard access key')]}
          />
        </Section>
        {all ? (
          routes
            .filter((route) => route !== via)
            .map((route) => (
              <Section
                key={route}
                title={option[route].label + ' (optional)'}
                footer={<Text>{option[route].help}</Text>}
              >
                {field(route)}
              </Section>
            ))
        ) : (
          <Section>
            <Button
              modifiers={[tint(p.ink)]}
              label="Add another address"
              systemImage="plus.circle"
              onPress={() => expand(true)}
            />
          </Section>
        )}
        <Section>
          <Button
            onPress={() => {
              const draft = {
                name: name.get(),
                key: key.get(),
                local: local.get(),
                tailscale: tailscale.get(),
                cloudflare: cloudflare.get(),
              }
              submit(visibleDraft(draft, via, all), via)
            }}
          >
            <Text
              modifiers={[
                font({ textStyle: 'body', weight: 'semibold' }),
                frame({ maxWidth: Infinity, minHeight: 30 }),
              ]}
            >
              Review network
            </Text>
          </Button>
        </Section>
      </Form>
    </Host>
  )
}
