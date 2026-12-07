<pre align="center">
    __            __               __
   / /___  ____  / /______  __  __/ /_
  / / __ \/ __ \/ //_/ __ \/ / / / __/
 / / /_/ / /_/ / ,&lt; / /_/ / /_/ / /_
/_/\____/\____/_/|_|\____/\__,_/\__/
</pre>

<p align="center"><b>A UniFi-style network dashboard that runs on the router itself.</b><br>
Every device, what it's doing right now, Wi-Fi health, DNS, an ad blocker, and 30 days of history,<br>
served from a stock ISP-supplied OpenWrt router. No extra hardware, no cloud required.</p>

![lookout dashboard](docs/hero.png)

<sub>All screenshots are taken with the redact button on, so IPs, MACs, names and domains are blurred.</sub>

## What it shows

- **Every device on the network.** Brand logos, private-MAC devices included, sorted by who's using the most bandwidth right now. The device you're viewing from gets a **You** badge.
- **Using now.** Per device: which apps and sites it's talking to at this moment, from about 100 known apps with their logos (YouTube, Netflix, JioHotstar, Apple TV, Spotify, BGMI, Steam, PlayStation, Slack, Teams, GitHub, ChatGPT, Claude…), peer-to-peer traffic, and a plain-English line like *"Downloading from Steam, probably."*
- **Device discovery.** The router asks the LAN over mDNS who offers AirPlay, Google Cast, HomeKit, Spotify Connect and so on. Devices answer with their own name and model, so the TV shows up as "Living room TV, TCL 55C6K" and a Mac as a MacBook Air instead of a MAC address.
- **AirPlay and casting.** When a TV or speaker found this way pulls a steady stream over Wi-Fi while another device sends about the same amount (and none of it goes to the internet), both get a line like *"Receiving AirPlay from MacBook Air, probably."*
- **Wi-Fi health.** Signal strip, retries per device, link rates, weak-signal warnings, and both radios with channel and width.
- **Topology map.** Internet → router → radios → devices, with live traffic dots.
- **Throughput history.** Internet, Wi-Fi and open connections over 1 hour, 1 day, 1 week and 1 month, with the total data used in the selected range.
- **Router health.** CPU, memory, flash, RAM disk, conntrack table, and lookout's own footprint.
- **SSH guard.** Checks every minute that root SSH answers on the LAN. If a setting change turns SSH off, lookout turns it back on; if the SSH server stops, lookout restarts it. Both get a red event, and so does a firmware change.
- **DNS.** Lookups, cache hit rate, top apps, and latency to Cloudflare, Google and the ISP.
- **Ad blocker.** [StevenBlack Unified](https://github.com/StevenBlack/hosts) list (~80k ad and malware domains) with an on/off toggle, top blocked domains and a one-click allowlist.
- **Logs.** Per-device daily usage (data, lookups, top sites, ads blocked) and an event feed (joins, leaves, weak signal, heavy downloads, and router restarts with their cause, such as a power cut or a kernel crash).
- **Live connections.** New internet connections as they open.
- **Device actions.** Rename, block internet, and a 30-second packet capture you can download as `.pcap`.
- **Redact mode.** The eye button in the top bar blurs every IP, MAC, device name, Wi-Fi name and domain, for screenshots.
- **Cloud log (optional).** Ships DNS, flows, traffic, router stats and events to [Turso](https://turso.tech) (libSQL) every hour.

## Tour

### Dashboard
Router status, throughput history (1H / 1D / 1W / 1M), top devices and apps, retries per device, Wi-Fi health, a signal strip with every device on it, router health, the ad blocker and DNS stats.

![Dashboard](docs/dashboard.png)

### Topology
Internet → router → radios → devices, with moving dots for live traffic. Click a device to open it.

![Topology](docs/topology.png)

### Wi-Fi radios
Both bands with channel, width, transmit power, client count, average signal and traffic right now.

![Wi-Fi radios](docs/radios.png)

### Devices
Filter by status, band and device type, and search by name, IP, MAC or app. The list is sorted by bandwidth. Each device page shows the path to the internet, **Using now**, a 24-hour signal and activity chart, connectivity logs, connections and who it talks to. You can rename it, capture 30 seconds of traffic, or block its internet.

![Devices](docs/devices.png)

### Live connections
New internet connections as they open: device, destination, protocol, port and data.

![Live connections](docs/live.png)

### Logs
Per-device daily usage for the last 30 days (data, apps, top sites), plus the event feed: joins, leaves, weak signal and heavy downloads.

![Logs](docs/logs.png)

### Settings
Router details, lookout's own footprint, cloud log status, the ad blocker (toggle, list updates, allowlist) and sign-out.

![Settings](docs/settings.png)

### Light theme and phone

Light and dark themes, responsive from 360 px phones to wide desktops, and keyboard accessible.

| Light | Phone |
|---|---|
| ![Light theme](docs/dashboard-light.png) | ![Phone](docs/mobile.png) |

## How it works

```
 browser ──HTTP──▶ tcpsvd :8080 ──▶ httpd.lua ──┬──▶ www/  (static UI)
                                                └──▶ api.lua ──reads──▶ /tmp/lookout/state.json
                                                                              ▲
 lookoutd.lua (one long-running process) ─────────────────────────────────────┘
   reads /proc/net/dev, iw station dump, /proc/net/nf_conntrack,
   dnsmasq query log, ARP, /etc/hosts  ──▶ history on flash (hist.json, days/*.json)
                                       ──▶ Turso queue (/tmp/lookout/q) ──▶ turso-send.sh (hourly)
```

| File | Role |
|---|---|
| `router/lookoutd.lua` | The engine's main loop: config, start-up, one 2 s cycle, clean stop. Samples counters, stations, conntrack and DNS through `lib/lookout/probes/`, keeps per-device stats, history, events and the "Using now" view in `lib/lookout/analytics/`, writes `state.json` (`lib/lookout/v1.lua`) and queues Turso rows (`lib/lookout/sync/queue.lua`). (`collector.lua` is a one-release shim that starts it.) |
| `router/lib/lookout/` | `sys.lua` (the only module that touches the OS; replay mode for tests), `probes/` (read the system), `analytics/` (keep the state), `v1.lua` (the state document), `sync/queue.lua`, `config.lua` (environment, UCI, `lookout.conf`, profile, auto-detection), `profiles/` (`generic`, `airtel-aot5222zy`), `vendor/airtel/` (SSH guard, reboot log, DNS watcher), `spool.lua` + `actions.lua` (requests from the unprivileged web server, run by the collector). See `docs/dev-notes.md`. |
| `router/cli.lua` | The `lookout` command: `status`, `doctor`, `setup`, `geo update`, `logs`, `config`, `key`, `url`, `oneshot`, `version`. |
| `router/httpd.lua` | Tiny per-connection HTTP handler run by busybox `tcpsvd`. Serves `www/` and runs `api.lua` in-process. |
| `router/api.lua` | JSON API behind an access-key cookie: `state`, `day`, `rename`, `block`, `unblock`, `capture`, `pcap`, `adblock*`. |
| `router/adblock.sh` | Downloads, filters and applies the block list as a dnsmasq `addn-hosts` file. Reload is a SIGHUP, so DNS never restarts. |
| `router/lib/lookout/vendor/airtel/cf-dns.sh` | Airtel only: watcher that keeps dnsmasq pointed at Cloudflare DNS, with query logging and the ad-block hosts file (the firmware rewrites `dnsmasq.conf`). |
| `router/turso-send.sh` | Pushes queued SQL batches to Turso's Hrana `/v2/pipeline` over `openssl s_client`. |
| `router/probe.lua`, `router/geohints.txt`, `router/geo.bin` | The data map: server probe (TCP time + one HEAD request), per-country distance floors and airport codes, and the IP → country / network-owner table. |
| `worker/` | Optional Cloudflare Worker that serves the 1-year history from Turso at `/lt/` on the dashboard's Cloudflare address. |
| `router/www/` | The UI: one HTML file, one JS file and an icon pack. No framework, no build step. |
| `packaging/tarball/` | Tarball lifecycle scripts (`install`, `start`, `stop`, `uninstall`) as templates, rendered per profile by `render.sh` into the bundle root (`./build.sh airtel-aot5222zy` or `./build.sh generic-tarball`), plus `rename-from-netdash.sh`. `stop.sh` is a clean stop that saves history and flushes the queue. |
| `packaging/openwrt/lookout/` | The OpenWrt package (`.apk` for 25.12, `.ipk` for 24.10): Makefile, procd init script, default UCI config, `uci-defaults`, keep list. Built by `dev/build-packages.sh`, tested by `dev/smoke-packages.sh`. |
| `dev/mock.py` | Local mock server with a real snapshot, so the UI can be worked on without the router. |

### Light on the router

- **Idle mode.** When nobody has the dashboard open (no poll for 30 s), the collector drops from 2 s to 10 s cycles and skips building `state.json`. History, DNS counts, events and the cloud log keep recording, because traffic comes from byte counters, not samples. Opening the page wakes it within about a second.
- The browser only polls while the tab is visible.
- About 4 MB RSS for the collector and under 2 % of one core with the dashboard open.
- History is written to flash every 30 minutes and on clean stop.

### Firmware quirks this works around

- **Realtek hardware fast path.** Conntrack byte counters don't update for offloaded flows, so per-app *speed* can't be measured. "Using now" uses open connections plus recent DNS lookups instead, and says so.
- **The vendor `mini_httpd` is patched** (vendor routes, referer and session checks, forced CSP), so lookout brings its own server on `tcpsvd`. This busybox `tcpsvd` sets no env vars, so the client IP (for the **You** badge) comes from the socket inode looked up in `/proc/net/tcp`.
- **Lua 5.1, 32-bit `%d`.** Large numbers are formatted with `%.0f`. `step()` is split to stay under the 60-upvalue limit.
- **dnsmasq 2.84** scans `server=/domain/` rules linearly, so the ad blocker uses a hosts file (`0.0.0.0` and `::` per domain) instead.
- The root filesystem is read-only squashfs; `/tmp/app` is persistent UBIFS, and `/tmp/lookout` is RAM.

## Data retention

| Data | Where | Kept |
|---|---|---|
| Graph, 1H / 1D / 1W / 1M | flash | 60 × 1 min / 144 × 10 min / 168 × 1 h / 120 × 6 h |
| Daily usage per device (Logs) | flash | 31 days |
| Per-device 24 h chart | flash | 24 hours (15-min bars) |
| Events | flash | last 400 |
| Crash dumps + black box (Wi-Fi devices and driver messages from the minute before), in `data/crashes/` | flash | last 10 crashes |
| Live connections | RAM | last 80 |
| Insights and data map, per day | flash | 35 days |
| Insights and data map, per day (`days` table) | Turso | forever; the Insights and Map pages show up to 12 months |
| Turso cloud log | Turso | forever (until you delete rows) |

## Install

First unlock your router using https://github.com/sanidhyy/unlock-airtel-router

Requirements: an OpenWrt-based router with `lua`, `luci.jsonc`, `nixio`, busybox `tcpsvd`, `iw`, dnsmasq with `log-queries`, and `uclient-fetch` and `openssl` for the ad blocker and Turso. Built and tested on an **AOT5222ZY** (OpenWrt 22.03, Realtek RTL9607F).

```sh
# the data map needs router/geo.bin (not in git, it's 5 MB and refreshed monthly):
python3 dev/build-geodb.py dbip-country-lite-YYYY-MM.csv.gz ip2asn-v4.tsv.gz ip2asn-v6.tsv.gz router/geo.bin
./build.sh                                   # -> dist/lookout.tgz (Airtel profile pinned)

# the router's dropbear only offers ssh-rsa
SSH="ssh -o HostKeyAlgorithms=+ssh-rsa -o PubkeyAcceptedAlgorithms=+ssh-rsa admin@192.168.1.1"
cat dist/lookout.tgz | $SSH 'mkdir -p /tmp/app/lookout && tar xzf - -C /tmp/app/lookout && /tmp/app/lookout/install.sh'
```

The installer prints the URL (`http://192.168.1.1:8080/`) and a random access key. It also adds a boot hook to `/etc/rc.local`. Installing doesn't restart DNS or drop the network.

**OpenWrt 24.10 / 25.12 package (preview):** `dev/build-packages.sh` builds `dist/packages/25.12/lookout-*.apk` and `dist/packages/24.10/lookout_*_all.ipk` with the OpenWrt SDK in Docker. Install with `apk add --allow-untrusted ./lookout-*.apk` or `opkg install ./lookout_*.ipk`; it prints the dashboard address and a one-time setup code, and records nothing until setup is finished (the setup wizard is the next phase; `lookout setup` says how to finish by hand). The web server runs as the unprivileged `lookout` user and listens on the LAN address only. `lookout status` and `lookout doctor` show what it found.

**Moving an older install to the new name:** an install made before the rename (in `/tmp/app/` under the old name) is moved once with `rename-from-netdash.sh` from the new bundle (`--check` first; it rolls itself back if anything looks wrong). See section 12.2 of `docs/plan-generic-openwrt.md`.

**Change the access key:** write any string to `/tmp/app/lookout/data/key` (`chmod 600`). Browsers ask for it again on their next request.

**Cloud log (optional):** create a Turso database, run `router/schema.sql` against it, then copy `router/turso.env.example` to `/tmp/app/lookout/data/turso.env` with your URL and token (`chmod 600`) and restart the collector.

**1-year history (optional, needs the cloud log and a Cloudflare Access-protected hostname for the dashboard):** each finished day is uploaded to Turso's `days` table. To read it back, deploy the Worker in `worker/` on the same hostname:

```sh
cd worker && npm install
printf 'TURSO_URL=https://...\nTURSO_TOKEN=...\n' > ../secrets/worker.env     # never committed
LOOKOUT_HOST=dash.example.com LOOKOUT_ZONE=example.com \
LOOKOUT_ACCESS_TEAM=team.cloudflareaccess.com LOOKOUT_ACCESS_AUD=<Access app AUD tag> npm run deploy
```

The Insights and Map pages then offer 3 and 12 months when opened through that hostname. The Worker checks the Access token itself as well; on the router's own address only 35 days are offered.

**Device discovery off:** `touch /tmp/app/lookout/data/mdns.off` stops the mDNS queries (no restart needed); delete the file to turn them back on.

**Update:** copy changed files into `/tmp/app/lookout`, then `touch /tmp/lookout/stop` (clean stop, about 1 s) and run `start.sh`. Static UI files take effect on the next page load.

**Uninstall:** `/tmp/app/lookout/uninstall.sh` stops everything, removes the boot hook and restores the original DNS watcher.

## Develop locally

```sh
python3 dev/mock.py          # http://127.0.0.1:8765/   key: devkey
```

The mock serves `router/www` and answers `/api/x` from `dev/fixture.json`, with synthetic history, flows, DNS and ad-block data. Edit `router/www/*` and reload.

Tests run inside OpenWrt containers (Lua 5.1, like the router): `dev/test.sh` runs the suite in the 25.12 and 24.10 images and the repository guards. See `docs/dev-notes.md`.

## Security notes

- LAN only: the server binds `192.168.1.1:8080`, with at most 16 connections (8 per client).
- Every API call needs the access key cookie (`SameSite=Strict`). Static responses send `nosniff`, `X-Frame-Options: DENY` and `no-referrer`, and the static path has a traversal guard.
- Secrets (`data/key`, `data/turso.env`) live only on the router with mode `600` and are never part of the bundle or this repo.

## Licence

MIT, see `LICENSE`. The location data that `lookout geo update` downloads is built from DB-IP Lite (CC BY 4.0, "IP Geolocation by DB-IP") and iptoasn (public domain), under their own terms.
