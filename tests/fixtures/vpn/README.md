# VPN fakes (per-device VPN, round 2)

Stand-ins for `wg`, `ubus` (the network service), `nft` and `/etc/init.d/network`, so the
connection setup job (`router/lib/lookout/vpn/setup.lua`) can run in `tests/lib/sandbox.lua`
(`SB.new(T, { vpn = true })`) without a kernel module, netifd or a VPN account. The package
managers are the remote-access fakes (`../remote/bin/apk`, `opkg`), which also know
`wireguard-tools` and `kmod-wireguard`; their sizes in `../remote/pm/` are made up (about the
24.10 feed's sizes as noted in the plan), not recorded output.

Behaviour switches are files in `$FAKE_ROOT/var/fake/`:

| file | values | effect |
|---|---|---|
| `vpn.proto` | `install` (the network service knows WireGuard right after the install), `never` (not even after a restart) | default: only after `/etc/init.d/network restart` |
| `vpn.iface` | `fail` | `ubus call network reload` brings no interface up |
| `wg.hs` | epoch seconds | the latest handshake `wg show <dev> latest-handshakes` reports (default 0: none) |
| `firewall.fail` | present | `/etc/init.d/firewall reload` fails (the recorder in `../remote/init/`) |

Records: `wg.log`, `ubus.log`, `nft.log`, `init-calls.log`; `wg.forbidden` lists any `wg` call
that would print a private key (`show <dev> dump`, `showconf`). The keys the fakes print are
base64 of fixture text, not credentials.
