export function newerBuild(candidate: string, current: string) {
  const parse = (version: string) => {
    if (!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version)) throw Error('Invalid mobile version')
    return version.split('.').map(Number)
  }
  const next = parse(candidate)
  const installed = parse(current)
  for (let i = 0; i < next.length; i++) {
    if (next[i] !== installed[i]) return next[i] > installed[i]
  }
  return false
}
