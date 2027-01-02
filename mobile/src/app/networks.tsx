import { isReadOnly } from '@/transport'
import { useState } from 'react'
import { useNetworkDetents } from '@/onboarding/network-detents'
import { NetworkHeader } from '@/onboarding/network-header'
import { SheetHandle } from '@/ui/sheet-handle'
import { WebGlyph } from '@/icons'
import { RouteMark } from '@/onboarding/services'
import { Alert, Linking, Pressable, ScrollView, View } from 'react-native'
import { router, Stack } from 'expo-router'
import type { Via } from '@/transport'
import { report, useLibrary, useReading } from '@/connection/provider'
import { signOut } from '@/access'
import { option, routes } from '@/onboarding/routes'
import { AppIcon, Label, Line, Section, Surface, s, usePalette } from '@/ui/core'
import { BrowserSignIn } from '@/ui/access-button'
import Action from '@/ui/action'

type RowProps = {
  title: string
  detail?: string
  route?: Via
  press: () => void
  external?: boolean
  selected?: boolean
}
function Row({ title, detail, route, press, external, selected }: RowProps) {
  const p = usePalette()
  return (
    <Pressable
      accessibilityRole={external ? 'link' : 'button'}
      accessibilityState={{ selected }}
      accessibilityHint={
        selected ? 'Manage this network' : external ? 'Opens the dashboard in your browser' : undefined
      }
      onPress={press}
      style={({ pressed }) => [s.row, s.inset, { backgroundColor: pressed ? p.soft : p.surface }]}
    >
      <View style={{ width: 30, alignItems: 'center' }}>
        {route ? <RouteMark via={route} size={26} /> : <WebGlyph name="gw" size={24} />}
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <Label style={{ fontWeight: '500' }}>{title}</Label>
        {!!detail && (
          <Label muted style={{ fontSize: 14, lineHeight: 19 }}>
            {detail}
          </Label>
        )}
      </View>
      <AppIcon
        name={
          selected
            ? { ios: 'gearshape', android: 'settings' }
            : external
              ? { ios: 'arrow.up.right', android: 'open_in_new' }
              : { ios: 'chevron.right', android: 'chevron_right' }
        }
        size={selected ? 20 : 13}
        color={p.secondary}
      />
    </Pressable>
  )
}

export default function Networks() {
  const { library, current, commit, source } = useLibrary()
  const { via, error, stale, snapshot } = useReading()
  const p = usePalette()
  const [manage, setManage] = useState(false)
  const detents = useNetworkDetents(library.items.length, manage)
  if (!current) return null
  const access = isReadOnly(current) ? 'Read-only' : 'Administrator'
  const alternatives = library.items.filter((n) => n.id !== current.id)
  const addresses = routes.filter((route) => !!current[route])
  const label =
    error?.code === 'key' && isReadOnly(current)
      ? 'This device no longer has access.'
      : (error?.message ??
        (stale
          ? 'Waiting for a fresh reading'
          : via
            ? [option[via].tab, snapshot?.router.name].filter(Boolean).join(' · ')
            : 'Connecting…'))
  async function choose(change: { select: string } | { remove: string }) {
    const next = await commit(change)
    if (next.selected) router.dismissAll()
  }
  function remove() {
    if (!current) return
    Alert.alert(
      'Remove ' + current.name + '?',
      'This deletes the saved connection from this device. You can revoke paired phones from the dashboard.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => choose({ remove: current.id }).catch(report),
        },
      ],
    )
  }
  return (
    <>
      <SheetHandle />
      <ScrollView
        nestedScrollEnabled
        key={manage ? 'manage' : 'switch'}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[s.content, { maxWidth: 560, paddingBottom: 36, gap: 18 }]}
        style={{ backgroundColor: p.sheet }}
      >
        <Stack.Screen options={detents} />
        <NetworkHeader
          title={manage ? current.name : 'Networks'}
          back={manage ? () => setManage(false) : undefined}
        />
        {manage ? (
          <>
            <View style={{ gap: 4, paddingHorizontal: 4 }}>
              <Label style={{ fontWeight: '600' }}>{access} access</Label>
              <Label muted style={{ color: error ? p.amber : p.secondary }}>
                {label}
              </Label>
            </View>
            <Surface>
              {source.session && current.local?.startsWith('http://') && via !== 'local' && (
                <>
                  <Action
                    title="Use local Wi-Fi"
                    detail={'Only on trusted Wi-Fi. ' + current.local + ' is unencrypted.'}
                    press={() => {
                      source.session?.refresh(true)
                      router.back()
                    }}
                  />
                  <Line />
                </>
              )}
              {isReadOnly(current) && (
                <>
                  <Action
                    title="Pair another address"
                    detail="Scan a code for the same router to switch between home and remote access."
                    press={() => router.push({ pathname: '/scan', params: { attach: current.id } })}
                  />
                  <Line />
                </>
              )}
              <Action
                title="Edit network"
                press={() => router.push({ pathname: '/connect', params: { id: current.id } })}
              />
            </Surface>
            <Section title="Open dashboard in browser">
              {addresses.map((route, i) => {
                const origin = current[route]!
                return (
                  <View key={route}>
                    {i > 0 && <Line inset={58} />}
                    <Row
                      external
                      route={route}
                      title={option[route].label}
                      detail={origin}
                      press={() =>
                        Linking.openURL(origin).catch(() => report(Error('Couldn’t open this address.')))
                      }
                    />
                  </View>
                )
              })}
            </Section>
            {current.cloudflare && (
              <Section title={option.cloudflare.title}>
                <BrowserSignIn origin={current.cloudflare} />
                <Line />
                <Action
                  title="Sign out of this tunnel"
                  press={() =>
                    signOut(current.cloudflare!)
                      .then(() => source.session?.refresh())
                      .catch(report)
                  }
                />
              </Section>
            )}

            <Surface>
              <Action title="Remove network" destructive press={remove} />
            </Surface>
          </>
        ) : (
          <Surface>
            <Row
              title={current.name}
              selected
              route={via}
              detail={
                snapshot && !source.session
                  ? 'Sample data'
                  : [
                      access,
                      error?.code === 'confirm'
                        ? 'Waiting for Wi-Fi confirmation'
                        : error
                          ? 'Needs attention'
                          : stale
                            ? 'Reconnecting'
                            : via
                              ? option[via].label
                              : 'Connecting…',
                    ].join(' · ')
              }
              press={() => setManage(true)}
            />
            {alternatives.map((item) => (
              <View key={item.id}>
                <Line inset={58} />
                <Row
                  title={item.name}
                  detail={[
                    isReadOnly(item) ? 'Read-only' : 'Administrator',
                    item.local || item.tailscale || item.cloudflare,
                  ].join(' · ')}
                  press={() => choose({ select: item.id }).catch(report)}
                />
              </View>
            ))}
          </Surface>
        )}
      </ScrollView>
    </>
  )
}
