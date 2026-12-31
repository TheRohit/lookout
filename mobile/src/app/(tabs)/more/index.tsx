import { Fragment, useState } from 'react'
import { View } from 'react-native'
import { Stack, type Href } from 'expo-router'
import type { SymbolViewProps } from 'expo-symbols'
import { useLibrary, useReading } from '@/connection/provider'
import { demo } from '@/connection/profiles'
import type { Snapshot } from '@/model'
import { Page } from '@/ui/connection-state'
import { Label, Line, Section, Surface, number } from '@/ui/core'
import { Destination } from '@/ui/destination'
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
        title: 'Activity log',
        href: '/activity',
        icon: { ios: 'clock.arrow.circlepath', android: 'history' },
        keywords: 'reports events warnings crashes roaming joins',
        detail: (d) =>
          d.events.length ? d.events.length + (d.events.length === 1 ? ' event' : ' events') : undefined,
      },
      {
        title: 'Topology',
        href: '/topology',
        icon: { ios: 'point.3.connected.trianglepath.dotted', android: 'hub' },
        keywords: 'device map wired ethernet ports',
      },
      {
        title: 'Destinations',
        href: '/locations',
        icon: { ios: 'globe.europe.africa', android: 'public' },
        keywords: 'map countries locations geography',
      },
    ],
  },
  {
    title: 'Router',
    entries: [
      {
        title: 'Settings',
        href: '/settings',
        icon: { ios: 'gearshape', android: 'settings' },
        keywords: 'preferences updates software firmware site lists',
      },
      {
        title: 'Performance',
        href: '/performance',
        icon: { ios: 'cpu', android: 'memory' },
        keywords: 'cpu ram memory storage disk uptime temperature load',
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
    title: 'Usage',
    searchOnly: true,
    entries: [
      {
        title: 'Daily usage',
        href: '/history',
        icon: { ios: 'calendar', android: 'calendar_today' },
        keywords: 'traffic history data transfer latency',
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
        keywords: 'wifi mesh ap nodes',
      },
      {
        title: 'Wi-Fi coverage',
        href: '/coverage',
        icon: { ios: 'wifi', android: 'wifi' },
        keywords: 'signal strength rooms measure',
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
        icon: { ios: 'shield.lefthalf.filled', android: 'shield' },
        keywords: 'dns adblock ad blocker protection domains allow deny rules',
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
        keywords: 'tunnel cloudflare tailscale browser sign in paired phones revoke',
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
  const { current } = useLibrary()
  const { snapshot, error, stale, via } = useReading()
  const data = error || stale ? undefined : snapshot
  const [input, setInput] = useState('')
  const query = normalize(input)
  const terms = query.split(/\s+/)
  function matches(text: string) {
    const words = normalize(text).split(/\s+/)
    return terms.every((term) => words.some((word) => word.startsWith(term)))
  }
  const sections = query
    ? [
        {
          title: 'Results',
          entries: groups.flatMap(({ title, entries }) =>
            entries.filter((entry) => matches(title + ' ' + entry.title + ' ' + entry.keywords)),
          ),
        },
      ]
    : groups.filter((group) => !group.searchOnly)
  const dashboard =
    current &&
    current !== demo &&
    matches(via ? 'Open web dashboard browser' : 'Choose a connection networks dashboard')

  return (
    <>
      <Stack.SearchBar
        placeholder="Reports and settings"
        hideWhenScrolling
        placement="integratedButton"
        allowToolbarIntegration={false}
        onChangeText={(e) => setInput(e.nativeEvent.text)}
        onCancelButtonPress={() => setInput('')}
      />
      <Page title="More">
        {sections.map(({ title, entries }) => {
          if (!entries.length) return null
          const rows = <Rows entries={entries} data={data} />
          return query ? (
            <Surface key={title}>{rows}</Surface>
          ) : (
            <Section key={title} title={title}>
              {rows}
            </Section>
          )
        })}
        {!sections[0].entries.length && !dashboard && (
          <View accessibilityLiveRegion="polite" style={{ alignItems: 'center', gap: 5, paddingTop: 42 }}>
            <Label accessibilityRole="header" style={{ fontWeight: '600' }}>
              No results
            </Label>
            <Label muted style={{ textAlign: 'center' }}>
              Try “usage”, “Wi-Fi” or “VPN”.
            </Label>
          </View>
        )}
        {dashboard && (
          <Surface>
            <Dashboard title="Open web dashboard" page="" />
          </Surface>
        )}
      </Page>
    </>
  )
}
