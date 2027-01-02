// Only the version crosses the wire. Download hosts and filenames stay local.
export const updateOrigin = 'https://lookout.rohitm.dev/mobile/updates'
export const versionPattern = /^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/

export function nativeDownload(platform, version) {
  if (!['ios', 'android'].includes(platform) || !versionPattern.test(version))
    throw Error('Invalid mobile release')
  const base = 'https://github.com/TheRohit/lookout/releases/download/mobile-v' + version
  const file = platform === 'android' ? 'Lookout.apk' : 'Lookout.ipa'
  return { file, url: base + '/' + file, sums: base + '/SHA256SUMS' }
}
