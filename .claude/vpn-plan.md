# Final plan: VPN page and per-device VPN routing (feat/device-vpn)

Worktree: `/home/ubuntu/lookout/.claude/worktrees/device-vpn`. Paths below are relative to it.
Line numbers were checked against the worktree at commit c62cf4c. "Verified" means run in the
`lookout-test:24.10.4` container (OpenWrt 24.10.4, nft 1.1.1) or read in the code. "Hardware" means
nobody could check it here; it is on the reviewer's checklist (section 10).

## 1. What ships

- A new top-level **VPN** page: add a WireGuard connection (paste or upload the provider's file;
  fields by hand and a new key in a later round), its settings (what happens when it stops, DNS),
  its health, edit/remove, and the devices that use it, with add/remove there.
- A control on each **device page** to send that device through a connection, with per-device
  overrides for "when the VPN stops" and DNS. A "VPN" label on the device list row.
- Only OpenWrt with nftables (fw4). On vendor firmware (Airtel) and on an access point the page
  says why it is not available.
- Nothing runs and no module loads while no connection exists (low-RAM rule, golden files).

Decisions taken here (details in the sections named):

| Topic | Decision |
|---|---|
| Import or generate keys | Import first (round 2). "Make a new key" with the manual form in round 5; `wg genkey` as root, private key never leaves the router (5.4). |
| OpenVPN `.ovpn` import | No. 24.10 has `openvpn-mbedtls/-openssl/-wolfssl` 2.6 (verified in the feed), but the file format can run scripts (`up`, `route-up`, `plugin`), often exceeds the 16 KB request limit (`spool.lua:35`), needs a 5-8 MB daemon and is slow on router CPUs. An OpenVPN tunnel that already runs on the router can still carry devices (round 6). |
| QR import | Ships in round 3 (owner decision). Live camera scanning needs HTTPS, so the dialog takes a picture instead: **Scan a QR code** is an `<input type=file accept="image/*" capture="environment">`, which opens the phone camera on plain HTTP, and on desktop picks a screenshot; paste of an image from the clipboard works too. Decoded in the browser by a vendored decoder (jsQR, Apache-2.0; verify the minified and gzipped size), lazy-loaded only when the user picks a picture, never on page load. The decoded text goes through the same parser as a pasted file. |
| IPv6 | Routed devices use IPv4 only; their IPv6 to the internet is refused so apps fall back to IPv4. No NAT66, no leak. Carrying IPv6 in the tunnel is a later option. |
| Where connections are stored | The connection itself in `/etc/config/network` (where the system needs it); lookout's own record in `/etc/config/lookout`; device choices in `<data>/vpn.json` like `blocked.json`. |
| Settings section | None. The page is in the navigation; Settings gets no VPN card (the draft's `#sVpn` is dropped). |
| Row switch | Label on the row, switch on the device page (owner decision 1 kept; no reason found to revisit). |
| Limits | 4 connections, 64 routed devices. |
| Product names in copy | "WireGuard" may be named (owner decision), as the page names Tailscale. Policy-routing tools and VPN providers are never named. |

## 2. Mechanism (corrected)

Per connection slot N (1..4), kernel device X (`lkvpn<N>` for connections lookout made):

| Piece | Value |
|---|---|
| fwmark / mask | `N << 24` / `0x0f000000` (bits 24-27; no overlap with the usual users of 0xff0000 and 0x3f00) |
| routing table | `780 + N` |
| ip rules (IPv4 only) | `fwmark M/0x0f000000 lookup main suppress_prefixlength 1 pref 8100+10N`; `fwmark M/0x0f000000 lookup 78N pref 8101+10N` |
| routes | `ip route replace default dev X table 78N`, then `ip route replace unreachable default table 78N metric 65535` (stays when X goes; section 15, A3) |
| boot guard (round 7) | `/usr/share/nftables.d/ruleset-post/40-lookout-vpn.nft`: its own `table inet lookout_guard`, loaded by the system firewall at every start and reload (section 15, A1) |

All of the packet handling lives in lookout's own `table inet lookout`, rebuilt as one `nft -f`
transaction by `fw_nft.script` (`probes/fw_nft.lua:40-52`). Per connection:

```
set vpn_N     { type ether_addr; elements = { ... } }     # devices routed now
set vpn_N_dns { type ether_addr; elements = { ... } }     # of those, DNS through the VPN
chain forward (existing, priority filter - 10):
    ether saddr @blocked counter drop                      # unchanged, first: a block wins
    ether saddr @vpn_N oifname != { "X", <LAN devices> } counter reject with icmpx admin-prohibited
    meta mark & 0x0f000000 == M oifname "X" tcp flags syn / syn,rst tcp option maxseg size set rt mtu
    iifname "X" tcp flags syn / syn,rst tcp option maxseg size set rt mtu
chain vpn_mark { type filter hook prerouting priority mangle;
    ether saddr @vpn_N meta mark set meta mark & 0xf0ffffff | M }
chain vpn_nat  { type nat hook postrouting priority srcnat - 10;
    meta mark & 0x0f000000 == M oifname "X" masquerade }
chain vpn_dns  { type nat hook prerouting priority dstnat - 10;
    ether saddr @vpn_N_dns meta nfproto ipv4 meta l4proto { tcp, udp } th dport 53 dnat ip to <dns4> }
chain vpn_dns6 { type filter hook input priority filter - 10;
    meta nfproto ipv6 ether saddr @vpn_N_dns meta l4proto { tcp, udp } th dport 53 counter reject }
```

This exact script loads on 24.10.4 (verified). `<LAN devices>` are the `ifname`s of
`lans.list(topo.segments, cfg.lan)` (`lans.lua:43`), so a routed device still reaches other home
networks; `suppress_prefixlength 1` sends anything with a specific route (home networks, other
tunnels) the normal way and only default-routed traffic into the tunnel. The value is 1, not 0, so
that the two half-internet routes (`0.0.0.0/1`, `128.0.0.0/1`) which another tunnel on the router
may have put in the main table are skipped as well; with 0 they would catch a routed device's
traffic and the guard would refuse it (section 15, A2; both forms verified with `/bin/busybox ip`
on 24.10.4 and 25.12.6).

How the pieces behave:

- **Guard.** One rule covers both families: a set member's packet may leave only through X or to a
  home network. IPv6 has no route in table 78N, falls to the WAN and is refused there. The guard
  matches the device name as text, so it holds when X does not exist. Behind it sits a second
  layer in the routing table itself: when X goes, the kernel drops `default dev X` and the
  `unreachable default` route is what is left, so a marked packet is answered "host unreachable"
  before it reaches the firewall at all (verified: `ip route get 1.1.1.1 mark 0x01000000` after
  deleting X).
- **Boot guard (round 7).** For the devices whose effective choice is `block`, the same guard rule
  is also written to a small file the system firewall includes by itself (section 15, A1). It is
  there from firewall start (`START=19`, before the network is up), so nothing of theirs leaves by
  the WAN before lookoutd starts (`START=95`), after `/etc/init.d/firewall stop` and `start`, or
  when `table inet lookout` is deleted by hand. The file holds settings only (MACs, device names),
  is rewritten only when those change, and does not exist while no device is set to `block`.
- **When the VPN stops** (owner decision 2). Each device has an effective choice, its own or the
  connection's: `block` or `direct`. The engine expresses both through set membership:
  - `block`: the device stays in `vpn_N`. No tunnel or a dead tunnel means no internet.
  - `direct`: when the connection is down or stalled, lookoutd takes the device out of `vpn_N`
    (and `vpn_N_dns`), so it is an ordinary device again, IPv6 included; back in when the
    connection answers again.
- **Down and stalled.** Down: X missing or not up. Stalled (WireGuard only): three checks 30 s
  apart with sent bytes growing, received bytes not, and the last handshake older than 180 s.
  Connections lookout makes always get `persistent_keepalive 25`, so a stalled tunnel keeps
  trying and recovery is seen with no device on it. An outside tunnel without keepalive gets
  down detection only.
- **NAT and MSS in lookout's table.** The draft required `masq` on the tunnel's zone. With the
  masquerade and the MSS clamp above, the only thing the system firewall must do is let LAN
  traffic be forwarded to X (section 5.3).
- **DNS** (owner decision 5). Off by default: lookups go to this router as before. On: the
  device's IPv4 lookups are sent to the connection's DNS address through the tunnel; its IPv6
  lookups to the router are refused so it uses IPv4. Costs for that device: app names, ad
  blocking and local names. Encrypted DNS inside apps is unaffected either way.
- **Toggle.** After a change every connection of the device is deleted from the connection
  table: on OpenWrt by writing each of its addresses (IPv4 and IPv6) to `/proc/net/nf_conntrack`
  (an OpenWrt kernel patch, `pending-6.6` and `pending-6.12`
  `600-netfilter_conntrack_flush.patch`: an address written there deletes every entry that has it
  on either side; needs no package), else with `conntrack -D` when that tool is installed
  (`status().flush` = `"proc"`, `"conntrack"` or nil). The delete also ends flows the flow
  offload had taken over, which otherwise skip the mark and the guard until they end. With
  neither way, what happens to open connections depends on offload: off, they stall until the
  app reconnects (their packets take the new path with the old address translation); on, they
  stay on the old path. The confirm dialog says "What it has open now may stop or stay on the
  old connection for a few minutes." With hardware offload on (`fw_p:offload().hardware`) a
  Wi-Fi device is also kicked once, as blocking does (`actions.lua:201`).
- **Re-apply.** lookoutd keeps a signature of what it applied (rules, routes, each X's
  `/sys/class/net/X/ifindex` **and its up flag**, set contents). Per cycle, only while a device is
  routed: one sysfs read per connection in use. Every 30 ticks, with the health reading
  (`wg show X latest-handshakes; wg show X transfer`): `ip route show table 78N` for the
  connections in use and one `nft list tables`; a missing route, `table inet lookout` or
  `table inet lookout_guard` is put back. (The current code has the signature without the up flag
  and none of the 30-tick checks: section 16, items 1 and 2.) No hotplug script and no procd
  trigger: the routing tool studied reports that interface triggers are sometimes missed and
  ships a hotplug file as a workaround (section 15, B5).
- **Reverse-path filter.** OpenWrt leaves `rp_filter` at 0. If the owner set it to 1 (strict),
  answers arriving through the tunnel are dropped. When routes are applied and
  `/proc/sys/net/ipv4/conf/all/rp_filter` or `.../X/rp_filter` reads 1, lookoutd writes 2 (loose)
  to X's own file (section 15, A6).
- **Failure direction, stated honestly** (the draft said "fails closed" for all cases):
  closed when lookoutd dies, the tunnel goes down or stalls. Until round 7: **open** if
  `table inet lookout` is deleted (by hand, or by `/etc/init.d/firewall stop`, which deletes every
  table, not only the firewall's own), and from boot until lookoutd starts (START=95). From round
  7 the boot guard holds `block` devices in all three cases; devices set to `direct` use the
  normal connection in those windows, which is what `direct` means. Still open: after a
  sysupgrade until lookout is installed again (the file is not kept; an open owner question, section 13).
- **Port forwards to a routed device stop working.** Its answers to a connection that came in by
  the WAN are marked too and refused by the guard. Letting "answers" out by the WAN would let an
  app that opens a port by itself leave the VPN, so this stays closed and the device page says so
  when the device has a port forward. Done: `lib/lookout/portfwd.lua` reads the firewall's
  redirects and miniupnpd's leases (only while a connection exists and the page is open; parsed
  when the files change), `devices[].fwd` carries them, and model.js `vpnFwdNote` names the ports
  on the device page's VPN line, in its confirm and in Add devices' rows.
- **Not supported:** `fw_iptables` (`caps.vpn = { ok = false, why = "needs_nftables" }`), an
  access point (`why = "ap_mode"`, refusal like `AP_MODE`, `actions.lua:172`), another tool's
  rules using bits of our mask (`why = "marks_in_use"`).
- **Other policy-routing tool** (owner decision 3): coexist where the rule order allows it. The
  check finds its init script enabled or foreign `fwmark` rules and sets `vpn.other = true`; the
  page shows one notice. The common policy-routing package is compatible as it ships: mask
  `0x00ff0000`, rules at 29745-30001, tables from the next free id in `/etc/iproute2/rt_tables`
  with names, and it keeps other bits of the mark as lookout does (section 15, A7). A multi-WAN
  balancer is **not**: its rules (pref 1001-2254) run before lookout's and send every marked LAN
  packet to a WAN table, so a routed device would only ever be refused by the guard. With one
  active the check answers `ok = false, why = "marks_in_use"` (section 16, item 5). lookout's
  rules stay at 8110-8141, behind the mesh VPN's (5210-5270), so a routed device still reaches
  mesh addresses.
- **Secrets rule for health:** never `wg show X dump` or `wg showconf` (both print the private
  key). Only the named fields above.

## 3. Verified facts and corrections to the draft's claims

| Draft claim | Finding |
|---|---|
| Tables `78NN` | **Wrong for busybox.** busybox `ip` refuses table ids above 1023 (`invalid argument '7801' to 'table ID'`, verified). Use 781-784. |
| "Verify busybox ip supports suppress_prefixlength" | Verified: busybox `ip rule add fwmark M/MASK lookup main suppress_prefixlength 0 pref N` works on 24.10.4, as does `fwmark/mask`. Note the test image's `/sbin/ip` is ip-full; tests must call `/bin/busybox ip` to cover the applet. `wireguard-tools` depends on the `ip` package, so routers with lookout-made connections have ip-tiny or ip-full anyway. |
| ip rules "v4+v6" | IPv6 rules dropped: IPv6 is handled by the guard alone. |
| Mask `0x3f000000` | Narrowed to `0x0f000000`. `nft list` prints the mark expression in a normalised form (`& 0xf1ffffff | 0x01000000`), so tests compare the script lookout writes, never `nft list` output. |
| "Preconditions detected, not changed: zone masq=1, lan->zone forwarding" | Replaced: NAT and MSS in lookout's table; forwarding added by lookout with consent (owner decision 4). |
| "Kill switch fails closed with ... flushed table" | A deleted table fails open. See above. |
| `wg show <if> latest-handshakes` every 30 ticks | Kept, plus `transfer`. `dump` forbidden. |
| "Not in caps.lua/doctor.lua (goldens unchanged)" | `caps.vpn` in the document changes the v2 golden documents (`tests/golden/airtel-v2/*`, `airtel-real`, the generic run). Regenerate them on purpose (`lua tests/golden/make_v2.lua`) and review the one-key diff. The start-up command golden stays byte-equal: no VPN command runs without a connection. |
| Segments carry what `vpn.lua` needs | A segment has no `proto` (`net_ubus.lua:249-258`). Add `proto = i.proto` there; `normalize.segments` copies named fields only (`normalize.lua:300-306`), so documents do not change. |
| "strict option in round 3" | In from round 1 (owner decision 2). |
| Settings card `#sVpn` | Dropped for the VPN page. |
| `dev/test-ui.mjs` "row label + AP hide" | That file tests `model.js`, `call.js`, `kit.js` only, no DOM. The VPN words, states and the configuration parser go into `model.js` as pure functions so it can test them. |
| Line references | Accurate within a few lines. Corrections: `ask` is defined at `app.js:209` (1774 is one call); `WHY` `model.js:565`, `INFER` `:584`; `fw_nft` `sync` `:125-129`, block fallback that rebuilds the table `:133-137`; `COMMANDS` `actions.lua:110-168`; `_uninstall` `cli.lua:803-826`. |
| New www files "need a manifest line" | `router/www` ships as one tree (`packaging/manifest`, the `www` mode; `stage.sh:45-56` stamps every `*.js`/`*.css` it finds). No manifest change. No new top-level `router/*.lua` file is added (the job reuses `remote-job.lua`). |

## 4. Data model and storage

**`/etc/config/network`** (only for connections lookout makes; root-only file, kept by sysupgrade):

```
config interface 'lkvpn1'
	option proto 'wireguard'
	option private_key '<secret>'
	list addresses '10.2.0.2/32'
	option mtu '1420'              # only when the file gives one
	option delegate '0'
config wireguard_lkvpn1 'lkvpn1_peer'
	option public_key '...'
	option preshared_key '<secret>'   # only when given
	option endpoint_host 'host'
	option endpoint_port '51820'
	list allowed_ips '0.0.0.0/0'
	option route_allowed_ips '0'      # nothing enters the main routing table
	option persistent_keepalive '25'
```

No `dns` option on the interface: it would make the whole router resolve through the VPN.

**`/etc/config/firewall`** (with consent; every section name starts `lookout_vpn`):

```
config zone 'lookout_vpn'           # name 'lookout_vpn' (11 characters), input REJECT, output ACCEPT,
	list network 'lkvpn1'           # forward REJECT, masq 1, mtu_fix 1; one zone for all slots
config forwarding 'lookout_vpn_lan' # src 'lan', dest 'lookout_vpn'
config forwarding 'lookout_vpn_f2'  # one more per other home-network zone (guest ...), named in the consent text
```

**`/etc/config/lookout`** through `settings.lua` (`set`, `commit`; values with quotes or line
breaks are refused there):

```
config vpn 'c1'                 # slot 1
	option name 'Home VPN'
	option owner 'lookout'      # or 'outside' (round 6)
	option iface 'lkvpn1'
	option kind 'wireguard'     # or 'tunnel'
	option down 'block'         # block | direct
	option dns '0'
	list dns4 '10.2.0.1'        # from the file's DNS line (IPv4 literals only)
	option server 'host'        # shown on the page; not a secret
	option fw 'zone'            # what lookout added: zone | forward | ''
config vpn_main 'vpn'
	option installed '1'        # lookout installed the WireGuard packages
```

**`<data>/vpn.json`** (same class as `blocked.json`: loaded at `lookoutd.lua:189`, kept in memory
and rewritten at `:301` when the storage goes, re-read at `:779`):

```json
{ "v": 1, "devices": { "aa:bb:cc:dd:ee:ff": { "via": "c1", "down": null, "dns": null } } }
```
`down`: `"block"`, `"direct"` or null (same as the connection). `dns`: true, false or null.

**Secrets.** The private and preshared keys exist in: the request body; the spool file
`<run>/cmd/<id>.json` (tmpfs, deleted when read, `spool.lua:101-103`); the job's private request
(`<run>/remote/private/`, 0700, deleted on start, `remote/jobs.lua` `put_secret`/`take_secret`);
`/etc/config/network`. Nowhere else: not `state.json`, not job progress files, not `cmd-done`,
not logs (`tech` strings are built from fixed words and validated non-secret fields, and pass
`C.mask`), not `lookout doctor --report` (it reads no `network` config; `dev/redact-fixture.lua:303`
already masks `private_key` in captures). API answers carry `has_key: true` and the public key at
most. A generated key waits in `/etc/lookout/vpn-key.new` (0600 root, removed on use or after 1 h).

## 5. Backend

### 5.1 Modules (all under `router/lib/lookout/`, shipped by the `router/lib` tree line)

| File | Role |
|---|---|
| `vpn.lua` | Loaded by lookoutd only when a `config vpn` exists or an action arrives. `load(cfg)`, `spec(conns, devices, health, lans)` -> what to apply (pure), `rules(spec)` -> ip command lists (pure), `health(sys, conn)`, `tick(t)`, `doc()` -> the `vpn` document part, `device(mac)` -> a device's `vpn` field, `clean(sys)` (rules, tables; used by uninstall). |
| `vpn/conf.lua` | Pure. `check(fields)` -> clean fields or nil, why; `uci(slot, fields)` -> command list with every value single-quoted after its pattern check; `remove_cmds(slot)`; `zone_cmds(slots, zones)`, `zone_remove_cmds()`. |
| `vpn/setup.lua` | The job (root, own process): `check(E)`, `plan(E, o, chk)`, `steps(verb)`, `job(J, E, verb, args)` with verbs `apply`, `remove`, `firewall`, `reinstall`, `restart`. Same shape as `remote/tailscale.lua` (`check :111`, `plan :148`, `job :374`). |
| `vpn/handlers.lua` | `COMMANDS`, `KINDS`, `handlers(ctx)` for `commands.lua`; health items. |
| `probes/fw_nft.lua` | `M.script(macs, vpn)`: with `vpn == nil` the output is byte-equal to today's (golden). The probe keeps the last spec (`o.vpn`), so `o:sync(macs)` and the block fallback at `:133-137` no longer drop the VPN sets. New `o:vpn_sync(spec)`. |

Other touch points:

- `commands.lua:42-43`: add `V = "lookout.vpn.handlers"` to `FEATURES`; `:44-57` `LIST`:
  `vpn_device`, `vpn_conn`, `vpn_apply`, `vpn_job`, `vpn_keygen` (round 5).
- `remote/jobs.lua:58` (`MODS`): add `vpn = "lookout.vpn.setup"`. The job store, the lock (one VPN
  job at a time), the private request, `remote-job.lua` and `GET /api/remote/job?id=`
  (`remote/api.lua:62-75`, which does not look at the kind) are reused as they are, so
  `call.js` `follow({ endpoint: 'remote', id })` works unchanged.
- `api.lua:318-361` `OPS`: the five actions as `{ method = "POST", action = ... }`; readers
  `vpn = { run = vpn_view }` (GET) and `vpn_plan = { method = "POST", run = ... }`.
- `lookoutd.lua`: `:189` load `vpn.json` (plain `loadjson`, no module); `:197` after `FW:sync(l)`,
  `if VPN then VPN.apply() end` where `VPN` is required only when a `config vpn` exists and
  `FW.SRC == "nft"`; `:301` precious copy; `:702-707` pass `vpn = VPN and VPN.doc()` to `N.build`;
  `:716-719` `VPN.tick(t)`; `:779` re-read `vpn.json` and re-apply; `:724-731` register health
  source `vpn`.
- `health.lua:23` `SOURCES` add `"vpn"`; `:25-32` `IDS` add `vpn_down = "vpn"`, `vpn_missing = "vpn"`.
- `normalize.lua`: `:261` and `:385` add `vpn = VPN field` only for assigned devices (set after the
  constructor, as the comments there require); after `:462` `doc.caps.vpn`, `doc.vpn`.
  `analytics/devices.lua:174`, `:220` carry it for the v1 shape's device records.
- `probes/net_ubus.lua:250`: `proto = i.proto` on segments.
- `cli.lua:803-826` `_uninstall`: `VPN.clean` (rules pref 8110-8141, flush tables 781-784), delete
  `firewall.lookout_vpn*` and `network.lkvpn*` sections, commit, reload firewall and network,
  drop the `config vpn*` records; one line says the VPN connections were removed. A new
  `CMD._vpn_clean` does the same alone. `packaging/tarball/uninstall.sh.in:31` (the `#@else`
  branch only; the Airtel rendering is md5-pinned): `lua "$B/cli.lua" _vpn_clean 2>/dev/null`
  before the `nft delete table`. Package removal already calls `_uninstall`
  (`packaging/openwrt/lookout/Makefile:92`).

### 5.2 Actions, validation, errors

Kinds (in `vpn/handlers.lua`; mirrored in `dev/mock_spool.py`):

| Kind | Rule |
|---|---|
| `vpn_id` | `^c[1-4]$` |
| `vpn_down` | `block`, `direct`, `inherit` |
| `vpn_tri` | `vpn`, `router`, `inherit` |
| `vpn_name` | `nodes.check_name` rules, 32 bytes, no `'` (as `K.ap_name`, `actions.lua:66-70`) |
| `vpn_verb` | `check`, `remove`, `firewall`, `reinstall`, `restart` |
| `vpn_consents` | subset of `install`, `net_restart`, `fw_zone`, `fw_forward` |
| `vpn_conf` | a table with exactly these keys, each checked, anything else dropped: `private_key?` `^[A-Za-z0-9+/]{43}=$`; `addresses` 1-2 CIDRs (IPv4 dotted quad `/0-32`, or IPv6 hex-and-colons `/0-128`); `dns4` 0-2 IPv4 literals; `mtu?` integer 1280-1500; `public_key` (as the key pattern); `preshared_key?`; `endpoint_host` a hostname (`^[%w][%w%-%.]*$`, 253) or IPv4 or IPv6 literal; `endpoint_port` 1-65535; `allowed_all` must be true (the page sets it when the file's AllowedIPs include `0.0.0.0/0`); `keepalive?` 0-600 |
| `vpn_iface` (round 6) | `^[%w_.%-]+$`, 15, and it must be in the router's own list of found tunnels (the name used in commands is the list's, not the request's) |

There is no path for free text to a shell: the page parses the pasted file and sends fields; the
router never sees `PostUp`-style lines; every accepted pattern excludes quotes, spaces and shell
characters; uci values are single-quoted.

| Call | Arguments | Answer | Refusals (`error`) |
|---|---|---|---|
| `POST op=vpn_device` | `mac`, `via? vpn_id`, `down? vpn_down`, `dns? vpn_tri` (no `via`: back to the normal connection) | `200 { ok, vpn: {via, down, dns} \| null }` | 400 `mac`, `id`, `down`, `dns`; `vpn_gone` (no such connection), `vpn_not_ready` (firewall change or packages missing), `vpn_full` (64), `vpn_unsupported`, the `AP_MODE` sentence |
| `POST op=vpn_conn` | `id`, `name?`, `down? (block\|direct)`, `dns? bool`, `dns4? list` | `200 { ok }` | `id`, `name`, `down`, `dns4` (DNS on with no address), `vpn_gone` |
| `POST op=vpn_apply` | `id? vpn_id` (edit), `name`, `conf vpn_conf`, `newkey? bool`, `down?`, `dns? bool`, `consents?` | `202 { job }` | 400 kind names; 409 `busy`, `vendor_firmware`; 400 `vpn_full` (4 connections), `vpn_key` (new connection without a key), `vpn_unsupported` |
| `POST op=vpn_job` | `verb`, `id?`, `uninstall? bool`, `consents?` | `202 { job }` | `verb`, `id`, `vpn_gone`, 409 `busy` |
| `POST op=vpn_plan` (reader) | `id?`, `conf_has_dns? bool` | `200 { actions: [{id, text, impact, consent, tech}], consents, check: {ok, why, why_text} }` | - |
| `GET op=vpn` (reader) | - | `200 { check, job (running id or null), last (the last finished job, no pid) }` | - |
| `POST op=vpn_keygen` (round 5) | - | `200 { public_key }` | `vpn_no_wg` |

Job failure codes (the job's `error`, with a sentence on the failed step): `consent`, `offline`,
`no_pkg`, `no_space`, `install`, `no_proto`, `iface`, `firewall`, `zone_conflict`, `no_lan_zone`,
`clock`.

### 5.3 Firewall, with consent (owner decision 4)

Modelled on the Tailscale zone (`remote/tailscale.lua:195-234`, consent check `:388-392`).

- **A connection lookout makes:** plan action `fw_zone` (needs consent): the zone and
  forwardings of section 4. `zone_conflict` when another zone already covers `lkvpn<N>`;
  `no_lan_zone` when no zone is named `lan`.
- **An outside tunnel (round 6):** in a zone already: one forwarding per home zone to that zone
  (`fw_forward`). In no zone: its device joins `lookout_vpn` (`list device`). lookout never edits
  a section it did not create.
- Every section is named `lookout_vpn*`, so removal is `uci delete` of those names and
  `/etc/init.d/firewall reload`. Removed when the last connection that needs them goes, on
  Remove, and on uninstall.
- A home network added later has no forwarding: its devices get `vpn_not_ready` and the
  connection card shows "Needs a firewall change" with the same consent step.

### 5.4 Setup flow (job `apply`, root, own process)

1. **Check** (`vpn/setup.check`, cached in `<run>/remote/check-vpn.json`): firewall is nftables
   with fw4; firmware and package manager (`platform.lua`); `/usr/bin/wg` present; module loaded
   (`/sys/module/wireguard`); `ubus call network get_proto_handlers` lists `wireguard`; a dry run
   of `wireguard-tools` when missing (`platform.lua:180`; in the 24.10 feed it is 29 KB and pulls
   `kmod-wireguard` 36 KB plus crypto and UDP-tunnel modules and an `ip` package); free storage;
   the clock (`C.clock_ok`); a `lan` zone; zone conflicts; another policy tool; a free slot.
   Refusals use the same sentences as remote access (`remote/common.lua:23-38`), reworded for
   "the VPN".
2. **Install** (only when missing, consent `install`): `platform:install("wireguard-tools",
   { update = true })`. Records `vpn_main.installed = 1`.
3. **Network restart** (only when the handler list still lacks `wireguard`, consent
   `net_restart`): `/etc/init.d/network restart`. The page loses the router for about 10 s;
   `follow()` retries through it (`call.js:82-86`).
4. **Connection:** `uci` commands from `vpn/conf.uci`, `uci commit network`, `ubus call network
   reload` (only the new interface starts). Then the lookout record.
5. **Firewall** (consent `fw_zone`): section 5.3, `uci commit firewall`, firewall reload.
6. **First contact:** wait up to 30 s for a handshake.

Rollback. A hard failure (install, no handler after the restart, the interface does not appear,
the firewall refuses to load) undoes this job's own steps in reverse: delete the named sections it
created, commit, reload; on an edit, restore the old values, which the job process holds in memory
only. Installed packages stay (the next try skips the install). "No handshake in 30 s" is not a
failure: the connection is saved, shown as "Not connecting", with Edit and Remove. No device is on
it yet, so nothing breaks.

**Remove** (job): confirm lists the devices; they return to the normal connection; rules, routes
and sets go; network and firewall sections are deleted and both reloaded; the record is dropped.
With the last connection, a checkbox (off by default) also uninstalls the packages lookout
installed.

**Key generation (round 5):** `vpn_keygen` runs `wg genkey`, writes it 0600 to
`/etc/lookout/vpn-key.new`, returns `wg pubkey` of it. `vpn_apply` with `newkey: true` uses and
deletes that file. The server needs this router's public key before it can give an address, which
is why generation is its own step ahead of the form.

## 6. Document, schema, contract, mock

**State document** (`docs/schema/state.v2.schema.json`, `docs/schema.md`):

- `caps.vpn` (properties near `:64`): `{ ok, why? }`, `why` in `needs_nftables`, `ap_mode`,
  `marks_in_use`.
- Top-level `vpn`, present when `caps.vpn.ok`: `{ max: 4, other?: true, conns: [ { id, name,
  kind: "wireguard"|"tunnel", owned, state: "up"|"connecting"|"down"|"stalled"|"missing"|
  "needs_firewall", since?, handshake? (epoch s), rx_bytes?, tx_bytes?, server?, ip4?, down:
  "block"|"direct", dns: bool, dns4: [], has_key?: true } ], found?: [ { iface, kind } ] }`
  (`found`: tunnels on the router not added yet, round 6).
- `devices[]` (`:460`) and `offline[]` (`:1716`): optional `vpn: { via, down?, dns?, state:
  "on"|"blocked"|"direct" }`, only on assigned devices. `state` is what is true now.
- `docs/schema.md`: a "VPN" section after "Access points" (`:334`), the caps list (`:179`), the
  device fields (`:523`), and a version-history line (`:1079`).

**Contract** (`tests/contract/api.json`, held by `dev/contract_test.py` and the router's
`contract_test.lua`): `vpn_device` ok / off / bad mac / `via: "$(reboot)"` -> 400 `id` /
`vpn_gone`; `vpn_conn` ok / `down: "maybe"` -> 400 `down`; `vpn_apply` with a key containing a
quote -> 400 `conf`, with a `PostUp` key -> accepted and the key absent from what is stored;
`vpn_apply` -> 202 `{ job: "<string>" }`; `vpn_plan` shape; `GET op=vpn` shape; on the Airtel
mock every write -> 400 `vpn_unsupported`.

**Mock** (`dev/mock.py`; new `dev/mock_vpn.py` like `dev/mock_remote.py` for the plan, the job
steps and the check; validators in `dev/mock_spool.py`):

| Switch | Gives |
|---|---|
| default (`--device airtel`) | `caps.vpn = { ok: false, why: "needs_nftables" }`: the unsupported page |
| `--device generic` | supported, no connection: the empty state |
| `--vpn` (= `--vpn=up`) | one connection up, three devices on it (one offline, one with its own "use normal connection") |
| `--vpn=down` | that connection down: two devices "No internet", one on the normal connection; health item `vpn_down` |
| `--vpn=stalled` | up but not answering |
| `--vpn=2` | two connections, devices on both; device pages show the chooser |
| `--vpn=setup` | a job mid-way (install, network restart pending) |
| `--vpn=firewall` | a connection in `needs_firewall` |
| `--vpn=missing` | packages gone after a firmware upgrade; health item `vpn_missing` |
| `--vpn=other` | `vpn.other = true`: the notice |
| `--empty` | with `--device generic`: `conns: []`, the same empty state |
| `--ap` | `caps.vpn.why = "ap_mode"`; add `'vpn'` to `AP_OFF` (`mock.py:405`) |

Parsing next to `--remote=` (`mock.py:145`); a bare `--vpn` implies `--device generic`; state
fields at `:1080` and `:1100`; writes in `WRITES` (`:1180`) and the handler (`:1185-1224`); the
store beside `names, blocked` (`:188`); the docstring list (`:23-115`). `dev/check-schema.py`
gets the `--vpn` modes in its combinations.

## 7. The VPN page

### 7.1 Adding a view (verified touch points)

| Where | Change |
|---|---|
| `router/www/index.html:10` | add `vpn` to the inline page-name pattern |
| `:383`, `:386` | add `[data-view=vpn]` to both phone lists (it lives under More) |
| after `:517` (Devices) | rail button `data-view="vpn"`, label "VPN", one-weight outline shield icon |
| near `:682` | `<section class="view nv" id="v-vpn" aria-label="VPN"><div class="fw" id="vpnPage"></div></section>` |
| after `:485` | `<link href="vpn.css" rel="stylesheet">`; after `:864` `<script src="vpn.js"></script>`; the `#vpnDlg` dialog near `:839` |
| `router/www/app.js:185` | `VIEWS` add `'vpn'` |
| `:1657` | add `'vpn'` to the phone "More" list |
| `:1664` | `NEED` add `vpn: 'vpn'`: the rail button greys when `!D.has('vpn')` and is hidden on an access point through `apOff` (`:72`, `:1668-1669`) with no further code |
| `:1671` | `vpn: () => window.LK_VPN && window.LK_VPN.draw()` |
| `:1715` | `SLUG` add `vpn: 'vpn'` (address `/vpn`; uhttpd `-E`, `httpd.lua` and the mock already answer any page path) |
| `router/www/model.js:565` | `WHY`: `needs_nftables`, `marks_in_use`; `:584` `INFER` none (absent means not available) |
| `router/www/call.js:100-141` | `SAY`: the codes of 5.2 |
| `router/www/vpn.js`, `vpn.css` (new) | the page (`window.LK_VPN = { draw, close, add }`), built like `aps.js` (`morph` over `#vpnPage`, dialogs closed on `popstate`) |
| `router/www/design.css` | shared pieces only; page rules in `vpn.css` under `:root[data-redesign] #v-vpn` |
| `packaging/manifest`, `stage.sh` | no change (tree) |
| `dev/shoot.sh` | no change: `dev/shoot.sh URL OUT pre vpn` |
| `docs/dev-notes.md` | routes list (`:2620-2623`), a "VPN" section, the write-action table (`:2488-2506`) |

Pure helpers in `model.js` (tested by `dev/test-ui.mjs`): `vpnParse(text)` -> `{ fields, skipped:
[names], errors: [codes] }`; `vpnState(conn, now)` -> `{ badge, line }`; `vpnDev(d, conns)` -> the
row label, tag and sentence; `vpnOrder(conns)`.

### 7.2 Layout

- **1440.** One column, the width of the Access points page. Header: the page title and, when at
  least one connection exists, the view's one filled button **Add connection**. Below, any notice,
  then one `card2` (radius 12) per connection. Inside a card, two columns from 1000 px: left the
  health line and the two settings rows; right "Devices" with its list and a ghost **Add device**.
  The card head holds the name, a badge only in a non-normal state, and a `⋯` menu (Edit, Rename,
  Restart connection, Remove). No cards inside cards: the device list is rows with divider rules.
- **390.** Same order, stacked: head, health, settings rows, devices. Controls 36 px. The
  two-choice control for "If this VPN stops" takes the full width under its label; its
  description wraps under the label text, not under an icon (`.itx`). The rail's More sheet gains
  the VPN button. The add dialog is a full-width sheet, the paste box 8 rows.

### 7.3 States and copy

| State | Badge | What the card or page says |
|---|---|---|
| Not available: vendor firmware | - | Title "VPN". "This router's firmware can't send single devices through a VPN. lookout can do that on routers that run OpenWrt 24.10 or newer." No button. |
| Not available: marks in use | - | "Another tool on this router already decides which connection each device uses, in a way lookout can't share. Device routing stays with that tool." |
| Access point | - | Page not in the menu (as Access points is not). |
| Empty | - | Heading "Send some devices through a VPN". "Add a connection from your VPN provider or your own server, then pick the devices that use it. Everything else keeps using your normal connection." Filled button **Add connection**. |
| Setting up | "Setting up" (in-flight, the only animated badge) | The step list from the job; the card is read-only until it ends. |
| Up | none | "Connected. Last contact 40 seconds ago · 1.2 GB down, 310 MB up" and the server name in small text. |
| Connecting (saved, never answered) | "Not connecting" (amber) | "The VPN server hasn't answered yet. Check the configuration with your provider." Buttons Edit, Remove. |
| Down | "Down" (red) | With `block`: "Stopped 12 minutes ago. 3 devices have no internet until it is back." With `direct`: "Stopped 12 minutes ago. 3 devices are using your normal connection." Ghost button Restart connection. |
| Stalled | "Not answering" (amber) | "The VPN server stopped answering 4 minutes ago." plus the same second sentence. |
| Needs firewall consent | "Needs a firewall change" (amber) | "The firewall doesn't let devices use this connection yet." Button **Review the change** opens the consent step. |
| Packages gone | "Not installed" (red) | "WireGuard is no longer installed, so this connection is off. Firmware upgrades remove added packages." Button **Reinstall**. |
| Other tool notice | - | One line above the cards: "Another tool on this router also chooses connections for devices. Make sure the two don't cover the same device." |

Settings rows on a card (description under the label, from `data-tip`, as in Settings):

- **If this VPN stops**: `No internet` | `Use normal connection`. "No internet keeps these devices
  offline until the VPN is back. Use normal connection lets them carry on without it."
- **DNS lookups through the VPN** (switch; disabled with a reason when the connection has no DNS
  address): "Off: lookups go through this router, so app names, ad blocking and local names keep
  working. On: lookups go to the VPN's DNS server, and these devices lose app names, ad blocking
  and local names here."

Devices on a card: icon, name, right-aligned state only when not normal ("No internet", "Normal
connection", "Offline"), and a ghost Remove. Empty: "No device uses this connection yet." **Add
device** opens a picker (device rows with checkboxes, search above 12 devices, devices on another
connection shown with that connection's name and moved on confirm).

### 7.4 Add connection (dialog `#vpnDlg`)

Step 1, "Add a VPN connection":
- Paste box labelled "WireGuard configuration from your VPN provider", **Choose file**
  (`.conf`, read in the browser, at most 4 KB) and **Scan a QR code** (a picture: phone camera
  via `capture="environment"`, a screenshot on desktop, or an image pasted into the box). The
  decoder script loads only on first use. Errors: "No QR code found in this picture. Try a
  sharper, closer photo." and "This QR code isn't a WireGuard configuration."
- Parsed as typed. Below the box, either one line of what was read ("Server nl.example.net,
  port 51820 · address 10.2.0.2") or one error:
  - "This isn't a WireGuard configuration. It starts with [Interface]."
  - "This file has more than one server. Keep one [Peer] section."
  - "This connection only carries part of the internet, so a device couldn't browse through it."
  - "The private key is missing." / "The private key isn't the right length."
- When lines were dropped: "lookout leaves out 2 lines that run commands (PostUp, PostDown)."
- Name (default: the file's name, else "VPN 1"); "If this VPN stops" (default No internet);
  "DNS lookups through the VPN" (default off; shown when the file has a DNS line).
- Round 5 adds the link "Enter the details by hand", with **Make a new key**.

Step 2, "What changes on this router" (from `vpn_plan`; rows that need an OK have a checkbox, as
remote access does):

| Row | Text | Needs OK |
|---|---|---|
| install | "Install WireGuard. Downloads about 70 KB and uses about 200 KB of storage. A firmware upgrade removes it; your settings are kept." (sizes from the dry run) | yes |
| net_restart | "Restart the router's network once. Every device, this page included, loses its connection for about 10 seconds." | yes |
| conn | "Add the connection. Nothing uses it until you pick devices; the router and every other device keep the normal connection." | no |
| fw_zone | "Add a firewall zone for the VPN. It lets the devices you pick go out through it and lets nothing in from the VPN side. The firewall reloads; open connections carry on." | yes |

The dialog's button **Add connection** stays disabled until every box is ticked. Command lines and
section names appear only under "Technical details".

Step 3, progress: Check this router · Install WireGuard · Restart the network · Add the connection
· Add the firewall zone · Wait for the VPN server. End states: "Connected. Pick the devices that
use it." with **Add devices**; or "Saved, but the VPN server hasn't answered yet." with Edit and
Close; or the failed step's sentence with "Nothing was left behind." and Try again.

### 7.5 Links

- Device page: the VPN control (section 8) and, with no connection yet, one quiet line
  "Send this device through a VPN: Set one up" that opens the page.
- Device list: the `VPN` label opens nothing by itself (the row opens the device).
- Health banner items `vpn_down`, `vpn_missing` carry `action = "view:vpn"` (`app.js:1680`).
- Settings: nothing.

## 8. Device page and list

- **List row** (`app.js:812`, beside `netL`/`apL` at `:773`, `:867`): `<span class="netl">VPN</span>`
  for an assigned device. When `vpn.state == "blocked"`: the dot gets `blk` and the right-hand text
  is "No internet".
- **Title tags** (`app.js:991`): `Through Home VPN` (plain tag); `VPN down · no internet` (red);
  `VPN down · normal connection` (plain).
- **Path card** (`app.js:997-1006`): when `state == "on"`, one more hop after the provider: the
  connection's name and server.
- **Control**, a block above `.btns` (`app.js:1016`), hidden when `!D.has('vpn')`, on an access
  point, for offline-forever entries never:
  - Row "Send through a VPN": a `.sw` switch with one connection; a select (`Off`, each
    connection's name) with two or more. Disabled with the reason as `data-tip` when the chosen
    connection is `needs_firewall` or `missing`.
  - When on, two rows: "If the VPN stops": `Same as Home VPN (No internet)` | `No internet` |
    `Use normal connection`. "DNS lookups": `Same as Home VPN (through this router)` | `Through
    the VPN` | `Through this router`, with the trade-off sentence of 7.3.
- **Confirm** when turning on (`ask`, `app.js:209`): title "Send {device} through {connection}?"
  Body, by effective choice: "Everything it does online goes through {connection}. If
  {connection} stops, it has no internet until the VPN is back or you turn this off." or "... If
  {connection} stops, it uses your normal connection until the VPN is back." Added when true:
  "It uses a private Wi-Fi address. If it changes that address, it leaves the VPN."
  (`isRandom`, `app.js:44`); "What it has open now may stop or stay on the old connection for a few
  minutes." (no way to delete its connections: `status().flush` is nil). OK button "Send through VPN". Turning off needs no confirm;
  toast "{device} uses the normal connection again".
- `act()` (`app.js:1760-1775`): a `vpn` branch calling `op=vpn_device`.
- A blocked device can be assigned; the block still wins and the page keeps saying Blocked.

## 9. Tests and checks

- `tests/unit/generic_probes_test.lua` (fw_nft block from `:405`): `script(macs)` and
  `script(macs, nil)` byte-equal to today's; with a spec, each chain and set as written; `sync`
  after `vpn_sync` keeps the sets; the block fallback keeps them.
- New `tests/unit/vpn_test.lua`: `vpn.spec` for every combination of connection state and device
  choice (block/direct/inherit, DNS on/off/inherit); set membership on down and on recovery;
  stall detection across samples; `rules()` text (tables 781-784, prefs); the applied signature
  (no command when nothing changed; re-apply on a new ifindex); zero commands with no connection.
- New `tests/unit/vpn_conf_test.lua`: `conf.check` accepts real provider shapes and refuses each
  bad field, quotes, `$()`, back-ticks, newlines, oversize; `conf.uci` output; zone commands and
  their removal.
- New `tests/unit/vpn_flow_test.lua` in the sandbox (`tests/lib/sandbox.lua`, fakes like
  `tests/fixtures/remote/`: fake `wg`, `ubus`, `uci`, `apk`/`opkg`): apply with and without the
  install, missing consent, each hard failure and its rollback, the soft "no handshake" end,
  remove, reinstall, edit keeping the key; **the private key appears in no file under the run
  dir after the job, in no job file, in no log line** (grep the sandbox).
- `tests/unit/spool_test.lua`, `api_test.lua`: the new kinds and ops, refusals before queueing,
  the allowlist against `api.lua`.
- `tests/unit/cli_test.lua`: `_uninstall` and `_vpn_clean` remove rules, sections and records.
- `tests/unit/packaging_test.lua`: Airtel scripts still md5-identical.
- `tests/unit/schema_test.lua`, `dev/check-schema.py`: every `--vpn` mode.
- Golden: regenerate v2 documents for `caps.vpn` only; the command golden untouched.
- `dev/openwrt-test/actions.lua` (package smoke): the actions through uhttpd as `lookout`; a
  step that runs the generated rule commands with **`/bin/busybox ip`** and loads the generated
  nft script in the container (`--cap-add NET_ADMIN`; both verified to work there).
- `dev/test-ui.mjs`: `vpnParse` (provider samples, CRLF, comments, skipped lines, each error),
  `vpnState`, `vpnDev`, the caps sentences.
- Before handing back each round: `node dev/test-ui.mjs`, `python3 dev/contract_test.py`,
  `python3 dev/check-schema.py`, `bash dev/check-names.sh`, `dev/test.sh` (Docker).
- Screenshots for UI rounds, light and dark, 1440 and 390, kept outside git: `vpn` page in each
  mock state of section 6, the add dialog's three steps, device page on/blocked/direct/two
  connections, the device list with labels, and `--empty`. Audit each against `docs/ui-smells.md`.

## 10. Hardware checklist (a reviewer with an OpenWrt 24.10 and a 25.12 router and a real WireGuard account)

1. A fresh router without WireGuard: the install sizes shown match; after the install,
   `ubus call network get_proto_handlers` lacks `wireguard` until the network restarts (if it
   does not, the restart step can go).
2. `ubus call network reload` starts only the new interface; Wi-Fi clients stay connected.
3. Firewall reload with the new zone keeps open connections.
4. A routed device's public IPv4 is the VPN's; an unrouted device's and the router's own are the
   provider's. IPv6 test sites show no IPv6 for the routed device and normal IPv6 for others.
5. The routed device still opens the dashboard, local names and a printer on the home network and
   on a guest network.
6. `ifdown lkvpn1` with "No internet": `tcpdump` on the WAN shows no packet from that device.
   With "Use normal connection": it moves to the WAN within one check, and back after `ifup`.
7. Block the VPN server's address upstream (stalled): detected within about 2 minutes; recovery
   seen with no device on the connection.
8. DNS through the VPN on: lookups reach the VPN's DNS (provider leak test); the device vanishes
   from app statistics; off again restores them.
9. Software flow offload on, then hardware offload on (MT7986/MT7981): turning the switch on and
   off moves an already-running download (IPv4 and IPv6), without the `conntrack` package:
   `ls -l /proc/net/nf_conntrack` exists, `echo <device address> > /proc/net/nf_conntrack` as root
   removes that device's lines from `cat /proc/net/nf_conntrack`, and the download changes path
   within a second or two. Repeat with hardware offload: if the flow stays on its old path, note
   whether kicking the Wi-Fi device ends it.
10. `fw4 reload`, `/etc/init.d/firewall restart`, `/etc/init.d/network restart`, and a reboot:
    routing is back within one check each time; measure the reboot gap (seconds until lookoutd
    applies the rules) and whether traffic leaves by the WAN during it.
10a. Round 7, boot guard. With one device set to "No internet": the file
    `/usr/share/nftables.d/ruleset-post/40-lookout-vpn.nft` exists, `fw4 check` says the ruleset
    passes, `nft list table inet lookout_guard` shows the device. Reboot with `tcpdump` on the WAN
    running from an upstream box: no packet of that device before or after lookoutd starts.
    `/etc/init.d/lookout stop`, then `nft delete table inet lookout`: still no packet.
    `/etc/init.d/firewall stop; /etc/init.d/firewall start`: `lookout_guard` is back at once and
    `table inet lookout` within one check. Set the device to "Use normal connection": the file is
    gone when it was the only one. `uci get firewall.@defaults[0].auto_includes` is not `0`.
10b. `ip link set lkvpn1 down; ip link set lkvpn1 up` (same interface number): the route in
    `ip route show table 781` is back within one cycle. While it is down,
    `ip route get 1.1.1.1 mark 0x01000000` answers "unreachable".
10c. `sysctl -w net.ipv4.conf.all.rp_filter=1`, re-apply (toggle a device): the routed device
    still browses, and `/proc/sys/net/ipv4/conf/lkvpn1/rp_filter` reads 2.
10d. A second tunnel on the router that takes the whole router (a file with
    `0.0.0.0/1, 128.0.0.0/1`, or an OpenVPN client with `redirect-gateway def1`): a device routed
    through lkvpn1 still leaves by lkvpn1.
11. A device behind a bridged access point, and one on a guest network.
12. Another policy-routing tool installed and active on a different device: both keep working;
    the notice shows. After that tool restarts, `ip rule` still lists 8110-8141 (its clean-up
    deletes every rule between 29745 and 30001 by default, and wherever its base priority was
    moved to). With a multi-WAN balancer active: the VPN page says it is not available.
12a. A port forward to a routed device: it stops answering from outside (expected, section 2).
13. Remove the connection, then remove lookout: `ip rule`, `ip route show table 781`,
    `nft list ruleset`, `uci show firewall`, `uci show network` show nothing of lookout's.
14. Sysupgrade keeping settings: the connection shows "Not installed"; Reinstall brings it back.
15. A 64 MB router: memory before and after one connection with ten devices.
16. A router with only busybox `ip` and an existing tunnel (round 6): rules apply.
17. Round 6, a tunnel already on the router. An OpenVPN client (`/etc/config/openvpn`, `dev
    tun0`, in no firewall zone): the VPN page lists it; adopting it with the zone consent puts
    `tun0` in `lookout_vpn` (`uci show firewall.lookout_vpn`), and `fw4 print` has it; a routed
    device's public IPv4 is the tunnel's. Stop the OpenVPN server upstream: the card says Down
    within one check (operstate; note what `cat /sys/class/net/tun0/operstate` says while the
    client retries). Let it reconnect (`/etc/init.d/openvpn restart`: a new tun0, a new
    ifindex): `ip route show table 781` has `default dev tun0` again within one cycle. Stop using
    it: `tun0`, `/etc/config/openvpn` and the client are untouched; nothing of lookout's is left.
18. The same with a tunnel in a zone of the owner's (`zone 'vpn'`, `network 'vpn'` on tun0):
    the forwardings `lookout_vpn_c<N>_1..` appear, zone `vpn` itself is unchanged, and they go
    with Stop using. A WireGuard interface made by hand (`proto wireguard`, no listen port): its
    handshakes show; `ifdown` it: Down.
19. Round 7c, a Tailscale exit node (remote access set up by lookout, a Tailscale network with an
    exit node whose access rules allow `autogroup:internet` for this router). Adopt it: `tailscale
    status --json` has `ExitNodeStatus`, `ip rule` shows 5261-5268 before 5270 and `ip -6 rule`
    5261-5263, `uci show network | grep lookout_vpn_exit` lists 11 sections; the
    router's own `curl ifconfig.me` and an unrouted device show the WAN address, a routed device
    the exit node's; the routed device still reaches the home network and the dashboard; a
    Tailscale address (another node) still works from the router; on an IPv4-only line the
    router's `curl -6 https://example.com` fails at once (unreachable) instead of leaving through
    the exit node, and `ip -6 route show table 52` shows what Tailscale put there. Reboot: in
    `logread`, netifd's rules come before Tailscale's start, and a device not on the exit node
    never shows the exit node's address. `/etc/init.d/network restart` and `ifup wan`: the rules
    are back within seconds. `tailscale down; tailscale up`
    and `/etc/init.d/tailscale restart`: lookout's rules stay (Tailscale only deletes its own);
    the card says Off if the exit node was dropped, and Use it again sets it; after `tailscale
    down` alone the card says Tailscale is off (check that `status --json` says `Stopped`). Take
    the exit node offline: the card says Offline within one check. Stop using: `tailscale debug
    prefs` shows no exit node and `ExitNodeAllowLANAccess` false, lookout's rules and sections are
    gone, Tailscale and remote access keep working. Stop using with tailscaled stopped: the job
    warns, and turning Tailscale on in remote access clears the saved exit node.

## 11. Rounds

Each round is merged only when its checks pass. UI rounds come with before/after screenshots and
an independent critique by a separate reviewer agent that is given the code and the goal only.

1. **Routing engine, no UI.** `vpn.lua`, `fw_nft.script(macs, vpn)`, `vpn.json`, `vpn_device`,
   `vpn_conn`, the document, schema, contract, mock data switches, goldens, uninstall clean-up of
   rules. Includes block/direct and the DNS chains as generated text. Inert without a `config vpn`.
2. **Connection setup, no UI.** `vpn/conf.lua`, `vpn/setup.lua`, `vpn_apply`, `vpn_job`,
   `vpn_plan`, `op=vpn`, the job through the remote runner, install, firewall zone with consent,
   rollback, remove, health items, uninstall clean-up of sections, the sandbox flow tests.
3. **The VPN page.** Navigation, empty and unavailable states, the add dialog (paste, file and
   QR picture; vendored decoder with a `packaging/manifest` line and its licence noted),
   connection cards with health and both settings, devices list with add/remove, the notice.
   On by default.
4. **Device page and list.** The control with both overrides, the confirm, tags, path hop, row
   label, Logs lines for down and back.
5. **Edit and manual entry.** Edit a connection (key kept unless replaced), details by hand,
   Make a new key (`vpn_keygen`), Restart connection.
6. **Tunnels already on the router.** Adopt a tunnel from the network settings, a kernel-only
   WireGuard or tun device (`/sys/class/net/*/uevent` `DEVTYPE=wireguard`, `tun_flags`), with
   the forwarding consent of 5.3. This covers an existing OpenVPN tunnel.
7. **Hardening: the boot guard, and what hardware showed.** Three parts; the first is designed
   and verified in both test images (section 15, A1), the others depend on section 10.

   **7a. Boot guard.** Files and changes:
   - `router/lib/lookout/vpn.lua`: new pure `M.hold(conns, devices, lans)` -> `{ lans, conns =
     { { slot, dev, macs } } }` or nil: per connection the devices whose effective choice
     (`M.choice`) is `block`, whatever the health; nil when there is none. New `V:guard()`, called
     at the end of `V:apply`: `text = fw_nft.guard_script(M.hold(...))`; when it differs from
     `V.applied.guard` (first call: from the file's content, one `sys.readf`) it calls
     `fw:guard_sync(text)`. `V:check` gains the table check of section 2 "Re-apply".
     `M.GUARD = "/usr/share/nftables.d/ruleset-post/40-lookout-vpn.nft"`.
   - `router/lib/lookout/probes/fw_nft.lua`: pure `M.guard_script(hold)` -> text or nil. The text
     is `table inet lookout_guard` / `delete table inet lookout_guard` / the table with one
     `set hold_N { type ether_addr; elements = {...} }` per slot and one chain `forward`
     (`type filter hook forward priority filter - 11; policy accept;`) holding, per slot,
     `ether saddr @hold_N oifname != { "X", <LAN devices> } counter reject with icmpx
     admin-prohibited comment "lookout vpn guard (boot)"`. Names pass the same patterns as
     `script()`. New `o:guard_sync(text)`: with text, write `<run>/vpn-guard.nft`, run
     `nft -c -f` on it and stop with the error if that fails (a broken include would stop the
     whole system firewall from loading), then write `M.GUARD .. ".tmp"`, rename it over
     `M.GUARD`, and `nft -f M.GUARD`; with nil, remove the file and
     `nft delete table inet lookout_guard`. `o:status()` adds `guard = <table present>` from the
     `nft list tables` it already runs. `M.script(macs, vpn)` is untouched (goldens).
   - `router/lookoutd.lua`: nothing new at start beyond section 16 item 2 (the VPN part is applied
     with the first table build). No file is read and no command runs while no `config vpn`
     exists, so the start-up command golden stays byte-equal.
   - `router/lib/lookout/vpn/setup.lua`: `remove` (last connection gone) and `M.clean` remove
     `M.GUARD` and delete the table; `check` reports `firewall.@defaults[0].auto_includes = '0'`
     as a Technical-details line ("the firewall is set not to load added files; the boot guard is
     off").
   - `router/cli.lua` `_uninstall`: next to `nft delete table inet lookout`, also
     `nft delete table inet lookout_guard` and the file (covers a module that fails to load).
   - `packaging/tarball/uninstall.sh.in` (`#@else` branch only): `rm -f
     /usr/share/nftables.d/ruleset-post/40-lookout-vpn.nft; nft delete table inet lookout_guard
     2>/dev/null`. `packaging/manifest`: no line (the file is made at run time). Not added to
     `files/lookout.keep`: after a sysupgrade the file is gone together with lookout.
   - Schema, mock: `vpn.guard: true|false` on the document only if the page is to show it
     (default: no; Health item `vpn_guard_off` only when `auto_includes` is 0).
   - Tests: `tests/unit/generic_probes_test.lua` (`guard_script(nil)` is nil; text for one and
     two slots; a bad name is dropped; `script()` output unchanged byte for byte);
     `tests/unit/vpn_test.lua` (`hold`: block yes, direct no, inherit follows the connection,
     health ignored; no write when the text is unchanged; removal when the last `block` device
     goes); `tests/unit/cli_test.lua` and `vpn_flow_test.lua` (clean and remove delete the file);
     `dev/openwrt-test/actions.lua` (the file loads, `fw4 check` passes with it in place,
     `fw4 reload` keeps both tables, loading it twice is fine); `tests/unit/packaging_test.lua`
     (Airtel scripts still md5-identical).

   **7b. Offload findings** (section 10 item 9): if a hardware-offloaded flow outlives the
   connection-table delete, kick the Wi-Fi device on every VPN change as blocking does and say
   in the confirm dialog that a wired device may keep what it has open until it ends.

   **7c. Tailscale exit nodes (built; hardware check 10.19).** Tailscale routes the whole router
   through its table 52 (rule 5270) once an exit node is set. lookout sets one only for its own
   Tailscale and adds rules just before 5270: 5261 `lookup 52 suppress_prefixlength 0` (the
   Tailscale network for everyone), 5262 `fwmark 0x0/0x0f000000 lookup main` (unmarked traffic
   keeps the normal connection), 5263 `lookup main suppress_prefixlength 1`, 5264 `fwmark
   0x0/0x0f000000 type unreachable` (unmarked with no route in main: unreachable, not the exit
   node), 5265-5268 `fwmark N<<24 lookup 78N` (each slot's marked traffic its own table); IPv6
   5261 Tailscale, 5262 main, 5263 unreachable. They are also netifd `config rule`/`rule6`
   sections `lookout_vpn_exit*`, so they are in place from boot before Tailscale restores its
   exit node (review 2, finding 3a). Refused while another policy-routing tool is there (5262
   would override it for every device). Changed from the candidate design (`not fwmark
   ... lookup main` at 5260): busybox `ip` rejects `not` ("invalid argument 'not'", both images),
   and a single rule would let other slots' marked packets reach table 52's default; the mask match
   and the per-slot lookups fix both (verified with the kernel's `ip route get`). Health from
   `tailscale status --json` (`ExitNodeStatus`, `Peer[].ExitNodeOption`); one exit connection at a
   time; Stop using runs `tailscale set --exit-node=`. Without lookout's Tailscale the dialog says
   to set up remote access first, with a link.

   **6, as built.** `vpn/tunnels.lua` finds netifd WireGuard without a listen port, kernel
   WireGuard and tun/tap devices, and OpenVPN `dev`s; only point-to-point devices are usable (a
   tap device needs a gateway; an OpenVPN server is not a way out). `vpn_adopt` stores `owner
   'outside'`; the firewall consent is `fw_zone` (the device joins `lookout_vpn`) or `fw_forward`
   (forwardings into its own zone). The card says it was set up outside lookout, has no Edit, key
   or Restart, and Remove reads "Stop using" (the tunnel stays).

   Later option, not scheduled: carry IPv6 through the tunnel when the provider's file has an
   IPv6 address (section 15, B6).

## 12. Changed from the draft, and why

1. Routing tables 78NN -> 781-784: busybox `ip` refuses ids above 1023 (verified).
2. IPv6 rules removed; IPv6 is refused by the guard, not routed. Simpler and leak-proof.
3. Mark mask narrowed to 4 bits; 4 connections at most.
4. "When the VPN stops" is in the engine from round 1, as set membership, with stall detection.
5. NAT and MSS clamp moved into lookout's table: the firewall needs only a forwarding, which
   lookout adds with consent instead of only reporting it missing.
6. DNS through the VPN designed in from the start (two small chains), per connection and per device.
7. A VPN page with setup replaces the Settings card; the engine no longer assumes a tunnel exists.
8. Setup reuses the remote-access job runner and consent pattern; no new program file.
9. Secrets rules written down: where keys may exist, which `wg` commands are forbidden, a test
   that greps for the key.
10. The page sends parsed fields, never the raw file, so command lines in a file cannot reach the
    router.
11. "Fails closed" corrected: the boot window and a deleted table fail open.
12. Golden claim corrected: `caps.vpn` changes the v2 golden documents.
13. UI logic that must be tested moved into `model.js`, since `dev/test-ui.mjs` has no DOM.
14. Segment `proto` added at the probe, because the draft's interface filter had no field to read.
15. Uninstall removes firewall and network sections too (owner decision 4), not only rules.
16. OpenVPN import rejected with reasons; QR import added by the owner (picture-based, round 3); exit nodes moved to a last-round spike.

## 13. Remaining risks

- Until round 7a, the boot window before lookoutd starts sends "No internet" devices out by the
  normal connection. After 7a that is closed; what stays open is a sysupgrade until lookout is
  installed again (the guard file is not kept), and a router whose firewall has `auto_includes`
  turned off.
- Open owner question: should the guard file survive a sysupgrade (kept under `/etc/lookout/`
  and named in `/etc/config/firewall`)? Then "No internet" devices stay offline until lookout is
  installed again, with no page to say why. The plan assumes no.
- A mistake in the guard file would stop the whole system firewall from loading. Guarded by
  `nft -c -f` before the file is put in place, by using only statements the system firewall uses
  itself plus the MAC set, and by a package smoke test that runs `fw4 check` with the file.
- `/etc/init.d/firewall stop` deletes every table, lookout's too. Blocks and VPN routing are back
  only at the next 30-tick check (after section 16 item 1; today not until lookoutd restarts).
- Devices that change their private Wi-Fi address leave the VPN; devices behind a repeater that
  rewrites hardware addresses are invisible as single devices. Traffic that reaches the router
  without an Ethernet header (from another tunnel) never matches a MAC rule.
- Hardware flow offload may keep an open connection on its old path after a toggle, even after
  the connection-table delete (section 10 item 9).
- Without `/proc/net/nf_conntrack` writes and without the `conntrack` tool (custom kernels),
  open connections stall or stay on the old path after a toggle.
- A multi-WAN balancer makes per-device VPN unavailable; a second policy-routing tool is fine
  unless its base priority was moved to 8110-8396 (its clean-up would delete lookout's rules;
  the 30-tick check puts them back).
- Port forwards to a routed device stop working.
- With DNS left on the router (the default) the provider of the normal connection still sees the
  lookups; a "DNS leak test" shows that. The settings row says so.
- The network restart after a first install interrupts the whole home for about 10 seconds.
- A kernel-module feed that no longer matches the running kernel (snapshot or custom builds)
  makes the install fail; the page can only say so.
- The firewall zone name is 11 characters, the classic limit; checked on hardware (item 3).
- A second tool that changes marks in the same 4 bits after lookout's check goes unnoticed until
  the next check.
- Stall detection relies on keepalive; an outside tunnel without it only gets down detection.
  A clock step at boot can show one false "not answering" reading (section 16 item 8).

## 14. Owner decisions (answered 2026-12-10)

1. QR import: ship now (round 3), picture-based as in section 1.
2. "WireGuard" may appear in UI copy.
3. Hardware: pending; see the testing notes in the conversation.

## 15. Borrowed from pbr

Studied: `net/pbr` in openwrt/packages. `master` (commit f723691) has 1.2.4-r2, a ucode rewrite
(`files/lib/pbr/*.uc`); `openwrt-24.10` and `openwrt-25.12` both have 1.2.2-r20, one shell file
(`files/etc/init.d/pbr`, identical on the two branches). The techniques below are the same in
both; references are `master` unless marked "1.2.2". Also read: its documentation for 1.2.4, the
system firewall's source (firewall4: `root/sbin/fw4`, `root/usr/share/ucode/fw4.uc`,
`templates/ruleset.uc`) and OpenWrt's kernel patch `600-netfilter_conntrack_flush.patch`.
Owner decision: lookout keeps its own engine and does not depend on pbr. This section is for
developers; none of these names appear in user-facing text.

### A. Adopted

| # | Technique | pbr source | Why it fits lookout |
|---|---|---|---|
| A1 | **Rules in a file the system firewall includes itself.** pbr writes its rules to `/usr/share/nftables.d/ruleset-post/30-pbr.nft`; the firewall includes every `*.nft` there at start, reload and restart. It checks the file with `nft -c -f` before copying it into place. | `pkg.uc:19-20`; `nft.uc:294-314`; 1.2.2 `init.d/pbr:67-68, 1058-1062`. Firewall side: `fw4.uc:906-911` (automatic includes), `ruleset.uc:478` (`ruleset-append`), `/etc/init.d/firewall` `START=19`. | Closes the boot gap and the "table deleted" case for `block` devices (round 7a). lookout's file has its own table, so it needs no firewall reload to take effect (pbr's rules live inside the firewall's table and need `fw4 -q reload` every time). Verified in both test images: the file loads, loads twice, `fw4 print` includes it, `fw4 check` passes. |
| A2 | **`suppress_prefixlength 1`, not 0.** | `config.uc:61` (default `1`), `pbr.uc:1387-1396`; 1.2.2 `init.d/pbr:768, 2548` | Skips the `/1` pair another tunnel may put in the main table, as well as the default route. lookout keeps its rule tied to its mark (pbr's applies to all traffic). Verified with `/bin/busybox ip`. |
| A3 | **`unreachable default` in the connection's table** (its strict mode). | `pbr.uc:1005-1013, 1019-1024`; 1.2.2 `init.d/pbr:2351, 2362`; documentation, "Strict Enforcement" and footnote 9 | A second layer under the guard that does not depend on nftables. lookout adds it beside the real route at metric 65535 instead of swapping routes on an event, so there is no moment with an empty table (pbr has one: "it takes time before routes are cleaned up, if started immediately a leak can occur", `init.d/pbr:94-95`). Verified with `/bin/busybox ip`. |
| A4 | **Check before install, keep the old file on failure.** | `nft.uc:303-312` | One bad include stops the whole firewall from loading; pbr's changelog for 1.2.3 lists six separate bugs of exactly this kind (a quote in a name, a bad timeout value, a missing set). lookout writes the guard from validated names only and still checks it. |
| A5 | **Mark set that keeps everyone else's bits; per-packet marks, no connection marks.** | `nft.uc:186-190` (`meta mark set (meta mark & maskXor) \| mark`), `nft.uc:238-240` | Already what `fw_nft.script` does; confirmed as the pattern that coexists with other mark users. Because both mark per packet from the MAC, the two tools do not disturb each other. |
| A6 | **Loose reverse-path filter on the tunnel when strict is on.** | 1.2.2 `init.d/pbr:5-6` (comment); documentation, "WireGuard tunnel" (`rp_filter = 2`, its issue 41) and "Port forwards" | OpenWrt's default is 0, so this is one procfs read in the common case. |
| A7 | **Staying out of pbr's numbers.** pbr: mask `0x00ff0000`, marks `0x00010000` upward (`etc/config/pbr:3, 20`; `pbr.uc:1212, 1287`); rule priorities from 30000 downward, one per interface (`pbr.uc:1213, 1288`); its clean-up deletes **every** rule from base-255 to base+1 (`nft.uc:675-724`; documentation, "A Word About uplink_ip_rules_priority"); tables are the next free id in `/etc/iproute2/rt_tables`, named `pbr_<interface>` (`nft.uc:36-52`, `pbr.uc:967-980`). | as cited | lookout's `0x0f000000`, 8110-8141 and 781-784 collide with none of this at the defaults. lookout writes nothing to `rt_tables` (numeric ids; 781-784 are far above the ids pbr hands out, which start after the highest listed, normally 256). Hardware item 12 checks the rules survive a pbr restart. |
| A8 | **"Default route by device" only for point-to-point links; otherwise a gateway is needed.** | `network.uc:126-138` (`POINTOPOINT` or xfrm), `pbr.uc:1007-1013`; gateway from `ubus network.interface.X status` `route[]`, then `ip route show dev X table all` (`network.uc:25-36, 273-292`) | For round 6 (tunnels already on the router): adopt a device only when `/sys/class/net/X/flags` has the point-to-point bit (0x10), which covers WireGuard and tun; refuse a tap or other multi-access device with a reason instead of guessing a gateway. |
| A9 | **Finding tunnels**: WireGuard by `proto` without `listen_port` (with one it is a server and is left alone), OpenVPN by device name `tun*`/`tap*` or `/sys/devices/virtual/net/X/tun_flags`. | `network.uc:90-104` | Matches the plan for round 6; add the `listen_port` test so a WireGuard server on the router is not offered as a connection. |
| A10 | **MAC match covers both address families with one rule.** | `nft.uc:1202-1204` (`ether saddr`), sets `type ether_addr` `nft.uc:544-548`; documentation, "Match local devices by MAC address, not by IP" | Confirms the guard design: one rule holds IPv4 and IPv6. The same text documents the limit lookout shares: no Ethernet header, no match. |

Found while studying, not pbr's: **connection-table delete through `/proc/net/nf_conntrack`**
(OpenWrt kernel patch, section 2 "Toggle"). pbr never deletes connections and does nothing about
flow offload (no occurrence of either in its source or documentation), which is why its users are
told to restart clients. lookout does both.

### B. Not adopted

| # | pbr technique | Source | Why not |
|---|---|---|---|
| B1 | Switching off all forwarding (`ip_forward=0`) while rules are rebuilt. | `pbr.uc:122-146`, `init.d/pbr:57-58, 90-97` | Cuts every device, and its documentation admits forwarding can stay off after a crash. lookout swaps its table in one `nft -f` transaction, so there is no window to cover. |
| B2 | Deleting the include file at boot and rebuilding everything after the WAN is up. | `init.d/pbr:47`; 1.2.2 `init.d/pbr:2861-2863` | That is pbr's own boot gap (its file holds resolved addresses and interface state). lookout's guard file holds settings only, so it can stay. |
| B3 | Putting chains inside the firewall's own table (`inet fw4`) and reloading the firewall on each change. | `nft.uc:229-235, 306` | A firewall reload per change, and its changelog shows a clean-up bug that broke LAN-WAN forwarding. lookout keeps its own tables. |
| B4 | Routes and rules handed to netifd (`ip4table`, `config rule` with `mark`/`mask`). | `pbr.uc:1736-1935` (options set near `:1865-1871`) | Elegant and survives restarts without a daemon, but it means `route_allowed_ips '1'` with `ip4table`: one mistake puts the whole router on the VPN. It also cannot be used for tunnels lookout did not create. With the boot guard the only gain is a few seconds of VPN at boot. Revisit if the 30-tick re-check proves too slow. |
| B5 | procd interface triggers and a hotplug script to follow interfaces. | `init.d/pbr:105-141`; `files/etc/hotplug.d/iface/70-pbr` (in the tree, not installed by its Makefile); documentation footnote 8 ("this method doesn't always work") | lookoutd already reads one sysfs file per connection in use each cycle; that is cheaper and has no missed-event case. |
| B6 | IPv6 through the tunnel (`-6` rules and a `-6` default route per table, behind `ipv6_enabled`, off by default). | `pbr.uc:1028-1053`, `etc/config/pbr:4` | pbr adds no IPv6 NAT; it relies on the zone. For lookout it would be: the `-6` rule pair, `-6 default dev X` and `-6 unreachable default` in table 78N, one `meta nfproto ipv6 ... masquerade` line, and only when the provider's file has an IPv6 address. About 15 lines, but it needs a real dual-stack account to test. Refusing IPv6 for routed devices is sound meanwhile (A10), and stricter than pbr's default, where an IPv4-address policy lets IPv6 leak. Later option. |
| B7 | DNS policies as a plain `dport 53 dnat` and domain sets filled by dnsmasq. | `pbr.uc:321-414` (`dnat ip to` near `:354`); `nft.uc:480-529` | The DNAT is what `vpn_dns` already does. Domain-based routing is out of scope; its documentation lists the failure cases (client caches, encrypted DNS, a window after every restart). |
| B8 | `ip rule add sport <listen_port>` for a WireGuard server on the router. | `pbr.uc:1324-1343` | Only needed when the router's own default route is a tunnel. lookout never changes the default route. |
| B9 | Named tables in `/etc/iproute2/rt_tables`; mark and priority handed out per interface in configuration order. | `nft.uc:36-52`, `pbr.uc:1287-1288` | Its changelog shows marks moving when the interface order changes (a split-uplink bug that routed traffic out of the wrong tunnel). lookout's slot fixes mark, table and priority together. |
| B10 | Router's own traffic and ICMP through a tunnel (`output` chain, `icmp_interface`). | `pbr.uc:993-999` | Per-device routing only; the router keeps the normal connection (section 7.4, row "conn"). |

Points where pbr is weaker and lookout must not copy it: its kill switch is global, routing-only
and has the window in A3; a tunnel that is up but dead is not detected; it has no guard for IPv6
when a policy names an IPv4 address; "killswitch router mode" is explicitly unsupported
(documentation, footnote 4).

## 16. Code changes needed now

Against the branch as it is (`feat/device-vpn`, uncommitted). Ordered by risk. Items marked
(setup) touch files another agent is finishing; apply after that lands.

1. **`vpn.lua` `V:apply` / `V:check`: a lost route is never put back.** The route signature is
   `dev#ifindex` (`want[c.slot]`, near `:303`). A link that goes down and up with the same
   interface number (`ip link set X down/up`, an adopted tun device) loses `default dev X` and
   the signature does not change, so the device has no internet until lookoutd restarts. Also
   `ip route replace` fails silently when X is not up yet and the slot is still recorded as
   applied. Fix: signature `dev#ifindex#up`; record the slot as applied only when the device is
   up; in `V:check` run `ip route show table <78N>` for slots in use and clear
   `V.applied.routes[slot]` when `default dev` is missing; in the same check compare
   `fw:status().table` (and `.guard` after 7a) and call `V:apply(true)` when a table is gone.
   Section 2 "Re-apply" promised this; none of it is in the code. Tests in `vpn_test.lua`.
2. **`lookoutd.lua:197` and `L.vpn_load` (`:202-219`): start order.** `FW:sync(l)` rebuilds the
   table without the VPN part, then `vpn_load(true)` applies with empty health. On every lookoutd
   restart there is a moment without marks and guard (with flow offload, a connection opened in
   it can stay on the WAN), and `direct` devices are sent to the normal connection for one cycle
   and back, cutting what they have open. Fix: when a `config vpn` exists, skip the bare
   `FW:sync` and run `L.vpn:load(); L.vpn:check(now()); L.vpn:apply(true)` (`vpn_sync` carries
   the blocks); without one, today's line unchanged, so the command golden does not move.
3. **`vpn.lua` `flush` (`:266-275`) and `lookoutd.lua:214` `ips`: connections are only deleted
   for one IPv4 address and only with the `conntrack` tool.** With flow offload on, a device
   just sent through the VPN keeps its open IPv6 connections on the WAN (offloaded flows skip the
   guard). Fix: `fw_nft.lua` new `o:flush(ips)`: when `/proc/net/nf_conntrack` exists, write each
   address to it; else `conntrack -D -s` and `-d`. Validate each address strictly as a full IPv4
   or IPv6 literal before writing: anything without `.` or `:` written there **deletes every
   connection on the router**. `ips` returns all the device's addresses, IPv4 and IPv6 (the
   neighbour table lookoutd already holds). `o:block` uses the same function;
   `status().flush` becomes `"proc" | "conntrack" | nil`. Update the confirm sentence (section 2).
4. **`vpn.lua` `M.route_cmd` (`:146-154`):** `suppress_prefixlength 0` -> `1`; append
   `ip route replace unreachable default table <78N> metric 65535`. `rule_off_cmd` already
   flushes the table. Update `vpn_test.lua` text and the `/bin/busybox ip` step in
   `dev/openwrt-test/actions.lua`.
5. (setup) **`vpn/setup.lua` `M.other` / `M.parse_rules` (`:70-97`), `check` (`:130-138`):** a
   multi-WAN balancer only raises the notice, but with it active a routed device can never get
   out (section 2). Fix: when its init script is enabled, or an `fwmark` rule with a priority
   below 8100 has a mask touching bits 8-13, answer `why = "marks_in_use"`. Keep `other = true`
   for the rest.
6. **`vpn.lua` route apply: reverse-path filter** (section 2): read
   `/proc/sys/net/ipv4/conf/all/rp_filter` and the device's; when either is 1 write 2 to the
   device's. One line in the `route_cmd` path, through `sys.readf`/`sys.writef`.
7. **`fw_nft.lua` `M.script` guard line (`:97`):** the tunnel exception also lets a routed
   device's IPv6 into the tunnel when the provider's address has an IPv6 subnet, unmasqueraded.
   Add before it, per slot: `ether saddr @vpn_N meta nfproto ipv6 oifname != { <LAN devices> }
   counter reject with icmpx admin-prohibited`. Low risk, small leak (the device's IPv6 address
   to the VPN's inner subnet only). Changes the VPN part of the script only.
8. **`vpn.lua` `M.state_of` (`:203-208`):** "stalled" from one reading of handshake age. A clock
   step (time sync at boot) shows it falsely once, which moves `direct` devices to the normal
   connection and back. Fix: stalled only on two readings in a row, or keep the plan's rule
   (sent bytes growing, received not).
9. **Round 7a** as listed in section 11 (new code, no fix to existing behaviour).
10. **`router/www/model.js` `vpnParse`:** treat `AllowedIPs = 0.0.0.0/1, 128.0.0.0/1` as the
    whole internet (some providers' files use the pair); today it is refused as "only carries
    part of the internet". Test in `dev/test-ui.mjs`.
11. **Copy:** the device page line for a routed device with a port forward (section 2: done,
    with the data behind it, `devices[].fwd`; also in the confirm and Add devices); the
    DNS row's sentence about who still sees lookups (section 13).
