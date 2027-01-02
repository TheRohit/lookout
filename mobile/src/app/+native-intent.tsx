// Only the in-flight browser session consumes a code. Discard cold callbacks.
export function redirectSystemPath({ path }: { path: string }) {
  return path.startsWith('dev.rohitm.lookout://oauth/') ||
    path.startsWith('https://lookout.rohitm.dev/oauth/')
    ? null
    : '/'
}
