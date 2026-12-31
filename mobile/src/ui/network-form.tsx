import { useState } from 'react'
import { Choices } from '@/network/choices'
import { ScrollView, TextInput, View } from 'react-native'
import { Label, usePalette, s } from './core'
import Primary from './primary'
import Action from './action'
import { hasAlternates, option, routes, visibleDraft, type Draft, type FormProps } from '@/onboarding/routes'

export default function NetworkForm({ initial, initialVia, submit, editing }: FormProps) {
  const [draft, setDraft] = useState(initial)
  const [via, select] = useState(initialVia)
  const [all, expand] = useState(hasAlternates(initial, initialVia))
  const p = usePalette()
  function field(id: keyof Draft, label: string, hint: string) {
    return (
      <View style={{ gap: 6 }} key={id}>
        <Label>{label}</Label>
        <TextInput
          value={draft[id]}
          placeholder={hint}
          accessibilityLabel={label}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={id === 'name' ? 60 : undefined}
          secureTextEntry={id === 'key'}
          keyboardType={id === 'name' || id === 'key' ? 'default' : 'url'}
          onChangeText={(text) => setDraft({ ...draft, [id]: text })}
          placeholderTextColor={p.secondary}
          style={[
            s.inset,
            {
              backgroundColor: p.surface,
              color: p.ink,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: p.rule,
              fontSize: 17,
            },
          ]}
        />
        {id === 'key' || id === 'name' ? null : <Label muted>{option[id].help}</Label>}
      </View>
    )
  }
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      keyboardDismissMode="interactive"
      contentContainerStyle={[s.content, { paddingBottom: 36, gap: 18 }]}
      style={{ backgroundColor: p.bg }}
    >
      <Choices
        labels={routes.map((route) => option[route].tab)}
        value={option[via].tab}
        change={(label) => {
          const route = routes.find((item) => option[item].tab === label)
          if (route) select(route)
        }}
      />
      {field(via, option[via].label, option[via].hint)}
      {field('name', 'Network name', 'Home')}
      <View style={{ gap: 6 }}>
        {field('key', 'Dashboard access key', editing ? 'Leave blank to keep your key' : 'Access key')}
        <Label muted>
          {editing
            ? 'Changing an address requires the dashboard key.'
            : 'Use the key you enter to sign in to Lookout. It grants full dashboard access.'}
        </Label>
      </View>
      {all ? (
        routes
          .filter((route) => route !== via)
          .map((route) => field(route, option[route].label + ' (optional)', option[route].hint))
      ) : (
        <Action title="Add another address" press={() => expand(true)} />
      )}
      <Primary title="Review network" press={() => submit(visibleDraft(draft, via, all), via)} />
    </ScrollView>
  )
}
