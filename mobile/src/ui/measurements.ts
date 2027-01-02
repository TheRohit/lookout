export function number(n: number) {
  return String(Number(n.toFixed(n >= 100 ? 0 : n > 0 && n < 1 ? 2 : 1)))
}

export function formatMbps(value: number) {
  return value > 0 && value < 0.01 ? '<0.01' : number(value)
}

// Keep number and unit together in wrapping prose without changing the stored or searched text.
export function keepUnits(text: string) {
  return text.replace(/(\d) (GHz|MHz|dBm|Mbps|Gbps|ms)\b/g, '$1\u00a0$2')
}

export function rateDirection(down: number | null, up: number | null) {
  const upload = (up ?? -1) > (down ?? -1)
  const rate = upload ? up : down
  return { rate, upload, prefix: !rate ? '' : upload ? '↑ ' : '↓ ' }
}

export function dbm(value: number) {
  return String(value).replace(/^-/, '−') + '\u00a0dBm'
}

export function signalQuality(value: number) {
  return value >= -55 ? 'Excellent' : value >= -67 ? 'Good' : value >= -75 ? 'Weak' : 'Poor'
}

export function combinedRate(d: {
  private: boolean
  online: boolean
  downMbps: number | null
  upMbps: number | null
}) {
  if (d.private || !d.online || (d.downMbps == null && d.upMbps == null)) return null
  return (d.downMbps ?? 0) + (d.upMbps ?? 0)
}
