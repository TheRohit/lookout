#!/bin/sh
# smoke-tarball.sh <lookout.tgz>: install a `./build.sh generic-tarball` bundle in an OpenWrt test
# container the way plan 11.2 describes (unpack, ./install.sh), check it serves, then uninstall.
# dev/smoke-packages.sh runs it with --tarball. Setup codes and keys are masked.
TGZ=$1
fails=0; passes=0
ok() { echo "  ok    $*"; passes=$((passes + 1)); }
bad() { echo "  FAIL  $*"; fails=$((fails + 1)); }
check() { d=$1; shift; if "$@" >/dev/null 2>&1; then ok "$d"; else bad "$d"; fi; }
mask() { sed -e 's/[0-9a-f]\{32\}/<setup-code>/g' -e 's/[0-9a-f]\{24\}/<key>/g'; }
proc() { ps w | grep -v grep | grep "$1"; }
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
B=/opt/lookout

echo "== unpack into $B, listen on 127.0.0.1:8088, ./install.sh"
mkdir -p $B && tar xzf "$TGZ" -C $B
sed -i -e "s/list listen 'lan'/list listen '127.0.0.1'/" -e "s/option port '8080'/option port '8088'/" $B/lookout.conf
printf '#!/bin/sh\n# local commands\nexit 0\n' > /etc/rc.local
# The container has no LAN interface; without one the collector stops at a pre-existing nil
# device in probes/hosts_neigh.lua (ip -6 neigh show dev <nil>). Name lo as the LAN segment.
printf "\nconfig interface 'smoke_lan'\n\toption role 'lan'\n\toption name 'lo'\n\toption kind 'device'\n" >> $B/lookout.conf
$B/install.sh 2>&1 | mask
sleep 1
check "rc.local boot hook above exit 0" eval "grep -q '^# BEGIN_LOOKOUT' /etc/rc.local && grep -q '$B/start.sh' /etc/rc.local && [ \"\$(tail -n 1 /etc/rc.local)\" = 'exit 0' ] && sh -n /etc/rc.local"
check "setup code in the data dir, mode 600" eval "ls -l $B/data/setup-token | grep -q '^-rw-------' && grep -qx '[0-9a-f]\{32\}' $B/data/setup-token"
check "uhttpd serving the UI on 127.0.0.1:8088" [ "$(code http://127.0.0.1:8088/)" = 200 ]
check "api.lua answers through www/api/x (401 without key)" [ "$(code 'http://127.0.0.1:8088/api/x?op=state')" = 401 ]
check "no collector before setup" eval '! proc lookoutd.lua'
check "./lookout wrapper works" eval "$B/lookout version | grep -q '^lookout [0-9]'"

echo "== finish setup by hand, restart"
sed -i "s/option state 'new'/option state 'complete'/" $B/lookout.conf
$B/stop.sh; $B/start.sh; sleep 6
K=$(cat $B/data/key)
check "collector running" eval 'proc lookoutd.lua'
# the collector writes state.json only while someone polls (api.lua touches run_dir/viewer): poll
state() { curl -s -b lookout_key=$K 'http://127.0.0.1:8088/api/x?op=state'; }
for _ in 1 2 3 4 5 6 7 8 9 10; do state | grep -q '^{"you"' && break; sleep 1; done
check "state served (200)" eval "state | grep -q '^{\"you\":{\"ip\":\"127.0.0.1\"'"
$B/lookout status | mask

echo "== uninstall"
$B/uninstall.sh
check "everything removed (dir, run dir, boot hook)" eval "[ ! -e $B ] && [ ! -e /tmp/lookout ] && ! grep -q LOOKOUT /etc/rc.local && grep -q '# local commands' /etc/rc.local"
check "no lookout process left" eval '! proc lookoutd.lua && ! proc "uhttpd -f -S"'

echo
echo "smoke (tarball): $passes passed, $fails failed ($(. /etc/openwrt_release; echo "$DISTRIB_DESCRIPTION"))"
[ $fails = 0 ]
