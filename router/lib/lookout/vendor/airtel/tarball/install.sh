#!/bin/sh
# lookout installer for the Airtel router (idempotent). Files must already be in /tmp/app/lookout.
# Undo everything with /tmp/app/lookout/uninstall.sh
# An existing install under the old name is moved over with rename-from-netdash.sh instead (plan 12.2).
set -e
B=/tmp/app/lookout
R=/tmp/lookout
if [ -d /tmp/app/netdash ]; then echo "found the old install in /tmp/app/netdash: run $B/rename-from-netdash.sh instead" >&2; exit 1; fi   # rename-shim
mkdir -p $B/data $R
chmod 755 $B/lookoutd.lua $B/collector.lua $B/httpd.lua $B/start.sh $B/stop.sh $B/uninstall.sh $B/turso-send.sh $B/adblock.sh $B/rename-from-netdash.sh
[ -f $R/adblock.hosts ] || : > $R/adblock.hosts
# the data map needs these three; without them the rest of lookout works and the map stays empty
for f in geo.bin geohints.txt probe.lua; do [ -s $B/$f ] || echo "note: $f is missing, so the data map will stay empty"; done
# cloud log sync is on only when data/turso.env exists (copied in separately, never in the bundle)
if [ -f $B/data/turso.env ]; then chmod 600 $B/data/turso.env; fi
[ -s $B/data/key ] || lua -e 'local f=io.open("/dev/urandom","rb"); local s=f:read(12); f:close(); io.write((s:gsub(".",function(c) return string.format("%02x",c:byte()) end)))' > $B/data/key
chmod 600 $B/data/key
rm -rf $B/mini_httpd.conf $B/www/api   # older layout
# DNS logging for "talks to" + app stats: the cf-dns watcher keeps the lines in dnsmasq.conf
[ -f /etc/cf-dns.sh.pre-lookout ] || cp /etc/cf-dns.sh /etc/cf-dns.sh.pre-lookout
cp $B/lib/lookout/vendor/airtel/cf-dns.sh /etc/cf-dns.sh; chmod 755 /etc/cf-dns.sh
[ -f /var/run/cf-dns.pid ] && kill "$(cat /var/run/cf-dns.pid)" 2>/dev/null || true
rm -f /var/run/cf-dns.pid
/etc/cf-dns.sh </dev/null >/dev/null 2>&1 &
# boot hook
if ! grep -q BEGIN_LOOKOUT /etc/rc.local; then
  sed -i 's|^exit 0$|# BEGIN_LOOKOUT\n(sleep 20; [ -x /tmp/app/lookout/start.sh ] \&\& /tmp/app/lookout/start.sh) </dev/null >/dev/null 2>\&1 \&\n# END_LOOKOUT\nexit 0|' /etc/rc.local
fi
$B/start.sh
echo "lookout running: http://192.168.1.1:8080/  key: $(cat $B/data/key)"
[ -f $B/data/turso.env ] && echo "cloud log sync: on (uploads hourly)" || echo "cloud log sync: off"
