<pre align="center">
    __            __               __
   / /___  ____  / /______  __  __/ /_
  / / __ \/ __ \/ //_/ __ \/ / / / __/
 / / /_/ / /_/ / ,&lt; / /_/ / /_/ / /_
/_/\____/\____/_/|_|\____/\__,_/\__/
</pre>

<p align="center"><b>A network dashboard that runs on your OpenWrt router.</b><br>
Every device, what it's doing right now, Wi-Fi health, DNS, an ad blocker and a month of history,<br>
served by the router itself. No extra hardware, no cloud account, no telemetry.</p>

![lookout dashboard](docs/screens/hero.png)

<sub>Screenshots are taken with the redact button on, so addresses, names and domains are blurred.</sub>

> **Preview.** This is the first public preview (0.9). It runs daily on one router and in CI on
> OpenWrt 24.10 and 25.12 test images; other routers are untested until someone reports them.
> See [supported hardware](docs/hardware.md), and please send a router report (below).

## What it shows

- **Every device on the network,** sorted by who is using the most bandwidth right now, private-MAC
  devices included. Wi-Fi and wired. The device you are viewing from gets a **You** badge.
- **Using now.** Per device: which apps and sites it is talking to at this moment (about 100 known
  apps: YouTube, Netflix, Spotify, Steam, PlayStation, Teams, GitHub, ChatGPT, Claude…), and a
  plain line like *"Downloading from Steam, probably."*
- **Device discovery.** The router asks the LAN over mDNS who offers AirPlay, Google Cast, HomeKit
  and so on, so the TV shows up as "Living room TV" instead of a MAC address.
- **Wi-Fi health.** Signal strip, retries per device, link rates, weak-signal warnings, every radio
  with its channel and width, and a room-by-room coverage check from your phone.
- **Topology.** Internet → router → radios and switch ports → devices, with live traffic.
- **History.** Internet, Wi-Fi and connections over an hour, a day, a week and a month; daily
  usage per device; insights; a map of where your data goes.
- **Router health.** CPU, memory, storage, connection table, kernel crashes with their cause, and
  lookout's own footprint.
- **DNS and an ad blocker.** Lookups, cache hit rate, top apps, resolver latency; a
  [StevenBlack](https://github.com/StevenBlack/hosts) block list with an allowlist.
- **Device actions.** Rename, block internet, and a 30-second packet capture as `.pcap`.
- **Redact mode.** One button blurs every address, name and domain, for screenshots.

What lookout can show depends on the router; `lookout doctor` says what it found (see
[What depends on your router](#what-depends-on-your-router)).

## Tour

### Dashboard
Router status, throughput history (1H / 1D / 1W / 1M), top devices and apps, retries per device, Wi-Fi health, a signal strip with every device on it, router health, the ad blocker and DNS stats.

![Dashboard](docs/screens/dashboard.png)

### Insights
30 days at a glance: how many days were clean, slow evenings, outages and power cuts with their length, when devices are online across a typical week, evening ping, active time and time in apps.

![Insights](docs/screens/insights.png)

### Where your data goes
A globe with arcs from home to every country your traffic reaches, how much stays in the country, which networks carry it, who runs the servers, and how each server was placed.

![Data map](docs/screens/map.png)

### Wi-Fi coverage by room
Walk around with your phone and measure each room. lookout keeps the median of 10 readings per band, compares rooms against the "good" line and says what to do, like using the 2.4 GHz network in a room where 5 GHz is weak.

![Coverage by room](docs/screens/coverage.png)

### Topology
Internet → router → radios → devices, with moving dots for live traffic. Click a device to open it.

![Topology](docs/screens/topology.png)

### Wi-Fi radios
Both bands with channel, width, transmit power, client count, average signal and traffic right now, a channel map, every device placed by signal strength, retries per device, the room coverage summary, and a table of every Wi-Fi device.

![Wi-Fi radios](docs/screens/radios.png)

### Devices
Filter by status, band and device type, and search by name, IP, MAC or app. The list is sorted by bandwidth. Each device page shows the path to the internet, **Using now**, a 24-hour signal and activity chart, connectivity logs, connections and who it talks to. You can rename it, capture 30 seconds of traffic, or block its internet.

![Devices](docs/screens/devices.png)

### Live connections
New internet connections as they open: device, destination, protocol, port and data.

![Live connections](docs/screens/live.png)

### Logs
Per-device daily usage for the last 30 days (data, apps, top sites), plus the event feed: joins, leaves, weak signal and heavy downloads.

![Logs](docs/screens/logs.png)

### Settings
Router details and resources, what lookout records and its own footprint, cloud log status, the ad blocker (toggle, list updates, allowlist), blocked devices, theme and sign-out.

![Settings](docs/screens/settings.png)

## Install

lookout needs OpenWrt 24.10 or newer (or OpenWrt-based firmware with Lua 5.1, `luci-lib-jsonc`
and `luci-lib-nixio`), about 1 MB of flash for the program, and 10 to 30 MB for a month of history
(or a USB stick). There are three ways in:

### 1. OpenWrt 24.10 and 25.12: the package

Download the files for your version from the
[releases page](https://github.com/TheRohit/lookout/releases) (they are architecture `all`, so one
file fits every router), copy them to the router and install:

```sh
apk add --allow-untrusted ./lookout-0.9.0-r1.apk            # OpenWrt 25.12
opkg install ./lookout_0.9.0-r1_all.ipk                      # OpenWrt 24.10
```

Optional extras, same way:

| Package | What it adds |
|---|---|
| `luci-app-lookout` | **Status → lookout** in LuCI, which opens the dashboard already signed in with your LuCI login |
| `tcpdump-mini` | packet capture |
| `nlbwmon` | per-device bytes on routers with hardware flow offload |
| `libubus-lua`, `libuci-lua` | faster reads of Wi-Fi and settings (recommended) |

The packages are not signed by OpenWrt (hence `--allow-untrusted`); check the SHA-256 sums on the
releases page. To build them yourself: `dev/build-packages.sh` (OpenWrt SDK in Docker).

### 2. Firmware without a package manager: the tarball

For OpenWrt-based vendor firmware that has Lua but no `apk` or `opkg`:

```sh
./build.sh generic-tarball                   # -> dist/lookout.tgz
# on the router, in a folder that survives a reboot (here /opt/lookout):
mkdir -p /opt/lookout && tar xzf lookout.tgz -C /opt/lookout && /opt/lookout/install.sh
```

The folder becomes lookout's home (program, settings in `lookout.conf`, history); a boot block in
`/etc/rc.local` starts it. It uses uhttpd if the firmware has it, else busybox `tcpsvd`.
`./lookout` in that folder is the same command as on a package install; `./uninstall.sh` undoes
everything.

### 3. A router with its own profile

Locked vendor firmware that generic mode cannot read gets a profile and its own tarball. The
Airtel AOT5222ZY is the worked example: [docs/airtel.md](docs/airtel.md).

### First run

The install prints an address with a one-time setup code (`http://192.168.1.1:8080/#setup=…`).
lookout records nothing until setup is finished. `lookout setup` shows the state and the code,
and how to finish from the shell. Then:

- `lookout key` prints the dashboard's access key (`lookout key --new` makes a new one). With
  `luci-app-lookout`, LuCI's **Status → lookout** signs you in instead.
- `lookout status`, `lookout doctor`, `lookout url`, `lookout logs` for the rest.
- The web server runs as the unprivileged `lookout` user and listens on the LAN address only
  (port 8080, or the next free one). Nothing is opened to the internet.

After a sysupgrade, OpenWrt removes added packages: install lookout again; the settings
(`/etc/config/lookout`, `/etc/lookout/`) are kept, so there is no setup the second time. History
lives in `/srv/lookout` and is lost on an upgrade unless it is on a USB stick.

## What depends on your router

| Feature | Needs | If missing |
|---|---|---|
| Wi-Fi devices and signal | `iw` and a Wi-Fi driver that reports stations | wired view only |
| Wired devices per port | a bridge with port information (DSA switches) | listed without a port |
| Per-app and per-device data | connection tracking that sees bytes | estimated from connection counts when hardware offload hides them (`nlbwmon` helps) |
| Apps, sites, "Using now" | dnsmasq query logging (setup asks; it restarts DNS for about a second) | devices and traffic only |
| Ad blocker | dnsmasq, or a running AdGuard Home (shown read-only) | off |
| Blocking a device | nftables (fw4) or iptables | the button is hidden |
| Crash causes | pstore/ramoops in the kernel | restarts listed without a cause |
| Packet capture | `tcpdump-mini` | the button is hidden |

`lookout doctor` prints each check with what it found and the command that fixes it.

## Remote access and long-term history

lookout stays on your LAN. To reach it from elsewhere, put Tailscale or a Cloudflare Tunnel with
Cloudflare Access in front of it: [docs/remote-access.md](docs/remote-access.md). Settings shows
their state (read only in this release).

The router keeps 35 days of daily summaries. With the optional cloud log (Turso) and a Cloudflare
hostname, the [history Worker](worker/README.md) serves a year of them to the Insights and Map
pages.

## Privacy

lookout records what devices on your network do: which apps and sites they look up, how much
they download, when they come and go. **Tell the people who use your network that it is
monitored.** The defaults keep it small:

- Nothing is recorded until setup is finished.
- Per-device site lists are off: you see app totals, not each device's list of sites, until you
  turn them on in Settings.
- Packet capture and cloud sync are off. Nothing leaves the router unless you add a destination.
- No telemetry, ever. A router report (below) is a file you send yourself, after reading it.

Everyone with the access key sees everything; there is one role in this release.

## Add your router

Run `lookout doctor --report > report.json` on the router and attach the file to a
[router report](https://github.com/TheRohit/lookout/issues/new?template=router-report.yml).
The report is redacted by default (addresses, names, Wi-Fi names, tokens). [docs/profiles.md](docs/profiles.md)
explains what it contains and how a report becomes an entry in [docs/hardware.md](docs/hardware.md).

## How it works

```
 browser ──HTTP──▶ uhttpd (or tcpsvd + httpd.lua) ──┬──▶ www/      the UI: plain HTML and JS, no build step
                    as the lookout user              └──▶ api.lua ──reads──▶ /tmp/lookout/state.json
                                                                                     ▲
 lookoutd.lua (one long-running process, root) ──────────────────────────────────────┘
   probes: counters, Wi-Fi stations, conntrack, DNS log, neighbours, leases, bridge ports, pstore
   ──▶ history in the data folder (hist.json, days/*.json)   ──▶ optional cloud queue
```

| Path | Role |
|---|---|
| `router/lookoutd.lua` | The collector: one 2 s cycle (10 s when nobody is watching), history, events, `state.json` (schema v2, [docs/schema.md](docs/schema.md)). |
| `router/lib/lookout/` | `sys.lua` (the only module that touches the OS), `probes/` (read the system), `analytics/` (keep the state), `doctor.lua` (what works on this router), `profiles/` (the registry), `vendor/` (vendor-firmware code), `spool.lua` + `actions.lua` (requests from the unprivileged web server, run by the collector). |
| `router/cli.lua` | The `lookout` command. |
| `router/api.lua` | The JSON API behind the access key. |
| `router/www/` | The UI. `icons.js` holds the app and provider logos. |
| `packaging/` | The OpenWrt packages (`lookout`, `luci-app-lookout`) and the tarball scripts. |
| `worker/` | The optional history Worker (deploy your own). |
| `dev/` | Mock server, test runner, package builds, fixture tools. |

Light on the router: about 4 MB of memory for the collector and under 2 % of one core with the
dashboard open; history is written every 30 minutes and on a clean stop.

### Data kept on the router

| Data | Kept |
|---|---|
| Graphs, 1 hour / 1 day / 1 week / 1 month | 60 × 1 min / 144 × 10 min / 168 × 1 h / 120 × 6 h |
| Daily usage per device (Logs) | 31 days |
| Per-device 24-hour chart | 24 hours |
| Events | last 400 |
| Crash records | last 10 |
| Insights and data map, per day | 35 days (a year with the cloud log and Worker) |
| Live connections | last 80, in RAM |

## Develop

```sh
python3 dev/mock.py                         # http://127.0.0.1:8765/   key: devkey
python3 dev/mock.py --device generic --remote
```

The mock serves `router/www` and answers the API from a recorded snapshot; `--help` lists the
switches. Tests run in OpenWrt containers (Lua 5.1, like a router): `dev/test.sh`. See
[docs/dev-notes.md](docs/dev-notes.md) and the [contributing checklist](.github/pull_request_template.md).

## Security

- LAN only by default; the WAN is never chosen for you.
- Sign-in is a POST that sets an `HttpOnly; SameSite=Strict` cookie; page scripts never see the
  key. Every write needs a JSON body or an `X-Lookout` header, which a page on another site cannot
  send. A wrong key costs a second.
- The web server runs unprivileged; privileged actions go through a fixed list run by the
  collector.
- Secrets (access key, setup code, tokens) are mode-600 files on the router and never part of a
  bundle, a report or this repository.

Report vulnerabilities privately through GitHub's security advisories for this repository.

## Licence

MIT, see [LICENSE](LICENSE). The location data that `lookout geo update` downloads is built from
DB-IP Lite (CC BY 4.0, "IP Geolocation by DB-IP") and iptoasn (public domain), under their own
terms. The app and provider logos (`router/www/icons.js`) are trademarks of their owners, used only
to label services; apps without a logo get coloured initials.
