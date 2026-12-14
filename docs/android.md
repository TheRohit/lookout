# The Android client

The official Android client lives in `android/`. It is a native Compose app that reads the same
`api/x` document as the browser dashboard, so its features follow the router's capabilities and
`docs/schema.md`; nothing is duplicated on a server.

## Sign-in and transport

`POST /api/x?op=login` sets the `lookout_key` cookie. The client keeps that cookie (and the base
URL) in an AES-GCM secret protected by the Android keystore, and sends it on every request. A
wrong key is the router's own one-second refusal; the app shows it inline. Signing out calls
`op=logout` best-effort and clears the local secret.

Lookout is a LAN tool and normally serves plain HTTP, so the app opts into cleartext traffic.
HTTPS addresses are used unchanged. No certificate is pinned, because the owner may run lookout
behind a tunnel or a local reverse proxy.

## State and polling

`op=state` is polled every two seconds while the activity is started. The first request has no
validator; later requests carry its `ETag` and the router answers `304 No Content` when nothing
changed. The typed model is in `data/StateModels.kt`; it ignores unknown fields so an older app
keeps working with a newer router and vice versa.

Lua encodes an empty table as `[]`. The app therefore turns empty arrays into `null` before
decoding the state (with `coerceInputValues` mapping that back to the DTO's empty default), so a
router without a `link`, `conntrack` or `vpn` object does not fail the whole document. This is the
same `[]`/`{}` rule documented in `docs/schema.md`.

Feature documents are not part of the poll. Each screen fetches what it needs:

| Screen | Request |
|---|---|
| Insights | `op=ins`, `op=day&date=…` |
| Map | `op=ins&map=1` |
| Wi-Fi | `op=channels`, `op=wifi` |
| VPN | `op=vpn` |
| Performance | `op=perf` |
| Settings | `op=update`, `op=remote`, `op=doctor` |

Writes go through `op=<action>`; the client follows `202 { queued }` by polling `op=result`,
matching the web's `call.js`. A write needs the `X-Lookout: 1` header, which the client sends on
every POST.

## Layout

`ui/shell` owns the adaptive shell: a navigation bar on compact widths, a rail from 600 dp, and
the content area is free to restructure (Devices uses list/detail at 600 dp and above). Screens
receive the shared `DashboardState` and their own fetches; they do not hold a second copy of the
poll.

## Testing

Build with `./gradlew :app:assembleDebug`. The Python mock (`dev/mock.py`) provides a full
dashboard (`devkey`) and an empty router (`--empty`) for state coverage. Real hardware still
matters: test a phone and a tablet, both themes, and a font scale above 1.0.

## Contributing

`android/AGENTS.md` has the working rules. The short version: use the dashboard's design tokens
and the shared Compose kit, real router data, a designed empty state for every list, and no
WebView.