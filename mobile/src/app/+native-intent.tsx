// The browser session consumes its own callback. Never pass its code to navigation.
export function redirectSystemPath({ path }: { path: string }) {
  return path.startsWith('dev.rohitm.lookout://oauth/') ? null : '/'
}
