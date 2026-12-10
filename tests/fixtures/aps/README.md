# Stock access point answers (synthetic)

**Synthetic.** No OpenWrt access point with radios was available, so these are the `data` part of
each ubus answer, written by hand from the shapes in the upstream sources (fields, nesting, units,
signedness), with made-up values. `tests/unit/aps_test.lua` serves them from a simulated
uhttpd + rpcd; `tests/unit/ap_poll_test.lua` publishes them as ubus objects (ucode) behind the
real rpcd and uhttpd-mod-ubus of the test image.

| File | ubus call | Shape from |
|---|---|---|
| `system-info.json`, `system-board.json` | `system info`, `system board` | procd `system.c` |
| `iwinfo-devices.json` | `iwinfo devices` | rpcd `iwinfo.c` `rpc_iwinfo_devices` |
| `iwinfo-info.json` | `iwinfo info {device}`, one answer per interface (keyed by interface here) | `rpc_iwinfo_info` |
| `iwinfo-assoclist.json` | `iwinfo assoclist {device}`, per interface | `rpc_iwinfo_assoclist` + `rpc_iwinfo_add_rateinfo` (rates kbit/s, `mhz` = width) |
| `hostapd-get-clients.json` | `hostapd.<if> get_clients`, per interface | hostapd `ubus.c` 24.10 / 25.12 (no `connected_time`, no `inactive`; rates in 10 bit/s, the stock unit, as on the Archer C6 v2 below; `system-board.json` says 25.12.6, which settles the unit for `phy1-ap1`, whose station iwinfo does not list) |
| `hostapd-get-status.json` | `hostapd.<if> get_status`, per interface | hostapd `ubus.c` 24.10 / 25.12 (`airtime.utilization` 0..255) |
| `hostapd-get-clients-stock.json` | `hostapd.<if> get_clients` on stock OpenWrt 23.05 / 24.10 / 25.12 | hostapd `ubus.c` there (rates in 10 bit/s: the kernel's 100 kbit/s turned into kbit/s by `driver_nl80211.c`, then times 100). Real numbers from a TP-Link Archer C6 v2 on 25.12.6: 26000000 / 26330000 where iwinfo said 260.0 / 263.3 MBit/s; the 2.4 GHz station's 6500000 / 7220000 (65 / 72.2 MBit/s) is all slow, so the size of the numbers cannot tell the unit there |
| `hostapd-get-clients-mld.json` | `hostapd.<if> get_clients` of an MLD BSS | hostapd `ubus.c` on OpenWrt main (`hostapd_ubus_sta_mld_add`: `ap_mld_address`, `assoc_link_id`, `links[{link_id,address,bssid}]`; the MLD is listed once, under its MLD address) |

The access point: `phy0` 2.4 GHz with `phy0-ap0` (ExampleNet), `phy1` 5 GHz with `phy1-ap0`
(ExampleNet) and `phy1-ap1` (ExampleNet-guest), and `phy1-sta0`, a client uplink (no hostapd
object). Stations:

| MAC | Where | What it tests |
|---|---|---|
| `02:00:5e:30:00:01` | phy0-ap0 | HT station in both sources |
| `02:00:5e:30:00:02` | phy0-ap0 | not authorized (left out) |
| `02:00:5e:30:00:03` | phy1-ap0 | HE station in both sources |
| `02:00:5e:30:00:04` | phy1-ap0 | `wds: true`, a repeater (uplink) |
| `02:00:5e:30:00:05` | phy1-ap1 | hostapd only |
| `02:00:5e:30:00:06` | phy1-ap1 | iwinfo only |

## The live join/leave stream (`live-stream.txt`; recorded, MACs replaced)

`GET /ubus/subscribe/hostapd.phy1-ap0` with the read-only session, as an Archer C6 v2 on OpenWrt
25.12.6 sent it (body only, before uhttpd's chunking; `tests/unit/apevents_test.lua` chunks it as
uhttpd does on HTTP/1.1 and splits it at every size). The event types, their order and the fields
are the real ones; the addresses are test addresses (`02:00:5e:40:00:2x` are phones passing by:
probes only; `02:00:5e:40:00:11` joins and leaves: auth, assoc, sta-authorized, then two disassoc
for one leave; `02:00:5e:40:00:12` is given up on: inactive-deauth, then disassoc) and the
capability blobs are one phone's, repeated.

## Two interfaces at once (`live-band-change.txt`)

The same stream on both interfaces of an Archer C6 v2 on OpenWrt 25.12.6 (`phy0-ap0` 5 GHz,
`phy1-ap0` 2.4 GHz), one line per stream line with its time and interface, in sequences (`@ name`).
Recorded there: a device's own leave is `disassoc` twice, then `inactive-deauth` about a second
later, when hostapd frees the station (so `inactive-deauth` does not always mean out of range: when
hostapd gives up on a quiet device it comes first, as in `live-stream.txt`). `drop-out` is a phone
off 5 GHz for 3 s, as recorded. The two band changes (leave first; join first, the old interface's
lines 2 to 3 s later) are put together from those recorded lines. `tests/unit/aplive_test.lua`
feeds each interface's lines through its own stream parser, in time order.
