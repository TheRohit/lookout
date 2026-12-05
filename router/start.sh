#!/bin/sh
# Start netdash: collector + web server on http://192.168.1.1:8080 (LAN only).
B=/tmp/app/netdash
mkdir -p /tmp/netdash
# rebuild the ad block hosts file (/tmp is wiped on reboot)
[ -s /tmp/netdash/adblock.hosts ] || $B/adblock.sh apply </dev/null >/dev/null 2>&1
if ! { [ -f /tmp/netdash/collector.pid ] && kill -0 "$(cat /tmp/netdash/collector.pid)" 2>/dev/null; }; then
  nice -n 10 lua $B/collector.lua </dev/null >/dev/null 2>>/tmp/netdash/err.log &
fi
if ! { [ -f /tmp/netdash/httpd.pid ] && kill -0 "$(cat /tmp/netdash/httpd.pid)" 2>/dev/null; }; then
  # LAN address only; at most 16 connections, 8 per client
  tcpsvd -c 16 -C 8 192.168.1.1 8080 lua $B/httpd.lua </dev/null >/dev/null 2>>/tmp/netdash/err.log &
  echo $! > /tmp/netdash/httpd.pid
fi
