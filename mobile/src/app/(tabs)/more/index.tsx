import { ReadingPlaceholder } from '@/ui/reading-placeholder'
import { isReadOnly } from '@/transport'
import { Fragment, useState } from 'react'
import { View } from 'react-native'
import { Stack, type Href } from 'expo-router'
import type { SymbolViewProps } from 'expo-symbols'
import { useLibrary, useReading } from '@/connection/provider'
import type { Snapshot } from '@/model'
import { Page } from '@/ui/connection-state'
import { Columns } from '@/ui/panes'
import { Label, Line, Section, Surface, number, usePalette } from '@/ui/core'
import { Destination } from '@/ui/destination'
import { AppearanceSetting } from '@/ui/appearance'
import { AppUpdates, appUpdatesEnabled } from '@/ui/app-updates'
import { Dashboard } from '@/ui/dashboard'

type Entry = {
  href: Href & string
  title: string
  icon: SymbolViewProps['name']
  keywords: string
  detail?: (d: Snapshot) => string | undefined
}

const groups: { title: string; entries: Entry[]; searchOnly?: boolean }[] = [
  {
    title: 'Network',
    entries: [
      {
        title: 'Live connections',
        href: '/live',
        icon: { ios: 'waveform.path.ecg', android: 'timeline' },
        keywords: 'traffic flows server ports protocols',
        detail: (d) => (d.flows.length ? d.flows.length.toLocaleString() + ' recent' : undefined),
      },
      {
        title: 'Topology',
        href: '/topology',
        icon: { ios: 'point.3.connected.trianglepath.dotted', android: 'hub' },
        keywords: 'device map wired ethernet ports',
      },
      {
        title: 'Performance',
        href: '/performance',
        icon: { ios: 'cpu', android: 'memory' },
        keywords: 'cpu ram memory storage disk uptime temperature load processes services',
        detail: (d) => (d.router.cpuPercent == null ? undefined : number(d.router.cpuPercent) + '% CPU'),
      },
      {
        title: 'Diagnostics',
        href: '/diagnostics',
        icon: { ios: 'stethoscope', android: 'monitor_heart' },
        keywords: 'doctor health checks problems troubleshoot',
      },
    ],
  },
  {
    title: 'Administration',
    entries: [
      {
        title: 'Router settings',
        href: '/settings',
        icon: { ios: 'gearshape', android: 'settings' },
        keywords: 'preferences DNS provider monitoring firmware automatic update checks edit network',
      },
      {
        title: 'History and storage',
        href: '/history-storage',
        icon: { ios: 'externaldrive', android: 'storage' },
        keywords: 'recording site lists erase local retention',
      },
      {
        title: 'Router updates',
        href: '/update',
        icon: { ios: 'arrow.down.circle', android: 'system_update_alt' },
        keywords: 'software install release version Lookout',
      },
    ],
  },
  {
    title: 'Usage',
    searchOnly: true,
    entries: [
      {
        title: 'Activity log',
        href: '/activity',
        icon: { ios: 'clock.arrow.circlepath', android: 'history' },
        keywords: 'reports events warnings crashes joins',
        detail: (d) =>
          d.events.length ? d.events.length + (d.events.length === 1 ? ' event' : ' events') : undefined,
      },
      {
        title: 'Destinations',
        href: '/locations',
        icon: { ios: 'globe.europe.africa', android: 'public' },
        keywords: 'map countries locations geography provider abroad where data goes',
      },
      {
        title: 'Daily usage',
        href: '/history',
        icon: { ios: 'calendar', android: 'calendar_today' },
        keywords: 'traffic history data transfer latency daily device usage raw json csv',
      },
    ],
  },
  {
    title: 'Wi-Fi',
    searchOnly: true,
    entries: [
      {
        title: 'Access points',
        href: '/access-points',
        icon: { ios: 'antenna.radiowaves.left.and.right', android: 'wifi_tethering' },
        keywords: 'wifi mesh ap nodes other lookouts menu peers',
      },
      {
        title: 'Wi-Fi coverage',
        href: '/coverage',
        icon: { ios: 'wifi', android: 'wifi' },
        keywords: 'signal strength rooms measure',
      },
      {
        title: 'Roaming today',
        href: '/roaming',
        icon: { ios: 'arrow.left.arrow.right', android: 'swap_horiz' },
        keywords: 'moves access point changes',
      },
      {
        title: 'Channels',
        href: '/channels',
        icon: { ios: 'waveform', android: 'graphic_eq' },
        keywords: 'wifi radios bands nearby interference',
      },
    ],
  },
  {
    title: 'Access and security',
    entries: [
      {
        title: 'VPN',
        href: '/vpn',
        icon: { ios: 'lock.shield', android: 'vpn_key' },
        keywords: 'tunnels routing assignment',
        detail: (d) => {
          if (!d.vpn.length) return
          const up = d.vpn.filter((v) => v.state === 'up').length
          if (d.vpn.length === 1 && up) return 'Connected'
          return up + ' of ' + d.vpn.length + ' connected'
        },
      },
      {
        title: 'Ad blocking',
        href: '/protection',
        icon: { ios: 'shield.lefthalf.filled', android: 'ad_off' },
        keywords: 'dns adblock ad blocker protection domains allow deny rules adguard home',
        detail: (d) => {
          const ad = d.admin.protection
          if (!ad) return
          if (!ad.on) return 'Off'
          const blocked = ad.blocked ?? d.blocked
          return blocked == null ? 'On' : blocked.toLocaleString() + ' today'
        },
      },
      {
        title: 'Remote access',
        href: '/remote',
        icon: { ios: 'globe', android: 'language' },
        keywords: 'tunnel cloudflare tailscale browser sign in paired phones pair invite QR revoke',
      },
      {
        title: 'Cloud sync',
        href: '/sync',
        icon: { ios: 'icloud', android: 'cloud' },
        keywords: 'database history storage',
      },
    ],
  },
]

function normalize(text: string) {
  return text
    .toLowerCase()
    .replace(/[-\u2010\u2011]/g, ' ')
    .replace(/wi\s+fi/g, 'wifi')
    .trim()
}

function Rows({ entries, data }: { entries: Entry[]; data?: Snapshot }) {
  return entries.map(({ href, title, icon, detail }, i) => (
    <Fragment key={href}>
      {!!i && <Line inset={54} />}
      <Destination href={href} title={title} icon={icon} detail={data && detail?.(data)} />
    </Fragment>
  ))
}

export default function More() {
  const p = usePalette()
  const { current } = useLibrary()
  const { snapshot, error, via } = useReading()
  const [input, setInput] = useState('')
  const query = snapshot ? normalize(input) : ''
  const terms = query.split(/\s+/)
  function matches(text: string) {
    const words = normalize(text).split(/\s+/)
    return terms.every((term) => words.some((word) => word.startsWith(term)))
  }
  const appearance = matches('App appearance theme system light dark')
  const updates = appUpdatesEnabled && matches('App updates mobile version software check download')
  const app = (appearance || updates) && (
    <Section title="App">
      {appearance && <AppearanceSetting />}
      {appearance && updates && <Line inset={54} />}
      {updates && <AppUpdates />}
    </Section>
  )
  // Phone preferences stay available while connecting or recovering a network.
  if (!snapshot)
    return (
      <Page title="More">
        {app}
        {!error && <ReadingPlaceholder page="More" />}
      </Page>
    )
  const available = ({ href }: Entry) =>
    (href !== '/update' || !isReadOnly(current)) && (href !== '/roaming' || snapshot.moves != null)
  const results = query
    ? groups.flatMap(({ title, entries }) =>
        entries.filter(
          (entry) => available(entry) && matches(title + ' ' + entry.title + ' ' + entry.keywords),
        ),
      )
    : []
  const sections = groups
    .filter((group) => !group.searchOnly)
    .map(({ title, entries }) => (
      <Section key={title} title={title}>
        <Rows entries={entries.filter(available)} data={snapshot} />
      </Section>
    ))
  const dashboard = current && via && current[via] && matches('Open web dashboard browser') && (
    <Surface>
      <Dashboard title="Open web dashboard" page="" />
    </Surface>
  )

  return (
    <>
      <Stack.SearchBar
        headerIconColor={p.ink}
        textColor={p.ink}
        hintTextColor={p.secondary}
        placeholder="Reports and settings"
        hideWhenScrolling
        placement="integratedButton"
        allowToolbarIntegration={false}
        onChangeText={(e) => setInput(e.nativeEvent.text)}
        onCancelButtonPress={() => setInput('')}
      />
      {/* Search lives in the native header. Adjusting the list for its keyboard
          shifts the large title and the first rows under the toolbar on cancel. */}
      <Page title="More" columns={!query} keyboardInsets={false}>
        {!query ? (
          <Columns
            first={
              <>
                {app}
                {sections[0]}
              </>
            }
            second={
              <>
                {sections.slice(1)}
                {dashboard}
              </>
            }
          />
        ) : app || results.length || dashboard ? (
          <>
            {app}
            {!!results.length && (
              <Surface>
                <Rows entries={results} data={snapshot} />
              </Surface>
            )}
            {dashboard}
          </>
        ) : (
          <View accessibilityLiveRegion="polite" style={{ alignItems: 'center', gap: 5, paddingTop: 42 }}>
            <Label accessibilityRole="header" style={{ fontWeight: '600' }}>
              No results
            </Label>
            <Label muted style={{ textAlign: 'center' }}>
              Try “usage”, “Wi-Fi” or “VPN”.
            </Label>
          </View>
        )}
      </Page>
    </>
  )
}
