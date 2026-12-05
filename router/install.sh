#!/bin/sh
# netdash installer (idempotent). Files must already be in /tmp/app/netdash.
# Undo everything with /tmp/app/netdash/uninstall.sh
set -e
B=/tmp/app/netdash
mkdir -p $B/data /tmp/netdash
chmod 755 $B/collector.lua $B/httpd.lua $B/start.sh $B/stop.sh $B/uninstall.sh $B/turso-send.sh $B/adblock.sh
[ -f /tmp/netdash/adblock.hosts ] || : > /tmp/netdash/adblock.hosts
# the data map needs these three; without them the rest of lookout works and the map stays empty
for f in geo.bin geohints.txt probe.lua; do [ -s $B/$f ] || echo "note: $f is missing, so the data map will stay empty"; done
# cloud log sync is on only when data/turso.env exists (copied in separately, never in the bundle)
if [ -f $B/data/turso.env ]; then chmod 600 $B/data/turso.env; fi
[ -s $B/data/key ] || lua -e 'local f=io.open("/dev/urandom","rb"); local s=f:read(12); f:close(); io.write((s:gsub(".",function(c) return string.format("%02x",c:byte()) end)))' > $B/data/key
chmod 600 $B/data/key
rm -rf $B/mini_httpd.conf $B/www/api   # older layout
# DNS logging for "talks to" + app stats: new cf-dns watcher keeps the lines in dnsmasq.conf
[ -f /etc/cf-dns.sh.pre-netdash ] || cp /etc/cf-dns.sh /etc/cf-dns.sh.pre-netdash
cp $B/cf-dns.sh /etc/cf-dns.sh; chmod 755 /etc/cf-dns.sh
[ -f /var/run/cf-dns.pid ] && kill "$(cat /var/run/cf-dns.pid)" 2>/dev/null || true
rm -f /var/run/cf-dns.pid
/etc/cf-dns.sh </dev/null >/dev/null 2>&1 &
# boot hook
if ! grep -q BEGIN_NETDASH /etc/rc.local; then
  sed -i 's|^exit 0$|# BEGIN_NETDASH\n(sleep 20; [ -x /tmp/app/netdash/start.sh ] \&\& /tmp/app/netdash/start.sh) </dev/null >/dev/null 2>\&1 \&\n# END_NETDASH\nexit 0|' /etc/rc.local
fi
$B/start.sh
echo "netdash running: http://192.168.1.1:8080/  key: $(cat $B/data/key)"
[ -f $B/data/turso.env ] && echo "cloud log sync: on (uploads hourly)" || echo "cloud log sync: off"
