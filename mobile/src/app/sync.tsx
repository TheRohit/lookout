import { AppTile } from '@/icons'
import { View } from 'react-native'
import { Page } from '@/ui/connection-state'
import { useReport } from '@/reports/report'
import { demoSync, parseDestinations } from '@/admin/reports'
import { Dashboard } from '@/ui/dashboard'
import { AppIcon, Empty, Fact, Label, Line, Section, Surface, s, usePalette } from '@/ui/core'

export default function Sync() {
  const { data, notice, preview } = useReport('sync', parseDestinations, demoSync)
  const p = usePalette()
  return (
    <Page>
      {notice}
      {data && !data.length && (
        <Surface>
          <Empty>No destinations yet. Add one to keep a copy of your network history.</Empty>
        </Surface>
      )}
      {data?.map((item) => (
        <Section key={item.id} title={item.label}>
          <View style={[s.row, s.inset]}>
            {item.mark ? (
              <AppTile sync name={item.mark} />
            ) : (
              <AppIcon
                size={22}
                name={
                  item.failures
                    ? { ios: 'exclamationmark.icloud', android: 'cloud_off' }
                    : { ios: 'icloud', android: 'cloud' }
                }
                color={!item.enabled ? p.secondary : item.failures ? p.amber : p.ink}
              />
            )}
            <Label style={{ flex: 1, fontWeight: '600' }}>
              {!item.enabled
                ? 'Off'
                : item.failures
                  ? 'Last delivery failed'
                  : item.metrics
                    ? 'Metrics enabled'
                    : item.last
                      ? 'Last delivery succeeded'
                      : 'Waiting for the first delivery'}
            </Label>
          </View>
          <Line />
          <Fact label="Included" value={item.level} />
          {!item.metrics && (
            <>
              {!!item.interval && (
                <Fact
                  label="Send every"
                  value={item.interval % 60 ? item.interval + ' s' : item.interval / 60 + ' min'}
                />
              )}
              {!!item.last && <Fact label="Last sent" value={new Date(item.last * 1000).toLocaleString()} />}
              <Fact label="Rows waiting" value={item.queued?.toLocaleString()} />
              {!!item.dropped && <Fact label="Dropped" value={item.dropped.toLocaleString()} />}
              {!!item.failures && !!item.retry && item.enabled && (
                <Fact label="Next attempt" value={new Date(item.retry * 1000).toLocaleString()} />
              )}
            </>
          )}
        </Section>
      ))}
      {!preview && (
        <Surface>
          <Dashboard page="sync" title="Manage destinations" />
        </Surface>
      )}
    </Page>
  )
}
