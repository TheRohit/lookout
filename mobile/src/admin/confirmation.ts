import { useLayoutEffect, useRef } from 'react'
import { AppState } from 'react-native'
import { useIsFocused } from 'expo-router'
import { report, useLibrary, useReading } from '@/connection/provider'
import { onceWhile } from './decision'

export function useConfirmation(reload?: () => void) {
  const { source } = useLibrary()
  const { scope } = useReading()
  const focused = useIsFocused()
  const generation = useRef(0)
  useLayoutEffect(
    () => () => {
      generation.current++
    },
    [focused, source],
  )

  return (apply: () => void) => {
    const opened = ++generation.current
    return onceWhile(
      () =>
        !!scope &&
        focused &&
        opened === generation.current &&
        AppState.currentState === 'active' &&
        source.get().scope === scope,
      apply,
      () => {
        if (!focused || opened !== generation.current || AppState.currentState !== 'active') return
        reload?.()
        report(Error('The connection changed. Review this action again.'))
      },
    )
  }
}
