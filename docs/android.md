# The Android client

The official Android client lives in `android/`. It is a native Compose app that reads the same
`api/x` document as the browser dashboard, so its features follow the router's capabilities and
`docs/schema.md`; nothing is duplicated on a server.

Screenshots from the mock dashboard (phone 1080×2400, tablet 2560×1600, dark mode), captured
with `android/tools/capture_screenshots.py` against `dev/mock.py --sites --aps=2`, are in
[`docs-site/public/screens/android-*.png`](../docs-site/public/screens).

## Sign-in and transport

`POST /api/x?op=login` sets the `lookout_key` cookie. The client keeps that cookie and the base URL
in an AES-GCM secret protected by the Android keystore, and sends it on every request. A wrong key
is the router's own one-second refusal; the app shows it inline. Signing out calls `op=logout`
best-effort and clears the secret, the in-memory dashboard and any feature data.

An address without a port is tried as `:8080`, then `:80`, then `https://` (the dashboard's usual
port first). A full `https://` address is used as entered. Lookout is a LAN tool and normally
serves plain HTTP, so the app opts into cleartext traffic for user-entered LAN addresses. Only
system certificate authorities are trusted; a self-signed certificate would have to be installed
as a system CA, and that trade-off is deliberate.

## State and polling

`op=state` is polled every two seconds while the activity is started. The first request may use
`fast=1` (the router's cached state); later requests carry the `ETag` and `since=<id>` (the
router's delta protocol) and the router answers `204 No Content` when nothing changed (the client
also accepts `304`). Deltas are applied to the last full document and checked against `to`; a
mismatch falls back to a full document. Private device icons come from `op=device_icons` and are
refreshed once a minute. The typed model is in
`data/StateModels.kt`; it ignores unknown fields so an older app keeps working with a newer router
and vice versa.

Lua encodes an empty table as `[]`. The app turns empty arrays into `null` before decoding the
state (with `coerceInputValues` mapping that back to the DTO's empty default), so a router without
a `link`, `conntrack` or `vpn` object does not fail the whole document. This is the same `[]`/`{}`
rule documented in `docs/schema.md`. Feature documents that use a typed parser apply the same
coercion and empty-table handling before decoding.

Feature documents are not part of the poll. Each screen fetches what it needs when it opens, and
the screens with live data keep their own timers:

| Screen | Request | Refresh |
|---|---|---|
| Insights | `op=ins`, `op=ins_archive`, `op=history_hello`, `op=history`, `op=day&date=…` | on open/tab/range/date change |
| Map | `op=ins&map=1`, `op=ins_archive` | on open, range change, then about once a minute |
| Wi-Fi | `op=channels`, `op=wifi` | on open; coverage is read while measuring |
| VPN | `op=vpn` | on open, after jobs, and while a job runs |
| Performance | `op=perf` | every 10 s, every 4 s while pending |
| Settings | `op=update`, `op=remote`, `op=adguard_connection` | on open or after an action |
| Devices | `op=day&date=…` for saved activity; `op=device_icons` | on open or change |

Writes go through `op=<action>`; the client follows `202 { queued }` by polling `op=result`, like
the web's `call.js`. A write needs the `X-Lookout: 1` header, which the client sends on every POST.
A queued action that never produces a result is a failure, never a success; normal actions wait up
to 60 seconds and install/download actions up to six minutes.

## Layout

`ui/shell` owns the adaptive shell: a navigation bar and a More hub on compact widths; a rail from
600 dp. Content restructures with the space that is actually available: Devices uses list/detail at
720 dp and above, and Settings/Insights use two columns at 900 dp and above. On very wide screens
the content is capped and centred. Screens receive the shared `DashboardState` and their own
fetches; they do not hold a second copy of the poll.

## Scope and hand-offs

The app covers the daily dashboard: Home, Devices and actions, Insights and usage (up to 12
months with local archive or cloud history), Map (with home-country choice), Topology, Wi-Fi
(including 6 GHz room advice), Access points (ports, parent boxes, live feed and other lookouts),
VPN, Live, Performance (monitoring switch, processor and memory details, busiest moments) and
Settings grouped into six sections.

The app edits device names, types and custom icons, per-device site lists, the DNS provider,
performance monitoring, blocked and allowed domains, local history erasure, and connects an
existing AdGuard Home for read-only status. These one-time administrative flows remain on the
router's own dashboard because they are guided setup rather than everyday screens: first-run
setup, adding an access point, adding or editing a VPN connection, cloud-sync destinations,
guided remote-access setup, AdGuard Home installation, and changing storage or history length.
The app shows the current state of those features and links to the router page that owns the
change. It never pretends a setting was changed in the app.

Adding those flows natively is tracked work, not a hidden limitation. The app also stays
English-only for now, matching the web dashboard.

## Build and test

You need JDK 17 and Android SDK Platform 34 with build-tools 34.0.0. The Gradle wrapper downloads
Gradle 8.9. From the repository root:

```sh
cd android
JAVA_HOME=/path/to/jdk17 ./gradlew :app:assembleDebug
```

`testDebugUnitTest` covers address parsing, formatting, the state decoder (including the `[]`
rule), and the HTTP client's login, cookie, conditional request and error handling. `lintDebug`
runs the Android lint gate. CI runs both, plus the brand-asset check.

The Python mock (`dev/mock.py`) provides a full dashboard (`devkey`) and an empty router
(`--empty`). From the repository root, run `python3 dev/mock.py 8765`; on an emulator use
`http://10.0.2.2:8765` and key `devkey`. Real hardware still matters: test a phone and a tablet,
both themes, and a font scale above 1.0.

## Release

`assembleRelease` enables R8 and resource shrinking. It produces an unsigned APK; sign it with the
project's release keystore before distributing it. The debug APK is for sideloading and local
testing only. The Android app is versioned independently from the router package (`versionName` /
`versionCode` in `app/build.gradle.kts`); Settings shows both the app version and the router's
lookout version so they cannot be confused.

## Contributing

`android/AGENTS.md` has the working rules. The short version: use the dashboard's design tokens and
the shared Compose kit, real router data, a designed empty state for every list, and no WebView.