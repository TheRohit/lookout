import { Fragment, useState } from 'react'
import { Pressable, View } from 'react-native'
import { Page } from '@/ui/connection-state'
import { AppIcon, Empty, Label, Line, Section, Surface, s, touch, usePalette } from '@/ui/core'
import { Dashboard } from '@/ui/dashboard'
import { useReport } from '@/reports/report'
import { demoChecks, parseDiagnostics } from '@/admin/reports'

type Check = ReturnType<typeof parseDiagnostics>[number]
function CheckRow({ check: c }: { check: Check }) {
  const p = usePalette()
  const [expanded, toggle] = useState(false)
  const more = !!(c.fix || c.detail || c.affects)
  const good = c.status === 'ok'
  return (
    <Pressable
      disabled={!more}
      accessibilityRole={more ? 'button' : undefined}
      accessibilityState={more ? { expanded } : undefined}
      onPress={() => toggle(!expanded)}
      style={({ pressed }) => [
        s.inset,
        s.row,
        { alignItems: 'flex-start', minHeight: touch, backgroundColor: pressed ? p.press : p.surface },
      ]}
    >
      <AppIcon
        name={
          good
            ? { ios: 'checkmark.circle.fill', android: 'check_circle' }
            : { ios: 'exclamationmark.triangle.fill', android: 'warning' }
        }
        size={20}
        color={good ? p.good : p.amber}
      />
      <View style={{ gap: 6, flex: 1 }}>
        <Label style={{ fontWeight: '600' }}>{c.label}</Label>
        {!!c.summary && <Label muted>{c.summary}</Label>}
        {expanded && (
          <>
            {!!c.affects && <Label muted>Affects {c.affects}</Label>}
            {!!c.detail && (
              <Label selectable muted>
                {c.detail}
              </Label>
            )}
            {!!c.fix && <Label>{c.fix}</Label>}
          </>
        )}
      </View>
      {more && (
        <AppIcon
          size={14}
          color={p.secondary}
          name={
            expanded
              ? { ios: 'chevron.up', android: 'expand_less' }
              : { ios: 'chevron.down', android: 'expand_more' }
          }
        />
      )}
    </Pressable>
  )
}
export default function Diagnostics() {
  const { data: checks, notice, preview } = useReport('doctor', parseDiagnostics, demoChecks)
  const pass = checks?.filter((c) => c.status === 'ok') ?? []
  const warnings = checks?.filter((c) => c.status !== 'ok') ?? []
  return (
    <Page>
      {notice}
      {checks &&
        (checks.length ? (
          <View style={{ gap: 24 }}>
            <View style={{ gap: 5 }}>
              <Label style={[s.number, { fontSize: 38, lineHeight: 46, letterSpacing: -1 }]}>
                {pass.length} of {checks.length}
              </Label>
              <Label muted>Router checks passed</Label>
            </View>
            {[warnings, pass].map((group, index) =>
              group.length ? (
                <Section key={index} title={index ? 'Passed' : 'Needs attention'}>
                  {group.map((c, i) => (
                    <Fragment key={c.id}>
                      {!!i && <Line inset={48} />}
                      <CheckRow check={c} />
                    </Fragment>
                  ))}
                </Section>
              ) : null,
            )}
          </View>
        ) : (
          <Surface>
            <Empty>The first health check hasn’t finished yet.</Empty>
          </Surface>
        ))}
      {!preview && (
        <Surface>
          <Dashboard page="settings" title="Open router settings" />
        </Surface>
      )}
    </Page>
  )
}
