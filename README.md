<pre align="center">
    __            __               __
   / /___  ____  / /______  __  __/ /_
  / / __ \/ __ \/ //_/ __ \/ / / / __/
 / / /_/ / /_/ / ,&lt; / /_/ / /_/ / /_
/_/\____/\____/_/|_|\____/\__,_/\__/
</pre>

<p align="center">
  <img alt="Release" src="https://img.shields.io/badge/release-v2.0.0-2563eb?style=flat-square">
  <img alt="OpenWrt 24.10" src="https://img.shields.io/badge/OpenWrt-24.10%20(.ipk)-059669?style=flat-square">
  <img alt="OpenWrt 25.12+" src="https://img.shields.io/badge/OpenWrt-25.12%2B%20(.apk)-0d9488?style=flat-square">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-475569?style=flat-square">
</p>

<p align="center"><b>Lookout-Mxv v2.0.0 — A customizable Modern OS network portal, app blocker &amp; admin suite running directly on your OpenWrt router.</b><br>
Real-time per-device speeds, router-level &amp; per-device app blocking, WireGuard VPN, topology, Wi-Fi &amp; channel tuning, diagnostics, and 30-day history.<br>
100% local on the router. No cloud account, no external hardware, no tracking telemetry.</p>

<p align="center">
  <b><a href="https://rvcool5.github.io/Lookout-Mxv/">▶ Try Live Demo (v2.0.0)</a></b> ·
  <a href="https://rvcool5.github.io/Lookout-Mxv/v1.0.6/">View v1.0.6 Demo</a> ·
  <a href="https://github.com/rvcool5/Lookout-Mxv/releases/latest">Download v2.0.0</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <a href="https://github.com/rvcool5/Lookout-Mxv/releases/download/v2.0.0/lookout-mxv-v2.0.0-demo.mp4">
    <img src="docs/media/v2/demo-preview.gif" alt="Lookout-Mxv v2.0.0 Interactive Walkthrough Preview" width="880">
  </a>
</p>

> **Works across OpenWrt routers.** Built for **OpenWrt 24.10 (`opkg` / `.ipk`)** and **OpenWrt 25.12+ (`apk` / `.apk`)**, including MediaTek MT7621 / MT7986 routers (e.g., D-Link DIR-882 A1, JioRouter AX6000), GL.iNet, Linksys, and generic OpenWrt builds.

---

## Easy Install (Fresh Router — OpenWrt 24.10 & 25.12+)

### Option A: One-Line Installer (Recommended)

Automatically detects `opkg` (24.10) or `apk` (25.12+), verifies every file against `SHA256SUMS`, enables `lookout-prep`, and starts Lookout-Mxv:

```sh
wget -qO- https://raw.githubusercontent.com/rvcool5/Lookout-Mxv/dist/install.sh | sh
```

> If `wget` reports an SSL/HTTPS error on a fresh image, install `ca-bundle` first:
> - **OpenWrt 24.10 (`opkg`):** `opkg update && opkg install ca-bundle`
> - **OpenWrt 25.12+ (`apk`):** `apk update && apk add ca-bundle`

### Option B: Manual Package Install

Download the packages + `SHA256SUMS` from [GitHub Releases (`v2.0.0`)](https://github.com/rvcool5/Lookout-Mxv/releases/latest), verify checksums (`sha256sum -c`), and install:

| OpenWrt Version | Package Manager | Install Command |
| :--- | :--- | :--- |
| **OpenWrt 24.10** | `opkg` (`.ipk`) | `opkg update && opkg install ./lookout_2.0.0-r1_all.ipk` *(add `./luci-app-lookout_2.0.0-r1_all.ipk` if LuCI is installed)* |
| **OpenWrt 25.12+** | `apk` (`.apk`) | `apk update && apk add --allow-untrusted ./lookout-2.0.0-r1.apk` *(add `./luci-app-lookout-2.0.0-r1.apk` if LuCI is installed)* |

> **Note:** OpenWrt **25.12** replaced `opkg` with `apk`. Both official `.ipk` and `.apk` packages are attached to every release.

### Optional: Upgrade to `dnsmasq-full` (Unlocks Per-Device App Blocking)

`dnsmasq-full` is intentionally **not** listed in `DEPENDS` to avoid conflicting with stock `dnsmasq`. Installing it enables native `nftset` per-device app blocking:

- **OpenWrt 24.10 (`opkg`):**
  ```sh
  opkg update && opkg remove dnsmasq && opkg install dnsmasq-full
  ```
- **OpenWrt 25.12+ (`apk`):**
  ```sh
  apk update && apk del dnsmasq && apk add dnsmasq-full
  ```

> **Caution:** Keep a backup or local LAN/console session open when swapping `dnsmasq` → `dnsmasq-full`, because DNS/DHCP briefly restarts. Run **`lookout doctor`** afterward to verify `dnsmasq-full`, `conntrack`, `curl`, `ca-bundle`, and `tcpdump-mini`.

---

## Easy Upgrade from `v1.0.6`

Run the same one-line command over SSH — **or** use **Settings → General → Updates → Check now** inside the portal:

```sh
wget -qO- https://raw.githubusercontent.com/rvcool5/Lookout-Mxv/dist/install.sh | sh
```

- Your settings (`/etc/config/lookout`, `/etc/lookout`) and recorded history are **preserved**.
- `/etc/init.d/lookout-prep` is automatically enabled and started (setting `dhcp.@dnsmasq[0].logfacility` to `/tmp/lookout/dns.log` when unset and attaching it cleanly before `dnsmasq`; uninstall removes `logfacility` if it points to Lookout's log and restarts `dnsmasq`).
- **Heads-up for VPN users:** Lookout-managed WireGuard tunnels are removed during package reinstall and must be re-added afterward.

---

## What's New in `v2.0.0` vs. `v1.0.6`

Full details in **[CHANGELOG.md](CHANGELOG.md)**.

| Area | v1.0.6 | v2.0.0 |
| :--- | :--- | :--- |
| **Layout Engine** | Fixed pages | Unified 12-col customizable Bento grid across 12 views, 3-section `Customize` modal, drag/resize/hide, `xPage: true` cross-page widgets, `ui-prefs.json` sync |
| **App Blocking** | Domain allow/deny + AdGuard | Router-level & per-device `nftset` blocking (`dnsmasq-full`), `Strong Blocking` (DNS/DoT/DoH guard), grouped apps (YouTube 8, Reddit 10), categories, custom domains |
| **OpenWrt Admin** | View-only + basic actions | Built-in `17`-route admin suite (`51` `v2_*` ops): Interfaces & DNS, Wi-Fi & Repeater, LAN/DHCP, Channel Analysis, `opkg`/`apk` Manager, SSH, Backup/Restore, Speedtest |
| **Charts & Visuals** | Straight-line SVGs | Shared `window.LK_CHARTS` monotone cubic splines, circular HTML live-head dots, `niceMax()` ticks, even 6h `Traffic History`, automatic `--lk-ul-color` green-preset contrast |
| **VPN** | Static list & status | `1040px` modern OS cards, rolling 60-sample `Tunnel Activity` graph (`<4` linear guard), RX/TX split bar, live mutation refresh |
| **Theme & Quick Actions** | Light/Dark | 6 live presets + custom colors, Control Center `Quick Actions` with local password-only `Wi-Fi QR` |
| **Packaging & Updates** | Basic `dist` check | Dual `opkg`/`.ipk` + `apk`/`.apk` auto-detection, GitHub Releases API-first updater, `lookout-prep` boot hook |

> *Carried forward from `v1.0.6`:* built-in `httpd.lua`, delta/SSE live updates, `.sen` privacy redaction, `#pfRedactChk` in-memory capture redaction, `Home country (auto)` timezone detection, and steady collector memory.

---

## Feature Screenshots

All screenshots below are generated exclusively from the **synthetic mock demo site** (`docs/media/v2/` — populated automatically by `.github/workflows/capture-demo-media.yml`).

<table>
  <tr>
    <td width="50%"><a href="docs/media/v2/dashboard.png"><img src="docs/media/v2/dashboard.png" alt="Dashboard and Quick Actions"></a></td>
    <td width="50%"><a href="docs/media/v2/devices.png"><img src="docs/media/v2/devices.png" alt="Client Devices Toolbar and Pill-Cards"></a></td>
  </tr>
  <tr>
    <td align="center"><sub>Dashboard &amp; Control Center Quick Actions</sub></td>
    <td align="center"><sub>Client Devices Floating Toolbar &amp; Filters</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/media/v2/device-detail-charts.png"><img src="docs/media/v2/device-detail-charts.png" alt="Device Detail Charts"></a></td>
    <td width="50%"><a href="docs/media/v2/app-blocker.png"><img src="docs/media/v2/app-blocker.png" alt="Router-Level App Blocker"></a></td>
  </tr>
  <tr>
    <td align="center"><sub>Device Detail (Realtime, Traffic History, 24h &amp; Stats)</sub></td>
    <td align="center"><sub>Router-Level App Blocker &amp; Strong Blocking</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/media/v2/per-device-blocking.png"><img src="docs/media/v2/per-device-blocking.png" alt="Per-Device App Blocking"></a></td>
    <td width="50%"><a href="docs/media/v2/topology.png"><img src="docs/media/v2/topology.png" alt="Network Topology"></a></td>
  </tr>
  <tr>
    <td align="center"><sub>Per-Device App Blocking &amp; Categories</sub></td>
    <td align="center"><sub>Traffic-Gated Topology (112px Flow Loop)</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/media/v2/channel-analysis.png"><img src="docs/media/v2/channel-analysis.png" alt="Channel Analysis"></a></td>
    <td width="50%"><a href="docs/media/v2/vpn.png"><img src="docs/media/v2/vpn.png" alt="VPN Connections"></a></td>
  </tr>
  <tr>
    <td align="center"><sub>Dual-Band Channel Analysis &amp; Scoring</sub></td>
    <td align="center"><sub>VPN Connections &amp; Rolling Tunnel Activity</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/media/v2/map.png"><img src="docs/media/v2/map.png" alt="Global Traffic Map"></a></td>
    <td width="50%"><a href="docs/media/v2/insights.png"><img src="docs/media/v2/insights.png" alt="Insights and Daily Uptime"></a></td>
  </tr>
  <tr>
    <td align="center"><sub>World Connections Globe &amp; Semantic Bars</sub></td>
    <td align="center"><sub>Insights (Daily Uptime, Evenings &amp; Usage)</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/media/v2/perf.png"><img src="docs/media/v2/perf.png" alt="Processes and Performance"></a></td>
    <td width="50%"><a href="docs/media/v2/customize-modal.png"><img src="docs/media/v2/customize-modal.png" alt="Customize Widgets Modal"></a></td>
  </tr>
  <tr>
    <td align="center"><sub>Processes, Thermal &amp; Memory Breakdown</sub></td>
    <td align="center"><sub>3-Section Customize Widgets Modal</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/media/v2/interfaces-dns.png"><img src="docs/media/v2/interfaces-dns.png" alt="Interfaces and DNS"></a></td>
    <td width="50%"><a href="docs/media/v2/dark-mode.png"><img src="docs/media/v2/dark-mode.png" alt="Dark and Forest/Emerald Theme"></a></td>
  </tr>
  <tr>
    <td align="center"><sub>Settings → Interfaces &amp; DNS</sub></td>
    <td align="center"><sub>Dark Mode + Forest/Emerald Preset</sub></td>
  </tr>
  <tr>
    <td width="50%" align="center"><a href="docs/media/v2/mobile-vpn.png"><img src="docs/media/v2/mobile-vpn.png" alt="Mobile VPN View" width="260"></a></td>
    <td width="50%" align="center"><a href="docs/media/v2/mobile-devices.png"><img src="docs/media/v2/mobile-devices.png" alt="Mobile Client Devices View" width="260"></a></td>
  </tr>
  <tr>
    <td align="center"><sub>Mobile VPN (390×844)</sub></td>
    <td align="center"><sub>Mobile Client Devices (390×844)</sub></td>
  </tr>
</table>

---

## Security & Privacy Notes

- Hardened HTTP headers (`Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`), CSRF protection, constant-time auth with backoff, `/dev/urandom` sessions, `HttpOnly; SameSite=Strict` cookies, and `tar tzf` traversal checks in `backup_restore()` (restricting restores to `etc/config/` and `etc/lookout/`).
- **Important:** Access on your local LAN uses plain HTTP (no transport encryption). Never expose Lookout-Mxv directly to the public internet — use an **SSH tunnel**, **WireGuard**, **Tailscale**, or an **HTTPS reverse proxy** for remote access.
- All configuration and telemetry stay local on your router.

## Attribution & License

- Built on upstream **[`TheRohit/lookout`](https://github.com/TheRohit/lookout)** (`PKG_MAINTAINER` credit preserved).
- Licensed under the **MIT License** — see [LICENSE](LICENSE).
