# Deploying lookout to the Airtel AOT5222ZY

This is the step-by-step plan for moving the router's install from the old name (`netdash`, the
pre-refactor collector) to `lookout` (branch `generic-openwrt`, phases 1 to 6), with
`rename-from-netdash.sh` (plan section 12.2). It was written on 2026-12-07 from a read-only capture
of the router taken the same day (`tests/fixtures/airtel-real`). No step here has been run on the
router yet.

**Nothing in this document is to be run without the owner's go-ahead.** The pre-flight in section 7
is read-only; everything from section 8 on changes the router.

## 1. Standing rules from the owner

These come from earlier sessions. They hold for this deploy and after it:

| Rule | Owner's words |
|---|---|
| The network must never drop. A roommate games on it. | "network should not drop" |
| Ask before deploying, and state size and impact first. | "ask me at the end before deploying it tell me size and impact on the router" |
| Airtime Fairness stays off for good. It is the code path that crashed the rtk_wifi6 driver on 2026-12-05. Never turn it on, even as a tuning idea. | "we never want Airtime Fairness back" |
| Never disable or block TR-069 (`ztr69`) or TR-369/USP (`obuspa`). | "dont disable tr069 and the other one" |
| Never lose root SSH access. Keep a second session open during any change. | (hard requirement, 2026-12-05) |
| No new firewall rules. | (deploy brief) |

The deploy keeps all of them. Sections 4 and 6 show how.

## 2. What changes, in one paragraph

The code under `/tmp/app/netdash` is replaced by the new bundle and the folder is renamed to
`/tmp/app/lookout`. `data/` (history, key, settings, `mdns.off`) stays where it is, and the old code
is kept beside it in `.old-code/`. The RAM run dir `/tmp/netdash` is renamed to `/tmp/lookout`,
and a link stays at the old path for dnsmasq's already-open log file. The firewall chain
`NETDASH_BLOCK` is renamed to `LOOKOUT_BLOCK` in place: same rules, same single `FORWARD` jump.
The `BEGIN_NETDASH` block in `/etc/rc.local` becomes a `BEGIN_LOOKOUT` block, and nothing else in
that file changes. The DNS watcher `/etc/cf-dns.sh` is swapped for the new one, which accepts the
current `dnsmasq.conf` as it is. On real data, the new collector's output matches the old one's
byte for byte (section 10).

## 3. Size and free space

Bundle: `./build.sh airtel-aot5222zy` at commit `511cea8` and later.

| | Bytes |
|---|---|
| `dist/lookout.tgz` (sent over SSH) | 2,538,693 (2.4 MiB) |
| Unpacked: 89 entries | 6,122,764 (5.8 MiB), of which `geo.bin` is 5,136,260 |

Free space in the capture (`df -k`, 2026-12-07):

| Mount | Filesystem | Size | Used | Free |
|---|---|---|---|---|
| `/tmp/app` (persistent, flash) | ubifs `ubi1:ubi_apps` | 169,532 KB | 43,372 KB | 121,324 KB |
| `/tmp` (RAM) | tmpfs | 238,312 KB | 18,720 KB | 219,592 KB |
| `/` | squashfs (read-only) | 35,456 KB | 35,456 KB | 0 |

RAM in the capture: 465 MB total, 141 MB available.

What the deploy needs:

| Where | During | After |
|---|---|---|
| `/tmp` (RAM) | about 8.5 MB: the .tgz (2.5 MB) and the unpacked bundle (6 MB) it is run from | 0 once both are deleted (step 8.6) |
| `/tmp/app` (flash) | about 12 MB at the peak: the bundle staged in `lookout.new`, then copied into `lookout` | about 6 MB more than today: the new code; the old code stays in `.old-code` for rollback |

That leaves about 109 MB free on `/tmp/app` at the peak and about 115 MB after. The script
refuses to start with less than 16 MB free.

RAM use by processes stays about the same: one collector and one web server, as today. The
generic smoke test measured the collector at about 10 MB RSS.

## 4. Files written, and where

| Path | Medium | What |
|---|---|---|
| `/tmp/app/lookout/` | flash (ubifs) | the renamed install: new code, the same `data/`, and `.old-code/` (the previous code plus the old `/etc/cf-dns.sh`) |
| `/tmp/app/lookout.new/` | flash | staging copy during steps 1 to 4, deleted afterwards |
| `/tmp/app/rc.local.pre-lookout` | flash | byte copy of `/etc/rc.local` from before the change |
| `/tmp/app/rename-from-netdash.log` | flash | one line per step, with timestamps |
| `/etc/rc.local` | the firmware's writable `/etc` (the current install already writes here) | the `BEGIN_NETDASH` block becomes `BEGIN_LOOKOUT`. The cloudflared block is checksummed before and after and must be identical; `exit 0` stays last; the file must pass `sh -n` before it replaces the old one (written to a temp file, then `mv`) |
| `/etc/cf-dns.sh` | as above | the new DNS watcher; `/etc/cf-dns.sh.pre-netdash` is renamed `.pre-lookout` |
| `/tmp/lookout/` | RAM | the renamed run dir: `state.json`, `dns.log`, `adblock.hosts`, pid files |
| `/tmp/netdash` | RAM | a symlink to `/tmp/lookout`, until the next reboot. dnsmasq still writes its query log through it |
| `/tmp/lookout-bundle/`, `/tmp/lookout.tgz` | RAM | the upload, deleted in step 8.6 |
| `/tmp/rename.out` | RAM | the script's output |

Nothing is written to `/etc/config`, to the TR-069/USP data model, to dropbear's files, or to
`/var/fyi/sys/dnsmasq.conf` (section 5).

## 5. What restarts, and what never does

Restarted, all of them lookout's own:

1. The **old collector** stops cleanly: it saves its history, then exits (up to 8 s).
2. The **old web server** (`tcpsvd ... lua httpd.lua` on 192.168.1.1:8080) is stopped.
3. The **DNS watcher** (`/etc/cf-dns.sh`, a shell loop that checks `dnsmasq.conf` every 15 s) is
   swapped for the new one. This watcher is not dnsmasq.
4. The **new collector** (`nice -n 10 lua lookoutd.lua`) and the **new web server** (the same
   tcpsvd command) start.

Never touched: Wi-Fi (no `wifi` call, no `iw` set, no survey or scan; the Airtel profile sets
`quirks.wifi_survey = false`), PPP/WAN, **dnsmasq**, the firewall service (only lookout's own
chain is renamed), TR-069 (`ztr69`), TR-369/USP (`obuspa`), dropbear/SSH, and cloudflared.

The script checks this itself. It records the pids of dnsmasq and cloudflared before it starts,
and it rolls back if either one changes, or if port 22 stops listening.

The one way dnsmasq could restart is the new DNS watcher. It rewrites `dnsmasq.conf`, and so
restarts dnsmasq (about 1 s without DNS), when a line it wants is missing. In the capture, every
line it wants is there. `airtel_real_test.lua` runs the new watcher against that exact file and
checks that it neither rewrites the file nor calls `killall`, `dnsmasq` or `logger`. Pre-flight
item 7 confirms the file is unchanged on the day.

At the next reboot (not part of this deploy), the firmware regenerates `dnsmasq.conf`. The watcher
then re-adds its lines with the new paths and restarts dnsmasq once, during boot. The old watcher
already does this at every boot.

## 6. Downtime and access

- **Dashboard:** about 10 seconds without the dashboard, both on the LAN
  (`http://192.168.1.1:8080/`) and through the Cloudflare tunnel, which shows a 502 meanwhile.
  The collector also does not record for those seconds. If a check fails, the automatic rollback
  adds about 10 to 20 seconds, then the old version runs again.
- **Network:** no interruption. Wi-Fi, WAN, DNS and DHCP are not touched (section 5).
- **Access key:** unchanged (`data/key` stays). Open browsers reconnect by themselves.
- **mDNS queries:** stay paused, because `data/mdns.off` moves with `data/`.
- **SSH:** the script does not touch dropbear, its host key, its settings or port 22. It checks
  that port 22 listens before the first change (precondition) and again before it declares
  success (step 9). If port 22 is not listening at that point, it rolls back. The new collector
  keeps the existing SSH guard (`vendor/airtel/sshguard.lua`), which acts only when SSH is found
  off, the same as today.
  Procedure: keep a **second SSH session** open the whole time, and log in fresh afterwards
  (step 9.1).

## 7. Pre-flight (read-only)

Run these over SSH. None of them writes anything, apart from the bundle upload in item 11, which
goes to RAM.

```sh
SSH="ssh -o HostKeyAlgorithms=+ssh-rsa -o PubkeyAcceptedAlgorithms=+ssh-rsa admin@192.168.1.1"
```

| # | Command (on the router) | Expect |
|---|---|---|
| 1 | `df -k /tmp/app /tmp` | at least 16,384 KB free on `/tmp/app` (capture: 121,324) and 10,240 KB on `/tmp` (capture: 219,592) |
| 2 | `for p in dnsmasq cloudflared dropbear ztr69 obuspa; do echo "$p $(pidof $p)"; done` | a pid for each one. Note them for step 9 |
| 3 | `grep -cE ':0016 [0-9A-F]+:[0-9A-F]+ 0A ' /proc/net/tcp /proc/net/tcp6` | at least 1: port 22 is listening |
| 4 | `cat /proc/net/rtk_wifi6/wlan0/atm /proc/net/rtk_wifi6/wlan1/atm` | empty: Airtime Fairness is off |
| 5 | `ls /tmp/app/netdash/data/mdns.off` | present, if mDNS should stay paused |
| 6 | `grep -nE '^# (BEGIN\|END)_\|^exit 0' /etc/rc.local` | exactly one `BEGIN_NETDASH`/`END_NETDASH` pair, a `BEGIN_CLOUDFLARED` block, and `exit 0` as the last line |
| 7 | `grep -E '^(server=\|log-\|addn-hosts=)' /var/fyi/sys/dnsmasq.conf \| sed 's/@.*/@IF/'` | the 4 Cloudflare `server=` lines, `log-queries`, `log-facility=/tmp/netdash/dns.log`, `log-async=25`, `addn-hosts=/tmp/netdash/adblock.hosts`. If anything differs, stop: the new watcher would restart dnsmasq |
| 8 | `iptables -S FORWARD \| grep -c NETDASH_BLOCK; iptables -S NETDASH_BLOCK \| wc -l` | `1`, then the number of blocked-device rules plus 1 |
| 9 | `ls -d /tmp/app/lookout /tmp/app/lookout.new /tmp/lookout 2>&1` | three "No such file" lines |
| 10 | `ls /sys/fs/pstore; tail -n 3 /tmp/app/rebootHistory` | no new panic since 2026-12-05. If the router has been crashing again, do not deploy; look at that first |
| 11 | upload and dry run: steps 8.1 to 8.3 below | every line `ok`, then `--check passed; nothing was changed` |

`--check` changes nothing on flash. Its one scratch file goes to `/tmp`, and it writes no log
line, even when a check fails (`rename_test.lua` checks this). Its last precondition lists every
program the script and the new `start.sh` need (`lua tar df awk ... tcpsvd`). A name shown as
`missing:` means stop. This matters because `md5sum`, `cmp`, `tail`, `wc` and `tr` are expected
on this busybox but have not been confirmed. (The script copes without `md5sum` and `cmp`: it
falls back to `openssl`, then to Lua.)

## 8. Deploy

On the Mac, in the repo, on branch `generic-openwrt`:

```sh
dev/test.sh                        # all tests, both images: must be all green
./build.sh airtel-aot5222zy        # prints: dist/lookout.tgz <bytes> bytes (airtel-aot5222zy)
openssl dgst -sha256 -r dist/lookout.tgz
```

Open a **second SSH session** to the router and leave it open until step 9 is done.

8.1 Upload to RAM and unpack there. The folder name must not be `/tmp/lookout`, which the
precondition requires to be absent:

```sh
cat dist/lookout.tgz | $SSH 'cat > /tmp/lookout.tgz && openssl dgst -sha256 -r /tmp/lookout.tgz &&
  mkdir /tmp/lookout-bundle && tar xzf /tmp/lookout.tgz -C /tmp/lookout-bundle'
```

The checksum printed must equal the one from the Mac.

8.2 Pre-flight checks 1 to 10 from section 7.

8.3 Dry run:

```sh
$SSH 'sh /tmp/lookout-bundle/rename-from-netdash.sh --check /tmp/lookout-bundle'
```

8.4 The migration. Run it **detached**, with output to a file in RAM, so that a dropped SSH
connection cannot stop it halfway. (The script rolls back on INT and TERM; a hang-up of an
attached session could kill it between steps.) The router has no `nohup` or `setsid`, and a plain
background job with every stream redirected survives the session:

```sh
$SSH 'sh /tmp/lookout-bundle/rename-from-netdash.sh /tmp/lookout-bundle </dev/null >/tmp/rename.out 2>&1 &'
```

8.5 Follow it, until the last line is `rename: 10 done ...` or `rename: STOP: ... (rolled back)`.
This normally takes about 15 seconds:

```sh
$SSH 'cat /tmp/rename.out'
```

What the script does, in order. Any failed check rolls back by itself.

| Step | Action | Check |
|---|---|---|
| 0 | preconditions (as `--check`); copy `/etc/rc.local` to `/tmp/app/rc.local.pre-lookout`; record dnsmasq/cloudflared pids and the device count | all pass |
| 1 | unpack the bundle into `/tmp/app/lookout.new` (code only; any `data/` in it is dropped) | has `lookoutd.lua` and `start.sh` |
| 2 | clean stop of the old collector and web server | both gone within 8 s; checksum of `hist.json` recorded |
| 3 | `mv /tmp/app/netdash /tmp/app/lookout` (a rename on one filesystem) | `hist.json` checksum unchanged |
| 4 | old code into `.old-code/`, new code in, `lookout.new` removed | copy succeeded |
| 5 | stop the old DNS watcher; `mv /tmp/netdash /tmp/lookout`; link `/tmp/netdash` to it | the link resolves |
| 6 | `iptables -E` / `ip6tables -E NETDASH_BLOCK LOOKOUT_BLOCK` | the chain exists under the new name |
| 7 | rewrite rc.local (temp file, then `mv`) | cloudflared block identical, `exit 0` last, new block above it, no old name left, `sh -n` passes |
| 8 | install and start the new DNS watcher | dnsmasq pid unchanged |
| 9 | `start.sh`, then wait up to 20 s, touching `<run>/viewer` like a dashboard poll | collector alive, `state.json` fresh, `GET /api/x?op=state` with the key returns 200 on 192.168.1.1:8080, device count within 2 of before, port 22 listening, cloudflared and dnsmasq pids unchanged |
| 10 | report | prints the rollback command |

8.6 Clean up RAM:

```sh
$SSH 'rm -rf /tmp/lookout-bundle /tmp/lookout.tgz'
```

## 9. After the deploy

1. **Log in fresh** in a third terminal (`$SSH true`), while the second session is still open.
2. Repeat pre-flight items 2, 3 and 4. dnsmasq, cloudflared, dropbear, ztr69 and obuspa must have
   the same pids as before, port 22 must be listening, and both `atm` files must be empty.
3. `iptables -S FORWARD | grep -c LOOKOUT_BLOCK` must print `1`, and `... NETDASH_BLOCK` must
   print `0`. `iptables -S LOOKOUT_BLOCK | wc -l` must equal item 8's count.
4. Open the dashboard on the LAN and through the tunnel. Devices, history and the key are as
   before.
5. `cat /tmp/app/rename-from-netdash.log` has steps 1 to 10 and no `STOP` line.
6. After one day without trouble, the rollback material can go:
   `rm -rf /tmp/app/lookout/.old-code /tmp/app/rc.local.pre-lookout`, which frees about 6 MB.
   Until then, keep it.

## 10. Rollback

From any point, including after a successful run:

```sh
$SSH 'cp /tmp/app/lookout/rename-from-netdash.sh /tmp/ && sh /tmp/rename-from-netdash.sh --rollback </dev/null >/tmp/rollback.out 2>&1 &'
$SSH 'cat /tmp/rollback.out'      # last line: "rename: rollback done: the old install runs from /tmp/app/netdash"
```

Rollback:

- stops the new collector and web server;
- moves the run dir back;
- renames the chain back to `NETDASH_BLOCK`;
- removes the new code, restores `.old-code/` and renames the folder back to `/tmp/app/netdash`;
- restores `/etc/rc.local` byte for byte from the copy;
- restores the old DNS watcher;
- starts the old version.

Like the migration, it never touches dnsmasq, Wi-Fi, SSH or cloudflared. `rename_test.lua` runs
the automatic and the manual rollback on a fake root, under the Airtel-like PATH, and compares
every file.

**Do not** use `uninstall.sh` to undo the deploy. It deletes `data/` (the history), and it
restarts dnsmasq (`killall dnsmasq`): about 1 s without DNS. **Do not** run `install.sh` either.
It refuses while `/tmp/app/netdash` exists, and it is not the migration path.

## 11. What the replay of the real capture showed

Run on 2026-12-07, on `tests/fixtures/airtel-real` (the redacted capture):

- **Same output as the old collector:** the v1 document built from the new v2 output is
  byte-identical to what the old collector produces on the same data. This holds for one-shot
  and 9-tick loop runs, and also for every file written and every command run. The only allowed
  difference is the chain name.
- **Commands are read-only.** The commands a loop run starts are all on a short read-only list:
  - `ifconfig ppp111`
  - `iw dev wlan0|wlan1 station dump|info`
  - one `ping`
  - `ip -6 neigh show dev br0`
  - a few `ubus call` reads
  - `uci -q show`
  - `nft list tables`
  - `df -k`
  - the vendor `ccctest` guard read

  There is never a survey or scan. The only writes are lookout's own chain (the same
  `-N`/`-F`/`-C`/`-I FORWARD` calls the old collector makes).
- **Probes:** the profile's pins hold even though the vendor ubus scores the stock-OpenWrt probes
  higher. The chosen probes are `system_proc`, `net_proc`, `wifi_iw`, `hosts_neigh`,
  `flows_procfs`, `dns_dnsmasq`, `fw_iptables` and `crash_pstore`.
- **br1/br2:** two empty vendor bridges, with no member ports, no IPv4 and 0 bytes received.
  They are kept out of the LAN; the LAN is `br0`.
- **Capture:** tcpdump is at `/usr/sbin/tcpdump`, so packet capture is offered. This is the same
  as the old version.

## 12. Open items

- `md5sum`, `cmp`, `tail`, `wc`, `tr` and `xargs` are not yet confirmed on the router's busybox.
  The scripts no longer need `md5sum`, `cmp` or `xargs`. For the rest, `--check` names any
  program that is missing before anything changes.
- The capture has no `/etc/rc.local`, so pre-flight item 6 is the first look at it. The rename
  test uses a file with the same shape as the one the current install wrote.
- `/tmp/netdash` (the link) and the old paths in `dnsmasq.conf` stay until the next reboot, by
  design (rename shims, one release).
