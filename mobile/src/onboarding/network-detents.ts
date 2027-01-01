import { useMemo } from 'react'
import { Platform, useWindowDimensions } from 'react-native'
import type { NativeStackNavigationOptions } from 'expo-router'

export function useNetworkDetents(count: number, manage = false) {
  const { height, fontScale } = useWindowDimensions()
  return useMemo<NativeStackNavigationOptions>(() => {
    const android = Platform.OS === 'android'
    // Leave space for the native toolbar and home indicator. Longer names can wrap and scroll.
    const list = ((android ? 144 : 104) + Math.max(count, 1) * 82 * Math.max(fontScale, 1)) / height
    const compact = manage ? Math.max(0.64, 496 / height) : Math.max(android ? 0.3 : 0, list)
    return { sheetAllowedDetents: compact > 0.86 || fontScale >= 1.4 ? [1] : [compact, 1] }
  }, [count, manage, height, fontScale])
}
