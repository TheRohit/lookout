#!/bin/sh
# Remove netdash completely and restore the previous DNS watcher.
B=/tmp/app/netdash
$B/stop.sh 2>/dev/null
sed -i '/# BEGIN_NETDASH/,/# END_NETDASH/d' /etc/rc.local
for t in iptables ip6tables; do $t -D FORWARD -j NETDASH_BLOCK 2>/dev/null; $t -F NETDASH_BLOCK 2>/dev/null; $t -X NETDASH_BLOCK 2>/dev/null; done
if [ -f /etc/cf-dns.sh.pre-netdash ]; then
  mv /etc/cf-dns.sh.pre-netdash /etc/cf-dns.sh
  [ -f /var/run/cf-dns.pid ] && kill "$(cat /var/run/cf-dns.pid)" 2>/dev/null; rm -f /var/run/cf-dns.pid
  C=/var/fyi/sys/dnsmasq.conf; sed -i '/^log-queries/d;/^log-facility/d;/^log-async/d;/^addn-hosts=\/tmp\/netdash/d' $C
  killall dnsmasq 2>/dev/null; sleep 1; pidof dnsmasq >/dev/null || dnsmasq --interface=br0
  /etc/cf-dns.sh </dev/null >/dev/null 2>&1 &
fi
rm -rf /tmp/netdash $B
echo "netdash removed"
