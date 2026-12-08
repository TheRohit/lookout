#!/bin/sh
# smoke-get.sh <release dir>: the one-command installer (install.sh at the repository root)
# in an OpenWrt test container, with LOOKOUT_FROM pointing at the release files instead of GitHub.
# Package path: install, run again, a damaged download changes nothing, uninstall. Standalone path
# (LOOKOUT_KIND=generic): refuses system and foreign folders, installs, upgrades over itself,
# uninstalls. dev/smoke-packages.sh --get runs it in each image.
R=$1
fails=0; passes=0
ok() { echo "  ok    $*"; passes=$((passes + 1)); }
bad() { echo "  FAIL  $*"; fails=$((fails + 1)); }
check() { d=$1; shift; if "$@" >/dev/null 2>&1; then ok "$d"; else bad "$d"; fi; }
mask() { sed -e 's/[0-9a-z]\{5\}-[0-9a-z]\{5\}-[0-9a-z]\{5\}-[0-9a-z]\{5\}-[0-9a-z]\{6\}/<setup-code>/g' -e 's/[0-9A-Z]\{26\}/<setup-code>/g' -e 's/[0-9a-f]\{24\}/<key>/g'; }
get() { LOOKOUT_FROM=$R sh "$R/install.sh" "$@" > /tmp/get.raw 2>&1; r=$?; mask < /tmp/get.raw; return $r; }
if command -v apk >/dev/null 2>&1; then has() { apk info -e lookout; }; else has() { opkg status lookout | grep -q 'installed'; }; fi
printf '#!/bin/sh\nexit 0\n' > /etc/rc.local

echo "== package: install"
get > /tmp/get1.out; rc1=$?; cat /tmp/get1.out
check "install.sh exits 0" [ $rc1 = 0 ]
check "the lookout package is installed" has
check "the lookout command works" eval "lookout version | grep -q '^lookout [0-9]'"
check "it said which files and that they matched SHA256SUMS" grep -q 'checked against SHA256SUMS' /tmp/get1.out
check "no luci-app-lookout without LuCI's web files" eval "[ -d /www/luci-static ] || ! grep -q luci-app-lookout /tmp/get1.out"

echo "== package: run again"
get > /tmp/get2.out; rc2=$?; tail -n 3 /tmp/get2.out
check "a second run exits 0" [ $rc2 = 0 ]
check "still installed" has

echo "== package: a damaged download changes nothing"
mkdir -p /tmp/bad && cp "$R"/* /tmp/bad/
for f in /tmp/bad/lookout*.apk /tmp/bad/lookout_*.ipk; do [ -f "$f" ] && printf 'x' >> "$f"; done
LOOKOUT_FROM=/tmp/bad sh "$R/install.sh" > /tmp/get3.out 2>&1; rc3=$?; cat /tmp/get3.out
check "refused (exit 1)" [ $rc3 = 1 ]
check "said it does not match SHA256SUMS" grep -q 'does not match SHA256SUMS' /tmp/get3.out
check "lookout is still installed" has

echo "== package: unknown option"
LOOKOUT_FROM=$R sh "$R/install.sh" --bogus > /tmp/get4.out 2>&1; rc4=$?
check "an unknown option stops before anything (exit 1)" eval "[ $rc4 = 1 ] && grep -q 'unknown option' /tmp/get4.out"

echo "== package: uninstall"
get --uninstall > /tmp/get5.out; rc5=$?; cat /tmp/get5.out
check "uninstall exits 0" [ $rc5 = 0 ]
check "the package is gone" eval "! has"

echo "== standalone: guards"
LOOKOUT_KIND=generic LOOKOUT_DIR=/etc LOOKOUT_FROM=$R sh "$R/install.sh" > /tmp/g1.out 2>&1
check "refuses a system folder" eval "grep -q 'system folder' /tmp/g1.out && [ ! -e /etc/cli.lua ]"
mkdir -p /srv/other && echo mine > /srv/other/notes.txt
LOOKOUT_KIND=generic LOOKOUT_DIR=/srv/other LOOKOUT_FROM=$R sh "$R/install.sh" > /tmp/g2.out 2>&1
check "refuses a folder that holds something else, and leaves it alone" eval "grep -q 'not a lookout install' /tmp/g2.out && [ \"\$(ls /srv/other)\" = notes.txt ]"
LOOKOUT_KIND=generic LOOKOUT_DIR=/tmp/lk LOOKOUT_FROM=$R sh "$R/install.sh" > /tmp/g3.out 2>&1
check "refuses a folder in RAM" eval "grep -q 'empties at reboot' /tmp/g3.out && [ ! -e /tmp/lk/cli.lua ]"

echo "== standalone: install, upgrade over itself, uninstall"
export LOOKOUT_KIND=generic LOOKOUT_DIR=/srv/lookout
get > /tmp/g4.out; rc=$?; cat /tmp/g4.out
check "install.sh exits 0" [ $rc = 0 ]
check "unpacked and installed in /srv/lookout" eval "[ -f /srv/lookout/cli.lua ] && grep -q BEGIN_LOOKOUT /etc/rc.local"
echo keep > /srv/lookout/data/keep-me
sed -i -e "s/option state 'new'/option state 'complete'/" -e "s/option port '8080'/option port '9090'/" /srv/lookout/lookout.conf
get > /tmp/g5.out; rc=$?; tail -n 3 /tmp/g5.out
check "a second run (upgrade) exits 0" [ $rc = 0 ]
check "the upgrade keeps data/" [ -f /srv/lookout/data/keep-me ]
check "the upgrade keeps lookout.conf (setup state, port)" eval "grep -q \"option state 'complete'\" /srv/lookout/lookout.conf && grep -q \"option port '9090'\" /srv/lookout/lookout.conf"
check "the bundle's files belong to root" [ "$(stat -c %u /srv/lookout/cli.lua 2>/dev/null || ls -ln /srv/lookout/cli.lua | awk '{print $3}')" = 0 ]
check "one boot hook, not two" [ "$(grep -c BEGIN_LOOKOUT /etc/rc.local)" = 1 ]
get --uninstall > /tmp/g6.out; rc=$?; cat /tmp/g6.out
sleep 2   # a collector that was saving its history as it stopped can lag a moment
check "uninstall exits 0, folder and boot hook gone" eval "[ $rc = 0 ] && [ ! -e /srv/lookout ] && ! grep -q BEGIN_LOOKOUT /etc/rc.local"

echo "== standalone with only the Airtel firmware's programs (no id, mktemp or sha256sum; openssl)"
HERE=$(cd "${0%/*}" && pwd)
MP=/tmp/airtel-bin
printf '#!/bin/sh\nexec lua %s/tcpsvd-shim.lua "$@"\n' "$HERE" > /tmp/tcpsvd-shim
printf '#!/bin/sh\n# openssl dgst -sha256 -r FILE, as the Airtel firmware has it\n[ "$1 $2 $3" = "dgst -sha256 -r" ] || exit 1\nh=$(/usr/bin/sha256sum "$4" | cut -d" " -f1); echo "$h *$4"\n' > /tmp/openssl-shim
chmod 755 /tmp/tcpsvd-shim /tmp/openssl-shim
lua "$HERE/../../tests/lib/minpath.lua" $MP tcpsvd=/tmp/tcpsvd-shim openssl=/tmp/openssl-shim >/dev/null
check "the Airtel-like PATH has no id, mktemp or sha256sum" eval "[ ! -e $MP/id ] && [ ! -e $MP/mktemp ] && [ ! -e $MP/sha256sum ]"
PATH=$MP LOOKOUT_KIND=generic LOOKOUT_DIR=/srv/lka LOOKOUT_FROM=$R sh "$R/install.sh" > /tmp/a1.raw 2>&1; rc=$?; mask < /tmp/a1.raw
check "installs with the Airtel firmware's programs" eval "[ $rc = 0 ] && [ -f /srv/lka/cli.lua ] && grep -q 'checked against SHA256SUMS' /tmp/a1.raw"
PATH=$MP LOOKOUT_KIND=generic LOOKOUT_DIR=/srv/lka LOOKOUT_FROM=$R sh "$R/install.sh" --uninstall > /tmp/a2.raw 2>&1; rc=$?
check "and uninstalls" eval "[ $rc = 0 ] && [ ! -e /srv/lka ]"

echo "smoke install.sh: $passes passed, $fails failed"
[ $fails = 0 ]
