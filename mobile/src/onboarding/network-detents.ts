import { useMemo } from 'react'
import { Platform, useWindowDimensions } from 'react-native'
import type { NativeStackNavigationOptions } from 'expo-router'

export function useNetworkDetents(count: number, manage = false) {
  const { height, fontScale } = useWindowDimensions()
  return useMemo<NativeStackNavigationOptions>(() => {
    if (Platform.OS !== 'ios') return {}
    // Leave space for the native toolbar and home indicator. Longer names can wrap and scroll.
    const list = (104 + Math.max(count, 1) * 82 * Math.max(fontScale, 1)) / height
    const compact = manage ? Math.max(0.64, 496 / height) : list
    return { sheetAllowedDetents: compact > 0.86 || fontScale >= 1.4 ? [1] : [compact, 1] }
  }, [count, manage, height, fontScale])
}
