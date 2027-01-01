import { useState } from 'react'
import { Host, Picker } from '@expo/ui'
import { ActivityIndicator, Image, Keyboard, Pressable, View } from 'react-native'
import { useDeviceImage } from '@/connection/provider'
import { DeviceMark, WebGlyph } from '@/icons'
import type { Device } from '@/model'
import { deviceTypes } from '@/model/web-identity'
import { Notice } from '@/ui/connection-state'
import { Label, s, usePalette, touch } from '@/ui/core'
import { EditSheet } from '@/ui/edit-sheet'
import { EditField } from '@/ui/edit-sheet-field'
import type { useAdmin } from './controls'
import { deviceEdit, encodeIcon, iconUri, validName } from './device-edit'

async function chooseIcon() {
  const { launchImageLibraryAsync } = await import('expo-image-picker')
  const result = await launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
  })
  if (result.canceled) return
  const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator')
  const context = ImageManipulator.manipulate(result.assets[0].uri)
  try {
    const image = await context.resize({ width: 48, height: 48 }).renderAsync()
    try {
      const file = await image.saveAsync({ format: SaveFormat.PNG, base64: true })
      return encodeIcon(file.base64 ?? '')
    } finally {
      image.release()
    }
  } finally {
    context.release()
  }
}

type Props = {
  device: Device
  admin: ReturnType<typeof useAdmin>
  close: () => void
}

export function DeviceEditor({ device, admin, close }: Props) {
  const p = usePalette()
  const [initial] = useState(device)
  const [name, setName] = useState(initial.customName)
  const [type, select] = useState(initial.customType ?? 'auto')
  const [icon, setIcon] = useState<string>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const current = useDeviceImage(device.mac)
  const command = deviceEdit(device, { name, type, icon })
  const changed =
    initial.customName !== device.customName ||
    initial.customType !== device.customType ||
    initial.private !== device.private
  const disabled = changed || !admin.enabled || loading || !command
  const canEditArtwork = !device.private && !admin.simulated
  async function pick() {
    if (loading) return
    Keyboard.dismiss()
    setError(false)
    setLoading(true)
    try {
      const value = await chooseIcon()
      if (value) setIcon(value)
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }
  function confirm() {
    close()
    if (!command || disabled) return
    const { name, device_type, icon } = command.body
    const summary = [
      name !== device.customName &&
        (name ? 'Use “' + name + '” as the device name.' : 'Restore automatic naming.'),
      device_type &&
        (device_type === 'auto'
          ? 'Detect the device type automatically.'
          : 'Change the type to ' + deviceTypes[device_type] + '.'),
      icon !== undefined && (icon ? 'Save the new icon on your router.' : 'Remove the uploaded icon.'),
    ]
    admin.confirm({
      title: 'Update ' + device.name + '?',
      detail: summary.filter(Boolean).join(' '),
      confirm: 'Save',
      success: 'Device updated.',
      command,
    })
  }
  return (
    <EditSheet title="Edit device" cancel={close} confirm={confirm} disabled={disabled}>
      {(submit) => (
        <View style={{ gap: 16 }}>
          <View style={{ gap: 6 }}>
            <Label>Device name</Label>
            <EditField
              accessibilityLabel="Device name"
              autoCapitalize="sentences"
              placeholder={device.automaticName}
              value={name}
              onChangeText={setName}
              onSubmitEditing={submit}
              maxLength={40}
            />
            <Label muted>
              {validName(name.trim())
                ? 'Leave blank for the automatic name.'
                : 'Use up to 40 bytes without angle brackets or double quotes.'}
            </Label>
          </View>
          {canEditArtwork && (
            <>
              <View style={{ gap: 6 }}>
                <Label>Device type</Label>
                <Host matchContents={{ vertical: true }}>
                  <Picker selectedValue={type} accessibilityLabel="Device type" onValueChange={select}>
                    <Picker.Item value="auto" label="Automatic" />
                    {Object.entries(deviceTypes).map(([value, label]) => (
                      <Picker.Item key={value} value={value} label={label} />
                    ))}
                  </Picker>
                </Host>
              </View>
              <View style={[s.row, { gap: 14 }]}>
                {icon ? (
                  <Image
                    source={{ uri: iconUri(icon) }}
                    style={{ width: 48, height: 48, borderRadius: 12 }}
                  />
                ) : icon === undefined && (current || type === (device.customType ?? 'auto')) ? (
                  <DeviceMark device={device} size={48} />
                ) : (
                  <View style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}>
                    <WebGlyph name={type === 'auto' ? 'unknown' : type} size={30} />
                  </View>
                )}
                <View style={[s.row, { flex: 1, flexWrap: 'wrap', gap: 18, rowGap: 0 }]}>
                  {loading ? (
                    <ActivityIndicator />
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      onPress={pick}
                      style={{ minHeight: touch, justifyContent: 'center' }}
                    >
                      <Label style={{ fontWeight: '500' }}>
                        {icon || (current && icon !== '') ? 'Replace icon' : 'Choose icon'}
                      </Label>
                    </Pressable>
                  )}
                  {!loading && (icon !== undefined || current) && (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setError(false)
                        setIcon(icon !== undefined ? undefined : '')
                      }}
                      style={{ minHeight: touch, justifyContent: 'center' }}
                    >
                      <Label style={{ color: icon === undefined ? p.bad : p.ink }}>
                        {icon !== undefined ? 'Undo' : 'Remove icon'}
                      </Label>
                    </Pressable>
                  )}
                </View>
              </View>
              {error && <Label style={{ color: p.bad }}>Couldn’t use this image. Try another picture.</Label>}
            </>
          )}
          {changed ? <Label muted>This device changed. Close and reopen the editor.</Label> : <Notice />}
        </View>
      )}
    </EditSheet>
  )
}
