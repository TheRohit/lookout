import { MaterialMenu } from './material-menu'
import type { Range } from '@/model'
const names = { now: 'Live', h1: 'Last hour', d1: '24 hours', w1: '7 days', m1: '30 days' }
export default function RangeMenu({
  value,
  choose,
}: {
  value: 'now' | Range
  choose: (v: Range | 'now') => void
}) {
  return (
    <MaterialMenu
      label="Time range"
      value={value}
      change={choose}
      options={['now', 'h1', 'd1', 'w1', 'm1'] as const}
      title={(v) => names[v]}
    />
  )
}
