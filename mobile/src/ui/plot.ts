type Value = number | null

// Keep ticks stable while the live peak changes.
export function scaleFor(peak: number) {
  if (peak <= 0) return 1
  const step = 10 ** Math.floor(Math.log10(peak)) / 2
  return Math.max(peak, Number((Math.ceil(peak / step) * step).toPrecision(12)))
}

export const xAt = (i: number, count: number, width: number) =>
  count === 1 ? width / 2 : 6 + (i * (width - 12)) / (count - 1)
export const yAt = (v: number, scale: number, height: number) => height - 10 - ((height - 20) * v) / scale

export function indexAt(x: number, count: number, width: number) {
  return Math.round(Math.max(0, Math.min(1, (x - 6) / (width - 12))) * (count - 1))
}

// A phone collecting uploads can miss one router tick. Join adjacent real
// points across that tick for drawing only. Longer gaps always split the path.
export function series(
  data: Value[],
  count: number,
  width: number,
  scale: number,
  height: number,
  bridgeSingleGap = false,
) {
  let line = '',
    area = '',
    segment = '',
    first = 0,
    last = 0
  const floor = height - 10
  function finish() {
    if (!segment) return
    line += segment + (first === last ? 'h0.1' : '')
    area += segment + 'L' + last + ' ' + floor + 'H' + first + 'Z'
    segment = ''
  }
  data.forEach((v, i) => {
    if (v == null) {
      if (bridgeSingleGap && segment && data[i + 1] != null) return
      return finish()
    }
    last = +xAt(i, count, width).toFixed(1)
    const y = yAt(v, scale, height).toFixed(1)
    if (!segment) first = last
    segment += (segment ? 'L' : 'M') + last + ' ' + y
  })
  finish()
  return { line, area }
}

// Start the upload axis at the first recorded reading, keeping later gaps intact.
export function uploadTrace(values?: Value[]) {
  const first = values?.findIndex((value) => value != null) ?? -1
  return !values || first < 0 ? [] : first === 0 ? values : values.slice(first)
}
