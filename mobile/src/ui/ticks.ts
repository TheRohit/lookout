// Keep zero and full visually distinct from small but nonzero amounts.
export function meterTicks(width: number, ratio: number, compact: boolean) {
  const count = Math.max(1, Math.round(width / (compact ? 6 : 7)))
  const filled =
    !Number.isFinite(ratio) || ratio <= 0
      ? 0
      : ratio >= 1 || count === 1
        ? count
        : Math.max(1, Math.min(count - 1, Math.round(count * ratio)))
  const height = compact ? 11 : 17
  const stroke = Math.min(width, compact ? 2.5 : 3)
  // Leave room for native pixel rounding at both edges. A single tick
  // can be narrower than a full stroke in the device traffic breakdown.
  const inset = count > 1 ? 1 : 0
  // Use two paths regardless of width, including long tablet rows.
  const path = (from: number, to: number) => {
    if (from === to) return ''
    const step = count > 1 ? (width - 2 * inset - stroke) / (count - 1) : 0
    const start = count > 1 ? inset + stroke / 2 + from * step : width / 2
    const length = height - stroke
    return `M${start} ${stroke / 2}v${length}` + `m${step} -${length}v${length}`.repeat(to - from - 1)
  }
  return { height, stroke, filled, count, active: path(0, filled), rest: path(filled, count) }
}
