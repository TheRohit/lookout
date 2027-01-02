import { MaterialMenu } from '@/ui/material-menu'
import { sorts, type Sort } from './filter'

export type SortProps = {
  labels: Record<Sort, string>
  value: Sort
  change: (sort: Sort) => void
}

export default function SortControl({ labels, value, change }: SortProps) {
  return (
    <MaterialMenu
      label="Sort devices"
      value={value}
      change={change}
      options={sorts}
      title={(item) => labels[item]}
    />
  )
}
