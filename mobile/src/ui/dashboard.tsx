import { openBrowserAsync } from 'expo-web-browser'
import { report, useLibrary, useReading } from '@/connection/provider'
import { demo } from '@/connection/profiles'
import { Destination } from './destination'

type Page =
  | 'settings'
  | 'remote'
  | 'channels'
  | 'wifi'
  | 'sync'
  | 'insights'
  | 'logs'
  | 'vpn'
  | 'access-points'
  | 'map'
  | 'performance'
  | 'devices'
  | 'radios'
  | 'live'
  | 'topology'
  | ''
export function Dashboard({ page, title }: { page: Page; title: string }) {
  const { current } = useLibrary()
  const { via } = useReading()
  if (!current || current === demo) return null
  const address = via && current[via]
  if (!address)
    return (
      <Destination
        title="Choose a connection"
        icon={{ ios: 'network', android: 'router' }}
        href="/networks"
      />
    )
  // Let the router authenticate the browser directly. Never put its key in a link.
  return (
    <Destination
      external
      title={title}
      icon={{ ios: 'safari', android: 'language' }}
      press={() =>
        openBrowserAsync(address + '/' + page).catch(() => report(Error('Couldn’t open this dashboard.')))
      }
    />
  )
}
