import { router } from 'expo-router'

// An explicit request for the whole list clears old searches and filters. Tapping
// the tab or closing a device sheet leaves the current list untouched.
export function showAllDevices(from: 'home' | 'vpn') {
  const list = { pathname: '/devices', params: { focusId: String(Date.now()) } } as const
  // VPN sits above the tabs. Pop to the existing navigator before selecting Devices.
  if (from === 'vpn') router.dismissTo(list)
  else router.navigate(list)
}

// Editing the active profile can resume a report. Switching routers must close
// any views that still refer to the previous router's devices and measurements.
export function finishConnection(previous: string | undefined, saved: string) {
  if (previous === saved && router.canGoBack()) router.back()
  else router.dismissAll()
}
