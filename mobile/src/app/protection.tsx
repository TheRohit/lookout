import { Fragment, useState } from 'react'
import { View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import { Stack } from 'expo-router'
import { BlockerConnection } from '@/admin/blocker-connection'
import { useLibrary, useReading } from '@/connection/provider'
import { Page } from '@/ui/connection-state'
import { Empty, Label, Line, Section, Surface, AppIcon, clock, s, usePalette, useStacked } from '@/ui/core'
import { Permission, Row, useAdmin } from '@/admin/controls'
import Setting from '@/admin/switch'
import { Editor } from '@/admin/editor'

export default function Protection() {
  const { snapshot: d, via, preview } = useReading()
  const { current } = useLibrary()
  const p = usePalette(),
    stacked = useStacked()
  const admin = useAdmin()
  const [edit, setEdit] = useState<'allow' | 'deny'>()
  const ad = d?.admin.protection
  const blocked = ad?.blocked ?? d?.blocked
  const share = d?.queries && blocked != null ? Math.min(blocked / d.queries, 1) : null
  const enabled = admin.enabled && !!ad?.managed && !ad.busy
  function rule(domain: string, list: 'allow' | 'deny', add: boolean) {
    setEdit(undefined)
    const allow = list === 'allow'
    admin.confirm({
      title: add ? (allow ? 'Allow this domain?' : 'Block this domain?') : 'Remove this rule?',
      detail: domain + ' · This applies to everyone using the router’s DNS.',
      command: allow
        ? { op: 'adblock_allow', body: { domain, allow: add } }
        : { op: 'adblock_deny', body: { domain, block: add } },
      confirm: add ? (allow ? 'Allow' : 'Block') : 'Remove',
      destructive: !add || !allow,
      success: add ? 'Rule added for ' + domain + '.' : 'Rule removed for ' + domain + '.',
    })
  }
  return (
    <Page>
      <Stack.Title>Ad blocking</Stack.Title>
      {d && !ad && (
        <Surface>
          <Empty>
            {d.router.ap
              ? 'Manage the ad blocker on the main router.'
              : 'This router isn’t reporting an ad blocker.'}
          </Empty>
        </Surface>
      )}
      {ad && (
        <>
          {!!blocked && (
            <View style={[{ gap: 18, paddingHorizontal: 5 }, stacked ? { alignItems: 'flex-start' } : s.row]}>
              <View style={{ width: 86, height: 86, alignItems: 'center', justifyContent: 'center' }}>
                <Svg width={86} height={86} style={{ position: 'absolute' }}>
                  <Circle cx={43} cy={43} r={38} fill="none" stroke={p.rule} strokeWidth={7} />
                  {!!share && (
                    <Circle
                      cx={43}
                      cy={43}
                      r={38}
                      fill="none"
                      stroke={p.good}
                      strokeLinecap="round"
                      strokeWidth={7}
                      strokeDasharray={[238.76 * share, 238.76]}
                      rotation={-90}
                      origin="43,43"
                    />
                  )}
                </Svg>
                <AppIcon
                  size={38}
                  name={
                    ad.on
                      ? { ios: 'checkmark.shield.fill', android: 'verified_user' }
                      : { ios: 'shield.slash', android: 'remove_moderator' }
                  }
                  color={ad.on ? p.good : p.secondary}
                />
              </View>
              <View style={{ gap: 4, flex: stacked ? undefined : 1 }}>
                <Label style={[s.number, { fontSize: 39, lineHeight: 47, letterSpacing: -1 }]}>
                  {blocked?.toLocaleString() ?? '—'}
                </Label>
                <Label style={{ fontWeight: '600' }}>Blocked today</Label>
                <Label muted>
                  {share != null
                    ? (share * 100).toFixed(1) + '% of ' + d?.queries?.toLocaleString() + ' requests'
                    : ad.on
                      ? 'Protection is on'
                      : 'Protection is off'}
                </Label>
              </View>
            </View>
          )}
          <Surface>
            <Setting
              title="Block ads and trackers"
              detail={
                !ad.managed
                  ? 'Managed by another DNS service.'
                  : ad.busy
                    ? 'Updating protection…'
                    : 'Filter domains for every device using the router’s DNS.'
              }
              enabled={enabled}
              value={ad.on}
              change={(on) =>
                admin.confirm({
                  title: on ? 'Enable network protection?' : 'Turn off ad blocking?',
                  detail: on
                    ? 'Filtered domains may stop some apps or websites working.'
                    : 'Ads and trackers will be able to reach devices on this network.',
                  confirm: on ? 'Enable' : 'Turn off',
                  destructive: !on,
                  success: on ? 'Protection enabled.' : 'Protection disabled.',
                  command: { op: 'adblock', body: { on } },
                })
              }
            />
            {ad.managed && ad.on && (
              <>
                <Line />
                <Row
                  title="Update block list"
                  value={ad.count != null ? ad.count.toLocaleString() + ' rules' : undefined}
                  icon={{ ios: 'arrow.clockwise', android: 'refresh' }}
                  detail={
                    ad.updated
                      ? 'Updated ' +
                        new Date(ad.updated * 1000).toLocaleDateString() +
                        ' · ' +
                        clock(ad.updated)
                      : undefined
                  }
                  disabled={!enabled}
                  onPress={() =>
                    admin.confirm({
                      title: 'Update the block list?',
                      detail: 'Download the latest filtering rules to this router.',
                      confirm: 'Update',
                      success: 'Block list update requested.',
                      command: { op: 'adblock_update', body: {} },
                    })
                  }
                />
              </>
            )}
          </Surface>
          <Permission admin={admin} />
        </>
      )}
      {d && via && !d.router.ap && !d.admin.ownsBlocker && !admin.paired && (
        <BlockerConnection key={current?.id + '-' + via} via={via} enabled={admin.enabled} />
      )}
      {ad && (
        <>
          {!!ad.top.length && (
            <Section title="Most blocked today">
              {ad.top.slice(0, 8).map(({ domain, count }, i) => (
                <Fragment key={domain}>
                  {!!i && <Line />}
                  <Row
                    title={domain}
                    value={
                      enabled && !ad.allow.includes(domain) && !ad.deny.includes(domain) ? 'Allow' : undefined
                    }
                    detail={count.toLocaleString() + (count === 1 ? ' blocked request' : ' blocked requests')}
                    onPress={
                      enabled && !ad.allow.includes(domain) && !ad.deny.includes(domain)
                        ? () => rule(domain, 'allow', true)
                        : undefined
                    }
                  />
                </Fragment>
              ))}
            </Section>
          )}
          {!preview &&
            ad.managed &&
            (['deny', 'allow'] as const).map((list) => (
              <Section
                key={list}
                title={list === 'deny' ? 'Blocked domains' : 'Allowed domains'}
                immediate
                action={enabled ? 'Add' : undefined}
                press={() => setEdit(list)}
              >
                {!ad[list].length ? (
                  <Empty>
                    {list === 'allow'
                      ? 'Add a domain here if a site stops working.'
                      : 'No extra domains blocked.'}
                  </Empty>
                ) : (
                  ad[list].map((domain, i) => (
                    <Fragment key={domain}>
                      {!!i && <Line />}
                      <Row
                        title={domain}
                        value={enabled ? 'Remove' : undefined}
                        onPress={enabled ? () => rule(domain, list, false) : undefined}
                      />
                    </Fragment>
                  ))
                )}
              </Section>
            ))}
          {edit && enabled && (
            <Editor
              domain
              title={edit === 'deny' ? 'Block a domain' : 'Allow a domain'}
              cancel={() => setEdit(undefined)}
              save={(domain) => rule(domain, edit, true)}
            />
          )}
        </>
      )}
    </Page>
  )
}
