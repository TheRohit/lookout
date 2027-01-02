import { Component, type ReactNode } from 'react'
import Primary from './primary'
import { View } from 'react-native'
import { router } from 'expo-router'
import { Label, usePalette } from './core'

function Recovery({ retry }: { retry: () => void }) {
  const p = usePalette()
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: p.bg,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        gap: 12,
      }}
    >
      <Label accessibilityRole="header" style={{ fontSize: 22, lineHeight: 29, fontWeight: '600' }}>
        Can’t show this network
      </Label>
      <Label muted style={{ textAlign: 'center', maxWidth: 350 }}>
        Try loading the dashboard again or choose another saved network.
      </Label>
      <Primary title="Try again" press={retry} />
      <Primary secondary title="Manage networks" press={() => router.push('/networks')} />
    </View>
  )
}

// Keep the root stack and its network manager available if a tab fails to render.
// Do not display thrown messages, which may contain private router data.
export class DashboardBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (this.state.failed) return <Recovery retry={() => this.setState({ failed: false })} />
    return this.props.children
  }
}
