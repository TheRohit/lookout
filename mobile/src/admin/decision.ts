import type { Command } from '../transport/operations.ts'

export type Proposal = {
  command: Command
  success: string
  onStart?: () => void
  onSuccess?: (result: unknown) => void
  onResult?: (result: unknown) => Proposal | void
} & (
  | { title: string; detail: string; confirm: string; destructive?: boolean }
  | { title?: never; command: Extract<Command, { op: 'sync_test' }> }
)

// Native dialogs can resolve after a screen has been replaced or the route
// has changed twice. Never carry approval across either transition.
export function onceWhile(valid: () => boolean, apply: () => void, expired: () => void) {
  let answered = false
  return () => {
    if (answered) return
    answered = true
    if (valid()) apply()
    else expired()
  }
}

export async function decide(
  proposal: Proposal,
  send: (command: Command) => Promise<unknown>,
  success: (message: string) => void,
  reload?: () => void,
) {
  let next: Proposal | void = undefined
  try {
    proposal.onStart?.()
    const result = await send(proposal.command)
    proposal.onSuccess?.(result)
    next = proposal.onResult?.(result)
    if (!next) success(proposal.success)
  } finally {
    // An uncertain write can have landed. A consent challenge hasn't.
    if (!next && proposal.command.op !== 'sync_test') reload?.()
  }
  return next
}
