import { MaterialMenu } from '@/ui/material-menu'
import { filters, type FilterProps } from './filter'
export default function DeviceFilter({ value, change }: FilterProps) {
  return (
    <MaterialMenu
      label="Filter devices"
      value={value}
      change={change}
      options={filters}
      title={(item) => (item === 'All' ? 'All devices' : item)}
    />
  )
}
