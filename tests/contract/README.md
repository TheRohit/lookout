# API contract

The contract records requests and replies for dashboard and phone calls. `api.json` covers
`/api/x` (`router/api.lua`), with phone pairing on that endpoint in `mobile.json`.
`setup.json` covers `/api/setup/<name>` (`setup_api.lua`) and `remote.json` covers
`/api/remote/<name>` (`remote/api.lua`). Examples include validation refusals, queued
responses and results, and sign-in errors.

Two adapters answer this contract. Both run the same examples.

- `tests/unit/contract_test.lua` replays every example against the real `api.lua`, run as uhttpd
  runs it (CGI environment), in the OpenWrt test images (`dev/test.sh contract`).
- `dev/contract_test.py` replays the same examples against `dev/mock.py` (with `mock_setup.py`,
  `mock_remote.py`, `mock_sync.py` and `mock_spool.py`) on the Mac (`dev/test.sh` runs it).

The phone integration test (`cd mobile && npm run test:router`) compares the requests and
responses for invitation, first and repeated redemption, and revocation with `mobile.json`.
It also checks that revocation ends the phone's state access. The dashboard and phone
independently test the valid and rejected origins in `tests/fixtures/mobile-origins.json`.

When the router's answer changes, change the example and both tests say which adapter is behind.
A new call gets an example here before the mock answers it. `python3 dev/contract_test.py
--format` keeps the files in their one-line-per-field layout; `LOOKOUT_CONTRACT_DUMP=1` with the
Lua test prints the real replies.

## An example

```json
{ "name": "adblock_allow: refused, not a domain",
  "given": { "queue": true },
  "request": { "method": "POST", "query": "op=adblock_allow", "auth": "key", "body": { "domain": "$(reboot)" } },
  "reply": { "status": 400, "body": { "error": "domain" } } }
```

`given` (all optional; each test sets the router or the mock up to match):

| key | router (contract_test.lua) | mock (contract_test.py) |
| --- | --- | --- |
| `spent: true` | redeem `<invite>` once before the request | same |
| `setup: "new"` | setup state new, a setup code | `--setup jio` |
| `queue: true` | unprivileged: writes go through the spool and answer 202 at once | `--queue` |
| `empty: true` | no state, insights, day or doctor files | `--empty` |
| `detected: true` | the collector's doctor report and setup inventory (`router/`): the firewall probe is `fw_nft`, which the VPN calls need | always (the mock detects at once) |
| `peers: true` | the collector lists lookouts `0000a11ce0000000` at 192.168.1.3 and `0000a11ce0000001` at 192.168.1.4 and .66 (`<run>/peers.found.json`); the second is confirmed at .4 | `--nodes=3 --confirmed=all --same-id=2` |
| `vpn: true` | `config vpn 'c1'` in `lookout.conf` (Home VPN: `iface 'lkvpn1'`, `kind 'wireguard'`, `owner 'lookout'`, `down 'block'`, `list dns4 '10.2.0.1'`) | `--vpn` (Home VPN up, three devices on it) |
| `profile: "airtel"` | `option profile 'airtel-aot5222zy'` (vendor firmware: iptables, no nftables) | `--device airtel` |

The mock runs as `--device generic` unless `profile` says otherwise.

`request`: `method` (GET), `path` (`/api/x`), `query`, `headers` (a POST gets
`Content-Type: application/json` unless `headers` is given), `body` (JSON; `<key>` and `<code>` become
the adapter's dashboard key and setup code), `auth`: `"key"` (the dashboard cookie) or `"setup"` (a
setup session, claimed with the setup code first; needs `setup: "new"`). For a request body of
`{"code": "<invite>"}` each adapter obtains a fresh code from `mobile_invite` on that router.

`reply`: `status`, `body` (a pattern, below), `cookies` (every `Set-Cookie`, in order; `<value>`
stands for the cookie's value).

## Reply patterns

| pattern | matches |
| --- | --- |
| `"<string>"` `"<number>"` `"<bool>"` `"<object>"` `"<array>"` | a value of that type |
| `"<any>"` | any value that is there |
| `{ "<each>": p }` | an array, maybe empty, whose every element matches `p` |
| `[ a, b ]` | an array of exactly these |
| `{ "k": p }` | an object with exactly these keys; with `"...": true` other keys may follow |
| anything else | the same value |

`null` is never compared (luci.jsonc leaves it out), and an empty object equals an empty array
(Lua cannot tell them apart). `tests/contract/match.lua` and `match()` in `dev/contract_test.py`
are the two implementations.
