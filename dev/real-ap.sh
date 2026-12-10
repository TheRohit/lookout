#!/bin/sh
# Real access point bench: lookout as a stand-in MAIN ROUTER in the OpenWrt test container on
# this Mac, reading a REAL access point on the LAN over its read-only sign-in (apfeed.lua ->
# ap-poll.lua -> aps.lua), so the access-point pages can be checked on hardware.
#
#   dev/real-ap.sh            start (or restart) the bench, wait for the first good poll
#   dev/real-ap.sh --check    assert from the live state document, print a short report
#   dev/real-ap.sh --neigh    copy this Mac's ARP table into the stand-in router again
#   dev/real-ap.sh --logs     the collector's and web server's error logs
#   dev/real-ap.sh --shots DIR  dark screenshots, 1440 and 390 wide: Wi-Fi (radios), Devices, Topology,
#                               and the device page of each station on the access point (agent-browser)
#   dev/real-ap.sh --stop     remove the bench container (only the one this script starts)
#
# Dashboard: http://127.0.0.1:$PORT (default 8797), sign-in key `devkey` (cookie lookout_key=devkey,
# so dev/shoot.sh works on it unchanged).
#
# What it is: the real collector (router/lookoutd.lua, live mode, not replay: apfeed is off in
# replay) from a copy of router/ in /opt/lookout, settings in /opt/lookout/lookout.conf (a tarball
# install's layout), the real web handler (router/httpd.lua behind dev/openwrt-test/tcpsvd-shim.lua),
# all in lookout-test:25.12.6. The container is behind the Mac's NAT, so:
#   - br-lan is a bridge with no ports and the address 192.168.1.2/32 (no subnet route: packets to
#     the access point still leave through eth0 and the Mac's NAT). It stands for the main router's
#     LAN: the Mac's ARP entries for 192.168.1.0/24 are copied onto it as permanent neighbours, so
#     the collector sees the LAN's devices with addresses, and ap-poll.lua's address-to-MAC check
#     finds the access point in /proc/net/arp on br-lan.
#   - The router's own data (WAN, its own radios: none, conntrack) is the container's.
# The password file is mounted read-only and copied to /etc/lookout/ap-<id>.pass (root, 600) at
# start; it is never printed. What reaches the access point, all over its read-only sign-in:
# ap-poll.lua's calls (sign-in, system info and board, the radios' and stations' reads),
# nodes.lua's ping, and ap-listen.lua (the live join/leave feed): it signs in with the same
# password, holds one event stream per Wi-Fi interface open, and renews its session with a
# `system info` call every 60 s. Nothing changes a setting there.
#
# Which access point: AP_ADDR (its IPv4 address), AP_MAC (its LAN MAC, as this Mac's ARP table
# shows it), AP_ID (8 hex digits, the id the bench gives it), AP_NAME (optional), from the
# environment or from dev/real-ap.env (KEY=value lines, untracked: copy dev/real-ap.env.example;
# REAL_AP_CONF names another file). The environment wins. There are no defaults: the script stops
# with a message when one is missing.
# Other settings: PORT, AP_PASS (the access point's read-only sign-in password, 32 hex digits,
# the file `lookout` setup wrote; default ~/.config/lookout/real-ap.pass, keep it mode 600),
# LOOKOUT_IMAGE (lookout-test:25.12.6), BENCH_NAME (lookout-real-ap).
# Needs on the Mac: Docker (OrbStack), python3, curl, lsof; agent-browser for --shots.
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd)
NAME=${BENCH_NAME:-lookout-real-ap}
IMG=${LOOKOUT_IMAGE:-lookout-test:25.12.6}
die() { echo "real-ap: $*" >&2; exit 1; }

# the access point to read: the environment, else dev/real-ap.env (never a default in this file)
CONF=${REAL_AP_CONF:-$ROOT/dev/real-ap.env}
if [ "${1:-}" != "--inner" ] && [ -f "$CONF" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    k=${line%%=*}; v=${line#*=}
    [ "$k" = "$line" ] && continue
    v=$(printf '%s' "$v" | sed 's/[[:space:]]#.*$//; s/[[:space:]]*$//')
    v=${v#\"}; v=${v%\"}; v=${v#\'}; v=${v%\'}
    case "$k" in
      AP_ADDR|AP_MAC|AP_ID|AP_NAME|AP_PASS|PORT) eval "[ -n \"\${$k:-}\" ] || $k=\$v" ;;
    esac
  done < "$CONF"
fi
PORT=${PORT:-8797}
AP_ADDR=${AP_ADDR:-}
AP_MAC=$(printf '%s' "${AP_MAC:-}" | tr 'A-F' 'a-f')
AP_ID=${AP_ID:-}
AP_NAME=${AP_NAME:-Access point}
AP_PASS=${AP_PASS:-$HOME/.config/lookout/real-ap.pass}
need() {
  echo "$AP_ADDR" | grep -Eq '^([0-9]{1,3}\.){3}[0-9]{1,3}$' &&
    echo "$AP_MAC" | grep -Eq '^[0-9a-f]{2}(:[0-9a-f]{2}){5}$' &&
    echo "$AP_ID" | grep -Eq '^[0-9a-f]{8}$' &&
    echo "$AP_NAME" | grep -Eq "^[A-Za-z0-9 ._-]{1,32}$" && return 0
  die "which access point? Set AP_ADDR (its IPv4 address), AP_MAC (its LAN MAC) and AP_ID (8 hex digits), and optionally AP_NAME (letters, digits, spaces), in the environment or in $CONF (copy dev/real-ap.env.example)."
}
KEY=devkey
LAN_IP=192.168.1.2
URL=http://127.0.0.1:$PORT
LABEL=lookout.bench=real-ap

# ------------------------------------------------------------------ inside the container
inner() {
  set -e
  B=/opt/lookout
  # the stand-in LAN (see the header)
  ip link add br-lan type bridge 2>/dev/null || true
  ip link set br-lan up
  ip addr replace "$LAN_IP/32" dev br-lan
  ip neigh replace "$AP_ADDR" lladdr "$AP_MAC" dev br-lan nud permanent
  # lookout from the repo (a copy: the settings and data live next to it, as in a tarball install)
  rm -rf "$B"; mkdir -p "$B/data" /etc/lookout /tmp/lookout
  cp -R /src/router/. "$B/"
  chmod 700 /etc/lookout
  cp /bench/ap.pass "/etc/lookout/ap-$AP_ID.pass"
  chown 0:0 "/etc/lookout/ap-$AP_ID.pass"; chmod 600 "/etc/lookout/ap-$AP_ID.pass"
  printf '%s' "$KEY" > "$B/data/key"; chmod 600 "$B/data/key"
  cat > "$B/lookout.conf" <<EOF
config lookout 'main'
	option enabled '1'
	option config_version '1'
	option profile 'generic'
	option data_dir '$B/data'
	option run_dir '/tmp/lookout'
	option discovery '0'
	option topology 'router'

config setup 'setup'
	option state 'complete'
	option topology 'router'
	option tier 'full'

config server 'server'
	option server 'own'
	option port '8080'
	list listen '0.0.0.0'
	option auth 'key'
	option key_file '$B/data/key'

config features 'features'
	option geo_map '0'
	option capture '0'

config interface 'bench_lan'
	option role 'lan'
	option name 'br-lan'
	option kind 'device'

config ap 'ap_$AP_ID'
	option id '$AP_ID'
	option name '$AP_NAME'
	option mac '$AP_MAC'
	option address '$AP_ADDR'
	option source 'ubus'
	option user 'lookout'
	option port '80'
EOF
  cd /tmp/lookout
  LOOKOUT_BASE=$B lua "$B/lookoutd.lua" </dev/null >/tmp/lookout/collector.out 2>>/tmp/lookout/err.log &
  echo $! > /tmp/lookout/collector.pid
  LOOKOUT_BASE=$B lua /src/dev/openwrt-test/tcpsvd-shim.lua 0.0.0.0 8080 lua "$B/httpd.lua" </dev/null >/dev/null 2>>/tmp/lookout/httpd.log &
  echo $! > /tmp/lookout/httpd.pid
  echo "bench up"
  wait
}

# ------------------------------------------------------------------ on the Mac
ours() { [ "$(docker inspect -f '{{index .Config.Labels "lookout.bench"}}' "$NAME" 2>/dev/null)" = real-ap ]; }
running() { [ "$(docker inspect -f '{{.State.Running}}' "$NAME" 2>/dev/null)" = true ]; }

# this Mac's ARP table for the access point's /24 -> permanent neighbours on the bench's br-lan
# (the ISP router at .1 is the stand-in's upstream, not a LAN device; the access point is set at start)
neigh() {
  net=${AP_ADDR%.*}
  arp -an 2>/dev/null | sed -n "s/^? (\($(echo "$net" | sed 's/\./\\./g')\.[0-9]*\)) at \([0-9a-f:]*\) on .*/\1 \2/p" |
  while read -r ip mac; do
    case "$ip" in "$net.1"|"$net.255"|"$AP_ADDR"|"$LAN_IP") continue ;; esac
    # macOS prints 1:2:3:... without leading zeros
    m=$(echo "$mac" | awk -F: '{for(i=1;i<=NF;i++) printf "%s%02s", (i>1?":":""), $i}' | tr ' ' 0)
    echo "ip neigh replace $ip lladdr $m dev br-lan nud permanent"
  done > "${TMPDIR:-/tmp}/real-ap-neigh.$$"
  n=$(wc -l < "${TMPDIR:-/tmp}/real-ap-neigh.$$" | tr -d ' ')
  docker exec -i "$NAME" sh < "${TMPDIR:-/tmp}/real-ap-neigh.$$"
  rm -f "${TMPDIR:-/tmp}/real-ap-neigh.$$"
  echo "real-ap: $n LAN neighbours copied from this Mac's ARP table"
}

state() { curl -s -m 5 -b "lookout_key=$KEY" "$URL/api/x?op=state"; }

start() {
  [ -f "$AP_PASS" ] || die "no password file at $AP_PASS (set AP_PASS)"
  docker image inspect "$IMG" >/dev/null 2>&1 || die "no image $IMG (dev/test.sh builds it)"
  if docker inspect "$NAME" >/dev/null 2>&1; then
    ours || die "a container named $NAME exists and is not this bench's; set BENCH_NAME"
    docker rm -f "$NAME" >/dev/null
  fi
  # (a container just removed can hold its port for a moment)
  for _ in 1 2 3 4 5 6 7 8 9 10; do lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1 || break; sleep 0.5; done
  ! lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1 || die "port $PORT is taken on this Mac (set PORT)"
  # wake the LAN's ARP entries on this Mac (one ping each, in parallel, quietly)
  net=${AP_ADDR%.*}
  i=2; while [ $i -le 254 ]; do ping -c 1 -t 1 "$net.$i" >/dev/null 2>&1 & i=$((i + 1)); done; wait
  docker run -d --init --name "$NAME" --label "$LABEL" --cap-add NET_ADMIN --cap-add NET_RAW \
    -p "127.0.0.1:$PORT:8080" -v "$ROOT":/src:ro -v "$AP_PASS":/bench/ap.pass:ro \
    -e AP_ADDR="$AP_ADDR" -e AP_MAC="$AP_MAC" -e AP_ID="$AP_ID" -e AP_NAME="$AP_NAME" -e KEY="$KEY" -e LAN_IP="$LAN_IP" \
    "$IMG" sh /src/dev/real-ap.sh --inner >/dev/null || die "docker run failed"
  for _ in $(seq 1 20); do docker exec "$NAME" test -d /sys/class/net/br-lan 2>/dev/null && break; sleep 0.5; done
  neigh
  echo "real-ap: waiting for the first poll of $AP_NAME ($AP_ADDR)..."
  for _ in $(seq 1 45); do
    s=$(state | python3 -I -c "import json,sys
try: d=json.load(sys.stdin)
except Exception: print(''); sys.exit()
n=[x for x in d.get('nodes') or [] if x.get('id')=='$AP_ID']
print(n[0].get('state','') if n and n[0].get('radios') else '')" 2>/dev/null)
    [ -n "$s" ] && { echo "real-ap: $AP_NAME is $s"; break; }
    sleep 2
  done
  echo "real-ap: dashboard $URL  (sign in with the key: $KEY)"
  echo "real-ap: dev/real-ap.sh --check   dev/real-ap.sh --stop"
}

check() {
  running || die "the bench is not running (dev/real-ap.sh)"
  out=$(mktemp "${TMPDIR:-/tmp}/real-ap-state.XXXXXX")
  # two reads 12 s apart: the first marks the dashboard as watched (polls every 10 s from then)
  state > /dev/null; sleep 12; state > "$out"
  AP_ID=$AP_ID AP_NAME=$AP_NAME python3 -I - "$out" <<'PY'
import json, os, sys
d = json.load(open(sys.argv[1]))
apid, apname = os.environ["AP_ID"], os.environ["AP_NAME"]
fails = []
def ok(c, what):
    print(("  ok    " if c else "  FAIL  ") + what)
    if not c: fails.append(what)
node = next((n for n in d.get("nodes") or [] if n.get("id") == apid), None)
ok(node is not None, "node %s (%s) in nodes[]" % (apid, apname))
node = node or {}
print("        state=%s why=%s source=%s ip4=%s model=%s firmware=%s uptime_s=%s stations=%s" % tuple(
    node.get(k) for k in ("state", "why", "source", "ip4", "model", "firmware", "uptime_s", "stations")))
ok(node.get("state") == "ok", "%s is answering (state ok)" % apname)
radios = [r for r in d.get("radios") or [] if r.get("node") == apid]
for r in radios:
    print("        radio %-14s band=%-4s ch=%-4s width=%s busy_pct=%s noise=%s bss=%s" % (
        r.get("id"), r.get("band"), r.get("channel"), r.get("width_mhz"), r.get("busy_pct"), r.get("noise_dbm"),
        [(b.get("ssid"), b.get("stations")) for b in r.get("bss") or []]))
def has(band, ch): return any(str(r.get("band")) == band and r.get("channel") == ch for r in radios)
ok(has("5", 149), "5 GHz radio on channel 149")
ok(has("2.4", 1), "2.4 GHz radio on channel 1")
devs = [x for x in (d.get("devices") or []) if (x.get("link") or {}).get("node") == apid]
for x in devs:
    l = x["link"]
    print("        device %s ip4=%s name=%s band=%s ch=%s signal=%s tx=%s rx=%s retry=%s age_s=%s held=%s rate_src=%s" % (
        x.get("mac"), x.get("ip4"), x.get("name") or x.get("host"), l.get("band"), l.get("channel"), l.get("signal_dbm"),
        l.get("tx_rate_bps"), l.get("rx_rate_bps"), l.get("retry_pct"), l.get("age_s"), l.get("held"), x.get("rate_src")))
n_st = node.get("stations")
if n_st:
    ok(len(devs) >= 1, "%d station(s) on %s, %d device(s) attributed to it" % (n_st, apname, len(devs)))
else:
    print("  skip  no station on %s right now (connect a phone to its Wi-Fi to check attribution)" % apname)
# the fastest a link can be: 5 Gbit/s anywhere (owner's bound), and on 2.4 GHz 1.15 Gbit/s
# (802.11ax, 40 MHz, 4 streams: 1147 Mbit/s); a 100x unit slip on a slow link passes 5 Gbit/s alone
CEIL = {"2.4": 1.15e9}
for x in devs:
    l = x["link"]
    top = min(5e9, CEIL.get(str(l.get("band")), 5e9))
    for k in ("tx_rate_bps", "rx_rate_bps"):
        v = l.get(k)
        if v is not None: ok(0 < v < top, "%s %s = %.1f Mbit/s (0 < rate < %g Mbit/s on %s GHz)" % (x.get("mac"), k, v / 1e6, top / 1e6, l.get("band")))
    s = l.get("signal_dbm")
    if s is not None: ok(-120 < s < 0, "%s signal %s dBm in range" % (x.get("mac"), s))
print("real-ap: %s" % ("all checks passed" if not fails else "%d check(s) failed" % len(fails)))
sys.exit(1 if fails else 0)
PY
  rc=$?
  rm -f "$out"
  return $rc
}

# dev/shoot.sh for the pages, then the device page of every station the access point lists
shots() {
  running || die "the bench is not running (dev/real-ap.sh)"
  dir=${1:?usage: dev/real-ap.sh --shots DIR}
  mkdir -p "$dir"
  THEMES=dark sh "$ROOT/dev/shoot.sh" "$URL" "$dir" "" radios clients topo
  macs=$(state | python3 -I -c "import json,sys
d=json.load(sys.stdin)
print(' '.join(x['mac'] for x in d.get('devices') or [] if (x.get('link') or {}).get('node')=='$AP_ID'))")
  AB="agent-browser --session realap$$"
  $AB open "$URL/" >/dev/null; $AB cookies set lookout_key "$KEY" --url "$URL/" >/dev/null
  for size in 1440x1200 390x844; do
    w=${size%x*}; h=${size#*x}; $AB set viewport "$w" "$h" >/dev/null
    for m in $macs; do
      $AB storage local set lookout_ui '{"range":"d1","theme":"dark"}' >/dev/null
      $AB open about:blank >/dev/null; $AB open "$URL/devices" >/dev/null; $AB wait 2600 >/dev/null
      $AB click "li[data-dev=\"$m\"]" >/dev/null; $AB wait 1500 >/dev/null
      f="$dir/device-$(echo "$m" | tr -d :)-dark-$w.png"; $AB screenshot --full "$f" >/dev/null && echo "$f"
    done
  done
  $AB close >/dev/null 2>&1
}

case "${1:-}" in "" | --check | --neigh | --shots) need ;; esac

case "${1:-}" in
  --inner) need; inner ;;
  --stop) if ours; then docker rm -f "$NAME" >/dev/null && echo "real-ap: stopped"; else echo "real-ap: not running"; fi ;;
  --check) check ;;
  --neigh) running || die "not running"; neigh ;;
  --shots) shots "${2:-}" ;;
  --logs) docker exec "$NAME" sh -c 'tail -n 50 /tmp/lookout/err.log /tmp/lookout/httpd.log /tmp/lookout/collector.out 2>/dev/null' ;;
  "") start ;;
  *) sed -n '2,15p' "$0"; exit 2 ;;
esac
