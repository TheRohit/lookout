import type { Snapshot } from '@/model'
import { Fact, Line, Section, bytes } from '@/ui/core'
import { Row, type useAdmin } from './controls'

const period = (n: number) => (n === 1 ? '1 day' : n === 365 ? '12 months' : n + ' days')

export function HistoryStorage({ data, admin }: { data: Snapshot; admin: ReturnType<typeof useAdmin> }) {
  const storage = data.admin.storage
  const canErase = !admin.paired && !admin.simulated && !storage?.fallback
  if (!storage && !data.savedDays.length && !canErase) return null
  return (
    <Section title="Local history">
      {storage && (
        <>
          <Row
            title={storage.medium}
            value={storage.free != null ? bytes(storage.free) + ' free' : undefined}
            detail={
              storage.fallback
                ? 'The history drive is disconnected. Reconnect it to see older records or erase history.'
                : storage.medium === 'Memory'
                  ? 'A restart may remove recent activity.'
                  : undefined
            }
          />
          {!!storage.days && <Fact label="Retention" value={period(storage.days)} />}
        </>
      )}
      {!storage?.fallback && !admin.simulated && (
        <Fact
          label="Available"
          value={data.savedDays.length ? period(data.savedDays.length) : 'No history yet'}
        />
      )}
      {canErase && (
        <>
          <Line />
          <Row
            title="Erase all local history"
            disabled={!admin.enabled}
            danger
            onPress={() =>
              admin.confirm({
                title: 'Erase all local history?',
                detail:
                  'This permanently removes recorded activity, queued uploads and saved names and pictures of offline devices from ' +
                  (data.router.name || 'this router') +
                  '. Settings and cloud copies stay in place. Recording resumes after a brief restart.',
                destructive: true,
                confirm: 'Erase history',
                command: { op: 'reset_all', body: {} },
                success: 'Local history erased. Recording will resume shortly.',
              })
            }
          />
        </>
      )}
    </Section>
  )
}
