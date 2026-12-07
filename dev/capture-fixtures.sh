#!/bin/sh
# Capture a replay fixture from a router. READ-ONLY: it only reads files and runs listing
# commands (cat, iw ... dump/info, ip ... show, ubus list/call ... status|dump|info|board|
# get_clients, uci show, df, ping x1). It changes no setting, restarts nothing and writes only
# into the output folder (default /tmp/lookout-capture, RAM).
#
#   sh capture-fixtures.sh [outdir]
#   then on the laptop:  scp -r router:/tmp/lookout-capture tests/fixtures/<name>.raw
#                        lua dev/redact-fixture.lua tests/fixtures/<name>.raw tests/fixtures/<name>
#   (redaction is not optional: the raw capture holds MACs, SSIDs, hostnames and addresses.
#    Delete the .raw folder afterwards; it is ignored by git.)
#
# Layout written (the same one router/lib/lookout/replay.lua reads):
#   fs/<path>            copies of system files
#   cmd/<mangled>        stdout of a command; the name is the command with every run of
#                        characters other than A-Z a-z 0-9 . - replaced by "_"
#   frames/2/...         a second sample of the counters 2 s later
#   clock                capture time; unknowns.txt  answers to plan section 1
# For the Airtel router, run it while the owner is home (plan phase 0). Nothing here needs
# a restart; it takes about 10 s.
OUT=${1:-/tmp/lookout-capture}
mkdir -p "$OUT/fs" "$OUT/cmd" "$OUT/frames/2/fs" "$OUT/frames/2/cmd" || exit 1
date +%s > "$OUT/clock"

mangle() { printf '%s' "$1" | sed -e 's/[^A-Za-z0-9.-][^A-Za-z0-9.-]*/_/g' -e 's/^_*//' -e 's/_*$//' | cut -c1-160; }
# copy a system file (if readable) into <dest>/fs/<path>
cpf() { dest=$1; shift; for f in "$@"; do [ -r "$f" ] || continue; mkdir -p "$dest/fs$(dirname "$f")"; cat "$f" > "$dest/fs$f" 2>/dev/null; done; }
# run a read-only command, store its stdout under <dest>/cmd/<mangled>
cmd() { dest=$1; shift; c="$*"; sh -c "$c" > "$dest/cmd/$(mangle "$c")" 2>/dev/null; }
have() { command -v "$1" >/dev/null 2>&1; }

PROCS="/proc/net/dev /proc/stat /proc/meminfo /proc/loadavg /proc/uptime /proc/version /proc/net/arp
/proc/net/nf_conntrack /proc/sys/net/netfilter/nf_conntrack_max /proc/sys/net/netfilter/nf_conntrack_count
/proc/sys/net/netfilter/nf_conntrack_acct /proc/net/tcp /proc/net/tcp6 /proc/mounts /proc/cpuinfo
/proc/device-tree/model /etc/hosts /etc/openwrt_release /etc/os-release /etc/board.json /tmp/sysinfo/board_name
/tmp/sysinfo/model /tmp/dhcp.leases /etc/ethers /tmp/resolv.conf.d/resolv.conf.auto /etc/TZ"
cpf "$OUT" $PROCS
for f in /sys/fs/pstore/*; do cpf "$OUT" "$f"; done
# vendor (Airtel) files, if present
cpf "$OUT" /tmp/app/rebootHistory /var/fyi/sys/dnsmasq.conf /var/dnsmasq/dnsgw

# Wi-Fi: every interface iw knows, its info and its stations
WIFS=$(iw dev 2>/dev/null | awk '$1 == "Interface" { print $2 }')
cmd "$OUT" "iw dev"
cmd "$OUT" "iw reg get"
cmd "$OUT" "iw list"
for i in $WIFS; do cmd "$OUT" "iw dev $i info"; cmd "$OUT" "iw dev $i station dump"; cmd "$OUT" "iw dev $i survey dump"; done
# network
cmd "$OUT" "ip -4 addr show"
cmd "$OUT" "ip -6 addr show"
cmd "$OUT" "ip route show"
cmd "$OUT" "ip -6 route show"
cmd "$OUT" "ip route show default"
cmd "$OUT" "ip -6 neigh show"
cmd "$OUT" "ip -d link show"
cmd "$OUT" "bridge fdb show"
for b in $(ls /sys/class/net 2>/dev/null); do
  [ -d "/sys/class/net/$b/bridge" ] && cmd "$OUT" "ip -6 neigh show dev $b"
  have ifconfig && cmd "$OUT" "ifconfig $b"
done
cmd "$OUT" "df -k /tmp"
cmd "$OUT" "df -k /overlay"
cmd "$OUT" "df -k /tmp/app"
cmd "$OUT" "ping -c 1 -W 1 1.1.1.1"
# ubus and uci (both optional; secrets are blanked before they reach the file)
if have ubus; then
  cmd "$OUT" "ubus list"
  for o in "system board" "system info" "network.interface dump" "network.device status" "network.wireless status" \
           "dhcp ipv6leases" "luci-rpc getHostHints" "luci-rpc getDHCPLeases" "iwinfo devices"; do
    cmd "$OUT" "ubus call $o"
  done
  for h in $(ubus list 'hostapd.*' 2>/dev/null); do cmd "$OUT" "ubus call $h get_clients"; cmd "$OUT" "ubus call $h get_status"; done
fi
if have uci; then
  for c in network wireless dhcp firewall system lookout; do
    uci -q show "$c" 2>/dev/null | sed -E "s/^([^=]*\.(key|password|psk|sae_password|auth_secret|priv_key|wpa_passphrase))=.*/\1='REDACTED'/" \
      > "$OUT/cmd/$(mangle "uci -q show $c")"
  done
fi
# Airtel settings service: GET only (the same read the SSH guard does every 30 min)
if have ccctest; then
  printf 'RDMNAME config;\nREQUEST;\nSEL InternetGatewayDevice.DeviceInfo;\nGET SoftwareVersion;\nSEL InternetGatewayDevice.X_5067F0_RemoteMGMT.SSH;\nGET Type;\nGET Interface;\nGET Port;\nSEND;\n' > "$OUT/guard.ccc"
  ccctest -f "$OUT/guard.ccc" > "$OUT/cmd/ccctest_-f_RUN_guard.ccc" 2>&1; rm -f "$OUT/guard.ccc"
fi
# rc.local: block markers only (the unlock block may hold credentials)
[ -r /etc/rc.local ] && grep -nE '^# (BEGIN|END)_|^exit 0' /etc/rc.local > "$OUT/rc.local.markers" 2>/dev/null

# answers to the open questions in plan section 1
{
  echo "== which"; for b in uci ubus ucode nft iptables ip6tables conntrack tcpdump iw iwinfo uhttpd tcpsvd lua uclient-fetch curl wget openssl; do printf '%s: %s\n' "$b" "$(command -v $b || echo -)"; done
  echo "== /etc/config"; ls -la /etc/config 2>&1
  echo "== iw dev"; iw dev 2>&1
  echo "== ubus list"; ubus list 2>&1 | head -80
  echo "== lua modules"; lua -e 'for _, m in ipairs({"nixio","luci.jsonc","ubus","uci","iwinfo"}) do print(m, (pcall(require, m))) end' 2>&1
  echo "== mounts"; cat /proc/mounts
  echo "== flow offload"; ls /proc/fc 2>/dev/null; cat /sys/module/mtk_wed/parameters/* 2>/dev/null
} > "$OUT/unknowns.txt" 2>&1

# second sample of the counters, 2 s later, so replay has traffic to show
sleep 2
cpf "$OUT/frames/2" /proc/net/dev /proc/stat /proc/net/nf_conntrack
for i in $WIFS; do cmd "$OUT/frames/2" "iw dev $i station dump"; done
echo "captured to $OUT ($(du -sk "$OUT" | cut -f1) kB). Redact before committing: lua dev/redact-fixture.lua <raw> <out>"
