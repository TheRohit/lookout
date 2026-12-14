# lookout for Android

PRODUCT.md for the Android client that ships in this repository (`android/`). It follows the
router dashboard's product truth; the web dashboard is the reference for behaviour, not a
different product.

## What it is

lookout is a network dashboard that runs on an OpenWrt router. The Android app is a native client
for that dashboard: it reads the same JSON API over the local network and gives the owner the same
answers on a phone or tablet without opening a browser.

The app is not a second product, a cloud service, or a fork of the router software. It is a client
of the router's own `api/x` API, signed in with the same access key.

## People and jobs

The owner of a home or small-office network, usually the person who installed lookout on the
router. They use the app to:

- see whether the internet is working, what it is being used for, and what happened while away
- find a device, see what it is doing now, and act on it (rename, block, pause history)
- understand Wi-Fi: radios, channels, weak signal, access points
- check what the router is doing: processor, memory, services, storage
- control per-device VPN, ad blocking and recording
- read the last month: daily usage, events, outages, where data goes

They are often on the couch or in another room, holding the phone one-handed. On a tablet they
expect more at once: a list and its detail side by side, more columns, less scrolling.

## Product constraints

- The router is the source of truth. No app account, no app backend, no telemetry.
- Sign-in is the router's access key, stored encrypted on the device. It may be a plain-HTTP LAN
  address, so cleartext traffic is allowed.
- The API can be slow and is polled every two seconds while the app is open. Screens must show
  the last reading clearly when the router stops answering.
- Devices can be offline; empty lists and missing capabilities are normal states, not errors.
- The app must keep working against older lookout releases: unknown JSON fields are ignored, and
  a missing optional group is treated as "this router cannot show that".
- No new runtime dependencies unless the platform genuinely has no answer. Native Android controls
  and Compose are the default.

## Scope of this client

Home, Devices and device detail, Insights and usage/events, Map, Topology, Wi-Fi, Access points,
VPN, Live connections, Performance, Settings, sign-in, theme (dark/light/system), and the actions
the router API already offers. The router's own features remain the specification; where the web
uses a third-party plugin the app links to the router's page instead of reimplementing it.

## Success

A person who knows the dashboard can open the app, recognise every page, and do the same tasks
without learning a new model. The app feels like Android, not like a web page in a frame: system
Back, edge-to-edge insets, Material navigation, and a layout that restructures for a tablet.