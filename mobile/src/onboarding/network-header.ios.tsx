import { Stack, router } from 'expo-router'
import { Close } from './close'
import type { NetworkHeading } from './network-header'

export function NetworkHeader({ title, back }: NetworkHeading) {
  return (
    <>
      <Stack.Title>{title}</Stack.Title>
      <Close label={back ? 'Back to networks' : 'Close'} back={back} />
      {!back && (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Menu accessibilityLabel="Add network" icon="plus">
            <Stack.Toolbar.MenuAction
              icon="qrcode.viewfinder"
              subtitle="Read-only access"
              onPress={() => router.push('/scan')}
            >
              Scan pairing code
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction
              icon="key"
              subtitle="Administrator access"
              onPress={() => router.push('/connect')}
            >
              Enter address and key
            </Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
        </Stack.Toolbar>
      )}
    </>
  )
}
