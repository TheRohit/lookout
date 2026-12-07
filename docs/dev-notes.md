# Developer notes

Where the code is after phases 0 to 2 of `docs/plan-generic-openwrt.md`, what each module
exposes, where the next phases plug in, and how to test. The plan is the design; this file is
the map of what exists.

## State of the refactor

| Phase | What exists |
|---|---|
| 0 | `tests/run.lua`, replay fixtures (`tests/fixtures/`), golden v1 output of the pre-refactor collector (`tests/golden/airtel/`), `dev/test.sh` (two OpenWrt containers) |
| 1 | `sys.lua`, `config.lua`, profiles, Airtel vendor modules; `netdash` renamed to `lookout` everywhere; `rename-from-netdash.sh` (one-time Airtel migration, with rollback; deploy batched with phase 3) |
| 2 | The collector split into `probes/`, `analytics/`, `sync/queue.lua` and `v1.lua`; `lookoutd.lua` is the main loop only. Output is still v1, byte-identical to the golden files. |
| 6 | `packaging/openwrt/lookout/` (Makefile, procd init, UCI config, uci-defaults, keep list), `packaging/tarball/` (lifecycle script templates + `render.sh`), the `lookout` CLI (`router/cli.lua`), the command spool (`spool.lua`, `actions.lua`; collector and API hooks wired at merge, see "Phase 6 integration points"), `dev/build-packages.sh` (SDK in Docker), `dev/smoke-packages.sh`, MIT `LICENSE`. |

The Airtel router runs the pre-rename `netdash` bundle until the owner approves a deploy. The
bundle built from this branch (`./build.sh`) is the one that `rename-from-netdash.sh` installs.

## Module map

Everything is Lua 5.1 under `router/`. `lookoutd.lua` adds `<its dir>/lib/?.lua` to
`package.path`, so modules are `require "lookout.<path>"`.

### Main programs

| File | Role |
|---|---|
| `lookoutd.lua` | Main loop: config, module start-up (in a fixed order, see below), `step()` every 2 s (10 s idle), `reload()` of names/blocks, vendor `tick`s, clean stop on `<run>/stop` or `LOOKOUT_TICKS`. Holds the shared state table `L`. |
| `collector.lua` | 5-line shim that runs `lookoutd.lua`. See "Why collector.lua still exists". |
| `api.lua` | The JSON API (CGI style; `httpd.lua` runs it in-process). Uses `sys` and `config.load{quick=true}`. |
| `httpd.lua` | `tcpsvd` per-connection handler (vendor installs only). Still uses nixio directly: it is a standalone program and phase 6 replaces it with uhttpd on generic OpenWrt. |
| `probe.lua` | One-shot HTTP probe for the data map (`geoprobe.lua` starts it in the background). Standalone, nixio. |
| `cli.lua` | The `lookout` command (`/usr/bin/lookout` wraps it on a package; `./lookout` in the generic tarball). Public: `status doctor setup [--show-token\|--reset] geo update logs config key url oneshot version`; internal for the init script and `start.sh`: `_listen` (uhttpd `-p` addresses from `server.listen`), `_get <sec>.<opt>`, `_init-token`, `_uninstall`. Settings: UCI when `/etc/config/lookout` has content, else `<base>/lookout.conf` (edited in place, comments kept). Setup code: `/etc/lookout/setup-token` (UCI) or `<data_dir>/setup-token` (tarball), 128-bit hex, mode 600. |
| `adblock.sh`, `turso-send.sh` | Helpers. Paths from `LOOKOUT_BASE` / `LOOKOUT_DATA` / `LOOKOUT_RUN` (lookoutd passes them when they are not the defaults: `SCRIPTENV`). |

### `lib/lookout/` core

| Module | Public |
|---|---|
| `sys.lua` | The only module that touches the OS (`nixio`, `luci.jsonc`, `io.open/popen`, `os.execute`). `setup{own, replay, trace, clock}`, `add_own(name, dir)`; clock `now time date(fmt,t) mktime sleep`; files `open readf writef appendf touch exists remove rename stat lstat age ls dirkb mkdir loadjson`; processes `sh` (adds `2>/dev/null`) `run exec kill getpid`; `kmsg udp on_sleep`; `ubus(obj, method, args) uci_show(config) getenv`; `json.parse/stringify`; write accounting `writes written writes_day`. `check-names.sh` fails the build if anything else under `lib/`, `lookoutd.lua` or `api.lua` calls the OS. |
| `replay.lua` | The replay backend behind `sys` (fixture files, mangled command names, frames, frozen clock, exec trace). |
| `config.lua` | `load{base, quick}` -> `cfg` (env -> UCI -> `<base>/lookout.conf` -> profile -> auto-detect -> defaults, with `cfg.src[key]` saying where each value came from); `public(cfg)`; `PROFILES DEFAULTS parse_conf parse_uci_show profile detect_profile detect_wan detect_lan detect_wifi lan_pattern`. |
| `profiles/generic.lua`, `profiles/airtel_aot5222zy.lua` | Values, `board`, `quirks` (`flow_bytes`, `hostname_ignore`, `klog_keep`, `klog_drop`), `vendor` (module list). |
| `vendor/airtel/` | `sshguard` (`init tick parse_ccc listening`), `rebootlog` (`init parse reboots REASONS`), `klog` (`crash_where disconnect_mac`), `cf-dns.sh` (the tarball scripts moved to `packaging/tarball/` in phase 6). Hooks are called through `vcall(name, ...)`: the first non-nil answer wins. |
| `util.lua` | `ring(t, v, n)`, `r1(x)`, `r2(x)`, `full6(addr)` |
| `v1.lua` | `build(L, x)` -> the v1 `state.json` table. The constructor is copied verbatim: key order and nil-valued keys decide the JSON byte order. |
| `sync/queue.lua` | `init(L)`, `SYNC`, `QDIR`, `uprow(table, ...)`, `pending()`, `spill()`, `flush()`, `sq(v)` |
| `spool.lua` | Command spool (plan 10): `ACTIONS`, `validate(action, args)`, `submit(run, action, args) -> id` (web server), `result(run, id)`, `take(run)`, `process(run, handlers) -> n` (collector), `prune(run)`. `<run>/cmd/` is the web user's; `<run>/cmd-done/` is root's. Symlinks, temp files, oversize (4 kB) and stale (120 s) requests are deleted unread or refused. |
| `actions.lua` | `new{cfg, base, data, run, scriptenv, fw} -> handlers` for every spool action: the privileged bodies of api.lua's ops (iptables or a `fw` probe, `iw station del`, tcpdump, `adblock.sh`, names/blocked/wifi files), each writing `<run>/reload`. |

### `lib/lookout/probes/` (read the system; no history, no JSON)

Phase 2 shapes: plain functions returning what the v1 collector used. Phase 3 wraps them in
the `detect(ctx)` / `new(ctx)` interface of plan section 4.

| Module | Public |
|---|---|
| `system_proc.lua` | `cpu()` -> total, idle jiffies; `meminfo()` -> total, avail kB; `df(path)`; `rss(pid)`; `uptime()`; `loadavg()` |
| `net_proc.lua` | `netdev()` -> `{ifname = {rx, tx}}`; `peer(if)`; `addr(if)`; `ping(host)` |
| `wifi_iw.lua` | `radios(ifnames)`; `stations(radios)`; parsers `parse_info(if, text)`, `parse_stations(radio, text, out)` |
| `hosts_neigh.lua` | `hosts()` -> ip2name, v6; `arp(dev, lan4)` -> mac2ip, ip2mac; `neigh6(dev)` -> `{{addr, mac}}`; parsers `parse_hosts parse_arp parse_neigh6` |
| `flows_procfs.lua` | `each(fn(proto, src, dst, sport, dport, bytes))` -> line count or nil; `max()`; `parse(line)` |
| `dns_dnsmasq.lua` | `init(cfg)`; `read(off)` -> text, new offset, size; `trim()`; `each_line(fn)` -> end offset; `logging()` |
| `crash_pstore.lua` | `dump()`; `last_crash(text)` -> `{fn, module}`; `signature(text)` |
| `fw_iptables.lua` | `sync(chain, blocked)` (start-up: chain, FORWARD hook, one DROP rule per blocked MAC). `api.lua` still adds/removes single rules itself. |

### `lib/lookout/analytics/` (keep the state)

System reads go through `probes/`. What is left of `sys` here is file I/O on lookout's own files,
`mkdir`, and starting helpers in the background (`adblock.sh`, the geoprobe job, `turso-send.sh`).

All have `init(L)` unless noted. `L` is the table `lookoutd.lua` builds: `cfg`, `P` (hist.json),
`names`, `blocked`, `ip2mac`, `mac2ip`, `ip2name`, `v6map`, `rad`, `prev`, `live`, `lat`,
`isp_peer`, `tickn`, `rsys`, `vcall`, `SCRIPTENV`. Values that are *replaced* during a run live in
`L` (or as a field of their module, like `history.minute`, `days.DAY`, `adblock.ab`) so every
module sees the current one; tables that are only changed are captured once.

| Module | Public | Was (pre-split collector) |
|---|---|---|
| `apps.lua` (no init) | `APPMAP`, `appof(domain)`, `background(domain)`, `SYSTEM` | APPMAP, appof, background, `dns.sys` |
| `dnsstate.lua` | `dns` (with `dns.put`, `dns.name`), `read()`, `seed()`, `decay()` | DNS log section |
| `days.lua` | `DAY`, `DIR`, `daydev(mac)`, `save()`, `roll()`, `prune()`, `list()`, `newday(d)` | days section |
| `history.lua` | `load(data_dir)` -> P, `tick(t, drx, dtx, dwl, conns)`, `totals(t)`, `bucket_push`, `minute`, `SPECS`, `acc` | P, SPECS/acc, m1 rebuild, bucket_push, hist_totals |
| `events.lua` | `event(mac, kind, text)` | event |
| `using.lua` | `ct`, `scan(v6map)`, `now_for(ip, t)` -> ua, cu | ctscan, "using now" part of devices_step |
| `insights.lua` | `INS`, `q`, `day dev z24 fmin up ping boot pick screen cloud save tick pingevery` | insx core |
| `geo.lua` | `geoinit where gfind pfx wadd wfix step` | insx geo parts |
| `geoprobe.lua` | `hintsinit place decide prdone prsave prload probe rdnshint hdrhint iata ok awsreg` | insx placement parts |
| `mdns.lua` | `state`, `tick(t)`, `info(ip)`, `parse(pkt, ip)`, `dnsname`, `SVC` | mdns |
| `cast.lua` (no init) | `guess(devs, t, live)` | AirPlay/Cast guess in devices_step |
| `blackbox.lua` | `BB`, `keep(msg)`, `kmsg()`, `push(t, snap)`, `summary(bb)`, `archive(crash_ts, boot)` | BB, bb_*, crash_archive |
| `reboots.lua` | `check()`, `crashinfo()` | reboot_events, crashinfo |
| `devices.lua` | `step(t, dt, st)` -> devs, offline, apps, retryhist | devices_step |
| `adblock.lua` | `tick(t)`, `ab` | adblock_tick |
| `router.lua` | `step(st, ctot, cidle, mt, ma)` -> cpu_pct, uptime | sys_step |

Module dependencies have no cycles at load time; `geoprobe.lua` reaches `geo.lua` through a
lazy `require` because `geo.lua` requires it.

### Start-up order (keep it)

`lookoutd.lua` initialises in the order the single-file collector ran its top-level code:
mkdir run/data -> `config.json` -> names/blocked -> `history.load` -> `queue.init` (mkdir `q`)
-> `events` -> `fw_iptables.sync` -> `days.init` (mkdir `days`) -> dnsstate, using -> loop state
-> insights, geoprobe, geo, mdns, blackbox, reboots, devices, adblock, router -> vendor `init`
-> (loop mode) pid file, ipdom, `dns.seed`, `reboots.check`, geo/hints/probe load, insights boot.
The golden test compares the commands run, in order, so moving an `exec` changes the output.

### The black box

`blackbox.push` is called once per cycle from `devices.step`. The file is written right after a
disconnect (a leave event or a kernel Disassoc/DeAuth/Keep alive line), at most every 10 s,
otherwise every 5 min (`BB_MIN`, `BB_EVERY`). Unchanged from the single-file collector.

## Seams for the next phases

### Phase 3: probes, normalizer, doctor core

- `probes/*.lua` are the existing sources. Give each `detect(ctx)` / `new(ctx)` and the method
  names of plan section 4 (`sys_p:sample()`, `wifi_p:stations()`, `flows_p:scan(fn)`,
  `dns_p:poll()`, `fw_p:sync(macs)`, `crash_p:last_crash()`), keeping the parsers (`parse_*`),
  which `tests/unit/parsers_test.lua` already pins.
- `dns_dnsmasq.lua` returns raw text today; line parsing is in `dnsstate.read()`. `dns_p:poll()`
  moves the parsing into the probe and `dnsstate` consumes events.
- `lookoutd.step()` is where a `sample` table would be assembled (netdev, stations, cpu, mem,
  arp, neigh6, conntrack) before analytics run: today the calls are inline in that order.
- `normalize.lua` sits between probes and analytics; `v1.lua` stays as the v1 builder until
  `api.lua` builds v1 from v2 (`op=state&v=1`). The golden test keeps pinning v1 until then.
- `caps.lua` / `doctor.lua` choose probes; today `lookoutd.lua` requires fixed modules
  (`NP`, `WIFI`, `HN`, `SP`, `FW`, and `F`/`D` inside `using`/`dnsstate`). Replace those
  requires with the chosen probe objects.
- The vendor hooks (`reboots`, `crash_where`, `disconnect_mac`, `init`, `tick`) are the
  `crash_p` / vendor extras of section 4; `vcall` is in `lookoutd.lua`.

### Phase 5: generic probes

New files next to the current ones (`system_ubus`, `net_ubus`, `wifi_hostapd`, `wifi_iwinfo`,
`hosts_leases`, `hosts_fdb`, `fw_nft`), selected by `caps.lua`. Nothing in `analytics/` names an
interface or a firmware path: interface names, the LAN pattern and the router address come from
`cfg` (`cfg.wan`, `cfg.lan`, `cfg.lan4`, `cfg.lan_ip`, `cfg.wifi`), and the kernel-line filter
from `cfg.quirks`. `config.detect_wan/lan/wifi` already use ubus with a `/proc`/`ip` fallback.

### Phase 6: packaging (done) and what is left for the merge

What exists:

- **Package** `packaging/openwrt/lookout/Makefile` (feed `packaging/openwrt`; `PKGARCH all`; depends `lua luci-lib-jsonc luci-lib-nixio iw uhttpd`; `USERID lookout=383`). Files: `/usr/lib/lookout/{lookoutd.lua,cli.lua,api.lua,lib/...,VERSION}`, `/usr/share/lookout/www/` (index stamped with content versions by `files/stamp-index.sh`; `api/x` is the uhttpd CGI entry `files/api-cgi`), `/usr/bin/lookout`, `/etc/init.d/lookout`, `/etc/config/lookout` (0644: the web user reads it; secrets are separate mode-600 files), `/etc/uci-defaults/90-lookout`, `/lib/upgrade/keep.d/lookout` (`/etc/config/lookout`, `/etc/lookout/`). Version: `packaging/VERSION`.
- **Init script** (procd): instance `collector` (`lookoutd.lua`, root, nice 10, respawn) only when `setup.state` is `complete`; instance `web` (`uhttpd -f -S -D -h /usr/share/lookout/www -x /api -t 60 -T 30 -n 8 -N 50 -p <addr>:<port>...`) as `server.user` (default `lookout`) on the addresses `lookout _listen` resolves from `server.listen` (segment -> netifd address; a configured address only if it is on an interface; never a guess). No address: no web server, one log line. `stop_service`/`reload_service` do the clean stop (stop file, wait 8 s). Interface triggers re-point only the web instance. `server luci` is not implemented (phase 9): the init script then starts no web server.
- **Permissions** (non-root web server): run dir root 0755; `cmd/` web user 0750; `cmd-done/` root:lookout 0750; `viewer`, `mapview` pre-created and owned by the web user; data dir and `/etc/lookout` root:lookout 0750; `data_dir/key` root:lookout 0640; setup token lookout 0600. The web user can write nothing the root collector later writes through.
- **uci-defaults**: web user if missing, `/etc/lookout`, `setup.state=new` only when unset (a kept config skips the wizard), port moved off 8080 if something else listens (once; marker `/etc/lookout/.port-checked`), commits only real changes (uci commit drops the shipped comments), `cli.lua _init-token`, prints URL + setup code. No DNS, firewall or network change.
- **Removal** (prerm): service stopped (clean), `cli.lua _uninstall` removes lookout's firewall chain / nft table and the RAM dir; history and settings stay.
- **Tarball**: `packaging/tarball/*.sh.in` + `profiles/<id>.conf` + `render.sh`/`render.awk`. `./build.sh airtel-aot5222zy` renders scripts byte-identical to the pre-phase-6 ones (`packaging_test.lua` pins their md5); the bundle differs from before only by the new files under `router/` (`cli.lua`, `lib/lookout/spool.lua`, `lib/lookout/actions.lua`). `./build.sh generic-tarball`: unpack anywhere persistent, `./install.sh` (setup code, rc.local hook), `start.sh` uses uhttpd if present (as root) else tcpsvd, collector only after setup.
- **Builds**: `dev/build-packages.sh` (openwrt/sdk armsr-armv8 25.12.6 and 24.10.4, amd64 under emulation, ~75 s each; the SDK warns that it has no recipes for the dependencies, which is expected: only the lookout feed is set up). Rosetta once hung in `rstrip.sh` during the toolchain step; killing the container and re-running worked. `dev/smoke-packages.sh [--tarball]` installs them in the test images with ubusd + procd (a plain service manager when not PID 1) + logd and checks ~45 things; transcripts in `dist/packages/<ver>/smoke*.log`.

### Phase 6 integration points (wire these at merge)

Phase 6 did not edit `lookoutd.lua` or `api.lua` logic (phases 3 to 5 own them). Until these are wired, on a **package** install the read-only dashboard works, but actions (rename, block, unblock, capture, ad block, Wi-Fi rooms) fail because the API runs unprivileged; `uci set lookout.server.user=root` is the stop-gap.

1. **Collector runs the spool** (`lookoutd.lua`). Next to the other requires:
   `local SPOOL, ACT = require "lookout.spool", require("lookout.actions").new({ cfg = cfg, base = BASE, data = DATA, run = RUN, scriptenv = SCRIPTENV })`
   and in the main loop, right before `reload()`:
   `do local ok, err = pcall(SPOOL.process, RUN, ACT); if not ok then warn("spool: ", err) end end`
   With no `<run>/cmd` directory (tarball, tests) `process` is one `lstat` and returns, so the golden output does not change. When phase 5's `fw_nft` probe exists, pass it as `fw =` (it needs `block(mac)`/`unblock(mac)`).
2. **API submits instead of acting** (`api.lua`). When `sys.lstat(RUN .. "/cmd")` exists (package install), each of `rename block unblock capture adblock adblock_update adblock_allow wifi_save wifi_del` becomes
   `local id, why = require("lookout.spool").submit(RUN, op, body); if not id then return out("400 Bad Request", { error = why }) end; return out("202 Accepted", { ok = true, queued = id })`
   (`body` already has the right argument names; `spool.validate` applies api.lua's own checks), plus `op=result&id=` -> `spool.result(RUN, id)` for the UI to poll (results usually land within one cycle, 2 s). The `writef(RUN .. "/reload")` calls go away on that path (the actions write it as root). Keep the direct path for tarball installs (no `cmd/`).
3. **Key file location**: the package's `server.key_file` is `/etc/lookout/key` (plan 9.1), but `api.lua` reads `<data_dir>/key` and `lookout key --new` writes there to match. Whoever moves api.lua to `key_file` (phase 7 login) should move `cli.lua`'s `CMD.key` too; the init script already gives `data_dir/key` group read for the web user.
4. **config.lua** does not flatten `server`, `setup`, `geo` sections. `cli.lua` reads them itself; phase 7 may want `cfg.setup_state`, `cfg.port`, `cfg.listen`.
5. **geo.bin location** (phase 8): `geo.lua` reads `<base>/geo.bin`. `lookout geo update` downloads to `<data_dir>/geo.bin` (checksum from `<url>.sha256`, magic checked) and, when `<base>/geo.bin` is absent, links it there. When geo.lua reads the data dir, drop the link step in `cli.lua` (`geo_update`) and in `_uninstall`.
6. **doctor** (phase 3): `lookout doctor` calls `require("lookout.doctor").run({ cfg = cfg, sys = sys, full = true })` (falls back to `report` or `detect`) and expects the plan 16.9 report (`router{model, release, target, profile{id, name, confidence}}`, `topology`, `tier`, `checks[{id, status = ok|degraded|unavailable|info, summary, why, fix{text, cmd}}]`); if the module has `text(report) -> string`, that is printed instead of the built-in rendering; `--json` prints the report. Missing or failing module: a clear message plus basic checks. Exit code 1 when any check is not ok/info.
7. **Setup mode** (phase 7): the init script starts the collector only when `setup.state` is `complete`; the tarball `start.sh` does the same. When lookoutd gains a real setup mode (doctor and wizard requests without sampling), start it in every state and let it decide. `lookout setup` is a stub (`--show-token`, `--reset` work).
8. **viewer / mapview** are pre-created by the init script for the web user because api.lua touches them in the run dir. If they move (e.g. into a web-owned subdirectory), update `prepare_dirs` in `lookout.init`.
9. **sys.lua**: `M.own` now starts as `{}`. Before, any `sys.writef` in a process that never called `sys.setup()` (api.lua: rename, block, wifi_save, adblock; the CLI) died with "attempt to index field 'own'", so those API actions returned 500 on this branch. One-line fix; keep it when merging sys.lua.
10. **Collector on a router with no detected LAN** (seen in the package smoke test, generic profile in a container): `hosts_neigh.lua:45` concatenates a nil `dev` every cycle, and `fw_iptables.sync` calls `iptables`, which stock 25.12 lacks. Phase 3/5 territory (`hosts_neigh` should skip when `cfg.lan` is nil; `fw_nft` replaces iptables).
11. **LICENSE conflict with `main`**: `main` gained `LICENSE` in d87c1c8 (MIT, "Rohit Meshram") after this branch's base. This branch's `LICENSE` is the same text plus a note on the geo data's own terms (DB-IP CC BY 4.0, iptoasn PDDL), so git reports an add/add conflict: take this branch's file.

## Why `collector.lua` still exists

It is a deliberate compatibility shim, not dead code. Plan section 2.1 says "collector.lua
becomes a 5-line shim" for one release: anything that still starts `lua collector.lua` (a hand
typed habit, an old copy of `start.sh` restored by a rollback, notes in the README history) gets
`lookoutd.lua`. The pid file keeps its name (`collector.pid`) for the same reason: the old and new
`stop.sh` and `rename-from-netdash.sh` both look for it. `tests/unit/golden_test.lua` runs the shim
against the golden oneshot output, so it cannot rot. Delete it (and drop it from `build.sh` and
`install.sh`'s chmod line) one release after the Airtel rename has been deployed.

## Running the tests

```
dev/test.sh                       # everything, in lookout-test:25.12.6 and lookout-test:24.10.4
dev/test.sh golden parsers        # only test files whose name contains one of the words
LOOKOUT_IMAGES=lookout-test:25.12.6 dev/test.sh
docker run --rm --init -v "$PWD":/w -w /w lookout-test:25.12.6 lua tests/run.lua golden
```

- The router's Lua is 5.1; the Mac's is not, so tests never run on the host. The images are
  built on first use from `dev/openwrt-test/` (25.12 uses apk, 24.10 opkg and needs
  `--platform linux/aarch64_generic`); both install `luac` for `globals_test.lua`.
- `--init` matters: without a real init, background processes the rename test starts become
  zombies and `kill -0` keeps succeeding.
- OrbStack's file sync can lag a moment behind an edit; a test that fails with
  `unexpected symbol near <eof>` right after saving a file passes on a re-run.
- The fixtures' `turso.env` files are fake (`dev/fixtures/gen_airtel.py`) but matched `*.env` in `.gitignore`, so a fresh worktree failed the golden tests; they are now un-ignored and committed.
- `dev/check-names.sh` (run by `dev/test.sh`) fails on the old name, on Airtel-only strings
  outside the Airtel profile/vendor files, and on OS access outside `sys.lua`/`replay.lua`.

| Test file | Covers |
|---|---|
| `golden_test.lua` | `lookoutd.lua` (profile pinned and auto-detected, oneshot and 9-tick loop) and the `collector.lua` shim against `tests/golden/airtel/`: state document, every file written, every command run. `NORM` lists the deliberate differences (`NETDASH_BLOCK` -> `LOOKOUT_BLOCK`, `LOOKOUT_RUN=` before helper scripts when the run dir is not the default). |
| `globals_test.lua` | No Lua file under `router/` reads an unknown global or writes any global (`luac -l`). Catches typos on code paths the fixtures never reach. |
| `parsers_test.lua` | Every probe parser, `apps`, the DNS answer map, mDNS answers, pstore dumps, the Airtel reboot-log and ccctest parsers, history bar roll-over. |
| `config_test.lua`, `sys_test.lua` | Config precedence and detection; replay, clock, accounting. |
| `generic_smoke_test.lua` | `lookoutd.lua` oneshot on the synthetic stock-OpenWrt fixture. |
| `api_test.lua` | Cookie rename shim (`nd_key` -> `lookout_key`). |
| `spool_test.lua` | Command spool: validation, atomic submit/take, planted symlinks/oversize/stale/temp files, results, handler failures; `actions.lua` bodies. |
| `cli_test.lua` | `lookout` CLI on a temporary tarball-style install: `_get`, `_listen`, setup code create/show/reset (conf edited in place), key, version, status, doctor with a missing, failing and fake `doctor.lua`. |
| `packaging_test.lua` | Airtel tarball scripts rendered byte-identical (md5 pinned), generic tarball scripts valid and Airtel-free, renderer errors, package files' syntax, Makefile/files consistency, default UCI config, index stamping, the CGI entry. |
| `rename_test.lua` | `rename-from-netdash.sh` on a fake root: `--check`, a failed precondition, migrate, automatic rollback, manual rollback, `cf-dns.sh` path handling. |

Package build and install tests are outside `tests/run.lua` (they need the SDK images and procd): `dev/build-packages.sh` then `dev/smoke-packages.sh --tarball`.

Regenerating golden files is only for a fixture change (`lua tests/golden/make.lua` in an image);
they come from `tests/legacy/collector_v1.lua`, the collector at commit 43e09cc.

## Fixture provenance

Full table in `tests/fixtures/README.md`. In short: `airtel/` is built by
`dev/fixtures/gen_airtel.py` from output captured read-only on 2026-12-05 during the original
install, anonymised (MACs `02:00:5e:...`, documentation address ranges, `ExampleNet-*` SSIDs, fake
secrets); the pstore panic and `rebootHistory` are real apart from redacted addresses, most counters
are synthetic. `generic-synthetic/` is synthetic (`gen_generic.py`). `container-*` are real captures
of the two test images. A real capture of the Airtel router (`dev/capture-fixtures.sh` +
`dev/redact-fixture.lua`) is still to be done when the owner is home.

## Gotchas

- Lua 5.1 table layout depends on insertion order, and a `nil` field in a constructor still
  claims a slot. `luci.jsonc` emits keys in table order, so moving a field, or building a table
  field by field instead of with one constructor, changes the JSON bytes. Copy constructors as
  they are.
- Busybox `sleep` takes whole seconds only. `lua -e '...' arg` treats `arg` as a script name; pass
  values through the environment.
- `sys.sh` drops stderr; use `sys.run` when the command handles its own redirection (`2>&1`).
