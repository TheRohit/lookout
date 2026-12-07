# Developer notes

Where the code is after phases 0 to 3 of `docs/plan-generic-openwrt.md`, what each module
exposes, where the next phases plug in, and how to test. The plan is the design; this file is
the map of what exists.

## State of the refactor

| Phase | What exists |
|---|---|
| 0 | `tests/run.lua`, replay fixtures (`tests/fixtures/`), golden v1 output of the pre-refactor collector (`tests/golden/airtel/`), `dev/test.sh` (two OpenWrt containers) |
| 1 | `sys.lua`, `config.lua`, profiles, Airtel vendor modules; `netdash` renamed to `lookout` everywhere; `rename-from-netdash.sh` (one-time Airtel migration, with rollback; deploy batched with phase 3) |
| 2 | The collector split into `probes/`, `analytics/`, `sync/queue.lua` and `v1.lua`; `lookoutd.lua` is the main loop only. Output is still v1, byte-identical to the golden files. |
| 3 | Probes behind `detect(ctx)`/`new(ctx)` (plan section 4), `caps.lua` (probe selection, `caps`), `doctor.lua` (+ `doctor_text.lua`), `normalize.lua`: the collector writes **schema v2** (`docs/schema.md`, `docs/schema/state.v2.schema.json`). `api.lua` serves v2 on `op=state`, v1 built from v2 on `op=state&v=1` (byte-identical to the golden files), `doctor.json` on `op=doctor`. Per-device site lists are a config switch (`per_device_domains`, off by default, on in the Airtel profile). |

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
| `api.lua` | The JSON API (CGI style; `httpd.lua` runs it in-process). Uses `sys` and `config.load{quick=true}`. `op=state` (v2 + `you` object), `op=state&v=1` (v1 via `v1.from_v2`, `you` string), `op=doctor`. Actions (Wi-Fi station, ad block, block/unblock) go through the probe named in `doctor.json` (`probe(dom)`, else the profile pin, else `caps.FALLBACK`). |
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
| `normalize.lua` | `build(L, x)` -> the schema v2 table (`SCHEMA = 2`, `truthy(v)`). `x = { t, interval_s, up_s, cpu_pct, sample, stations, topo, dns_status, ... }` from `lookoutd.step()`. |
| `caps.lua` | `DOMAINS`, `CANDIDATES`, `COMPANIONS`, `FALLBACK`, `FEATURES`, `load(name)`, `select(ctx)` -> chosen, detections, names; `reduce(report)` -> the v2 `caps` object. |
| `doctor.lua` | `run(ctx)` -> report, probes; `identity(cfg, system_probe)`; `text(report)` (terminal rendering). Never calls `sys.exec`. `doctor_text.lua`: `TEXT[id][why]` = `{ summary, fix }`, `AFFECTS`, `say(id, why, arg)`. |
| `v1.lua` | `from_v2(doc)` -> the v1 document for `op=state&v=1`. Every object is rebuilt with the v1 constructors (or assignment sequences) so the JSON bytes match the pre-refactor collector. Remove with phase 4. |
| `sync/queue.lua` | `init(L)`, `SYNC`, `QDIR`, `uprow(table, ...)`, `pending()`, `spill()`, `flush()`, `sq(v)` |

### `lib/lookout/probes/` (read the system; no history, no JSON)

Every module has `M.SRC`, `M.DOMAIN`, `M.detect(ctx) -> score, why` and `M.new(ctx) -> object`
(plan section 4; deviations in `docs/schema.md`). `ctx = { cfg, vcall, vendor, base, scriptenv,
probes }`; `probes` holds the probes already chosen for earlier domains (`adblock_hosts` looks at
`probes.dns`). `caps.select` picks one per domain; `lookoutd.lua` keeps them in `L.probes` and
never re-selects during a run. The old plain functions and parsers stay (parsers_test pins them).

| Module | Object methods | detect |
|---|---|---|
| `system_proc` | `board()`, `sample()` -> `{cpu_total, cpu_idle, mem_total, mem_avail (bytes), load1, uptime, temp_c}`, `storage(paths)` (bytes) | `/proc/stat` |
| `net_proc` | `counters()` -> `{[ifname] = {rx_bytes, tx_bytes, rx_packets, tx_packets}}`, `topology()` -> `{wan, segments}`, `ping(host)` | `/proc/net/dev` |
| `wifi_iw` | `radios()` (plan shape; band strings), `raw()`, `stations()` (keys in `iw` order; rates bit/s), `station(mac)`, `kick(mac)`; `RETRIES = true` | an interface answers `iw dev X info` |
| `hosts_neigh` | `neighbours{family, ifname}`, `leases()` (`/etc/hosts`), `ports()` -> nil, "no_fdb" | `/proc/net/arp` |
| `flows_procfs` | `scan(fn{proto, src, sport, dst, dport, bytes_out, bytes_in, offloaded})`, `limits()`, `offload()`, `host_bytes()` -> nil | conntrack readable |
| `dns_dnsmasq` | `poll()` -> events (`parse_line`), `seed()`, `status()`, `setup()` | `dns.log` 10, dnsmasq binary 5 |
| `dns_none` | `poll()`, `seed()` -> `{}`, `status()` | always 1 (`no_dns_source`) |
| `adblock_hosts` | `status()`, `set(on)`, `update()`, `allow(domain, yes)` (all through `adblock.sh`) | DNS probe is dnsmasq |
| `fw_iptables` | `sync(macs)`, `block(mac)`, `unblock(mac)` | an `iptables` binary |
| `crash_pstore` | `reboots(since)` (vendor `reboots` hook), `last_crash()`, `klog(msg)` -> keep, disconnect | dump present 10, pstore 8/5 |

Phase 5 drops new files next to these; `caps.CANDIDATES` already names them and skips the ones
that do not exist yet.

### `lib/lookout/analytics/` (keep the state)

System reads go through `probes/`. What is left of `sys` here is file I/O on lookout's own files,
`mkdir`, and starting helpers in the background (`adblock.sh`, the geoprobe job, `turso-send.sh`).

All have `init(L)` unless noted. `L` is the table `lookoutd.lua` builds: `cfg`, `P` (hist.json),
`names`, `blocked`, `ip2mac`, `mac2ip`, `ip2name`, `v6map`, `rad`, `prev`, `live`, `lat`,
`isp_peer`, `tickn`, `rsys`, `vcall`, `SCRIPTENV`, and since phase 3 `probes` (domain -> probe
object), `report` (last doctor report), `caps`, `board`, `perdom` (per-device site lists on),
`v6nb` (IPv6 neighbour -> IPv4), `VENDOR`. Values that are *replaced* during a run live in
`L` (or as a field of their module, like `history.minute`, `days.DAY`, `adblock.ab`) so every
module sees the current one; tables that are only changed are captured once.

| Module | Public | Was (pre-split collector) |
|---|---|---|
| `apps.lua` (no init) | `APPMAP`, `appof(domain)`, `background(domain)`, `SYSTEM` | APPMAP, appof, background, `dns.sys` |
| `dnsstate.lua` | `dns` (with `dns.put`, `dns.name`), `read()` (consumes `dns:poll()` events), `seed()` (`dns:seed()`), `decay()`; per-device domains only when `L.perdom` | DNS log section |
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
| `adblock.lua` | `tick(t)`, `ab`, `st` (probe status) | adblock_tick |
| `router.lua` | `step(st, ctot, cidle, mt, ma, up_s)` -> cpu_pct, uptime | sys_step |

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

### Phase 4: UI on v2

- Read `docs/schema.md` (its "Deviations from the plan" first) and validate against
  `docs/schema/state.v2.schema.json`. `tests/golden/airtel-v2/` has real v2 documents for
  fixtures in UI tests.
- Until the UI moves, it must ask for `op=state&v=1`; remove `lib/lookout/v1.lua`, the `v=1`
  branch in `api.lua` and the v1 half of `golden_test.lua` afterwards.
- `caps.<feature>.ok/why` decide what the UI shows; `devices[].link.type` can be `unknown`.

### Phase 5: generic probes

New files next to the current ones (`system_ubus`, `net_ubus`, `wifi_hostapd`, `wifi_iwinfo`,
`hosts_leases`, `hosts_fdb`, `fw_nft`), selected by `caps.lua`. Nothing in `analytics/` names an
interface or a firmware path: interface names, the LAN pattern and the router address come from
`cfg` (`cfg.wan`, `cfg.lan`, `cfg.lan4`, `cfg.lan_ip`, `cfg.wifi`), and the kernel-line filter
from `cfg.quirks`. `config.detect_wan/lan/wifi` already use ubus with a `/proc`/`ip` fallback.

### Phase 6: packaging

- `lookout doctor`: do what `tests/harness/doctor.lua` does (config load, vendor modules,
  `doctor.run(ctx)`, then `doctor.text(report)` or the JSON).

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
  outside the Airtel profile/vendor files, and on OS access outside `sys.lua`/`replay.lua`.

| Test file | Covers |
|---|---|
| `golden_test.lua` | `lookoutd.lua` (profile pinned and auto-detected, oneshot and 9-tick loop) and the `collector.lua` shim against `tests/golden/airtel/`: the v1 document built from the v2 output (`tests/lib/golden2.lua`), every file written, every command run; the v2 document against `tests/golden/airtel-v2/<mode>/`, and the doctor report against `tests/golden/airtel-v2/doctor.json`. `NORM` lists the deliberate differences (`NETDASH_BLOCK` -> `LOOKOUT_BLOCK`, `LOOKOUT_RUN=` before helper scripts when the run dir is not the default). |
| `globals_test.lua` | No Lua file under `router/` reads an unknown global or writes any global (`luac -l`). Catches typos on code paths the fixtures never reach. |
| `parsers_test.lua` | Every probe parser, `apps`, the DNS answer map, mDNS answers, pstore dumps, the Airtel reboot-log and ccctest parsers, history bar roll-over. |
| `config_test.lua`, `sys_test.lua` | Config precedence and detection; replay, clock, accounting. |
| `generic_smoke_test.lua` | `lookoutd.lua` oneshot on the synthetic stock-OpenWrt fixture: v2 shape, no per-device domains by default, v1 built from it. |
| `api_test.lua` | Cookie rename shim (`nd_key` -> `lookout_key`); `op=state` (v2 + `you`), `op=state&v=1` byte-identical to golden v1, `op=doctor`. |
| `probes_test.lua` | Probe modules' interface, `caps.select` on both fixtures (auto, fallback, config pin), method shapes, `dns_dnsmasq.parse_line` kinds. |
| `doctor_test.lua` | Doctor report on both fixtures (statuses, check ids, profile confidence, fix commands), `caps.reduce`, text rendering. |
| `schema_test.lua` | The JSON Schema against the golden v2 documents and a generic run; the validator rejects broken documents. |
| `rename_test.lua` | `rename-from-netdash.sh` on a fake root: `--check`, a failed precondition, migrate, automatic rollback, manual rollback, `cf-dns.sh` path handling. |

Regenerating golden files is only for a fixture change (`lua tests/golden/make.lua` in an image);
they come from `tests/legacy/collector_v1.lua`, the collector at commit 43e09cc. The v2 golden
files come from the current code (`lua tests/golden/make_v2.lua` in an image, temp paths written
as `$BASE`/`$RUN`); regenerate them only for an intended v2 change and review the diff.

The golden runs need the fixtures' `turso.env` files (git-ignored: fake secrets, but the
pattern is ignored everywhere). Without them sync is "not configured" and the golden tests fail.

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
- `luci.jsonc` parse followed by stringify is not byte-stable (a parsed object's key order is
  the hash order of the new table). `v1.from_v2` therefore rebuilds every object with the
  original constructors instead of copying parsed tables.
- Lookout writes nothing in replay that the pre-refactor collector did not: `doctor.json` is
  skipped in one-shot and replay runs, like `config.json`.
