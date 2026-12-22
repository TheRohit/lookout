# Worked example: Airtel AOT5222ZY (vendor firmware, standalone install)

lookout started on this router: an ISP-supplied Airtel Xstream Fiber unit running Airtel's own
OpenWrt 22.03 build on a Realtek RTL9607F. It has no package manager, a read-only root file
system and a patched web server, so it runs lookout as a standalone install with a vendor profile
(`router/lib/lookout/profiles/airtel_aot5222zy.lua` and `router/lib/lookout/vendor/airtel/`).
This page is the install walk-through for it, and an example for anyone adding another locked
vendor router ([docs/profiles.md](profiles.md)).

| | |
|---|---|
| Install | standalone, `./build.sh airtel-aot5222zy` |
| Location | `/tmp/app/lookout` (persistent UBIFS); RAM files in `/tmp/lookout` |
| Web server | its own (`tcpsvd` + `httpd.lua`) on the LAN address (`br0`, normally `192.168.1.1`), port 8080 |
| Start at boot | blocks in `/etc/rc.local` (above `exit 0`): lookout, and the DNS watcher |
| Brand logos | included (the bundle carries `www/icons.js`) |
| Setup | none: the profile pins everything, there is no setup code |

## What is different on this firmware

- **Realtek hardware fast path.** Connection-tracking byte counters do not move for offloaded
  flows, so per-app speed cannot be measured. "Using now" works from open connections and recent
  DNS lookups instead, and says so. Per-app data is estimated.
- **The vendor `mini_httpd` is patched** (vendor routes, referer and session checks, forced CSP),
  so lookout brings its own server on busybox `tcpsvd`. That `tcpsvd` sets no environment, so the
  client address (for the **You** badge) comes from the socket inode in `/proc/net/tcp`.
- **The firmware rewrites `dnsmasq.conf`.** A watcher (`vendor/airtel/cf-dns.sh`, installed as
  `/etc/cf-dns.sh`) keeps dnsmasq on Cloudflare DNS with query logging and the ad-block hosts
  file. The installer puts it there and starts it at boot (a `BEGIN_CF_DNS` block in
  `/etc/rc.local`); a watcher that was there before lookout is kept as `/etc/cf-dns.sh.pre-lookout`.
- **SSH guard.** Every minute lookout checks that root SSH answers on the LAN and turns it back on
  or restarts it if not (`vendor/airtel/sshguard.lua`), with an event either way.
- **Reboot causes** come from the vendor's reboot log (`vendor/airtel/rebootlog.lua`).
- **dnsmasq 2.84** scans `server=/domain/` rules one by one, so the ad blocker uses a hosts file.
- **Lua 5.1 with 32-bit `%d`**: large numbers are printed with `%.0f`.

## Install

First unlock the router (root SSH): https://github.com/sanidhyy/unlock-airtel-router

The quickest way, from your computer (it downloads and checks the files, copies them to the
router over SSH, and installs; it allows the old `ssh-rsa` keys the router's dropbear offers):

```sh
curl -fsSL https://raw.githubusercontent.com/rvcool5/Lookout-Mxv/dist/install.sh | sh -s -- --to admin@192.168.1.1
```

Or on the router itself, when its `wget` can download over HTTPS:
`wget -qO- https://raw.githubusercontent.com/rvcool5/Lookout-Mxv/dist/install.sh | sh`.

By hand: download the tarball from the
[releases page](https://github.com/rvcool5/Lookout-Mxv/releases/latest) (it includes `geo.bin`) and
use it as `dist/lookout.tgz` in the last command below. To build it yourself instead, on your
computer, in a clone of this repository:

```sh
# the data map needs router/geo.bin (not in git: about 5 MB, refreshed monthly)
python3 dev/build-geodb.py dbip-country-lite-YYYY-MM.csv.gz ip2asn-v4.tsv.gz ip2asn-v6.tsv.gz router/geo.bin
./build.sh airtel-aot5222zy                  # -> dist/lookout.tgz

# the router's dropbear only offers ssh-rsa
SSH="ssh -o HostKeyAlgorithms=+ssh-rsa -o PubkeyAcceptedAlgorithms=+ssh-rsa admin@192.168.1.1"
cat dist/lookout.tgz | $SSH 'mkdir -p /tmp/app/lookout && { [ ! -x /tmp/app/lookout/stop.sh ] || /tmp/app/lookout/stop.sh; true; } && tar xzf - -C /tmp/app/lookout && /tmp/app/lookout/install.sh'
```

The same command upgrades an existing install: it stops the running version first, because `install.sh` starts lookout only when it is not already running.

The installer prints the address (`http://192.168.1.1:8080/`, or the router's LAN address when
you changed it) and a random access key, once the dashboard answers there, and adds the boot
blocks to `/etc/rc.local`.

**What it does to DNS.** The first install switches dnsmasq's upstream to Cloudflare (1.1.1.1,
1.0.0.1 and their IPv6 addresses) and turns on query logging. For that the watcher writes
`dnsmasq.conf` and restarts dnsmasq once: about 1 second without DNS lookups; Wi-Fi, the WAN
link and open connections are not touched. A router whose `dnsmasq.conf` already has those lines
(an upgrade, or a watcher set up before) is left alone: no restart.

## Day to day

- **Change the access key:** write any string to `/tmp/app/lookout/data/key` (`chmod 600`).
  Browsers ask for it again on their next request.
- **Update:** copy changed files into `/tmp/app/lookout`, then `touch /tmp/lookout/stop` (a clean
  stop that saves history, about 1 s) and run `/tmp/app/lookout/start.sh`. Changed UI files take
  effect on the next page load.
- **Device discovery off:** `touch /tmp/app/lookout/data/mdns.off` stops the mDNS queries; delete
  the file to turn them back on.
- **Uninstall:** `/tmp/app/lookout/uninstall.sh` stops everything, removes the boot block, takes
  the query-log lines out of `dnsmasq.conf` (dnsmasq restarts once, about 1 second) and restores
  the DNS watcher from before lookout. When there was none, lookout's watcher and its boot block
  go too, and the firmware's own upstream DNS is back after the next reboot. It deletes
  `/tmp/app/lookout`, history in `data/` included: copy `data/` somewhere first to keep it.
- **Moving an install made under the project's old name**: run
  `rename-from-netdash.sh --check` from the new bundle, then without `--check`. It rolls itself
  back if anything looks wrong (plan section 12.2).

## Cloud log and long-term history

- **Cloud log:** create a Turso database, run `router/schema.sql` against it, copy
  `router/turso.env.example` to `/tmp/app/lookout/data/turso.env` with the URL and token
  (`chmod 600`), and restart the collector.
- **Remote access:** there is no package manager, so the `cloudflared` package cannot be installed.
  A static cloudflared binary (the official build for the router's CPU), started from its own block
  in `/etc/rc.local`, runs a remotely managed tunnel to `http://192.168.1.1:8080` behind Cloudflare Access; the steps for the
  Cloudflare side are the same as in [docs/remote-access.md](remote-access.md). lookout's install,
  update and rename scripts never touch that block. Tailscale is not available here (no TUN
  device).
- **1-year history:** with the tunnel and the cloud log in place, deploy the Worker on the same
  hostname ([worker/README.md](../worker/README.md)).
