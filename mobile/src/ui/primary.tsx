import { Host, Button } from '@expo/ui'
export type PrimaryProps = {
  title: string
  press: () => void
  busy?: boolean
  icon?: 'qrcode.viewfinder' | 'camera' | 'checkmark' | 'arrow.up.forward.app'
  secondary?: boolean
}
export default function Primary({ title, press, busy = false, secondary = false }: PrimaryProps) {
  return (
    <Host matchContents={{ vertical: true }}>
      <Button
        label={title}
        variant={secondary ? 'outlined' : 'filled'}
        disabled={busy}
        onPress={press}
        style={{ width: '100%' }}
      />
    </Host>
  )
}
