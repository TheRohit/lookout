#!/bin/sh
# Repository guards (plan sections 2 and 12.2), run by dev/test.sh:
#  1. the old name (netdash, NETDASH, nd_, ND_) appears only in the rename tooling, its tests,
#     the frozen v1 reference, the real pre-rename Airtel capture and lines marked "rename-shim"
#     (the compatibility shims)
#  2. Airtel-only strings appear in router/ code only inside the Airtel profile and vendor/airtel/
#     (and isp.lua, the table of providers known by address range or login, Airtel among them)
#     and in router/www/ (the UI takes the ISP name from wan.isp; icons.js, the brand logos, may
#     name the brand)
#  3. only sys.lua touches the OS: no nixio/jsonc require, io.popen or os.execute elsewhere in
#     lookoutd.lua, api.lua or lib/lookout/ (httpd.lua and probe.lua are standalone socket helpers)
#  4. the only .env files git sees are tests/**/turso.env, and they hold the fixture's fake values
#  5. public release: the owner's hostname appears nowhere, and the Worker template carries no
#     Cloudflare account id, zone id, Access AUD tag or token (long hex strings, account_id)
#  6. no dev script defaults to a real device's address, MAC or id (a radio's MAC can be looked up
#     to a street address): they come from the environment or an untracked file (dev/real-ap.env)
set -u
cd "$(dirname "$0")/.."
rc=0
files() { git ls-files -co --exclude-standard "$@" | while read -r f; do [ -f "$f" ] && echo "$f"; done; }
report() { echo "check-names: $1"; printf '%s\n' "$2" | sed 's/^/  /'; rc=1; }

OLDNAME='netdash|NETDASH|(^|[^A-Za-z0-9_])(nd_|ND_)'
# the script's own name (rename-from-netdash.sh) is fine anywhere; docs/deploy-airtel.md is the runbook for it
# tests/fixtures/airtel-real/ is a recording of the router before the rename: its dnsmasq.conf and
# rc.local markers name the old paths, as the live router does until rename-from-netdash.sh runs
# Filter with one repository scan before applying the per-line exceptions.
hits=$(git grep --untracked -IlE "$OLDNAME" | grep -vE '^(tests/legacy/|tests/golden/|tests/fixtures/airtel-real/)' |
  grep -vE '^(CHANGELOG\.md|docs/plan-generic-openwrt\.md|docs/deploy-airtel\.md|docs/dev-notes\.md|dev/check-names\.sh|tests/harness/legacy\.lua|tests/unit/golden_test\.lua|tests/unit/rename_test\.lua|tests/unit/api_test\.lua|packaging/tarball/rename-from-netdash\.sh|dev/mockups/(home|new-views)\.html|router/geo\.bin|docs/.*\.png)$' |
  while read -r f; do sed 's/rename-from-netdash//g' "$f" | grep -nIE "$OLDNAME" 2>/dev/null | grep -v 'rename-shim' | sed "s|^|$f:|"; done)
[ -z "$hits" ] || report "old name outside the rename tooling (mark shims with rename-shim)" "$hits"

AIRTEL='ppp111|br0|192\.168\.1\.|ccctest|rtk_wifi6|wlan0|wlan1|RTW|Airtel|/tmp/app'
hits=$(git grep --untracked -nE "$AIRTEL" -- 'router/*.lua' 'router/*.sh' 'router/lib/*' \
  ':!router/lib/lookout/profiles/airtel_aot5222zy.lua' ':!router/lib/lookout/vendor/airtel/*' ':!router/lib/lookout/isp.lua')
[ -z "$hits" ] || report "Airtel-only strings outside profiles/airtel_aot5222zy.lua and vendor/airtel/" "$hits"
WWW='Airtel|/tmp/app|AOT5222|ppp111|rtk_wifi6|ccctest'
hits=$(git grep --untracked -nE "$WWW" -- 'router/www/*.js' 'router/www/*.html' 'router/www/*.css' ':!router/www/icons.js')
[ -z "$hits" ] || report "Airtel-only strings in router/www/ (take the ISP from wan.isp)" "$hits"

OS='require *\(? *"(nixio|nixio\.fs|luci\.jsonc)"|io\.popen|os\.execute'
hits=$(git grep --untracked -nE "$OS" -- router/lookoutd.lua router/api.lua 'router/lib/*.lua' \
  ':!router/lib/lookout/sys.lua' ':!router/lib/lookout/replay.lua')
[ -z "$hits" ] || report "OS access outside sys.lua" "$hits"

FAKE_ENV='TURSO_URL=https://fixture.invalid
TURSO_TOKEN=fixture-not-a-token'
hits=$(files | grep -E '\.env$' | while read -r f; do
  if ! echo "$f" | grep -qE '^tests/.*/turso\.env$'; then echo "$f: .env file not ignored"
  elif [ "$(cat "$f")" != "$FAKE_ENV" ]; then echo "$f: not the fake fixture values"; fi; done)
[ -z "$hits" ] || report "secrets files git would pick up" "$hits"

# untracked design mockups (dev/mockups/*.html, local only) are skipped; a committed one is checked.
# lookout.rohitm.dev is public on purpose: the release files (install.sh, dev/publish-r2.sh)
hits=$({ git grep --untracked -IlF 'rohitm.dev' -- . ':!dev/mockups/*'; git grep -IlF 'rohitm.dev' -- 'dev/mockups/*'; } | grep -vE '^(dev/check-names\.sh|tests/unit/registry_test\.lua|.*\.png|router/geo\.bin)$' |
  while read -r f; do sed 's/lookout[.]rohitm[.]dev//g' "$f" 2>/dev/null | grep -nIF "rohitm.dev" | sed "s|^|$f:|"; done)
hits="$hits$(files 'worker/*' | grep -vE '(package-lock\.json|README\.md)$' |
  while read -r f; do grep -nIE '[0-9a-fA-F]{32,}|"?account_id"?[[:space:]]*[:=]|zone_id' "$f" 2>/dev/null | sed "s|^|$f:|"; done)"
[ -z "$hits" ] || report "owner-specific values in a public file (use example.com and environment variables)" "$hits"

hits=$(git grep --untracked -nE '\$\{[A-Z_]*(MAC|ADDR|AP_ID)[A-Z_]*:-[^}]' -- 'dev/*.sh' ':!dev/check-names.sh')
[ -z "$hits" ] || report "a real device's address, MAC or id as a default in a dev script (read it from the environment or an untracked file)" "$hits"

[ $rc = 0 ] && echo "check-names: ok"
exit $rc
