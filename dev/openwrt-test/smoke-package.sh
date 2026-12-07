#!/bin/sh
# smoke-package.sh <package file>: install lookout's .apk/.ipk in an OpenWrt test container and
# exercise it end to end. dev/smoke-packages.sh runs it in lookout-test:25.12.6 and :24.10.4.
# ubusd, procd and logd are started first: procd acts as a plain service manager when it is not
# PID 1, so the real init script, uci-defaults and package scripts run as on a router. There is
# no netifd, so the "lan" listen address cannot be resolved; the test uses 127.0.0.1.
# Setup codes and keys are masked in the output.
PKG=$1
fails=0; passes=0
ok() { echo "  ok    $*"; passes=$((passes + 1)); }
bad() { echo "  FAIL  $*"; fails=$((fails + 1)); }
check() { d=$1; shift; if "$@" >/dev/null 2>&1; then ok "$d"; else bad "$d"; fi; }
mask() { sed -e 's/[0-9a-f]\{32\}/<setup-code>/g' -e 's/[0-9a-f]\{24\}/<key>/g'; }
step() { echo; echo "== $*"; }
inst() { case "$PKG" in *.apk) apk add --allow-untrusted "$PKG" ;; *) opkg install "$PKG" ;; esac; }
rem() { case "$PKG" in *.apk) apk del lookout ;; *) opkg remove lookout ;; esac; }
proc() { ps w | grep -v grep | grep "$1"; }
owner() { ls -ld "$1" | awk '{print $1 " " $3 ":" $4}'; }
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

mkdir -p /var/run /var/lock /tmp/run
ubusd & sleep 1
procd & sleep 1
logd -S 64 >/dev/null 2>&1 & sleep 1

step "install ($(basename "$PKG"))"
inst 2>&1 | mask
check "init script installed" test -x /etc/init.d/lookout
check "lookout CLI on PATH" test -x /usr/bin/lookout
check "web user lookout (uid 383)" grep -q '^lookout:x:383:383:' /etc/passwd
check "/etc/lookout is root:lookout 0750" [ "$(owner /etc/lookout)" = "drwxr-x--- root:lookout" ]
check "setup code: 32 hex, mode 600, owned by lookout" eval '[ "$(owner /etc/lookout/setup-token)" = "-rw------- lookout:lookout" ] && grep -qx "[0-9a-f]\{32\}" /etc/lookout/setup-token'
check "setup.state is new" [ "$(uci -q get lookout.setup.state)" = new ]
check "port stays 8080 (free)" [ "$(uci -q get lookout.server.port)" = 8080 ]
check "/etc/config/lookout readable by the web user (0644) and keeps its comments" eval '[ "$(owner /etc/config/lookout | cut -c1-10)" = "-rw-r--r--" ] && grep -q "^# lookout settings" /etc/config/lookout'
check "uci-defaults script consumed" test ! -e /etc/uci-defaults/90-lookout
echo "  keep.d/lookout:"; sed 's/^/    /' /lib/upgrade/keep.d/lookout
check "keep.d lists /etc/config/lookout and /etc/lookout/" eval 'printf "/etc/config/lookout\n/etc/lookout/\n" | cmp -s - /lib/upgrade/keep.d/lookout'
if command -v sysupgrade >/dev/null 2>&1; then
  check "sysupgrade -l would keep config and setup code" eval 'sysupgrade -l 2>/dev/null | grep -q "^/etc/config/lookout$" && sysupgrade -l 2>/dev/null | grep -q "^/etc/lookout/setup-token$"'
fi
check "service registered with procd" eval 'ubus call service list "{\"name\":\"lookout\"}" | grep -q "\"lookout\""'
check "no collector before setup (records nothing)" eval '! proc lookoutd.lua'
check "no web server: 'lan' has no address here, and it says so" eval 'logread | grep -q "no address found for server.listen"'

step "listen on 127.0.0.1, reload"
uci -q delete lookout.server.listen; uci add_list lookout.server.listen=127.0.0.1; uci commit lookout
/etc/init.d/lookout reload; sleep 2
proc uhttpd | sed 's/^/    /'
check "uhttpd runs as lookout, bound to 127.0.0.1:8080" eval 'proc "uhttpd -f" | grep -q "^ *[0-9]* lookout .*-p 127.0.0.1:8080"'
check "GET / serves the UI (200)" [ "$(code http://127.0.0.1:8080/)" = 200 ]
check "index.html asks for versioned scripts (app.js?v=...)" eval 'curl -s http://127.0.0.1:8080/ | grep -q "src=\"app.js?v=[0-9a-f]\{8\}\""'
check "no directory listing (-D)" [ "$(code http://127.0.0.1:8080/api/)" = 403 ]
check "api.lua answers: 401 without the key" [ "$(code 'http://127.0.0.1:8080/api/x?op=state')" = 401 ]
lookout key --new >/dev/null
K=$(lookout key)
check "key file root:lookout 0640" [ "$(owner /srv/lookout/key)" = "-rw-r----- root:lookout" ]
check "api.lua with the key, before setup: 503 collector not running" eval "curl -s -b lookout_key=$K 'http://127.0.0.1:8080/api/x?op=state' | grep -q 'collector not running'"
check "run dir: cmd/ lookout 0750, cmd-done/ root:lookout 0750" eval '[ "$(owner /tmp/lookout/cmd)" = "drwxr-x--- lookout:lookout" ] && [ "$(owner /tmp/lookout/cmd-done)" = "drwxr-x--- root:lookout" ]'

step "lookout CLI"
lookout version
lookout status | mask
echo "  -- lookout doctor"; lookout doctor 2>&1 | mask; echo "  (exit $?)"
check "doctor degrades with a clear message while lib/lookout/doctor.lua is missing" eval 'lookout doctor 2>&1 | grep -q "not part of this build yet"'
echo "  -- lookout setup"; lookout setup | mask
check "setup --show-token prints the code" eval '[ "$(lookout setup --show-token)" = "$(cat /etc/lookout/setup-token)" ]'
echo "  -- lookout logs -n 3"; lookout logs -n 3 | mask
check "lookout url" eval '[ "$(lookout url)" = "http://127.0.0.1:8080/" ]'
check "unknown command exits 2" eval 'lookout frobnicate >/dev/null 2>&1; [ $? = 2 ]'

step "geo update from a local server"
mkdir -p /tmp/geosrv && printf 'LKGEO1\nfake location table for the smoke test\n' > /tmp/geosrv/geo.bin
( cd /tmp/geosrv && sha256sum geo.bin | cut -d' ' -f1 > geo.bin.sha256 )
uhttpd -f -h /tmp/geosrv -p 127.0.0.1:8099 >/dev/null 2>&1 & GEO=$!; sleep 1
lookout geo update --url http://127.0.0.1:8099/geo.bin
check "geo.bin saved in the data dir, checksum verified" cmp -s /tmp/geosrv/geo.bin /srv/lookout/geo.bin
check "collector's path linked to it (until phase 8)" test -L /usr/lib/lookout/geo.bin
check "a wrong checksum is refused" eval '! lookout geo update --url http://127.0.0.1:8099/geo.bin --sha256 0000000000000000000000000000000000000000000000000000000000000000'
printf 'not a geo file\n' > /tmp/geosrv/bad.bin
check "a file that is not a geo database is refused" eval '! lookout geo update --url http://127.0.0.1:8099/bad.bin --no-verify'
kill $GEO

step "finish setup by hand: the collector starts"
uci set lookout.setup.state=complete; uci commit lookout
/etc/init.d/lookout reload; sleep 6
proc lookoutd.lua | sed 's/^/    /'
check "collector runs as root, niced" eval 'proc lookoutd.lua | grep -q "^ *[0-9]* root .* SN "'
check "api.lua serves state.json (200, JSON with you=127.0.0.1)" eval "curl -s -b lookout_key=$K 'http://127.0.0.1:8080/api/x?op=state' | grep -Eq '^\\{\"you\":(\\{\"ip\":)?\"127\\.0\\.0\\.1\"'"
check "uhttpd kept running across the reload" eval 'proc "uhttpd -f" | grep -q "lookout .*-p 127.0.0.1:8080"'
lookout status | mask

step "command spool (library; the collector hook is wired at merge)"
cat > /tmp/spool.lua <<'EOF'
package.path = "/usr/lib/lookout/lib/?.lua;" .. package.path
local sys = require "lookout.sys"
local spool, actions = require "lookout.spool", require "lookout.actions"
local cfg = require("lookout.config").load({ base = "/usr/lib/lookout" })
local id = assert(spool.submit(cfg.run_dir, "rename", { mac = "02:00:5E:00:00:01", name = "Smoke <test>" }))
local bad = spool.submit(cfg.run_dir, "shell", { cmd = "reboot" })
local n = spool.process(cfg.run_dir, actions.new({ cfg = cfg }))
local r = spool.result(cfg.run_dir, id)
print(n, r and r.ok, r and r.result and r.result.name, bad)
EOF
out=$(lua /tmp/spool.lua); echo "  $out"
check "rename request ran in the collector's place and was recorded" [ "$out" = "1	true	Smoke test	nil" ]
check "names.json updated" grep -q '"02:00:5e:00:00:01":"Smoke test"' /srv/lookout/names.json

step "clean stop"
rm -f /srv/lookout/hist.json
/etc/init.d/lookout stop; sleep 1
check "collector saved history before exiting" test -s /srv/lookout/hist.json
check "collector and web server stopped" eval '! proc lookoutd.lua && ! proc "uhttpd -f -S"'

step "setup --reset"
/etc/init.d/lookout start; sleep 3
old=$(cat /etc/lookout/setup-token)
lookout setup --reset | mask
sleep 3
check "new setup code" eval "[ \"\$(cat /etc/lookout/setup-token)\" != '$old' ]"
check "back to setup mode, collector stopped, web server up" eval '[ "$(uci get lookout.setup.state)" = new ] && ! proc lookoutd.lua && proc "uhttpd -f -S" >/dev/null'

step "uninstall"
rem 2>&1 | mask
sleep 1
check "program files removed" eval '[ ! -e /usr/lib/lookout ] && [ ! -e /etc/init.d/lookout ] && [ ! -e /usr/bin/lookout ] && [ ! -e /usr/share/lookout ]'
check "RAM directory removed" test ! -e /tmp/lookout
check "no lookout process left" eval '! proc lookoutd.lua && ! proc "uhttpd -f -S"'
check "service gone from procd" eval '! ubus call service list "{\"name\":\"lookout\"}" 2>/dev/null | grep -q instances'
check "history (/srv/lookout) and settings (/etc/lookout) kept" eval 'test -s /srv/lookout/hist.json && test -d /etc/lookout'
echo "  left behind: $(ls -d /etc/config/lookout /etc/lookout /srv/lookout 2>/dev/null | tr '\n' ' ')"

step "fresh install with port 8080 already taken"
rm -rf /etc/lookout /srv/lookout /etc/config/lookout /etc/config/lookout-opkg
uhttpd -f -h /tmp -p 127.0.0.1:8080 >/dev/null 2>&1 & OTHER=$!; sleep 1
inst 2>&1 | mask | grep -E "port|Open"
check "server.port moved to 8081" [ "$(uci -q get lookout.server.port)" = 8081 ]
kill $OTHER
rem >/dev/null 2>&1

echo
echo "smoke: $passes passed, $fails failed ($(. /etc/openwrt_release; echo "$DISTRIB_DESCRIPTION"))"
[ $fails = 0 ]
