import { SheetHandle } from '@/ui/sheet-handle'
import { useLibrary } from '@/connection/provider'
import { DeviceDetail, useDeviceEditor } from '@/ui/device-detail'

export default function DeviceDetails() {
  const { source } = useLibrary()
  const { admin, editor, edit } = useDeviceEditor()
  const mac = source.device() ?? ''
  return (
    <>
      <SheetHandle close />
      <DeviceDetail key={mac} mac={mac} sheet admin={admin} edit={edit} />
      {editor}
    </>
  )
}
