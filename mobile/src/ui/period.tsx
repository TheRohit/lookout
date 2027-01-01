import { Choices } from '@/network/choices'
import type { Range } from '@/model'
const ranges: Record<string, Range> = { '1h': 'h1', '24h': 'd1', '7d': 'w1', '30d': 'm1' }
const labels = Object.keys(ranges)
export default function Period({ value, onChange }: { value: Range; onChange: (range: Range) => void }) {
  return (
    <Choices
      labels={labels}
      label="Time range"
      value={labels.find((l) => ranges[l] === value)!}
      change={(label) => onChange(ranges[label])}
    />
  )
}
