export function swipeTarget(index: number, count: number, dx: number, dy: number, rtl: boolean) {
  if (Math.abs(dx) < 56 || Math.abs(dx) <= Math.abs(dy) * 2) return index
  const direction = dx < 0 !== rtl ? 1 : -1
  return Math.max(0, Math.min(count - 1, index + direction))
}
