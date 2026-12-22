<pre align="center">
    __            __               __
   / /___  ____  / /______  __  __/ /_
  / / __ \/ __ \/ //_/ __ \/ / / / __/
 / / /_/ / /_/ / ,&lt; / /_/ / /_/ / /_
/_/\____/\____/_/|_|\____/\__,_/\__/
</pre>

<p align="center"><b>Lookout Mxv (v1.0.5.4) — A modern GlassOS network dashboard running directly on your OpenWrt router.</b><br>
Real-time per-device throughput, connection topology, processor &amp; memory telemetry, Wi-Fi health, DNS privacy controls, ad blocking, and 30-day history.<br>
Served locally from the router itself. No external hardware, no cloud account, no tracking telemetry.</p>

<p align="center"><b><a href="https://rvcool5.github.io/Lookout-Mxv/">Try the Live Lookout Mxv Demo</a></b> · <a href="https://github.com/rvcool5/Lookout-Mxv/releases/latest">Download Latest Release (v1.0.5.4)</a></p>

![Lookout Mxv dashboard](docs/screens/hero.png)

<p align="center"><b><a href="https://try-lookout.rohitm.dev/">Try the live demo</a></b>: the real dashboard with made-up example data, nothing to install.</p>

> **Supported and tested.** Fully supported and tested on **JioRouter AX6000 (JIDU6101)**,
> **Airtel AOT5222ZY** (Airtel's vendor OpenWrt 22.03 build), and **OpenWrt 24.10 and 25.12**.
> Only the package needs OpenWrt 24.10 or newer; older and vendor OpenWrt builds use the standalone
> install. Other OpenWrt routers work in generic mode and can be added via a
> [router report](#add-your-router).

## What's New in Lookout Mxv v1.0.5.4

- **Upstream v2.1.1 Merge**: Incorporates upstream `TheRohit/lookout` improvements through v2.1.1 (built-in `httpd.lua` web server, delta/SSE live updates, steady collector RAM, low-memory optimizations, 6 GHz room coverage, device identity matching, and 4-tab Activity/Logs/Controls support).
- **OpenWrt 25.12 (`apk`) & OpenWrt 24.10 (`opkg`) Support**: Ships native `.apk` packages (`lookout-1.0.5.4-r1.apk` and `luci-app-lookout-1.0.5.4-r1.apk`) for OpenWrt 25.12 alongside `.ipk` (`lookout_1.0.5.4-r1_all.ipk`) for OpenWrt 24.10, supported by both the one-line `install.sh` installer and in-portal OTA updates.
- **3-Card Performance Overview & Dedicated Network Diagnostics Tab**:
  - Top row displays **Processor Overview**, **Memory Overview**, and **Network Diagnostics Overview** side-by-side in a 3-column desktop grid (stacking cleanly on mobile).
  - Dedicated **Network Diagnostics** mode tab isolates **Network Health & Latency Diagnostics** (WAN ping/bufferbloat and Wi-Fi link/retry alerts) from Processor and Memory views.
- **30-Second Router Diagnostics Capture (Zero Flash Writes)**: Click **Capture Router Diagnostics (30s)** on Performance to record 11 timestamped 3-second telemetry snapshots in browser RAM with a live countdown progress bar and auto-download a shareable `.txt` report.
- **Mobile-First Device Tabs & Controls**: Single-device navigation pills (`Overview` through `Connectivity Logs`) scroll smoothly on one horizontal row on mobile viewports.

---

## What it shows

- **Devices**, sorted by live bandwidth, Wi-Fi and wired, named via mDNS where possible. Search,
  sort and download the list as CSV.
- **Using now**: which apps and sites each device is talking to (about 100 known apps).
- **Wi-Fi health**: signal, retries, link rates, channels, and a room-by-room coverage check.
- **Access points**: one page for every box on your network, with the devices on each, moves
  between them, and joins and leaves as they happen. lookout reads a stock OpenWrt access point
  over a private SSH link, or runs on it and shares its wired ports too.
- **Every network**: guest, IoT and VLAN networks are listed alongside the main LAN.
- **VPN for single devices**: send chosen devices through a WireGuard connection (from your
  provider's file or QR code), an existing tunnel, or a Tailscale exit node, while the rest of the
  network keeps the normal connection. Choose what they do when the VPN stops.
- **Performance**: how busy the processor is and where the memory goes, split by service, over
  the last hour or day.
- **History**: an hour to a month of traffic, daily usage per device (CSV export), insights, a
  map of where data goes.
- **DNS and ad blocker** (the built-in list, or AdGuard Home in one click), router health,
  topology, live connections.
- **Actions**: rename, block a device, 30-second packet capture, pause or erase a device's history.
- **Runs anywhere on the network**: on the main router, on an access point, or on a modem in
  bridge mode. Several lookouts on one network find each other and share one menu.
- **Remote access and updates**: Settings sets up Tailscale or Cloudflare Tunnel, and the
  dashboard says when a new release is out and installs it with Update now.

<table>
  <tr>
    <td width="50%"><a href="docs/screens/dashboard.png"><img src="docs/screens/dashboard.png" alt="Lookout Mxv Dashboard Overview"></a></td>
    <td width="50%"><a href="docs/screens/devices.png"><img src="docs/screens/devices.png" alt="Single-Device Hero, Connection Topology, and 2x2 Graphs"></a></td>
  </tr>
  <tr>
    <td align="center"><sub>Dashboard Overview &amp; GlassOS Dock</sub></td>
    <td align="center"><sub>Device Hero, Sleek Topology &amp; 2×2 Graphs</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/screens/performance.png"><img src="docs/screens/performance.png" alt="Performance Processor, Temperature, and Memory Deep-Dive"></a></td>
    <td width="50%"><a href="docs/screens/topology.png"><img src="docs/screens/topology.png" alt="Network Topology with Live Traffic Dots"></a></td>
  </tr>
  <tr>
    <td align="center"><sub>Performance, Thermal &amp; Service Breakdown</sub></td>
    <td align="center"><sub>Traffic-Gated Network Topology</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/screens/live.png"><img src="docs/screens/live.png" alt="Live Connections with Website and App Icons"></a></td>
    <td width="50%"><a href="docs/screens/insights.png"><img src="docs/screens/insights.png" alt="30-Day Insights and Usage Breakdown"></a></td>
  </tr>
  <tr>
    <td align="center"><sub>Live Connections with Domain Icons</sub></td>
    <td align="center"><sub>30-Day Insights &amp; Latency Quality</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/screens/map.png"><img src="docs/screens/map.png" alt="Global Traffic Map with Home Country Selector"></a></td>
    <td width="50%"><a href="docs/screens/vpn.png"><img src="docs/screens/vpn.png" alt="Virtual Private Network Tunnels and Live Statistics"></a></td>
  </tr>
  <tr>
    <td align="center"><sub>Globe Map &amp; Home Country Selector</sub></td>
    <td align="center"><sub>Virtual Private Network &amp; Live Stats</sub></td>
  </tr>
</table>

Full tour with screenshots, and what each feature needs from your router:
[docs/features.md](docs/features.md). Screenshots are taken with redact mode on.

## First-Time User Installation Guide (OpenWrt 24.10 & 25.12)

### 1. Prerequisites

- **Firmware**: OpenWrt **24.10** (`opkg` / `.ipk`) or OpenWrt **25.12** (`apk` / `.apk`, e.g., D-Link DIR-882 A1 / MT7621, Orange Pi CM5, GL.iNet, Linksys, etc.) with root SSH access.
- **Quick One-Line Install / Upgrade (24.10 & 25.12)**: `curl -fsSL https://raw.githubusercontent.com/rvcool5/Lookout-Mxv/dist/install.sh | sh`
- **Manual OpenWrt 25.12 (`apk`) Install**: `apk add --allow-untrusted lookout-1.0.5.4-r1.apk luci-app-lookout-1.0.5.4-r1.apk`
- **Flash Space**: ~1.1 MB free `/overlay` space for `lookout-mxv`.
- **Internet Access**: Needed on the router to install runtime dependencies and fetch the GeoIP map (`geo.bin`).

---

### 2. Choose Storage Mode: With USB vs. Without USB (RAM)

#### Option A: With USB Storage (`/srv/lookout`) — **Recommended**

Best for **30-day per-device history**, zero flash wear, and swap support on 128 MB RAM routers:

### Upstream Install Reference

```sh
wget -qO- https://lookout.rohitm.dev/install.sh | sh
```

It picks the right build for your router (the `.apk` on OpenWrt 25.12, the `.ipk` on 24.10, the
Airtel bundle on the AOT5222ZY, the standalone bundle elsewhere), checks every file against
`SHA256SUMS`, and prints the setup link. Run it again to upgrade; `sh -s -- --uninstall` removes
lookout, `--version X.Y.Z` picks a release, `--no-luci` skips the LuCI page.

It changes nothing until every download is checked and every check passes: enough flash (1 MB
always stays free), a dry run of the package manager that must not remove or replace any other
package, and no unpacking over a folder that is not lookout's. A failed standalone upgrade puts
the previous version back. Installing a package never touches your network, firewall or DNS
settings; setup shows each change and makes none before you press Apply.

**Router can't download over HTTPS?** Run it on your computer instead and name the router. The
computer downloads and checks the files, copies them over SSH, and the same checks run on the
router:

```sh
curl -fsSL https://lookout.rohitm.dev/install.sh | sh -s -- --to root@192.168.1.1
```

To read the script first: `wget -O install.sh <the link above>`, read it, then `sh install.sh`.
It is [install.sh](install.sh) in this repository; the link is the copy published with the latest
release, tested with that release's files. `lookout.rohitm.dev` is the project's download site
(a storage bucket that holds every release's files, the same ones as on the
[releases page](https://github.com/TheRohit/lookout/releases)); OpenWrt's `wget` cannot follow
GitHub's release-download links. When the site does not answer, the installer downloads the
latest release from this repository's `dist` branch instead, and the same script is there:
`https://raw.githubusercontent.com/TheRohit/lookout/dist/install.sh`.

### Manual install

Pick the route that matches your firmware. Everything is on the
[releases page](https://github.com/TheRohit/lookout/releases/latest).

| Firmware | Install | Guide |
|---|---|---|
| OpenWrt 24.10 / 25.12 | `.ipk` / `.apk` package | [below](#package) |
| Older or vendor OpenWrt with Lua, no 24.10+ packages | standalone install | [below](#standalone-install) |
| Airtel AOT5222ZY (vendor OpenWrt 22.03) | standalone install with Airtel profile | [docs/airtel.md](docs/airtel.md) |

You need about 1 MB of flash for the program, 5 MB for the data map's location table, and
10–30 MB for a month of history (or a USB stick).

#### Package

Copy the files to the router and install (one file fits every router):

```sh
apk add --allow-untrusted ./lookout-2.1.1-r1.apk     # OpenWrt 25.12
opkg update && opkg install ./lookout_2.1.1-r1_all.ipk   # OpenWrt 24.10
```

The package pulls in `lua`, `luci-lib-jsonc`, `luci-lib-nixio`, `iw` and `uhttpd`, so the router
needs internet access. The packages are not signed by OpenWrt; check them against `SHA256SUMS`.
Optional: `luci-app-lookout` (**Status → lookout** in LuCI, signed in with your LuCI login),
`tcpdump-mini` (packet capture), `nlbwmon` (byte counts with hardware offload), `libubus-lua` +
`libuci-lua` (faster).

A sysupgrade removes the package: install it again. Settings are kept, so there is no second
setup; history in `/srv/lookout` is lost unless it is on a USB stick.

#### Standalone install

For firmware without OpenWrt 24.10+ packages. The router needs Lua 5.1, `luci-lib-jsonc`,
`luci-lib-nixio`, and `uhttpd` or busybox `tcpsvd` already installed. Download
`lookout-2.1.1-generic.tgz` and unpack it in a folder that survives a reboot:

```sh
mkdir -p /opt/lookout && { [ ! -x /opt/lookout/stop.sh ] || /opt/lookout/stop.sh; true; } && tar xzf lookout-2.1.1-generic.tgz -C /opt/lookout && /opt/lookout/install.sh
```

The archive already includes the data map's location table. To build it yourself instead:
`./build.sh generic-tarball` (put `router/geo.bin` in place first, see [docs/airtel.md](docs/airtel.md#install)).
`./uninstall.sh` in the same folder undoes everything.

### First run

The installer prints a setup link (`http://192.168.1.1:8080/#setup=…`). Nothing is recorded until
setup is done; if the data map's location table is missing, setup offers to download it.
The Airtel bundle has no setup step: its installer prints the address and the access key, after
checking that the dashboard answers there.

```sh
lookout key        # dashboard access key (--new makes a new one)
lookout doctor     # what works on this router, and how to fix what doesn't
lookout status     # service, setup state, address
lookout setup      # show the setup code, or finish setup from the shell
lookout url        # the dashboard address
lookout logs       # recent log lines
```

On a standalone install, run `./lookout …` from the install folder (Airtel:
`lua /tmp/app/lookout/cli.lua …`).

The dashboard listens on the LAN only. For remote access (Tailscale, Cloudflare Tunnel) see
[docs/remote-access.md](docs/remote-access.md).

## Privacy

lookout records what devices on your network do: which apps and sites they look up, how much they
download, and when they come and go. **Tell the people who use your network that it is
monitored.** The defaults keep it small:

- Nothing is recorded until setup is finished.
- Per-device site lists are off until you turn them on in Settings.
- Packet capture and cloud sync are off. Nothing leaves the router unless you add a destination.
- No telemetry. A router report is a file you send yourself, after reading it.
- Every 6 hours the router asks lookout.rohitm.dev for the newest version number (a plain download:
  no version, id or anything about your network). Settings › System › Updates turns it off. Nothing is
  installed unless you press "Update now".

## Add your router

```sh
lookout doctor --report > report.json
```

Attach it to a [router report](https://github.com/TheRohit/lookout/issues/new?template=router-report.yml).
It is redacted by default (addresses, names, Wi-Fi names, tokens); [docs/profiles.md](docs/profiles.md)
explains what it contains.

## More

- [How it works](docs/architecture.md): architecture, data retention, security model
- [Cloud log](docs/cloud-sync.md) and [long-term history Worker](worker/README.md), both optional
- Develop: `python3 dev/mock.py` (key `devkey`, `--help` for switches), tests with `dev/test.sh`,
  packages with `dev/build-packages.sh`; see [docs/dev-notes.md](docs/dev-notes.md) and the
  [contributing checklist](.github/pull_request_template.md)
- Security issues: report privately through a [security advisory](https://github.com/TheRohit/lookout/security/advisories/new)

## Licence

MIT with attribution, see [LICENSE](LICENSE). You may use, change and share lookout, but any copy,
fork or derived work must keep the licence and credit this project with a link to
https://github.com/TheRohit/lookout. Location data from DB-IP Lite (CC BY 4.0, "IP Geolocation by DB-IP")
and iptoasn (public domain), shipped as `geo.bin` and fetched by `lookout geo update`. App logos are trademarks of their owners, used only as labels.
