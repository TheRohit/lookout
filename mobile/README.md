# Lookout mobile

Native monitoring and management client for an existing Lookout router. The router dashboard and its packaging do not require this app or its dependencies.

Thanks to the author of [PR #100](https://github.com/TheRohit/lookout/pull/100) for the Android client proposal. Its tablet layouts, device tools and incremental updates informed the shared mobile app.

## Run

Use Node 24 or newer and npm. From this directory run `npm ci`. On a Mac with the iOS development tools, run `npm run ios`. For Android, use `npm run android` with the Android SDK installed. The native projects are generated locally and ignored by git. Run `npm start` for the development server after the first native build. Rebuild after changes to native configuration.

The first connection offers pairing or manual entry. For another connection use **Networks → +**. The custom browser callback needs a development or release build. The initial app identifier and scheme are `dev.rohitm.lookout`. Keep any changes in sync with the callback, dashboard instructions and tests.

Use `npx expo install --check` after dependency changes. Gesture Handler, Reanimated and Worklets are explicit dependencies so a lockfile refresh keeps the native versions compatible with the Expo SDK. A newer Worklets peer can break the iOS adapter at compile time even when the JavaScript export passes.

Keep simulator code signing enabled. The secure storage module needs the application's Keychain entitlement, even for an empty library. A simulator Release build can use ad hoc signing with `CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=-`. If saved networks cannot be opened, **Try again** retries secure storage without replacing the index.

To try the real API locally, run `python3 dev/mock.py 8765 --showcase` from the repository root on the simulator host. Enter `127.0.0.1:8765` and the mock key `devkey` on an iOS simulator with Wi-Fi connectivity. A phone’s loopback address belongs to the phone itself. Use the actual router on trusted Wi-Fi for camera pairing and signal checks.

## Connect

- Prefer **Remote access → Pair phone** on the dashboard. The read-only credentials work only for state. Scan one code per address. Use **Networks → Pair another address** for an additional route to the same router.
- Manual profiles use the full dashboard key for control and reporting. Router changes require a fresh reading on the same connection. A failed write is never replayed on another route. On first launch, select Home Wi-Fi, Private VPN or Protected tunnel. The form extracts the origin from pasted dashboard links. The transport accepts only origins without paths. Private HTTP connections require trusted Wi-Fi confirmation. The Android manifest allows HTTP because the IP is entered at runtime. Both the scanner and transport enforce the private address rule.
- See [protected tunnel sign-in](ACCESS.md) for the browser callback and [remote access](../docs/remote-access.md) for private VPN setup. Advanced configuration opens the matching page in a browser with its own sign-in.
- Open a device to inspect its activity or drag across a chart to inspect a reading. Gaps represent missing measurements.

## Preview builds

Rebuild the native app to see the themed launch screen. Verify a cold start with and without a saved network. Rebuild the native app after adding the image picker, image processing, file and sharing modules. When updating an existing generated project, run `npx expo prebuild` first. A JavaScript reload alone cannot install these modules.

The Mobile workflow checks both bundles, tests and artwork on mobile PRs. A manual run additionally builds the Android preview APK for arm64 and x86_64. The generated project signs this preview with its development key. Use a disposable test device or emulator. Do not distribute this artifact as a production release. The workflow needs no publishing credentials.

For a reproducible review, use `python3 dev/mock.py 8765 --showcase` and the mock key on an isolated test network. Use the host address available to the device. Android emulators with host networking can reach the host at `10.0.2.2:8765`. The app still requires a trusted Wi-Fi connection for HTTP. Never include a saved address, pairing code or real traffic in review captures.

1. Check both appearances on phone and tablet. Compare the five tabs before and after a window resize. In Devices, select a row and let rates reorder. The selected device should stay the same.
   Open a device and switch between Overview, Activity and Controls. Verify the expanded connection details and scroll position survive a round trip. Swipe across the chart and the daily date strip to check their own gestures. Verify tab selection and back navigation in Performance and Daily usage. Check Appearance and App updates in More with and without a router reading. Open Router settings and History and storage directly from More and return to the list.
2. Check that two radios on the same band list their own clients. Filter and sort devices, inspect connections, pause the list, search and switch to a saved day where available.
3. Edit a test device. Choose a picture and return through any Wi-Fi confirmation. Cancel first, then confirm a change. Verify that private devices allow only naming and paired profiles have no editor.
4. Open **Daily usage and reliability** and **Destinations**. Check long ranges, gaps and CSV sharing. Verify that older records load only on demand. Switch networks and check that the old report disappears.
5. On a disposable mock profile, verify the channel review, return option after reconnection, DNS change, expandable service processes, access point checks and VPN job outcome. Never use a live network for the interruption or erase cases.
6. Pair a second test phone, check that the code disappears on backgrounding, then revoke it. Check that a paired phone cannot edit or view private reports. Verify that a generated sync token disappears when leaving the screen.
7. Review both platforms in light and dark at phone and tablet widths, with large text, the keyboard and screen readers. Check that the final row clears the navigation bar, sheets can be dismissed, and labels, switch states and menu selections are announced. Capture only mock data. Compiled render tests exercise screen code with native views stubbed and cannot sign off visual layout or touch behavior.

## Dashboard artwork

The phone uses the dashboard’s device classifier, manufacturer marks, app tiles, navigation artwork and sync destination logos. Visible device rows share one custom-picture request per administrative connection and refresh about once a minute. A route change discards the cache. Built-in artwork stays local.

After changing the dashboard’s identity rules or artwork, run `node scripts/sync-identity.mjs` and `node scripts/sync-icons.mjs --tabs` here. The optional `--tabs` step rasterizes the native tab templates at three scales using the docs site’s installed image library. Commit the generated files with the source changes. Check for drift with `node scripts/sync-identity.mjs --check` and `node scripts/sync-icons.mjs --check`.

## Verify

Run `npm run check`, `npm test`, `npm run test:router` and `npx expo-doctor`. Tests use the router fixtures in this checkout. The router test uses Python 3 to start a temporary mock on loopback and exercises pairing, revocation and administrator commands. For release bundling run `npx expo export --platform ios --platform android` on a supported compiler host. A bundle export only checks packaging. Run the native app before release.

On a signed simulator build, save a test network and cold launch with the mock stopped. Check that Devices, Activity and Live connections show a connection notice, then restart the mock and retry without recreating the network. The release compiler test also renders all tabs without a first snapshot.

To test **More → Router updates**, run the mock with `--update=available`. Confirm the target version and verify that one install request survives the simulated restart. Check `--update=failed` and `--update=rolledback` for recovery. Use a paired profile to verify that update actions are unavailable.

On a simulator, check small and large screens, both appearances, larger text and reduced transparency. Check keyboard dismissal, search and back navigation. On a phone, test one-time camera pairing, browser return and session expiry, Wi-Fi to mobile data handoff, offline recovery, background suspension and revocation. Use the mock router for screenshots.

## Distribution

See [Mobile releases](RELEASE.md) for the downloadable APK and personal-signing IPA, the docs download page, the signed update service and recovery checks.
