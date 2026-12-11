# Remote-access fakes (phase 10)

Stand-ins for `tailscale`, `tailscaled`, `cloudflared`, the package managers (which also install
the VPN's `wireguard-tools`, see `../vpn/README.md`) and the verification fetch, so the guided set-up (`router/lib/lookout/remote/`) can be tested without a network,
an account or a real token. Two users:

- `tests/lib/sandbox.lua` (unit and API tests): a sys whose paths live under a temp root
  (`$FAKE_ROOT`); `sandbox-bin/` (uci, ip, uname, logread) comes first on its PATH.
- `dev/openwrt-test/smoke-remote.sh` (end to end, through the installed package): the fakes are
  copied to their real paths in a throwaway container (`FAKE_ROOT` empty); `apk`/`opkg`/`curl`
  hand everything that is not theirs to the real program (`<name>.real`).

Behaviour switches are files in `$FAKE_ROOT/var/fake/`:

| file | values | effect |
|---|---|---|
| `pm` | `feed` (default), `nocf` (no cloudflared in the feed), `offline`, `noinstall` (the dry run works, the install does not) | `apk` / `opkg` |
| `ts.login` | `wait` (default), `approval` | what `tailscale up` does after the sign-in link |
| `ts.status-slow` | present | a keyed `up` waits until `tailscale status` has read the state, and that status answers only after the `up` ended (an old answer) |
| `ts.serve` | `ok` (default), `enable` (waits for HTTPS to be turned on), `fail` | `tailscale serve` |
| `ts.peers` | lines `IP name 1\|0` (online) | other nodes in `tailscale status --json`, each offering to be an exit node |
| `ts.exit` | an address from `ts.peers` | the exit node in use (`ExitNodeStatus`); `tailscale set --exit-node=IP` writes it, `--exit-node=` removes it; each `set` is logged to `ts.set-args` |
| `ts.set-fail` | present | `tailscale set --exit-node=IP` fails (the tailnet does not allow it) |
| `cf.conns` | number (default 4) | `cloudflared_tunnel_ha_connections` |
| `verify` | `access` (default), `public`, `unreachable`, `530` | the anonymous request to the hostname |
| `uname` | e.g. `aarch64`, `mips` | `uname -m` (sandbox only) |

`pm/` holds real `apk query` and `opkg info` output (OpenWrt 25.12.6 and 24.10.4, aarch64,
captured 2026-12-07). Test tokens are built from `{"a":"fixture","t":"fixture","s":"fixture"}`;
nothing here is a real credential.
