# Developer notes

Where the code is after phases 0 to 5 of `docs/plan-generic-openwrt.md`, what each module
exposes, where the next phases plug in, and how to test. The plan is the design; this file is
the map of what exists.

## State of the refactor

| Phase | What exists |
|---|---|
| 0 | `tests/run.lua`, replay fixtures (`tests/fixtures/`), golden v1 output of the pre-refactor collector (`tests/golden/airtel/`), `dev/test.sh` (two OpenWrt containers) |
| 1 | `sys.lua`, `config.lua`, profiles, Airtel vendor modules; `netdash` renamed to `lookout` everywhere; `rename-from-netdash.sh` (one-time Airtel migration, with rollback; deploy batched with phase 3) |
| 2 | The collector split into `probes/`, `analytics/`, `sync/queue.lua` and `v1.lua`; `lookoutd.lua` is the main loop only. Output is still v1, byte-identical to the golden files. |
| 3 | Probes behind `detect(ctx)`/`new(ctx)` (plan section 4), `caps.lua` (probe selection, `caps`), `doctor.lua` (+ `doctor_text.lua`), `normalize.lua`: the collector writes **schema v2** (`docs/schema.md`, `docs/schema/state.v2.schema.json`). `api.lua` serves v2 on `op=state`, v1 built from v2 on `op=state&v=1` (byte-identical to the golden files), `doctor.json` on `op=doctor`. Per-device site lists are a config switch (`per_device_domains`, off by default, on in the Airtel profile). |
| 4 | UI on schema v2: `router/www/model.js` is the only reader of `op=state` (it also upgrades a v1 document, so the static files can ship before the backend). Views follow `caps`, take the ISP from `wan.isp`, list wired hosts, show the `health[]` banner, and fall back to coloured initials without `icons.js`. `dev/check-schema.py` validates against `docs/schema/state.v2.schema.json` (the stricter phase 4 draft `state-v2.json` was folded into it and removed); `dev/mock.py` serves v2 with capability switches. |
| 5 | Stock-OpenWrt probes (ubus, hostapd, fw4/nft, DHCP leases, bridge FDB, dnsmasq UCI, storage candidates, ramoops). Integrated with phase 3: `caps.select` is the only selector, every probe has `SRC`/`DOMAIN`, lookoutd and `normalize.lua` read radios, stations, topology/WANs, leases, FDB ports (wired devices), offload, storage and crash through the chosen probes. `op=features` switches `per_device_domains` at run time. See "Integration notes". |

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
| `api.lua` | The JSON API (CGI style; `httpd.lua` runs it in-process). Uses `sys` and `config.load{quick=true}`. `op=state` (v2 + `you` object), `op=state&v=1` (v1 via `v1.from_v2`, `you` string), `op=doctor`, `op=features` (POST, key-authenticated like the other writes; `{"per_device_domains": true}` -> `config.set_feature`, then `<run>/reload` so lookoutd applies it on its next tick). Actions (Wi-Fi station, ad block, block/unblock) go through the probe named in `doctor.json` (`probe(dom)`, else the profile pin, else `caps.FALLBACK`). |
| `httpd.lua` | `tcpsvd` per-connection handler (vendor installs only). Still uses nixio directly: it is a standalone program and phase 6 replaces it with uhttpd on generic OpenWrt. |
| `probe.lua` | One-shot HTTP probe for the data map (`geoprobe.lua` starts it in the background). Standalone, nixio. |
| `adblock.sh`, `turso-send.sh` | Helpers. Paths from `LOOKOUT_BASE` / `LOOKOUT_DATA` / `LOOKOUT_RUN` (lookoutd passes them when they are not the defaults: `SCRIPTENV`). |

### `lib/lookout/` core

| Module | Public |
|---|---|
| `sys.lua` | The only module that touches the OS (`nixio`, `luci.jsonc`, `io.open/popen`, `os.execute`). `setup{own, replay, trace, clock}`, `add_own(name, dir)`; clock `now time date(fmt,t) mktime sleep`; files `open readf writef appendf touch exists remove rename stat lstat age ls dirkb mkdir loadjson`; processes `sh` (adds `2>/dev/null`) `run exec kill getpid`; `kmsg udp on_sleep`; `ubus(obj, method, args) uci_show(config) getenv`; `json.parse/stringify`; write accounting `writes written writes_day`. `check-names.sh` fails the build if anything else under `lib/`, `lookoutd.lua` or `api.lua` calls the OS. |
| `replay.lua` | The replay backend behind `sys` (fixture files, mangled command names, frames, frozen clock, exec trace). |
| `config.lua` | `load{base, quick}` -> `cfg` (env -> UCI -> `<base>/lookout.conf` -> profile -> auto-detect -> defaults, with `cfg.src[key]` saying where each value came from); `public(cfg)`; `PROFILES DEFAULTS parse_conf parse_uci_show profile detect_profile detect_wan detect_lan detect_wifi lan_pattern`; run-time switches `FEATURES` (name -> type), `read_features(base)`, `set_feature(base, key, value)` (UCI `lookout.features` when `/etc/config/lookout` exists, else a `config features` section in `<base>/lookout.conf`, edited by `conf_set`). |
| `profiles/generic.lua`, `profiles/airtel_aot5222zy.lua` | Values, `board`, `quirks` (`flow_bytes`, `hostname_ignore`, `klog_keep`, `klog_drop`), `vendor` (module list). |
| `vendor/airtel/` | `sshguard` (`init tick parse_ccc listening`), `rebootlog` (`init parse reboots REASONS`), `klog` (`crash_where disconnect_mac`), `cf-dns.sh`, `tarball/` (install, start, stop, uninstall, `lookout.conf`, `rename-from-netdash.sh`). Hooks are called through `vcall(name, ...)`: the first non-nil answer wins. |
| `util.lua` | `ring(t, v, n)`, `r1(x)`, `r2(x)`, `full6(addr)` |
| `normalize.lua` | `build(L, x)` -> the schema v2 table (`SCHEMA = 2`, `truthy(v)`). `x = { t, interval_s, up_s, cpu_pct, sample, stations, topo, dns_status, ports, portmeta, port_rates, ... }` from `lookoutd.step()`. Segments, `wan.kind`/`gateway`, `wans` (more than one WAN), wired devices from FDB ports, `data_tier` from the storage candidates, `features`. |
| `caps.lua` | `DOMAINS`, `CANDIDATES`, `FALLBACK`, `FEATURES`, `load(name)`, `select(ctx, opts)` -> chosen, detections, names (the only probe selector; see "Probe selection"); `reduce(report)` -> the v2 `caps` object. |
| `doctor.lua` | `run(ctx)` -> report, probes; `identity(cfg, system_probe)`; `text(report)` (terminal rendering). Never calls `sys.exec`. `doctor_text.lua`: `TEXT[id][why]` = `{ summary, fix }`, `AFFECTS`, `say(id, why, arg)`. |
| `v1.lua` | `from_v2(doc)` -> the v1 document for `op=state&v=1`. Every object is rebuilt with the v1 constructors (or assignment sequences) so the JSON bytes match the pre-refactor collector. Remove with phase 4. |
| `sync/queue.lua` | `init(L)`, `SYNC`, `QDIR`, `uprow(table, ...)`, `pending()`, `spill()`, `flush()`, `sq(v)` |

### `lib/lookout/probes/` (read the system; no history, no JSON)

Every module has `M.SRC` (what `caps.<feature>.src` shows), `M.DOMAIN`, `M.detect(ctx) -> score,
why` and `M.new(ctx) -> object` (plan section 4; deviations in `docs/schema.md`). `ctx = { cfg,
vcall, vendor, base, scriptenv, probes }`; `probes` holds the probes already chosen for earlier
domains (`hosts_fdb` asks `probes.net` for bridges, `adblock_hosts` looks at `probes.dns`,
`dns_dnsmasq` asks `probes.dns_setup` for the log path). `caps.select` picks one per domain;
`lookoutd.lua` keeps them in `L.probes` and never re-selects during a run. The old plain functions
and parsers stay (parsers_test pins them).

| Domain | Candidates, best first (fallback) | Object methods lookoutd uses |
|---|---|---|
| system | `system_ubus`, `system_proc` (fallback) | `board()`, `sample()` -> `{cpu_total, cpu_idle, mem_total, mem_avail (bytes), load1, uptime, temp_c}`, `storage(paths)` |
| net | `net_ubus`, `net_proc` (fallback) | `counters()` -> `{[ifname] = {rx_bytes, tx_bytes, rx_packets, tx_packets}}`, `topology()` -> `{mode, wan, wans, segments, ...}` (`net_ubus` caches it for `TTL` s; `read_topology()` always reads), `ping(host)` |
| wifi | `wifi_hostapd`, `wifi_iwinfo` (not written), `wifi_iw` (fallback) | `radios()` (`id`, band strings, `bss[]`), `stations()` (`[mac] = {ifname, radio, band, channel, signal, rates bit/s, ...}`), `station(mac)`, `kick(mac)`; `RETRIES = true` when retries are counted |
| hosts | `hosts_neigh` (fallback) | `neighbours{family, ifname}`, and through `caps.select`'s composition `leases()` and `ports()` |
| leases | `hosts_leases` | `leases()` -> `{ {mac, ip, hostname, expires, family, ...} }` (dnsmasq/odhcpd) |
| ports | `hosts_fdb` | `ports()` -> `{[mac] = port}`, `{bridges, src, dsa, wired_ports, wifi = {[port] = true}}` |
| flows | `flows_procfs` (fallback), `flows_nlbwmon` (not written) | `scan(fn)`, `limits()`, `offload()`, `host_bytes()` |
| dns_setup | `dnsmasq_uci` | `status()`, `instances()`, `setup(on)` (returns commands, runs nothing), `log_path()` |
| dns | `dns_adguard` (not written), `dns_dnsmasq`, `dns_none` (fallback) | `poll()` -> events, `seed()`, `status()`, `setup()` |
| adblock | `adblock_adguard` (not written), `adblock_hosts` (fallback) | `status()`, `set(on)`, `update()`, `allow(domain, yes)` |
| fw | `fw_nft`, `fw_iptables` (fallback) | `sync(macs)`, `block(mac)`, `unblock(mac)`; `fw_nft` also `offload()`, `list()`, `status()` |
| crash | `crash_ramoops`, `crash_pstore` (fallback) | `reboots(since)`, `last_crash()`, `klog(msg)` -> keep, disconnect, `dump()` |
| storage | `storage` | `candidates()` (best first), `write_test(dir)` |

Candidates that do not exist yet are skipped (`caps.load` returns nil). The plain phase 2
functions are still in the same files: `system_proc.cpu/meminfo/df/rss/uptime/loadavg`,
`net_proc.netdev/peer/addr`, `wifi_iw.parse_info/parse_stations`, `hosts_neigh.parse_*`,
`flows_procfs.each/parse`, `dns_dnsmasq.init(cfg, path)/read/each_line`,
`crash_pstore.last_crash(text)/signature`. `probes/putil.lua` holds shared pure helpers.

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

Done and integrated; see "Phase 5 probes" and "Integration notes" below. Still to write:
`wifi_iwinfo`, `flows_nlbwmon`, `dns_adguard`, `adblock_adguard` (already listed in
`caps.CANDIDATES`, skipped while missing).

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

## Phase 5 probes

Probes for stock OpenWrt 24.10 / 25.12 in `router/lib/lookout/probes/`, in the plan section 4
shape: `M.SRC`, `M.DOMAIN`, `M.detect(ctx) -> score, why` and `M.new(ctx) -> object`. Each keeps
its parsers pure (`M.parse_*`, `M.build`, ...) and does all I/O through `sys.lua` (ubus and uci
by shell-out, `sys.sh`, `sys.readf`, `sys.statvfs`), so it runs in replay. `ctx = { cfg, sys,
probes }`; every module also works with `ctx = {}`. Scores: 85 hostapd, 80 ubus/fw4, 70 UCI or
lease files, 60 weaker evidence, 50 always-there fallback, 0 not usable.
Units follow the plan schema: bytes, bits/s, seconds, Unix time, band `"2.4" | "5" | "6"`, unknown = nil.

### Probe selection: `caps.select`

```lua
local CAPS = require "lookout.caps"
local chosen, detections, names = CAPS.select({ cfg = cfg, vcall = vcall })   -- chosen.net, chosen.wifi, ...
```

- Domains in order (`CAPS.DOMAINS`): `system net wifi hosts leases ports flows dns_setup dns
  adblock fw crash storage`; candidates per domain in `CAPS.CANDIDATES` (table above).
- A pin wins whatever its score if it loads and `new()` succeeds. Pins come from `opts.pins`,
  else `cfg.probe_<domain>`, else `cfg.probes`, else the profile's `P.probes`
  (`{ [domain] = name }`). Pin `"none"` switches an optional domain off (detection
  `why = "disabled"`); a pinned module that is missing gets `why = "not_installed"`.
- Otherwise the highest score > 0 wins; ties go to the earlier candidate. Core domains with
  nothing usable get their `FALLBACK`. `detect`/`new` errors are caught (`error` on the
  detection); if `new()` fails the next candidate is tried.
- The chosen object is stamped with `SRC`, `DOMAIN`, `NAME`, `SCORE`, `WHY`, `RETRIES`.
  `ctx.probes` fills as domains are chosen. The hosts object is composed with the leases and
  ports probes (`leases()` from both, `ports()` from `hosts_fdb`), so each source can fail on its own.
- `detections` = `{ {domain, name, score, why, pinned, chosen, error} }`, every candidate that
  loaded: what `doctor.json` lists and `caps.reduce` reads.

### Modules: detect() and exact return shapes

| Module (domain) | detect() |
|---|---|
| `system_ubus` (system) | 80 when `ubus call system board` returns a table with `release`, else 0 |
| `net_ubus` (net) | 80 when `network.interface dump` returns `interface`, else 0 |
| `wifi_hostapd` (wifi) | 85 when `ubus list` has `hostapd.<ifname>` objects, else 0 |
| `hosts_leases` (leases) | 70 dnsmasq lease file (path from UCI, default `/tmp/dhcp.leases`) or odhcpd `dhcp` ubus object; 60 only the odhcpd state file; else 0 |
| `hosts_fdb` (ports) | 60 when a bridge answers `bridge fdb show br <br>` or `brctl showmacs <br>` with entries, else 0 |
| `fw_nft` (fw) | 0 without `/usr/sbin/nft`; 80 when `nft list tables` has `table inet fw4`; else 60 |
| `dnsmasq_uci` (dns_setup) | 70 when `uci show dhcp` has a `dnsmasq` section, else 0 |
| `storage` (storage) | 50 when `/proc/mounts` is readable |
| `crash_ramoops` (crash) | 70 pstore records present; 60 pstore mounted but empty; else 0 |

```
system_ubus  sys_p:board()  -> { model, board_name, vendor, firmware, openwrt, target, soc, kernel, hostname, rootfs }
                 vendor = board_name before the comma; soc from /proc/device-tree/compatible ("MediaTek MT7986A"),
                 else `system` from /proc/cpuinfo via ubus
             sys_p:sample() -> { cpu_total, cpu_idle, mem_total, mem_avail, load1, uptime, temp_c }
                 jiffies (/proc/stat), bytes (memory.available), load[1]/65536 rounded to 0.01, s, max thermal zone °C or nil
             sys_p:storage(paths) -> { [path] = { total, used, free } }      bytes, via sys.statvfs

net_ubus     net_p:topology() -> { mode, why, wan, wans, uplink, segments }
                 mode "router" | "ap"; why nil | "wan_down" | "via_lan" | "no_wan"
                 wan = copy of wans[1] (nil in AP mode); uplink = AP mode: LAN interface with the default route
               <wan> = { id, ifname, l3_ifname, phys_ifname, proto, kind, vlan, up, since, ip4, mask4, ip6, prefix6,
                         gateway, gateway6, peer, dns = {}, metric, zone, id6, primary }
                 kind "pppoe" | "dhcp" | "static" | "vlan" | "mobile" | "usb" | "wifi" | "tunnel" | "dhcpv6" | <proto>
               <segment> = { id, ifname, role, zone, up, ip4, mask4, cidr4, ip6, prefixes6 = {}, dhcp, bridge, members }
                 role "lan" | "guest" | "vpn" | <zone>; order lan, guest, others, vpn
             net_p:counters() -> { [ifname] = { rx_bytes, tx_bytes, rx_packets, tx_packets } }

wifi_hostapd wifi_p:radios() -> { { id, phy, band, channel, freq_mhz, width_mhz, txpower_dbm, noise_dbm, standard, up,
                                    bss = { { ifname, ssid, bssid, segment, hidden, mld } } } }
             wifi_p:stations() -> { [mac] = { ifname, radio, ssid, band, signal, signal_avg, noise, rx_bytes, tx_bytes,
                 rx_packets, tx_packets, tx_retries, tx_failed, rx_rate, tx_rate, inactive_ms, connected_s, standard, nss,
                 airtime_rx_us, airtime_tx_us, src, links } }
                 bytes at the AP (rx = from the station); rates bits/s (hostapd kbit/s ×1000);
                 src "hostapd+iw" | "hostapd" | "iw"; links (MLO) = { { band, signal, rx_rate, tx_rate } } | nil
             wifi_p:station(mac) -> one entry;  wifi_p:kick(mac) -> true | nil, reason   (hostapd del_client, deauth, ban 0)

hosts_leases leases_p:leases() -> { { mac, ip, hostname, expires, duid, iaid, family, ifname, source, clientid } }
                 family 4 | 6; expires Unix time, nil = infinite/static; mac nil for DUID-UUID / DUID-EN;
                 source "dnsmasq" | "odhcpd" | "static"

hosts_fdb    fdb_p:ports() -> { [mac] = port_ifname }, { bridges = {}, src = "bridge" | "brctl", dsa = bool, wired_ports = n }

fw_nft       fw_p:sync(macs) | fw_p:block(mac, ips) | fw_p:unblock(mac) -> true | nil, reason
             fw_p:list() -> { mac, ... }
             fw_p:offload() -> { software, hardware, wed, flowtable, devices = {}, uci_software, uci_hardware }
             fw_p:status() -> { fw4, table, count, flush = "conntrack" | nil }

dnsmasq_uci  dnsmasq_p:instances() -> { { section, logqueries, logfacility, logfile, confdir, addnhosts = {}, port,
                                          leasefile, noresolv, servers = {}, interfaces = {} } }
             dnsmasq_p:status() -> { logging, source = "dnsmasq", covers_all_clients, note, running, log_path, port, adblock_listed }
                 note nil | "dns_disabled" | "not_on_port_53" | "logqueries_off" | "logs_to_syslog" | "log_elsewhere"
                      | "not_running" | "no_dnsmasq_config"
             dnsmasq_p:setup(on) -> { changes = { "uci ...", ..., "uci commit dhcp" }, needs_restart = true,
                                      restart = "/etc/init.d/dnsmasq restart" } | nil, "nothing to change"
             dnsmasq_p:log_path() -> path | nil

storage      storage_p:candidates() -> { { path, device, fstype, kind, persistent, rw, total, used, free, at_boot,
                                           suggest, rank, note } }   best first
                 kind "ram" | "flash_nand" | "flash_nor" | "emmc" | "extroot" | "usb" | "usb_fat" | "vendor"
                 note nil | "wiped_on_reboot" | "nor_wear" | "fat_unsafe" | "not_at_boot" | "low_space"
             storage_p:write_test(dir) -> true | nil, reason

crash_ramoops crash_p:records() -> { { name, path, ts, kind, text } }
             crash_p:last_crash() -> { kind, reason, fn, module, arch, text, ts, raw_path } | nil
                 kind "panic" | "oops" | "bug" | "watchdog"; arch "arm64" | "arm" | "mips" | "x86"
             crash_p:reboots(since) -> { { ts, kind = "crash", text } }
             crash_p:klog(msg) -> keep, disconnect, mac
```

`probes/putil.lua` holds the shared pure helpers (`uci`, `find`, `all`, `list`, `mac`, `cidr4`,
`band`, `htwidth`, `htstandard`, `num`, `copy`, `sorted_keys`).

### How the topology is worked out (`net_ubus.build`)

- WAN candidates are the interfaces holding a default route (`0.0.0.0/0` or `::/0` in
  `route`), ranked by the route's metric, else the interface `metric` (netifd route entries
  carry no metric on 24.10/25.12), then IPv4 first, then name.
- An IPv6 sibling (`wan6`, the dynamic `wan_6`) is merged into its IPv4 WAN when it uses the
  same L3 device or an `@alias`. Dynamic children (`wan_4`, `wwan_4`) report the parent's proto.
- A default-route holder in a firewall zone without `masq` is the LAN side. That means AP mode,
  `why = "via_lan"`. Without firewall config, a bridge without a DHCP pool counts as LAN side.
  With no holder: a down interface in the WAN zone gives `wan_down` (still a router), otherwise
  `no_wan` (AP).
- `phys()` goes down `@alias`, `/dev/cdc-wdm*` (uses the L3 device), and VLANs (`type 8021q/8021ad`,
  `devtype vlan`, or a `name.vid` pattern).
- `classify()` checks, in this order:
  1. PPP protos → `pppoe`
  2. `qmi/mbim/ncm/modemmanager/3g/wwan` → `mobile`
  3. tunnels (`wireguard`, `6in4`, `dslite`, `map`, `gre*`, `vti`, `openvpn`, ...) → `tunnel`
  4. a `wwan*` L3 device → `mobile`
  5. `usb*` / `rndis*` → `usb`
  6. `devtype wlan`, `phyN-staN`, or an interface listed as `sta` in `network.wireless` → `wifi`
  7. VLAN + dhcp/static → `vlan`
  8. otherwise the proto
- `network.wireless status` is only asked when a dhcp/static WAN sits on a device that is not
  plainly ethernet/DSA/VLAN/bridge.

### Config (`config.lua`)

- `detect_wan` uses `net_ubus.rank` (falls back to `ip route show default`).
- `detect_lan` prefers the logical `lan`.
- `detect_wifi` keeps only `mode ap` interfaces.
- New: `detect_topology(ifs)`. When step 5 runs (no profile values), it sets these keys
  (`cfg.src[k] = "auto"`):
  - `cfg.topology` (`"router" | "ap"`)
  - `cfg.wan` (primary L3 ifname; unset in AP mode)
  - `cfg.wans` (L3 ifnames, best first, only when more than one)
  - `cfg.uplink` (AP mode)
  - `cfg.lan`, `cfg.lan_ip` and `cfg.lan_mask`, from the first segment with a private address.
- The Airtel profile supplies `wan`/`lan`/`lan_ip`/`wifi`, so it never reaches step 5 and its
  golden output is unchanged.

### `sys.lua` additions

`sys.statvfs(p) -> { total, used, free }` bytes (`free` = available to non-root). In replay it
parses `cmd/df_-k_<path>`. `M.own` now defaults to `{}`, so `sys` works before `setup()`.

### Deviations from the plan (and why)

- `hosts_fdb` returns the MAC→port map even without DSA (plan: nil). A Wi-Fi member port still
  tells wired from wireless. `meta.dsa` says whether per-port numbers mean "switch port".
- Offload state is `fw_nft:offload()`, not on `flows_p`: it comes from fw4's flowtable and UCI
  `firewall.defaults`, which fw_nft reads anyway. `hardware` is true only when the live flowtable
  has `flags offload`. fw4 silently falls back to software when HW offload is unavailable (seen in
  the lab), so UCI alone is not trusted. `wed` is the mt7915e/mt7996e `wed_enable` parameter.
- New domains `leases`, `ports`, `dns_setup` and `storage`. Plan section 4 puts neighbours,
  leases and ports on one `hosts_p`; `caps.select` composes them back into one object, so
  each source can fail on its own.
- `crash_ramoops` is the generic `crash_p`. `crash_pstore` stays for Airtel. `klog()` is the
  generic filter, extended by `cfg.quirks.klog_keep` / `klog_drop`.
- Net topology carries extras beyond the plan: `mode`, `why`, `wans`, `uplink`, `kind`, `vlan`,
  `id6`, `metric`, `zone`, `primary`. Wi-Fi stations add `src`, `airtime_*`, `rx/tx_packets`,
  `links`.
- `dnsmasq_uci` never runs anything. `setup()` returns the `uci` commands and the restart that
  would be needed, so phase 3/4 can ask first. `confdir` for the usual anonymous section is
  `/tmp/dnsmasq.<cfgid>.d`, with the id from `uci -X show dhcp` (`cfg01411c` on stock images).
  It is nil when unknown.
- `fw_nft` uses its own `table inet lookout`, with set `blocked` (`ether_addr`) and a
  `forward` chain at `priority filter - 10` that drops `ether saddr @blocked`. fw4 never flushes
  other tables. `sync()` writes `<run_dir>/fw-block.nft` and loads it atomically
  (`table` / `delete table` / `table {...}`). `block()` also flushes conntrack for the given IPs
  when `/usr/sbin/conntrack` exists.

### Lab and tools

- `dev/fixtures/container-lab.sh [25.12.6 24.10.4]` boots a test image with procd
  (`/sbin/init`, `--cap-add NET_ADMIN --cap-add NET_RAW`). It then runs
  `dev/fixtures/lab-setup.sh`, captures with `dev/capture-fixtures.sh`, and redacts the result
  into `tests/fixtures/generic/container-<ver>`. `dev/fixtures/lab-setup.sh` builds a real
  netifd/fw4/dnsmasq/odhcpd network: two WANs, a VLAN, a guest zone, DHCPv4/v6 clients and a
  lookout block table. dnsmasq is started by hand without ujail, because the jail crash-loops on
  cgroups in Docker.
- `dev/probe-dump.lua [fixture]` runs `caps.select` and every read method, then prints JSON.
  Live inside a container, or in replay on a fixture:
  `docker run --rm -v "$PWD":/src -w /src lookout-test:25.12.6 lua dev/probe-dump.lua tests/fixtures/generic/jio-pppoe`.
- `dev/fixtures/gen_generic_p5.py` writes the synthetic Jio-shaped fixtures, `wan-kinds/` and
  `text/`. Provenance per file: `tests/fixtures/generic/README.md`.
- `dev/capture-fixtures.sh` now also captures:
  - bridge FDB and `brport/port_no`
  - `dhcp ipv4leases`
  - fstab
  - nft tables, flowtables and set
  - `pidof dnsmasq`
  - `uci -X show dhcp` section ids
  - device-tree compatible, thermal zones, WED params, pstore
  - lease files named in UCI
  - `df -k` per mount

  `dev/redact-fixture.lua` also redacts MACs inside client ids and DUID-LL/LLT.

### Not verified on real hardware (check on the Jio JIDU6101)

1. Device and ubus fields:
   - `devtype` of DSA ports (`dsa`?) and of Wi-Fi interfaces (`wlan`?) in `network.device status`.
   - hostapd `get_clients` / `get_status` fields on 25.12: `rate` units, `airtime`, MLO `links`.
   - The dynamic IPv6 child name under PPPoE (`wan_6`) and its `@wan` device.
2. Firmware and kernel facts:
   - The `/sys/module/mt7915e/parameters/wed_enable` path, and whether WED is on.
   - The pstore/ramoops reservation on MT7986A.
   - Thermal zone count.
   - The model string, RAM size, and the device-tree compatible string.
3. Firewall and offload:
   - Whether `ether saddr` in an inet forward hook still drops a device whose flows are already
     offloaded (HW/WED): established flows may bypass the hook until the conntrack entry goes.
   - Whether `conntrack` (the conntrack-tools package) is installed.
   - fw4 behaviour with `flow_offloading_hw` on mt7986: does it really add `flags offload`, and
     what does the flowtable `devices` list hold?
4. Files and names:
   - The odhcpd lease-file format and path (the lab file was empty).
   - The dnsmasq conf-dir id.
   - USB tether / modem interface names (`usb0`, `wwan0`).

## Integration notes (phases 3 + 5)

- **One selector.** `probes/select.lua` is gone; `caps.select` (above) picks every domain, and
  `doctor.json`'s `detections` lists every candidate that loaded (score, why, pinned, chosen), not
  only the chosen ones. The Airtel profile pins its phase 2 probes (`system_proc net_proc wifi_iw
  fw_iptables hosts_neigh flows_procfs dns_dnsmasq crash_pstore`) and `dns_setup = "none"`, so its
  choices, and its v1 and v2 golden output, stay what they were.
- **Radios and stations.** lookoutd reads `L.probes.wifi:radios()` / `:stations()`, whichever
  probe won. `wifi_hostapd` keeps its radio list in `o.rlist` (a field named `radios` would hide
  the method). Stations carry `channel`; v2 `radios[].id` is the probe's id (`radio0` on
  OpenWrt, the ifname with `wifi_iw`).
- **Topology and WANs.** `normalize.segments(topo)` projects net probe segments to `{id, ifname,
  role, ip4, cidr4, prefixes6}` (roles outside the schema become `other`). `wan.kind` and
  `wan.gateway` come from the primary WAN; `wans[]` is written only when there is more than one.
  `net_ubus` caches `topology()` for `TTL` (5 s) so a 2 s tick does not dump ubus each time.
- **Wired devices.** Every 5th tick lookoutd reads `L.probes.hosts:ports()` (`hosts_fdb`). A
  neighbour whose MAC sits on a non-Wi-Fi bridge port (`hosts_fdb.is_wifi`, the radios' BSS
  ifnames, `cfg.wifi`) is `link = {type = "wired", port = <port>}`. When it is the only MAC on
  that port, its rates come from the port's `/proc/net/dev` counters (`rate_src = "port"`,
  down = port tx). Without an FDB the type stays `unknown`. `caps.wired_hosts.src` gains `+fdb`.
- **Leases, offload, storage, crash.** Host names merge `/etc/hosts` with DHCP leases. Offload in
  `doctor.json` comes from `fw_nft:offload()` (projected to `{software, hardware, wed}`) when the
  fw probe has it, else from the flows probe. `data_tier` comes from the storage probe's
  candidate holding `<base>` (`ram`, `flash`, `usb`, `other`) unless `cfg.data_tier` is set.
  `analytics/blackbox.lua` and `reboots.lua` use `L.probes.crash` (`klog`, `dump`,
  `last_crash`), so ramoops works the same as Airtel's pstore. `dns_dnsmasq` follows
  `dns_setup:log_path()` when dnsmasq logs somewhere else.
- **Features.** `config.FEATURES` lists run-time switches (`per_device_domains`). `op=features`
  stores them (`config.set_feature`) and touches `<run>/reload`; `lookoutd.reload()` re-reads them
  with `config.read_features`, updates `L.perdom` and `config.json`. The v2 document reports them
  as `features`.
- **Schema.** `docs/schema/state.v2.schema.json` is the only state schema. `tests/unit/schema_test.lua`
  and `dev/check-schema.py` both validate the Airtel v2 goldens and lookoutd output on every
  generic fixture; check-schema also covers `dev/fixture.json` and `dev/mock.py`.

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
- `dev/check-schema.py` (run by `dev/test.sh`, on the host) validates the Airtel v2 goldens,
  `dev/fixture.json`, `dev/mock.py`'s state in every switch combination, and (`--also`) the
  one-shot output of every generic fixture that `dev/test.sh` makes with `dev/oneshot.sh` in the
  first image, against `docs/schema/state.v2.schema.json`. Give it file names to check only those.
  Uses `jsonschema` (Draft 2020-12) when installed, else a built-in subset validator.
  `tests/unit/schema_test.lua` does the same in Lua (goldens + generic fixtures) with
  `tests/lib/jsonschema.lua`.

UI on the Mac: `python3 dev/mock.py [port] [switches]` (default 8765, key `devkey`). The switches
(`--device generic`, `--no-wifi`, `--wired-only`, `--no-dns`, `--no-flows`, `--no-adblock`,
`--adguard`, `--no-geo`, `--no-icons`, `--sites`, `--health`, `--empty`, ...) are listed in its
docstring; each turns off one capability so its unavailable state can be checked.
`dev/shoot.sh <url> <outdir> [prefix] [views...]` screenshots views in both themes at 1440 px and
390 px (needs `agent-browser`).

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
| `generic_smoke_test.lua` | `lookoutd.lua` oneshot on the synthetic stock-OpenWrt fixture. |
| `generic_probes_test.lua` | Phase 5 probes: every parser on `tests/fixtures/generic/text` and `wan-kinds`, each probe's `detect`/`new` in replay on `jio-pppoe`, `jio-ap` and the real `container-*` lab captures, `caps.select` with fake modules (pins, `none`, fallbacks, `new()` failures), and the Jio fixture choices. |
| `api_test.lua` | Cookie rename shim (`nd_key` -> `lookout_key`). |
| `rename_test.lua` | `rename-from-netdash.sh` on a fake root: `--check`, a failed precondition, migrate, automatic rollback, manual rollback, `cf-dns.sh` path handling. |

Regenerating golden files is only for a fixture change (`lua tests/golden/make.lua` in an image);
they come from `tests/legacy/collector_v1.lua`, the collector at commit 43e09cc. The v2 golden
files come from the current code (`lua tests/golden/make_v2.lua` in an image, temp paths written
as `$BASE`/`$RUN`); regenerate them only for an intended v2 change and review the diff.

The golden runs need the fixtures' `turso.env` files (sync "configured"). They are committed:
`.gitignore` ignores `*.env` everywhere except `tests/**/turso.env`, and `dev/check-names.sh`
fails unless each of those holds exactly the fake values `gen_airtel.py` writes
(`fixture.invalid`, `fixture-not-a-token`).

## Fixture provenance

Full table in `tests/fixtures/README.md`. In short: `airtel/` is built by
`dev/fixtures/gen_airtel.py` from output captured read-only on 2026-12-05 during the original
install, anonymised (MACs `02:00:5e:...`, documentation address ranges, `ExampleNet-*` SSIDs, fake
secrets); the pstore panic and `rebootHistory` are real apart from redacted addresses, most counters
are synthetic. `generic-synthetic/` is synthetic (`gen_generic.py`). `generic/` (phase 5) mixes real
lab captures and Jio-shaped synthetic files; per-file sources in `tests/fixtures/generic/README.md`. `container-*` are real captures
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
