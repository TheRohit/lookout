# lookout for Android

The native Android client for lookout, in this repository next to the router software and the web
dashboard. It is not a separate app with its own backend: it signs in to the router's own
`api/x` API with the same access key and reads the same state document.

![lookout on a phone](../docs-site/public/screens/android-phone-home.png)

![Devices on a tablet](../docs-site/public/screens/android-tablet-devices.png)

## What it shows

- **Home** — the internet's health, live throughput and history (1H, 24H, 7D, 30D), today's data,
  devices, radios, top devices and apps, router health, DNS and the ad blocker.
- **Devices** — search, filters and sort over every device; a device page with its path to the
  internet, apps and sites in use, a 24-hour signal and activity chart, connections, and the
  actions the router supports: rename, block, privacy mode, erase history, packet capture, CSV.
- **Insights** — 30-day reliability and usage, daily per-device usage, and the event feed.
- **Map** — where data goes: countries, carriers, server owners and how the servers were placed.
- **Topology** — internet → router → radios and access points → devices, with live rates.
- **Wi-Fi** — radios, channel maps, nearby networks, signal by device and retries.
- **Access points** — the boxes that give out Wi-Fi, what is on each and how lookout reaches them.
- **VPN** — the router's per-device connections, their health and the devices sent through them.
- **Live** — connections as they open.
- **Performance** — processor and memory now, over an hour or a day, split by service.
- **Settings** — router details, updates, ad blocker, recording, remote access, blocked devices,
  theme and sign-out.

On a phone the app uses a Material navigation bar and single-column layouts. On a tablet it
switches to a rail, more columns and split list/detail views instead of stretching the phone
layout.

## Build and run

Requirements: JDK 17, Android SDK Platform 34, build-tools 34.0.0. The Gradle wrapper brings the
rest.

```sh
cd android
JAVA_HOME=/path/to/jdk17 ./gradlew :app:assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

The app supports Android 8.0 (API 26) and later.

### Connect it to a router

1. Install lookout on the router and finish setup, as described in the main README.
2. On the router, run `lookout key` to print the dashboard access key.
3. Open the app, enter the router's address (`192.168.1.1:8080` or whatever `lookout url` prints)
   and the access key.

An address without a port is tried as port 8080, then 80, then HTTPS. Plain HTTP is allowed because
lookout is a LAN tool; a full HTTPS address is used as entered. Only system certificate authorities
are trusted.

The access key is held in a keystore-backed encrypted preference, not in the app's normal
preferences, and is never logged. Signing out clears the address, key and any cached state.

### Try it without a router

The repository's mock server provides a complete dashboard with made-up data:

```sh
python3 dev/mock.py 8765
```

On an Android emulator, connect to `http://10.0.2.2:8765` with access key `devkey`. On a physical
device, point the app at your computer's LAN address instead.

## Code map

| Path | What it does |
|---|---|
| `app/src/main/java/dev/rohitm/lookout/data/` | API client, session storage, repository and the typed state document |
| `ui/theme/` | the dashboard's colour and type tokens in Compose |
| `ui/components/`, `ui/chart/` | the shared component kit and Canvas charts |
| `ui/shell/` | responsive shell, destinations and navigation |
| `feature/<name>/` | one screen or a small family of screens |
| `../../../router/www/` | the web dashboard this client follows |
| `NOTICE.md` | font, brand-mark and library provenance |

The state is polled every two seconds while the app is open. The poll carries the last `ETag`, so
an unchanged router state costs a small `204` instead of repeating the document. Feature documents
(`ins`, `perf`, `channels`, `update`, `vpn`, `remote`, `day`) are fetched when their screen is opened
and parsed feature-locally. Unknown state fields are ignored and a missing group is an empty state;
typed feature parsers also coerce Lua's empty tables before decoding.

The Android client does not use a WebView and does not ship a second copy of the router's data.

## Development notes

Read [`AGENTS.md`](AGENTS.md), [`PRODUCT.md`](PRODUCT.md) and [`DESIGN.md`](DESIGN.md) before
changing UI. The design is the dashboard's design: the same colours, the same Inter type, 12 dp
cards, 8 dp controls and 6 dp badges. New screens use the shared kit instead of inventing a local
style.

The gates are `./gradlew :app:assembleDebug`, `./gradlew :app:testDebugUnitTest`, and
`./gradlew :app:lintDebug`. Unit tests cover address parsing, formatting, the state decoder and the
HTTP client; the brand-asset check is `python3 tools/extract_brand_assets.py --check`. Real
hardware still matters: test a phone and a tablet, both themes, and a font scale above 1.0.

## Scope

The app covers the daily dashboard. A few guided administrative flows stay on the router's own
dashboard because they change router networking rather than show its state: first-run setup (the
sign-in screen opens it), adding an access point, adding or editing a VPN connection, cloud-sync
destinations, guided remote-access setup, AdGuard Home installation, and the ad-block allowlist.
The app shows their current state and links to the page that owns the change; it never claims a
change it did not make.

## Release

`./gradlew :app:assembleRelease` enables R8 and resource shrinking. It produces an unsigned APK;
sign it with the project's release keystore before distributing it. The debug APK is for
sideloading and local testing. The Android version is independent of the router package version
(`packaging/VERSION`); Settings shows both so they cannot be confused.

## Licence

lookout is MIT licensed, with attribution. The brand marks bundled under `res/drawable/brand_*`
and `res/drawable/brandimg_*` come from the web dashboard's icon set. The Simple Icons paths are
CC0; the embedded site favicons remain their owners' trademarks and are used only as labels.
Inter is licensed under the SIL Open Font License 1.1. The full provenance and licence texts are
in [`NOTICE.md`](NOTICE.md). Country data on the map comes from Natural Earth (public domain).