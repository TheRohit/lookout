#!/bin/sh
# Keep dnsmasq's upstream DNS on Cloudflare, plus query logging and the ad
# block hosts file for netdash.
# Remove: delete this file and the BEGIN_CF_DNS..END_CF_DNS block in /etc/rc.local.
C=/var/fyi/sys/dnsmasq.conf
PIDF=/var/run/cf-dns.pid
if [ -f "$PIDF" ] && kill -0 "$(cat "$PIDF")" 2>/dev/null; then exit 0; fi
echo $$ > "$PIDF"
CF='^server=(1\.1\.1\.1|1\.0\.0\.1|2606:4700:4700::1111|2606:4700:4700::1001)@'
while :; do
    mkdir -p /tmp/netdash; [ -f /tmp/netdash/adblock.hosts ] || : > /tmp/netdash/adblock.hosts
    if [ -f "$C" ] && grep -q '^server=' "$C" && { grep '^server=' "$C" | grep -qvE "$CF" || ! grep -q '^log-queries' "$C" || ! grep -q '^addn-hosts=/tmp/netdash/adblock.hosts' "$C"; }; then
        IF=$(sed -n 's/^server=[^@]*@\(.*\)$/\1/p' "$C" | head -n 1)
        [ -n "$IF" ] || IF=ppp111
        { printf 'server=1.1.1.1@%s\nserver=1.0.0.1@%s\nserver=2606:4700:4700::1111@%s\nserver=2606:4700:4700::1001@%s\n' "$IF" "$IF" "$IF" "$IF"
          printf 'log-queries\nlog-facility=/tmp/netdash/dns.log\nlog-async=25\naddn-hosts=/tmp/netdash/adblock.hosts\n'; } > "$C.cf" && mv -f "$C.cf" "$C"
        killall dnsmasq 2>/dev/null; sleep 1
        pidof dnsmasq >/dev/null || dnsmasq --interface=br0
        logger -t cf-dns "re-applied Cloudflare upstream + query log via $IF"
    fi
    sleep 15
done
