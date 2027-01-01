import { router } from 'expo-router'
import { useReport } from '@/reports/report'
import { Row } from './controls'
import { demoUpdate, parseUpdate } from './reports'

export function SoftwareUpdate() {
  const { data } = useReport('update', parseUpdate, demoUpdate)
  return (
    <Row
      title="Lookout update"
      navigation
      value={data?.running ? data.status : (data?.latest ?? data?.current)}
      detail={data?.latest && !data.running ? data.status : undefined}
      onPress={() => router.push('/update')}
    />
  )
}
