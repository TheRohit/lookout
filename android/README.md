# lookout for Android

The native Android client for lookout, in this repository next to the router software and the web
dashboard. It is not a separate app with its own backend: it signs in to the router's own
`api/x` API with the same access key and reads the same state document.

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

The app tries port 8080 and then 80 when the address has no port. Plain HTTP is allowed because
lookout is a LAN tool; HTTPS addresses work too.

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

The state is polled every two seconds while the app is open. The poll carries the last `ETag`, so
an unchanged router state costs one small `304` instead of repeating the document. Feature
documents (`ins`, `perf`, `channels`, `update`, `vpn`, `remote`, `day`) are fetched when their
screen is opened and parsed feature-locally, so a router running an older lookout still works:
unknown fields are ignored and a missing group is an empty state, never a crash.

The Android client does not use a WebView and does not ship a second copy of the router's data.

## Development notes

Read [`AGENTS.md`](AGENTS.md), [`PRODUCT.md`](PRODUCT.md) and [`DESIGN.md`](DESIGN.md) before
changing UI. The design is the dashboard's design: the same colours, the same Inter type, 12 dp
cards, 8 dp controls and 6 dp badges. New screens use the shared kit instead of inventing a local
style.

Keep screens compile-ready and test them against the mock and a real router. The app has no
instrumentation tests yet; `./gradlew :app:assembleDebug` is the build gate.

## Licence

lookout is MIT licensed, with attribution. The brand marks bundled under `res/drawable/brand_*`
and `res/drawable/brandimg_*` come from the web dashboard's icon set (Simple Icons, CC0, plus the
sites' own favicons), exactly as on the dashboard. Country data on the map comes from Natural
Earth (public domain).