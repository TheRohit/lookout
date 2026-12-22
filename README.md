<pre align="center">
    __            __               __
   / /___  ____  / /______  __  __/ /_
  / / __ \/ __ \/ //_/ __ \/ / / / __/
 / / /_/ / /_/ / ,&lt; / /_/ / /_/ / /_
/_/\____/\____/_/|_|\____/\__,_/\__/
</pre>

<p align="center"><b>Lookout Mxv (v1.0.6) — A modern GlassOS network dashboard running directly on your OpenWrt router.</b><br>
Real-time per-device throughput, connection topology, processor &amp; memory telemetry, Wi-Fi health, DNS privacy controls, ad blocking, and 30-day history.<br>
Served locally from the router itself. No external hardware, no cloud account, no tracking telemetry.</p>

<p align="center"><b><a href="https://rvcool5.github.io/Lookout-Mxv/">Try the Live Lookout Mxv Demo</a></b> · <a href="https://github.com/rvcool5/Lookout-Mxv/releases/latest">Download Latest Release (v1.0.6)</a></p>

![Lookout Mxv Dashboard](docs/screens/hero.png)

> **Supported and tested.** Built for **OpenWrt 24.10 (`opkg` / `.ipk`)** and **OpenWrt 25.12 (`apk` / `.apk`)**, including MediaTek MT7621 / MT7986 routers such as **JioRouter AX6000 (JIDU6101)**, GL.iNet, D-Link DIR-882 A1, Linksys, and generic OpenWrt builds.

---

## What's New in Lookout Mxv v1.0.6

- **Client Devices Directory Table**: Single-row toolbar with search (`name, IP, MAC…`), count badge, floating **Filters** popover with active count badge, and sort selector, above a crisp 5-column responsive table (**Device**, **Connection & Signal**, **Ping**, **Live Speed**, **Data Today**) that collapses cleanly on mobile.
- **Topology Contrast & Live Traffic Flow Dots**: Sharper idle connector lines in both light and dark modes with bold, color-coded animated flow dots strictly along active links (`>= 10 KB/s`) across 5 GHz, 2.4 GHz, wired, and high-throughput paths.
- **Core Engine Sync (Upstream v2.1.1)**: Integrated `device-rules.js`, `identity.js`, `erase_all_history`, VPN `connectionDetails`, `.sen` redaction classes, the built-in `httpd.lua` web server, delta/SSE live updates, and flat collector memory usage.
- **In-Memory 30s Diagnostics Redaction Toggle**: Added `#pfRedactChk` (checked by default, stored in `localStorage`, zero flash writes) to redact sensitive identifiers from 30-second diagnostic `.txt` captures.
- **Fast `Home country (auto)` Timezone Detection**: Instantly maps router timezones (e.g., `Asia/Kolkata` → India) for the global traffic map without waiting on external lookups.
- **Restored Lookout Mxv UI Polish**: `Lookout Mxv` branding, `svg.brand` visibility and synchronous icon decoding (`decoding="sync"`), fixed unsized search `<svg>` artifact, `mdLine()` blank device page fix, bottom-dock scroll clearance (`calc(110px + var(--sab))`), left Y-axis chart gutters with `HH:MM:SS` ticks, labeled Device Statistics `Realtime Throughput` section, inline MAC address in Device Detail hero (`Type · IP · MAC` with `.sen` and `mono`), restored VPN Live Statistics sidebar & compact 2-column Device Controls VPN layout, and Settings defaulting to **System** with a red **Reset Data** button.

---

## Features

- **GlassOS Floating Bottom Dock & Clean Title-Case Views**: Frosted-glass centered bottom dock across desktop and mobile with crisp active indicators and a centered sign-in dialog.
- **Client Devices & Single-Device Deep Dive**: Live bandwidth sorting, search/filter/sort table, inline device hero (`Type · IP · MAC`), rounded-square connection topology hop chain, `2×2` overview graphs, `Using Now`, `Top Applications`, and per-device controls (VPN routing, privacy mode, block, rename, packet capture, erase history).
- **Performance, Thermal & Network Diagnostics**: 3-column desktop overview (**Processor**, **Memory**, **Network Diagnostics**), dedicated segmented tabs, per-core bars, CPU User/System/SoftIRQ split, hardware thermal sensors (`/sys/class/hwmon` + `/sys/class/thermal`), RAM/Slab/`nf_conntrack`, USB swap & `/overlay` flash stats, and **Capture Router Diagnostics (30s)** with in-memory redaction toggle.
- **Traffic-Gated Network Topology**: Clean routing across WAN, VPN, router, APs, radios, and wired ports with animated dots exclusively on active links.
- **Wi-Fi Health & Access Points**: Signal, retries, link rates, channels, coverage view, roaming events, and multi-AP support across stock OpenWrt APs.
- **Per-Device VPN**: Route chosen devices through WireGuard (config file or QR code), an existing tunnel, or a Tailscale exit node while the rest of the network stays on WAN.
- **Live Connections, Insights & Globe Map**: Real-time connections with client-side cached domain/app icons (zero router icon fetches), 30-day history with CSV export, DNS allowlist/blocklist (`dnsmasq` / AdGuard Home), and GeoIP world traffic map.
- **In-Portal Updates & Remote Access**: Optional Tailscale or Cloudflare Tunnel setup plus one-click OTA update checks against [`rvcool5/Lookout-Mxv`](https://github.com/rvcool5/Lookout-Mxv/releases/latest) (`dist` branch).

---

## Screenshots

Screenshots are captured with privacy redact mode enabled (`Eye` toggle in the top-right bar).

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

---

## First-Time User Installation Guide (OpenWrt 24.10 & 25.12)

### 1. Quick One-Line Install / Upgrade (Recommended)

Works on both **OpenWrt 24.10 (`opkg` / `.ipk`)** and **OpenWrt 25.12 (`apk` / `.apk`)**. Downloads the matching packages and `install.sh` directly from `rvcool5/Lookout-Mxv`'s `dist` branch, verifies every file against `SHA256SUMS`, and preserves existing settings and history:

```sh
curl -fsSL https://raw.githubusercontent.com/rvcool5/Lookout-Mxv/dist/install.sh | sh
```

Using `wget`:

```sh
wget -qO- https://raw.githubusercontent.com/rvcool5/Lookout-Mxv/dist/install.sh | sh
```

From your computer over SSH (if the router cannot fetch over HTTPS):

```sh
curl -fsSL https://raw.githubusercontent.com/rvcool5/Lookout-Mxv/dist/install.sh | sh -s -- --to root@192.168.1.1
```

Options: `--uninstall` removes Lookout Mxv, `--no-luci` skips `luci-app-lookout`, `--version X.Y.Z` selects a specific release.

---

### 2. Prerequisites

- **Firmware**: OpenWrt **24.10** (`opkg` / `.ipk`) or OpenWrt **25.12** (`apk` / `.apk`) with root SSH access.
- **Flash Space**: ~1.1 MB free `/overlay` space for the package (~5 MB extra if storing `geo.bin` on flash).
- **Internet Access**: Needed on the router to install runtime dependencies (`lua`, `luci-lib-jsonc`, `luci-lib-nixio`, `iw`, `uhttpd`) and fetch the GeoIP map (`geo.bin`).

---

### 3. Manual Package Install

Download the files from the [v1.0.6 Release](https://github.com/rvcool5/Lookout-Mxv/releases/tag/v1.0.6) (or [`dist` branch](https://github.com/rvcool5/Lookout-Mxv/tree/dist)) and verify against `SHA256SUMS`:

#### OpenWrt 25.12 (`apk`)

```sh
apk add --allow-untrusted ./lookout-1.0.6-r1.apk ./luci-app-lookout-1.0.6-r1.apk
```

#### OpenWrt 24.10 (`opkg`)

```sh
opkg update
opkg install ./lookout_1.0.6-r1_all.ipk ./luci-app-lookout_1.0.6-r1_all.ipk
```

Optional recommended packages: `libubus-lua`, `libuci-lua` (faster polling), `tcpdump-mini` (packet capture), `nlbwmon` (byte counts with hardware offload).

---

### 4. Choose Storage Mode: With USB vs. Without USB (RAM)

#### Option A: With USB Storage (`/srv/lookout`) — **Recommended**

Best for **30-day per-device history**, zero flash wear, and optional swap on 128 MB RAM routers:

```sh
# 1. Install USB storage tools (use `apk add` on OpenWrt 25.12)
opkg update
opkg install kmod-usb-storage block-mount e2fsprogs

# 2. Identify your USB partition (e.g. /dev/sda1)
block info

# 3. Format as ext4 if needed (WARNING: erases the chosen partition!)
# mkfs.ext4 -L lookout /dev/sda1

# 4. Mount permanently at /srv/lookout via UCI fstab
uci add fstab mount
uci set fstab.@mount[-1].target='/srv/lookout'
uci set fstab.@mount[-1].device='/dev/sda1'
uci set fstab.@mount[-1].fstype='ext4'
uci set fstab.@mount[-1].options='rw,noatime'
uci set fstab.@mount[-1].enabled='1'
uci commit fstab
/etc/init.d/fstab enable && /etc/init.d/fstab restart

# 5. Create Lookout data directory (and optional 512 MB swap on 128 MB RAM devices)
mkdir -p /srv/lookout/lookout
# dd if=/dev/zero of=/srv/lookout/swapfile bs=1M count=512
# chmod 600 /srv/lookout/swapfile && mkswap /srv/lookout/swapfile && swapon /srv/lookout/swapfile
df -h /srv/lookout
```

#### Option B: Without USB (RAM `/tmp/lookout`) — **Light Mode**

No USB drive required. History lives in RAM (`/tmp/lookout`), leaving internal flash untouched (metrics reset after a reboot):

```sh
mkdir -p /tmp/lookout/data
uci set lookout.main.data_dir='/tmp/lookout/data'
uci set lookout.main.days='3'
uci commit lookout
```

---

### 5. First-Time Web Setup Wizard

1. Print the dashboard URL and one-time setup link:
   ```sh
   lookout url
   lookout setup
   ```
2. Open `http://<router-ip>:8080/` in your browser.
3. Choose **USB storage** (`/srv/lookout/lookout`) or **RAM storage** (`/tmp/lookout/data`), enable DNS logging if desired, and click **Apply**.
4. Retrieve your browser sign-in key anytime with `lookout key` (`lookout key --new` rotates it).

---

### 6. Upgrading & Uninstalling

- **In-Portal Update**: Open **Settings → System → Updates** in Lookout Mxv to pull updates from [`rvcool5/Lookout-Mxv`](https://github.com/rvcool5/Lookout-Mxv/releases/latest) (`dist` branch).
- **One-Line Upgrade**: Re-run the install command from step 1. Your UCI config, access keys, and USB history are preserved.
- **Uninstall**:
  ```sh
  curl -fsSL https://raw.githubusercontent.com/rvcool5/Lookout-Mxv/dist/install.sh | sh -s -- --uninstall
  ```

---

## CLI Quick Reference

```sh
lookout key        # Print dashboard access key (--new rotates)
lookout doctor     # Check collector, storage, offload, and DNS status
lookout status     # Show running services and web address
lookout setup      # Print setup token or complete setup from shell
lookout url        # Print dashboard URL
lookout logs       # Tail recent Lookout logs
```

---

## Privacy & Architecture

- Nothing is recorded until initial setup is finished.
- Per-device domain lists can be toggled off in **Settings**, and **Device Controls → Privacy** pauses tracking or erases history per device.
- **Reset Data** (`POST /api/x?op=reset_all`) wipes stored daily history, device records, and offline entries immediately.
- Zero external telemetry leaves your router unless you explicitly configure **Cloud Sync** or **Remote Access** (Tailscale / Cloudflare Tunnel). Website icons are cached client-side in browser storage so the router performs zero icon fetches.
- For architecture details see [docs/architecture.md](docs/architecture.md), [docs/cloud-sync.md](docs/cloud-sync.md), and [docs/remote-access.md](docs/remote-access.md).

---

## Credits & Licence

Lookout Mxv is built upon and extends the open-source **[TheRohit/lookout](https://github.com/TheRohit/lookout)** project.

Licensed under MIT with attribution (see [LICENSE](LICENSE)). Any copy, fork, or derived work must retain the licence and attribution to **[https://github.com/TheRohit/lookout](https://github.com/TheRohit/lookout)**. Location lookups use DB-IP Lite (CC BY 4.0, "IP Geolocation by DB-IP") and iptoasn (public domain) shipped via `geo.bin`. App and service logos remain trademarks of their respective owners and are used strictly as UI labels.
