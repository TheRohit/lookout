import { usePaneDimensions } from '@/ui/panes'
import { Host, SingleChoiceSegmentedButtonRow, SegmentedButton, Text } from '@expo/ui/jetpack-compose'
import { MaterialMenu } from '@/ui/material-menu'
import { usePalette } from '@/ui/core'

export function Choices({
  labels,
  value,
  change,
  preferMenu = false,
  label = 'Filter',
}: {
  preferMenu?: boolean
  labels: string[]
  value: string
  change: (label: string) => void
  label?: string
}) {
  const { width, fontScale } = usePaneDimensions()
  const p = usePalette()
  if (labels.length < 2) return null
  const estimate = labels.length * (48 + Math.max(...labels.map((l) => l.length)) * 8 * fontScale)
  if (preferMenu || estimate > Math.min(width - 40, 360) || fontScale > 1.3) {
    return <MaterialMenu label={label} value={value} change={change} options={labels} />
  }
  return (
    <Host style={{ width: estimate }} matchContents={{ vertical: true }}>
      <SingleChoiceSegmentedButtonRow>
        {labels.map((item) => (
          <SegmentedButton
            key={item}
            selected={item === value}
            onClick={() => change(item)}
            colors={{
              activeContainerColor: p.soft,
              inactiveContainerColor: p.surface,
              activeBorderColor: p.tertiary,
              inactiveBorderColor: p.tertiary,
              activeContentColor: p.ink,
              inactiveContentColor: p.secondary,
            }}
          >
            <SegmentedButton.Label>
              <Text>{item}</Text>
            </SegmentedButton.Label>
          </SegmentedButton>
        ))}
      </SingleChoiceSegmentedButtonRow>
    </Host>
  )
}
