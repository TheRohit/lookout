# Working on lookout for Android

This directory is the native Android client for lookout. It is part of the lookout repository,
not a separate product. Read `PRODUCT.md` and `DESIGN.md` before touching UI, and
`../docs/ui-smells.md` before designing any screen.

## Build

```sh
cd android
JAVA_HOME=/path/to/jdk17 ./gradlew :app:assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

You need JDK 17, Android SDK Platform 34, and build-tools 34.0.0. Android Studio can
supply the JDK and SDK; from a terminal set `JAVA_HOME` to that JDK. The compile SDK is 34,
min 26. Compose BOM 2024.10.01, Kotlin 2.0.21. No external UI libraries.

## App shape

- `data/` — `LookoutClient`, `LookoutRepository`, session storage, state DTOs.
- `ui/theme` — tokens and Material theme.
- `ui/components` — shared kit.
- `ui/chart` — Canvas charts.
- `ui/shell` — responsive shell, destinations, NavHost.
- `feature/<name>` — one screen or a small screen family.

The shell polls `op=state` every two seconds while the activity is started and exposes
`DashboardState` to screens. A screen may fetch feature data through:

```kotlin
repository.apiGet("perf")                       // JsonObject
repository.apiGet("ins", mapOf("map" to "1"))   // JsonObject
repository.apiAction("rename", buildJsonObject { put("mac", mac); put("name", name) })
repository.download("pcap", mapOf("mac" to mac))
```

Every write is `apiAction`, which already handles the router's `202 queued` replies and polls
`op=result`. Exceptions are `AuthException` and `ApiException(code, status)`. Use
`repository.messageFor(e)` for a sentence the owner can act on.

## Data

`LookoutState` holds the typed state document: `router`, `wan`, `lan`, `dns`, `adblock`,
`wifiHealth`, `devices`, `offline`, `radios`, `events`, `feed`, `history`, `appBytes`, `vpn`,
`nodes`, `lookouts`, `caps`, `features`, `setup`, `sync`, `health`. Read `data/StateModels.kt` for
fields. `allDevices()` merges online and offline entries.

Tuple arrays in the web's compact JSON have helpers: `networkEvents()`, `flowEvents()`,
`namedValues()`, `rangeSeries(range)`, `rangeTotals(range)`. Use `Fmt` for every human value.

Feature-only endpoints are documented in the web's modules:

- `router/www/app.js` — dashboard, devices, logs, coverage
- `router/www/insights.js` — Insights and the event feed
- `router/www/aps.js` — access points
- `router/www/perf.js` — performance
- `router/www/vpn.js` + `router/lib/lookout/vpn/api.lua` — VPN
- `router/www/map.js` — map (country coordinates and the globe)
- `router/www/wifi.js` and `channels.js` — radios, channels, coverage
- `router/api.lua` — the op list and action names
- `docs/schema.md` — every state field and unit

Do not invent fields. Unknown is `null` or absent, never `0` or `""`. Traffic direction is from
the device's point of view: `down_bps` is toward the device.

## Rules for contributions

- Use the shared tokens and components. Do not add a colour, radius or font outside
  `ui/theme`. If the kit is missing a primitive, add it in a new file and say so.
- Do not modify `ui/shell`, `ui/theme`, `data/`, `ui/components`, or `ui/chart` unless your task
  is explicitly about them. Create feature-local composables for one-off needs.
- Keep each screen's public signature exactly as wired in `ui/shell/LookoutShell.kt`.
- Real logos only (`AppLogo`, `AppTile`, `DeviceAvatar`). No emoji as icons. No invented data.
- Every screen has designed: loading, empty, error, offline/stale, and the non-default warning
  state. Tables and lists must survive a 320 dp width and a 1280 dp width.
- Native Android: Material components, system Back, edge-to-edge, sp type, 48 dp targets.
- No other product names in user-facing copy; no marketing verbs. If in doubt, read
  `docs/ui-smells.md`.
- Do not run Gradle in parallel with another workstream. The integrator compiles.

## Visual reference

Use the repository's mock and fixtures rather than a real network. The web dashboard is the
reference for information and hierarchy: run `python3 dev/mock.py 8765` from the repository root
and open `http://127.0.0.1:8765/` (key `devkey`), or read the screens in `docs/screens/`. The
same mock is the API source for the Android emulator at `http://10.0.2.2:8765`.

The checked-in product screenshots are under `docs-site/public/screens/android-*.png`; capture
new ones from the mock, never from a real router. Do not commit real network data, access keys,
or screenshots of a live network.

## Definition of done

- The screen compiles (the integrator builds once after all workstreams land).
- With the real router: data appears, refresh updates it, and every action states its result.
- Narrow phone, tablet portrait, and tablet landscape all restructure sensibly.
- An empty router (`--empty` mock) still has a useful screen with a next step.
- No placeholder copy, dead buttons, or fake numbers remain.