# Working on lookout for Android

This directory is the native Android client for lookout. It is part of the lookout repository,
not a separate product. Read `PRODUCT.md` and `DESIGN.md` before touching UI, and
`../docs/ui-smells.md` before designing any screen.

## Build

```sh
cd android
JAVA_HOME=/opt/homebrew/opt/openjdk@17 ./gradlew :app:assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

The compile SDK is 34, min 26. Compose BOM 2024.10.01, Kotlin 2.0.21. No external UI libraries.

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

Web screenshots (desktop, dark) are in the session scratch directory:
`/private/var/folders/hc/zhjcpzrs54305bjls6f5z4lw0000gn/T/opencode/shots/`
(`dash.png`, `clients.png`, `map.png`, `topo.png`, `radios.png`, `aps.png`, `vpn.png`,
`perf.png`, `logs.png`, `flows.png`, `ins.png`). They are evidence of the information and
hierarchy, not a layout to copy pixel for pixel.

Representative API documents for the live router are in the same directory: `state.json`,
`ins.json`, `perf.json`, `channels.json`, `day.json`, `update.json`, `vpn.json`, `doctor.json`,
`remote.json`. They contain real network data; read them locally, never commit them.

## Definition of done

- The screen compiles (the integrator builds once after all workstreams land).
- With the real router: data appears, refresh updates it, and every action states its result.
- Narrow phone, tablet portrait, and tablet landscape all restructure sensibly.
- An empty router (`--empty` mock) still has a useful screen with a next step.
- No placeholder copy, dead buttons, or fake numbers remain.