# Mobile releases

The docs site's `/download` page reads public releases for this repository every 15 minutes. Before a file exists it offers the live demo. The phone needs a native build containing the update client once before it can receive signed updates. Old simulator builds and development clients do not qualify.

## Native preview

1. Bump the mobile version in `app.json` and `package.json`, both platform runtime strings, Android version code and iOS build number together. Keep each runtime unique to its native dependencies and platform. Build a new binary for changes to native modules, permissions, deep links, signing trust or the update client itself.
2. Protect the `mobile-release` environment and restrict signing to reviewed code. Set `LOOKOUT_ANDROID_KEYSTORE_BASE64`, `LOOKOUT_ANDROID_STORE_PASSWORD`, `LOOKOUT_ANDROID_KEY_ALIAS` and `LOOKOUT_ANDROID_KEY_PASSWORD` using the permanent Android release key. Back up the key securely. Never use a debug key. Builds signed with other keys cannot be updated in place.
3. Run **Package mobile downloads** manually. The compile jobs use no signing secrets. The signing job checks alignment, signs and verifies the APK, then generates checksums. Check the printed certificate fingerprint against the expected release identity. The IPA is built for devices without a distribution signature. It needs personal signing on a computer. Do not rely on associated domains in a personal build.
4. Verify installation, cold launch, pairing, network switching, browser return and in-place upgrade with a test profile on a physical device of each kind. Check the APK update over a prior signed release and refresh the IPA with the same signing identity and bundle ID. Check profile expiration. Keep the same OTA certificate in both binaries.
5. After review publish the files from the `lookout-mobile` artifact as **individual** assets named `Lookout.apk`, `Lookout.ipa` and `SHA256SUMS` under the tag `mobile-vX.Y.Z`. Mark it as a prerelease and keep the router's Latest release unchanged. Verify the download URLs and checksums. Do not publish the intermediate unsigned APK.
6. Only after the native assets are public, write the plain version string (for example `0.1.0`) to `latest/android` and `latest/ios` in the private update bucket. Check each path through the update endpoint. This enables the manual version check in Settings. The phone constructs release URLs from the version on a fixed origin.

For offline Android signing, dispatch **Mobile** with **Build an unsigned release for offline signing** selected. Download the unsigned artifact for that exact commit, check alignment and sign it locally with the permanent release key. Verify the signature and certificate fingerprint before creating checksums. The default preview artifact uses a development key and must never be published.

## Signed updates

Keep the private update key offline with an encrypted backup. Only the verification certificate in `ota/certs/update.crt` belongs in the repo. The signer uses `LOOKOUT_OTA_KEY` or `~/.config/lookout/ota/private-key.pem`. The public certificate expires after five years. Schedule a new native release before expiry or whenever the key changes.

- Provision a private bucket named `lookout-mobile-updates` and review the route in `ota/wrangler.jsonc`. Deploy the worker from `ota/` with Wrangler after checking the download hostname's other routes. It needs only the public assets, signed channel entries and version strings. Keep request logging off.
- From `mobile/`, run `npm ci`, `npm run check`, `npm test` and `npm run test:router`. Use a clean reviewed build tree. On the signing host run `npm run ota:prepare` to export both platforms, sign and verify locally. Archive `dist/export` and `dist/signed` together before the next run. Move the previous signed directory out of the way to avoid overwriting it. `npm run ota:verify` checks an existing package through the actual worker with a local bucket.
- Test the package with a separate staging origin and matching staging binary before publishing. Native updates must reject a modified manifest or asset. Check that the app launches offline, retains saved networks and applies a compatible update at the next cold launch without interrupting a session.
- With Wrangler installed, `npm run ota:upload -- android` and `npm run ota:upload -- ios` publish independently. Both verify the signature and hashes before uploading. The last object selects the new version for that platform and runtime. Do not upload a manifest built for a different native version.
- To stop further rollout, remove the affected channel object. Devices that already installed it require a new signed update. To roll back, reissue the last good compatible export with a new ID and creation time using the matching runtime's signing script. Replacing the pointer with an older manifest alone cannot reliably roll back installed devices.

This process does not update router software. A personal iOS provisioning profile must still be renewed separately. Application code must stay within the scope of the installed native build.
