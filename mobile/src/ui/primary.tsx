import { Button, Host, RNHostView, Shape, Text } from '@expo/ui/jetpack-compose'
import { defaultMinSize, fillMaxWidth } from '@expo/ui/jetpack-compose/modifiers'
import { View } from 'react-native'
import { AppIcon, usePalette } from './core'

export type PrimaryProps = {
  title: string
  press: () => void
  busy?: boolean
  icon?: 'qrcode.viewfinder' | 'camera' | 'checkmark' | 'arrow.up.forward.app'
  secondary?: boolean
}
const pill = { topStart: 28, topEnd: 28, bottomStart: 28, bottomEnd: 28 }
const corners = { topStart: 12, topEnd: 12, bottomStart: 12, bottomEnd: 12 }
// Fixed colors: the Material defaults follow the wallpaper, not the dashboard.
// The secondary button is a quiet fill, because an outline keeps the system tint.
export default function Primary({ title, press, busy = false, secondary = false, icon }: PrimaryProps) {
  const p = usePalette()
  const scan = icon === 'qrcode.viewfinder'
  return (
    <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
      <Button
        enabled={!busy}
        onClick={busy ? undefined : press}
        shape={Shape.RoundedCorner({ cornerRadii: scan ? pill : corners })}
        colors={{
          containerColor: secondary ? p.soft : p.blue,
          contentColor: secondary ? p.ink : '#FFFFFF',
          disabledContainerColor: p.soft,
          disabledContentColor: p.tertiary,
        }}
        modifiers={[fillMaxWidth(), defaultMinSize({ minHeight: 48 })]}
      >
        {scan && (
          <RNHostView matchContents>
            <View
              pointerEvents="none"
              accessible={false}
              importantForAccessibility="no-hide-descendants"
              style={{ paddingRight: 8 }}
            >
              <AppIcon
                name={{ ios: 'qrcode.viewfinder', android: 'qr_code_scanner' }}
                size={20}
                color={busy ? p.tertiary : secondary ? p.ink : '#FFFFFF'}
              />
            </View>
          </RNHostView>
        )}
        <Text style={{ fontSize: 16, fontWeight: '600', lineHeight: 22 }}>{title}</Text>
      </Button>
    </Host>
  )
}
