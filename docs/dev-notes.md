# Developer notes

Where the code is after phases 0 to 2 and 4 of `docs/plan-generic-openwrt.md`, what each module
exposes, where the next phases plug in, and how to test. The plan is the design; this file is
the map of what exists.

## State of the refactor

| Phase | What exists |
|---|---|
| 0 | `tests/run.lua`, replay fixtures (`tests/fixtures/`), golden v1 output of the pre-refactor collector (`tests/golden/airtel/`), `dev/test.sh` (two OpenWrt containers) |
| 1 | `sys.lua`, `config.lua`, profiles, Airtel vendor modules; `netdash` renamed to `lookout` everywhere; `rename-from-netdash.sh` (one-time Airtel migration, with rollback; deploy batched with phase 3) |
| 2 | The collector split into `probes/`, `analytics/`, `sync/queue.lua` and `v1.lua`; `lookoutd.lua` is the main loop only. Output is still v1, byte-identical to the golden files. |
| 4 | UI on schema v2: `router/www/model.js` is the only reader of `op=state` (it also upgrades a v1 document, so the static files can ship before the backend). Views follow `caps`, take the ISP from `wan.isp`, list wired hosts, show the `health[]` banner, and fall back to coloured initials without `icons.js`. `docs/schema/state-v2.json` and `dev/check-schema.py`; `dev/mock.py` serves v2 with capability switches. |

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
| `adblock.sh`, `turso-send.sh` | Helpers. Paths from `LOOKOUT_BASE` / `LOOKOUT_DATA` / `LOOKOUT_RUN` (lookoutd passes them when they are not the defaults: `SCRIPTENV`). |

### `lib/lookout/` core

| Module | Public |
|---|---|
| `sys.lua` | The only module that touches the OS (`nixio`, `luci.jsonc`, `io.open/popen`, `os.execute`). `setup{own, replay, trace, clock}`, `add_own(name, dir)`; clock `now time date(fmt,t) mktime sleep`; files `open readf writef appendf touch exists remove rename stat lstat age ls dirkb mkdir loadjson`; processes `sh` (adds `2>/dev/null`) `run exec kill getpid`; `kmsg udp on_sleep`; `ubus(obj, method, args) uci_show(config) getenv`; `json.parse/stringify`; write accounting `writes written writes_day`. `check-names.sh` fails the build if anything else under `lib/`, `lookoutd.lua` or `api.lua` calls the OS. |
| `replay.lua` | The replay backend behind `sys` (fixture files, mangled command names, frames, frozen clock, exec trace). |
| `config.lua` | `load{base, quick}` -> `cfg` (env -> UCI -> `<base>/lookout.conf` -> profile -> auto-detect -> defaults, with `cfg.src[key]` saying where each value came from); `public(cfg)`; `PROFILES DEFAULTS parse_conf parse_uci_show profile detect_profile detect_wan detect_lan detect_wifi lan_pattern`. |
| `profiles/generic.lua`, `profiles/airtel_aot5222zy.lua` | Values, `board`, `quirks` (`flow_bytes`, `hostname_ignore`, `klog_keep`, `klog_drop`), `vendor` (module list). |
| `vendor/airtel/` | `sshguard` (`init tick parse_ccc listening`), `rebootlog` (`init parse reboots REASONS`), `klog` (`crash_where disconnect_mac`), `cf-dns.sh`, `tarball/` (install, start, stop, uninstall, `lookout.conf`, `rename-from-netdash.sh`). Hooks are called through `vcall(name, ...)`: the first non-nil answer wins. |
| `util.lua` | `ring(t, v, n)`, `r1(x)`, `r2(x)`, `full6(addr)` |
| `v1.lua` | `build(L, x)` -> the v1 `state.json` table. The constructor is copied verbatim: key order and nil-valued keys decide the JSON byte order. |
| `sync/queue.lua` | `init(L)`, `SYNC`, `QDIR`, `uprow(table, ...)`, `pending()`, `spill()`, `flush()`, `sq(v)` |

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

### Phase 6: packaging

- `build.sh [airtel-aot5222zy|generic]` stages `router/` and, for Airtel, copies
  `vendor/airtel/tarball/*` to the bundle root. The plan's `packaging/tarball/` and
  `packaging/openwrt/` do not exist yet: phase 6 parameterises the tarball scripts and adds the
  Makefile / init script / UCI defaults. On a package install `BASE` would be `/usr/lib/lookout`,
  run dir `/var/run/lookout`, data dir from UCI; all are config values already.
- `httpd.lua` is only for the tarball install (uhttpd on packages).
- `lib/lookout/replay.lua` ships in the bundle (small; only loaded when `LOOKOUT_REPLAY` is set).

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
- `dev/check-names.sh` (run by `dev/test.sh`) fails on the old name, on Airtel-only strings
  outside the Airtel profile/vendor files (and anywhere in `router/www/` except `icons.js`), and
  on OS access outside `sys.lua`/`replay.lua`.
- `dev/check-schema.py` (run by `dev/test.sh`, on the host) validates `dev/fixture.json` and
  `dev/mock.py`'s state in every switch combination against `docs/schema/state-v2.json`; give it
  file names to check other documents (replay output). Uses `jsonschema` when installed.

UI on the Mac: `python3 dev/mock.py [port] [switches]` (default 8765, key `devkey`). The switches
(`--device generic`, `--no-wifi`, `--wired-only`, `--no-dns`, `--no-flows`, `--no-adblock`,
`--adguard`, `--no-geo`, `--no-icons`, `--sites`, `--health`, `--empty`, ...) are listed in its
docstring; each turns off one capability so its unavailable state can be checked.
`dev/shoot.sh <url> <outdir> [prefix] [views...]` screenshots views in both themes at 1440 px and
390 px (needs `agent-browser`).

| Test file | Covers |
|---|---|
| `golden_test.lua` | `lookoutd.lua` (profile pinned and auto-detected, oneshot and 9-tick loop) and the `collector.lua` shim against `tests/golden/airtel/`: state document, every file written, every command run. `NORM` lists the deliberate differences (`NETDASH_BLOCK` -> `LOOKOUT_BLOCK`, `LOOKOUT_RUN=` before helper scripts when the run dir is not the default). |
| `globals_test.lua` | No Lua file under `router/` reads an unknown global or writes any global (`luac -l`). Catches typos on code paths the fixtures never reach. |
| `parsers_test.lua` | Every probe parser, `apps`, the DNS answer map, mDNS answers, pstore dumps, the Airtel reboot-log and ccctest parsers, history bar roll-over. |
| `config_test.lua`, `sys_test.lua` | Config precedence and detection; replay, clock, accounting. |
| `generic_smoke_test.lua` | `lookoutd.lua` oneshot on the synthetic stock-OpenWrt fixture. |
| `api_test.lua` | Cookie rename shim (`nd_key` -> `lookout_key`). |
| `rename_test.lua` | `rename-from-netdash.sh` on a fake root: `--check`, a failed precondition, migrate, automatic rollback, manual rollback, `cf-dns.sh` path handling. |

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
