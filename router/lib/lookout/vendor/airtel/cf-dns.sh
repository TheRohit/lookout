#!/bin/sh
# Airtel vendor script: keep dnsmasq's upstream DNS on Cloudflare, plus query logging and the
# ad block hosts file for lookout. Installed as /etc/cf-dns.sh and started from /etc/rc.local
# (BEGIN_CF_DNS block); it checks /var/fyi/sys/dnsmasq.conf every 15 s and rewrites it only
# when something is missing, which restarts dnsmasq (the firmware regenerates that file at boot).
# Remove: delete this file and the BEGIN_CF_DNS..END_CF_DNS block in /etc/rc.local.
#
# rename-shim (one release): the lines written before the rename name the old run dir. They
# are accepted as correct, so the rename does not restart dnsmasq; while they are there, the old
# run dir is kept as a link to /tmp/lookout. The next boot-time rewrite writes the new paths.
# Test hooks: CF_DNS_CONF, CF_DNS_PIDF, LOOKOUT_RUN, CF_DNS_ONCE=1 (one pass, then exit).
C=${CF_DNS_CONF:-/var/fyi/sys/dnsmasq.conf}
PIDF=${CF_DNS_PIDF:-/var/run/cf-dns.pid}
R=${LOOKOUT_RUN:-/tmp/lookout}
OLDR=${R%/*}/netdash   # rename-shim (no dirname on this busybox)
if [ -z "$CF_DNS_ONCE" ]; then
    if [ -f "$PIDF" ] && kill -0 "$(cat "$PIDF")" 2>/dev/null; then exit 0; fi
    echo $$ > "$PIDF"
fi
CF='^server=(1\.1\.1\.1|1\.0\.0\.1|2606:4700:4700::1111|2606:4700:4700::1001)@'
while :; do
    mkdir -p "$R"; [ -f "$R/adblock.hosts" ] || : > "$R/adblock.hosts"
    if [ -f "$C" ] && grep -q "^addn-hosts=$OLDR/" "$C" && [ ! -e "$OLDR" ]; then ln -s "$R" "$OLDR"; fi
    if [ -f "$C" ] && grep -q '^server=' "$C" && { grep '^server=' "$C" | grep -qvE "$CF" || ! grep -q '^log-queries' "$C" ||
         ! grep -qE "^addn-hosts=($R|$OLDR)/adblock.hosts" "$C"; }; then
        IF=$(sed -n 's/^server=[^@]*@\(.*\)$/\1/p' "$C" | head -n 1)
        [ -n "$IF" ] || IF=ppp111
        { printf 'server=1.1.1.1@%s\nserver=1.0.0.1@%s\nserver=2606:4700:4700::1111@%s\nserver=2606:4700:4700::1001@%s\n' "$IF" "$IF" "$IF" "$IF"
          printf 'log-queries\nlog-facility=%s/dns.log\nlog-async=25\naddn-hosts=%s/adblock.hosts\n' "$R" "$R"; } > "$C.cf" && mv -f "$C.cf" "$C"
        killall dnsmasq 2>/dev/null; sleep 1
        pidof dnsmasq >/dev/null || dnsmasq --interface=br0
        logger -t cf-dns "re-applied Cloudflare upstream + query log via $IF"
    fi
    [ -n "$CF_DNS_ONCE" ] && exit 0
    sleep 15
done
