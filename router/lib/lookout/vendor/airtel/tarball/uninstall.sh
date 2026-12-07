#!/bin/sh
# Remove lookout completely and restore the previous DNS watcher.
B=/tmp/app/lookout
$B/stop.sh 2>/dev/null
sed -i '/# BEGIN_LOOKOUT/,/# END_LOOKOUT/d' /etc/rc.local
for t in iptables ip6tables; do $t -D FORWARD -j LOOKOUT_BLOCK 2>/dev/null; $t -F LOOKOUT_BLOCK 2>/dev/null; $t -X LOOKOUT_BLOCK 2>/dev/null; done
if [ -f /etc/cf-dns.sh.pre-lookout ]; then
  mv /etc/cf-dns.sh.pre-lookout /etc/cf-dns.sh
  [ -f /var/run/cf-dns.pid ] && kill "$(cat /var/run/cf-dns.pid)" 2>/dev/null; rm -f /var/run/cf-dns.pid
  C=/var/fyi/sys/dnsmasq.conf; sed -i '/^log-queries/d;/^log-facility/d;/^log-async/d;/^addn-hosts=\/tmp\/lookout/d;/^addn-hosts=\/tmp\/netdash/d' $C   # rename-shim: old lines too
  killall dnsmasq 2>/dev/null; sleep 1; pidof dnsmasq >/dev/null || dnsmasq --interface=br0
  /etc/cf-dns.sh </dev/null >/dev/null 2>&1 &
fi
[ -L /tmp/netdash ] && rm -f /tmp/netdash   # rename-shim link
rm -rf /tmp/lookout $B
echo "lookout removed"
