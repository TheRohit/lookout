import { View } from 'react-native'
import { AppIcon, Label, s } from './core'
import { MaterialMenu } from './material-menu'

export type AppearanceMenuProps = {
  value: string
  options: string[]
  change: (next: string) => void
}

export function AppearanceMenu(props: AppearanceMenuProps) {
  return (
    <MaterialMenu
      {...props}
      label="Appearance"
      trigger={
        <View style={[s.row, s.inset, { flex: 1, minHeight: 52, flexWrap: 'wrap' }]}>
          <View style={{ width: 26, alignItems: 'center' }}>
            <AppIcon name={{ android: 'contrast' }} />
          </View>
          <Label style={{ flexGrow: 1 }}>Appearance</Label>
          <View style={[s.row, { gap: 4 }]}>
            <Label muted>{props.value}</Label>
            <AppIcon name={{ android: 'arrow_drop_down' }} size={20} />
          </View>
        </View>
      }
    />
  )
}
