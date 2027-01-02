import { usePaneDimensions } from '@/ui/panes'
import { Host, Picker, Text } from '@expo/ui/swift-ui'
import { usePalette } from '@/ui/core'
import { disabled, frame, pickerStyle, tag, tint } from '@expo/ui/swift-ui/modifiers'

export function Choices({
  labels,
  value,
  change,
  preferMenu = false,
  label = 'Filter',
}: {
  preferMenu?: boolean
  label?: string
  labels: string[]
  value: string
  change: (label: string) => void
}) {
  const p = usePalette()
  const { fontScale, width } = usePaneDimensions()
  if (labels.length < 2) return null
  const widthPerSegment = (Math.max(...labels.map((label) => label.length)) * 8 + 24) * fontScale
  const menu = preferMenu || widthPerSegment * labels.length > Math.min(width, 760) - 64
  const options = labels.includes(value) ? labels : [...labels, value]
  return (
    <Host style={menu ? undefined : { width: '100%' }} matchContents={menu ? true : { vertical: true }}>
      <Picker
        label={label}
        selection={value}
        onSelectionChange={change}
        modifiers={[
          tint(p.ink),
          pickerStyle(menu ? 'menu' : 'segmented'),
          ...(menu ? [frame({ minHeight: 44 })] : []),
        ]}
      >
        {options.map((title) => (
          <Text key={title} modifiers={[tag(title), disabled(!labels.includes(title))]}>
            {title}
          </Text>
        ))}
      </Picker>
    </Host>
  )
}
