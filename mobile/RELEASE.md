# Mobile releases

The docs site's `/download` page and **More → App updates** read the same approved version for each platform. Publishing a tag alone leaves both unchanged. Without an approved version, the page offers the demo and the phone can still check for compatible signed fixes. The phone needs a native build containing the update client once before it can receive signed updates. Old simulator builds and development clients do not qualify.

## Native preview

1. Bump the mobile version in `app.json` and `package.json`, both platform runtime strings, Android version code and iOS build number together. Run `node scripts/check-version.mjs` to check the version and build numbers before compiling. Keep each runtime unique to its native dependencies and platform. Build a new binary for changes to native modules, permissions, deep links, signing trust or the update client itself.
2. Protect the `mobile-release` environment and restrict signing to reviewed code. Set `LOOKOUT_ANDROID_KEYSTORE_BASE64`, `LOOKOUT_ANDROID_STORE_PASSWORD`, `LOOKOUT_ANDROID_KEY_ALIAS` and `LOOKOUT_ANDROID_KEY_PASSWORD` using the permanent Android release key. Back up the key securely. Never use a debug key. Builds signed with other keys cannot be updated in place.
3. Run **Package mobile downloads** manually. The compile jobs use no signing secrets. The signing job checks alignment, signs and verifies the APK, then generates checksums. Check the printed certificate fingerprint against the expected release identity. The IPA is built for devices without a distribution signature. It needs personal signing on a computer. Do not rely on associated domains in a personal build.
4. Verify installation, cold launch, pairing, network switching, browser return and in-place upgrade with a test profile on a physical device of each kind. Check the APK update over a prior signed release and refresh the IPA with the same signing identity and bundle ID. Check profile expiration. Keep the same OTA certificate in both binaries.
5. After review publish the files from the `lookout-mobile` artifact as **individual** assets named `Lookout.apk`, `Lookout.ipa` and `SHA256SUMS` under the tag `mobile-vX.Y.Z`. Mark it as a prerelease and keep the router's Latest release unchanged. Keep the reviewed artifact and its checksums. Never publish the intermediate unsigned APK or replace files under an existing tag.
6. Approve the reviewed downloads separately as described below. A platform can stay on its previous version while the other advances.

For offline Android signing, dispatch **Mobile** with **Build an unsigned release for offline signing** selected. Download the unsigned artifact for that exact commit, check alignment and sign it locally with the permanent release key. Verify the signature and certificate fingerprint before creating checksums. The default preview artifact uses a development key and must never be published.

## Approve a native download

Configure the worker and bucket below first. Restrict write access to the release operator. Before switching the site over, verify existing `latest/android` and `latest/ios` entries against the last approved artifacts and promote any missing downloads. A missing entry leaves that platform unavailable even if a public prerelease exists.

From `mobile/` on the reviewed checkout with Wrangler authenticated, supply the version and the 64-character SHA-256 digest from the **reviewed build artifact** for the selected platform. For example, with the two approved digests in shell variables, run only the commands for the platforms ready to ship.

```sh
node ota/promote.mjs android 0.1.1 --approve "$APK_SHA256"
node ota/promote.mjs ios 0.1.1 --approve "$IPA_SHA256"
```

The command fetches the public tag's `SHA256SUMS` and chosen file. It checks the checksum entry and the downloaded bytes against your approved digest before writing the version to that platform's `latest/` entry. It then reads the public endpoint back. If confirmation fails after the write, check the entry before retrying. Allow up to five minutes for website revalidation. Check both tabs on `/download` and the manual check on a phone. Keep previously promoted files available. To restore a previous download, repeat the approval with the previous version, checkout and reviewed digest. This changes future downloads only. Installed phones need a newer release to upgrade.

## Signed updates

Keep the private update key offline with an encrypted backup. Only the verification certificate in `ota/certs/update.crt` belongs in the repo. The signer uses `LOOKOUT_OTA_KEY` or `~/.config/lookout/ota/private-key.pem`. The public certificate expires after five years. Schedule a new native release before expiry or whenever the key changes.

- Provision a private bucket named `lookout-mobile-updates` and review the route in `ota/wrangler.jsonc`. Deploy the worker from `ota/` with Wrangler after checking the download hostname's other routes. It needs only the public assets, signed channel entries and version strings. Keep request logging off.
- From `mobile/`, run `npm ci`, `npm run check`, `npm test` and `npm run test:router`. Use a clean reviewed build tree. On the signing host run `npm run ota:prepare` to export both platforms, sign and verify locally. Archive `dist/export` and `dist/signed` together before the next run. Move the previous signed directory out of the way to avoid overwriting it. `npm run ota:verify` checks an existing package through the actual worker with a local bucket.
- Test the package with a separate staging origin and matching staging binary before publishing. Native updates must reject a modified manifest or asset. Check that the app launches offline, retains saved networks and applies a compatible update at the next cold launch without interrupting a session.
- With Wrangler installed, `npm run ota:upload -- android` and `npm run ota:upload -- ios` publish independently. Both verify the signature and hashes before uploading. The last object selects the new version for that platform and runtime. Do not upload a manifest built for a different native version.
- To stop further rollout, remove the affected channel object. Devices that already installed it require a new signed update. To roll back, reissue the last good compatible export with a new ID and creation time using the matching runtime's signing script. Replacing the pointer with an older manifest alone cannot reliably roll back installed devices.

This process does not update router software. A personal iOS provisioning profile must still be renewed separately. Application code must stay within the scope of the installed native build.
