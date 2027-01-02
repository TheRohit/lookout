import { ActivityIndicator, View } from 'react-native'
import { AddDashboardKey } from '@/admin/controls'
import { Label, s, Surface } from '@/ui/core'
import Action from '@/ui/action'
import type { useHistory } from './use-history'

export function HistoryStatus({ report }: { report: ReturnType<typeof useHistory> }) {
  if (report.limited)
    return (
      <Surface>
        <AddDashboardKey detail="A key is required to see saved reports." />
      </Surface>
    )
  if (report.failed)
    return (
      <Surface>
        <Action title="Try again" detail="Couldn’t read this report." press={report.reload} />
      </Surface>
    )
  if (!report.ready) return null
  if (report.incomplete)
    return (
      <Surface>
        <Action
          title="Try again"
          detail="Some older records are unavailable. Showing the days this router could read."
          press={report.reload}
        />
      </Surface>
    )
  if (report.pending || !report.data)
    return (
      <View style={[s.row, { justifyContent: 'center' }]} accessibilityLiveRegion="polite">
        <ActivityIndicator />
        {report.pending && <Label muted>Loading older days…</Label>}
      </View>
    )
  return null
}
