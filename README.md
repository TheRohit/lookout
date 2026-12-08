<pre align="center">
    __            __               __
   / /___  ____  / /______  __  __/ /_
  / / __ \/ __ \/ //_/ __ \/ / / / __/
 / / /_/ / /_/ / ,&lt; / /_/ / /_/ / /_
/_/\____/\____/_/|_|\____/\__,_/\__/
</pre>

<p align="center"><b>A network dashboard that runs on your OpenWrt router.</b><br>
Every device, what it's doing, Wi-Fi health, DNS, an ad blocker and a month of history.<br>
Served by the router itself. No extra hardware, no cloud account, no telemetry.</p>

![lookout dashboard](docs/screens/hero.png)

> **Preview (0.9).** Runs daily on an Airtel AOT5222ZY and in CI on OpenWrt 24.10 and 25.12.
> Other routers are untested until someone [reports one](#add-your-router).

## What it shows

- **Devices**, sorted by live bandwidth, Wi-Fi and wired, named via mDNS where possible.
- **Using now**: which apps and sites each device is talking to (about 100 known apps).
- **Wi-Fi health**: signal, retries, link rates, channels, and a room-by-room coverage check.
- **History**: an hour to a month of traffic, daily usage per device, insights, a map of where data goes.
- **DNS and ad blocker**, router health, topology, live connections.
- **Actions**: rename, block a device, 30-second packet capture.

<table>
  <tr>
    <td width="33%"><a href="docs/screens/devices.png"><img src="docs/screens/devices.png" alt="Devices list with live bandwidth and apps in use"></a></td>
    <td width="33%"><a href="docs/screens/map.png"><img src="docs/screens/map.png" alt="Globe showing which countries your traffic reaches"></a></td>
    <td width="33%"><a href="docs/screens/coverage.png"><img src="docs/screens/coverage.png" alt="Wi-Fi signal measured room by room"></a></td>
  </tr>
  <tr>
    <td align="center"><sub>Devices and what they're using</sub></td>
    <td align="center"><sub>Where your data goes</sub></td>
    <td align="center"><sub>Wi-Fi coverage by room</sub></td>
  </tr>
</table>

Full tour with screenshots: [docs/features.md](docs/features.md).

## Install

Pick the route that matches your firmware:

| Firmware | Install | Guide |
|---|---|---|
| OpenWrt 24.10 / 25.12 | `.ipk` / `.apk` package | [below](#package) |
| OpenWrt-based, no package manager | standalone install | [below](#standalone-install) |
| Airtel AOT5222ZY (vendor OpenWrt 22.03) | standalone install with Airtel profile | [docs/airtel.md](docs/airtel.md) |

You need Lua 5.1, `luci-lib-jsonc` and `luci-lib-nixio` (stock OpenWrt has them), about 1 MB of
flash, and 10–30 MB for a month of history (or a USB stick). Older vendor firmware can work
through a profile; see [supported hardware](docs/hardware.md).

### Package

Get the files from the [releases page](https://github.com/TheRohit/lookout/releases) (one file
fits every router), copy them over and install:

```sh
apk add --allow-untrusted ./lookout-0.9.0-r1.apk     # OpenWrt 25.12
opkg install ./lookout_0.9.0-r1_all.ipk               # OpenWrt 24.10
```

The packages are not signed by OpenWrt; check the SHA-256 sums on the releases page. Optional:
`luci-app-lookout` (sign in from LuCI), `tcpdump-mini` (packet capture), `nlbwmon` (byte counts
with hardware offload), `libubus-lua` + `libuci-lua` (faster).

A sysupgrade removes the package: install it again. Settings are kept; history in `/srv/lookout`
is not, unless it is on a USB stick.

### Standalone install

No package manager needed: build an archive, unpack it on the router and run its installer.

```sh
./build.sh generic-tarball        # -> dist/lookout.tgz
# on the router, in a folder that survives a reboot:
mkdir -p /opt/lookout && tar xzf lookout.tgz -C /opt/lookout && /opt/lookout/install.sh
```

`./uninstall.sh` in that folder undoes everything.

### First run

The install prints a setup link (`http://192.168.1.1:8080/#setup=…`). Nothing is recorded until
setup is done. After that:

```sh
lookout key        # dashboard access key (--new to rotate)
lookout doctor     # what works on this router, and how to fix what doesn't
lookout status | url | logs | setup
```

The dashboard listens on the LAN only. For remote access (Tailscale, Cloudflare Tunnel) see
[docs/remote-access.md](docs/remote-access.md).

## Privacy

lookout records what devices on your network do. **Tell the people who use it that it is
monitored.** Defaults are minimal: nothing recorded before setup, per-device site lists off,
packet capture and cloud sync off, no telemetry.

## Add your router

```sh
lookout doctor --report > report.json
```

Attach it to a [router report](https://github.com/TheRohit/lookout/issues/new?template=router-report.yml).
It is redacted by default; [docs/profiles.md](docs/profiles.md) explains what it contains.

## More

- [How it works](docs/architecture.md): architecture, data retention, security model
- [Long-term history](worker/README.md): optional cloud log and history Worker
- Develop: `python3 dev/mock.py` (key `devkey`), tests with `dev/test.sh`, see [docs/dev-notes.md](docs/dev-notes.md)
- Security issues: report privately through GitHub security advisories

## Licence

MIT, see [LICENSE](LICENSE). Location data from DB-IP Lite (CC BY 4.0, "IP Geolocation by DB-IP")
and iptoasn (public domain). App logos are trademarks of their owners, used only as labels.
