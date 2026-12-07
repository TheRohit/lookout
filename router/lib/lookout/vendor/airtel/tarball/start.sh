#!/bin/sh
# Start lookout on the Airtel router: collector + web server on http://192.168.1.1:8080 (LAN only).
# Copied to the bundle root by build.sh; runs from /tmp/app/lookout (persistent) with the
# run dir /tmp/lookout (RAM).
B=${LOOKOUT_BASE:-/tmp/app/lookout}
R=${LOOKOUT_RUN:-/tmp/lookout}
mkdir -p $R
# rename-shim (one release): dnsmasq's running config may still name the old run dir
# (see cf-dns.sh); keep a link there until the firmware's boot-time rewrite replaces it
C=/var/fyi/sys/dnsmasq.conf
if [ -f $C ] && grep -q '/tmp/netdash/' $C && [ ! -e /tmp/netdash ]; then ln -s $R /tmp/netdash; fi   # rename-shim
# rebuild the ad block hosts file (/tmp is wiped on reboot)
[ -s $R/adblock.hosts ] || $B/adblock.sh apply </dev/null >/dev/null 2>&1
if ! { [ -f $R/collector.pid ] && kill -0 "$(cat $R/collector.pid)" 2>/dev/null; }; then
  nice -n 10 lua $B/lookoutd.lua </dev/null >/dev/null 2>>$R/err.log &
fi
if ! { [ -f $R/httpd.pid ] && kill -0 "$(cat $R/httpd.pid)" 2>/dev/null; }; then
  # LAN address only; at most 16 connections, 8 per client
  tcpsvd -c 16 -C 8 192.168.1.1 8080 lua $B/httpd.lua </dev/null >/dev/null 2>>$R/err.log &
  echo $! > $R/httpd.pid
fi
