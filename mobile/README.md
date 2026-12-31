# Lookout mobile

Native monitoring and management client for an existing Lookout router. The router dashboard and its packaging do not require this app or its dependencies.

## Run

Use Node 24 or newer and npm. From this directory run `npm ci`. On a Mac with the iOS development tools, run `npm run ios`. For Android, use `npm run android` with the Android SDK installed. The native projects are generated locally and ignored by git. Run `npm start` for the development server after the first native build. Rebuild after changes to native configuration.

The first connection offers pairing or manual entry. For another connection use **Networks → +**. The custom browser callback needs a development or release build. The initial app identifier and scheme are `dev.rohitm.lookout`. Keep any changes in sync with the callback, dashboard instructions and tests.

Keep simulator code signing enabled. The secure storage module needs the application's Keychain entitlement, even for an empty library. A simulator Release build can use ad hoc signing with `CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=-`. If saved networks cannot be opened, **Try again** retries secure storage without replacing the index.

To try the real API locally, run `python3 dev/mock.py 8765 --showcase` from the repository root on the simulator host. Enter `127.0.0.1:8765` and the mock key `devkey` on an iOS simulator with Wi-Fi connectivity. A phone’s loopback address belongs to the phone itself. Use the actual router on trusted Wi-Fi for camera pairing and signal checks.

## Connect

- Prefer **Remote access → Pair phone** on the dashboard. The read-only credentials work only for state. Scan one code per address. Use **Networks → Pair another address** for an additional route to the same router.
- Manual profiles use the full dashboard key for control and reporting. Router changes require a fresh reading on the same connection. A failed write is never replayed on another route. Addresses are origins without paths. Private HTTP connections require trusted Wi-Fi confirmation. The Android manifest allows HTTP because the IP is entered at runtime. Both the scanner and transport enforce the private address rule.
- See [protected tunnel sign-in](ACCESS.md) for the browser callback and [remote access](../docs/remote-access.md) for private VPN setup. Advanced configuration opens the matching page in a browser with its own sign-in.
- Open a device to inspect its activity or drag across a chart to inspect a reading. Gaps represent missing measurements.

## Dashboard artwork

The phone uses the dashboard’s device classifier, manufacturer marks, app tiles, navigation artwork and sync destination logos. Custom pictures load once per active administrative connection. Built-in artwork stays local.

After changing the dashboard’s identity rules or artwork, run `node scripts/sync-identity.mjs` and `node scripts/sync-icons.mjs --tabs` here. The optional `--tabs` step rasterizes the native tab templates at three scales using the docs site’s installed image library. Commit the generated files with the source changes. Check for drift with `node scripts/sync-identity.mjs --check` and `node scripts/sync-icons.mjs --check`.

## Verify

Run `npm run check`, `npm test` and `npx expo-doctor`. Tests use the router fixtures in this checkout. For release bundling run `npx expo export --platform ios --platform android` on a supported compiler host. A bundle export only checks packaging. Run the native app before release.

On a signed simulator build, save a test network and cold launch with the mock stopped. Check that Devices, Activity and Live connections show a connection notice, then restart the mock and retry without recreating the network. The release compiler test also renders all tabs without a first snapshot.

To test **Settings → Lookout update**, run the mock with `--update=available`. Confirm the target version and verify that one install request survives the simulated restart. Check `--update=failed` and `--update=rolledback` for recovery. Use a paired profile to verify that update actions are unavailable.

On a simulator, check small and large screens, both appearances, larger text and reduced transparency. Check keyboard dismissal, search and back navigation. On a phone, test one-time camera pairing, browser return and session expiry, Wi-Fi to mobile data handoff, offline recovery, background suspension and revocation. Use the mock router for screenshots.
