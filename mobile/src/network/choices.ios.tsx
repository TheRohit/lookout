import { Host, Picker, Text } from '@expo/ui/swift-ui'
import { usePalette } from '@/ui/core'
import { pickerStyle, tag, tint } from '@expo/ui/swift-ui/modifiers'
import { useWindowDimensions } from 'react-native'

export function Choices({
  labels,
  value,
  change,
  preferMenu = false,
}: {
  preferMenu?: boolean
  labels: string[]
  value: string
  change: (label: string) => void
}) {
  const p = usePalette()
  const { fontScale, width } = useWindowDimensions()
  if (labels.length < 2) return null
  const widthPerSegment = (Math.max(...labels.map((label) => label.length)) * 8 + 24) * fontScale
  const menu = preferMenu || widthPerSegment * labels.length > Math.min(width, 760) - 64
  const options = labels.includes(value) ? labels : [...labels, value]
  return (
    <Host matchContents={menu ? true : { vertical: true }}>
      <Picker
        label="Filter"
        selection={value}
        onSelectionChange={change}
        modifiers={[tint(p.ink), pickerStyle(menu ? 'menu' : 'segmented')]}
      >
        {options.map((title) => (
          <Text key={title} modifiers={[tag(title)]}>
            {title}
          </Text>
        ))}
      </Picker>
    </Host>
  )
}
