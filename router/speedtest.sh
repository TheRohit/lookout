#!/bin/sh
# Lookout-Mxv v2.0.0-alpha3 lightweight speedtest runner (OpenWrt 24.10.5 / busybox / ash safe).
# Uses /proc/uptime centisecond timing (NOT busybox integer `date +%s`).
# Streams 25 MB from Cloudflare CDN through `wc -c` (0 disk/RAM) with 12s timeout.
# Caches result in /tmp/lookout/speedtest.json (and mirrors to $LOOKOUT_DATA/speedtest.json if writable).
set -eu
DATA="${LOOKOUT_DATA:-/srv/lookout/data}"
RUN="/tmp/lookout"
OUT="$RUN/speedtest.json"
LOCK="$RUN/speedtest.lock"
mkdir -p "$RUN"

if [ -f "$LOCK" ]; then
  OLD_PID=$(cat "$LOCK" 2>/dev/null || echo "")
  if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then
    exit 0
  fi
fi
echo $$ > "$LOCK"
trap 'rm -f "$LOCK"' EXIT INT TERM

# Skip background runs when CPU load is high
if [ "${LOOKOUT_MANUAL:-0}" != "1" ] && [ -r /proc/loadavg ]; then
  l1=$(awk '{print int($1 * 100)}' /proc/loadavg 2>/dev/null || echo 0)
  [ "${l1:-0}" -gt 120 ] && exit 0
fi

# High-resolution monotonic timestamp in seconds (floating point, e.g. 12345.67)
uptime_s() {
  if [ -r /proc/uptime ]; then
    awk '{print $1}' /proc/uptime
  else
    date +%s
  fi
}

TS=$(date +%s)
IDLE_PING="null"
LOADED_PING="null"
DOWN="null"
UP="null"
UP_NOTE=""
SRC="builtin"
STATUS="ok"
TEST_BYTES=25000000
TEST_URL="https://speed.cloudflare.com/__down?bytes=$TEST_BYTES"

# 1. Idle ping (ICMP)
IDLE_PING=$(ping -c 3 -W 2 1.1.1.1 2>/dev/null | awk -F'/' '/round-trip|rtt/ {printf "%.1f", $4; exit}' || true)
[ -z "$IDLE_PING" ] && IDLE_PING="null"

# 2. Download / Upload speed measurement
if command -v speedtest-cli >/dev/null 2>&1; then
  SRC="speedtest-cli"
  RES=$(speedtest-cli --json --timeout 20 2>/dev/null || true)
  if [ -n "$RES" ]; then
    DOWN=$(printf '%s' "$RES" | sed -n 's/.*"download": *\([0-9.]*\).*/\1/p' | awk '{printf "%.2f", $1/1000000}')
    UP=$(printf '%s' "$RES" | sed -n 's/.*"upload": *\([0-9.]*\).*/\1/p' | awk '{printf "%.2f", $1/1000000}')
    IDLE_PING=$(printf '%s' "$RES" | sed -n 's/.*"ping": *\([0-9.]*\).*/\1/p' | awk '{printf "%.1f", $1}')
  fi
elif command -v curl >/dev/null 2>&1; then
  SRC="curl"
  DBPS=$(curl -sS -o /dev/null -w '%{speed_download}' --max-time 12 "$TEST_URL" 2>/dev/null || echo 0)
  DOWN=$(awk -v b="$DBPS" 'BEGIN{if (b>0) printf "%.2f", (b*8)/1000000; else print "null"}')
  LOADED_PING=$(ping -c 2 -W 2 1.1.1.1 2>/dev/null | awk -F'/' '/round-trip|rtt/ {printf "%.1f", $4; exit}' || true)
  UBPS=$(dd if=/dev/zero bs=1024 count=2048 2>/dev/null | curl -sS -o /dev/null -w '%{speed_upload}' --max-time 12 --data-binary @- "https://speed.cloudflare.com/__up" 2>/dev/null || echo 0)
  UP=$(awk -v b="$UBPS" 'BEGIN{if (b>0) printf "%.2f", (b*8)/1000000; else print "null"}')
elif command -v uclient-fetch >/dev/null 2>&1; then
  SRC="uclient-fetch"
  UP_NOTE="Install curl for upload"
  T0=$(uptime_s)
  GOT=$(uclient-fetch -q -T 12 -O - "$TEST_URL" 2>/dev/null | wc -c | tr -d ' \n' || echo 0)
  T1=$(uptime_s)
  CALC=$(awk -v t0="$T0" -v t1="$T1" -v bytes="${GOT:-0}" 'BEGIN{
    dt = t1 - t0;
    if (bytes >= 1000000 && dt >= 1.0) printf "%.2f", (bytes * 8) / (dt * 1000000);
    else print "incomplete";
  }')
  if [ "$CALC" = "incomplete" ]; then
    STATUS="incomplete"
    DOWN="null"
  else
    DOWN="$CALC"
  fi
  LOADED_PING=$(ping -c 2 -W 2 1.1.1.1 2>/dev/null | awk -F'/' '/round-trip|rtt/ {printf "%.1f", $4; exit}' || true)
elif command -v wget >/dev/null 2>&1; then
  SRC="wget"
  UP_NOTE="Install curl for upload"
  T0=$(uptime_s)
  GOT=$(wget -q -T 12 -O - "$TEST_URL" 2>/dev/null | wc -c | tr -d ' \n' || echo 0)
  T1=$(uptime_s)
  CALC=$(awk -v t0="$T0" -v t1="$T1" -v bytes="${GOT:-0}" 'BEGIN{
    dt = t1 - t0;
    if (bytes >= 1000000 && dt >= 1.0) printf "%.2f", (bytes * 8) / (dt * 1000000);
    else print "incomplete";
  }')
  if [ "$CALC" = "incomplete" ]; then
    STATUS="incomplete"
    DOWN="null"
  else
    DOWN="$CALC"
  fi
  LOADED_PING=$(ping -c 2 -W 2 1.1.1.1 2>/dev/null | awk -F'/' '/round-trip|rtt/ {printf "%.1f", $4; exit}' || true)
fi

[ -z "$DOWN" ] && DOWN="null"
[ -z "$UP" ] && UP="null"
[ -z "$IDLE_PING" ] && IDLE_PING="null"
[ -z "$LOADED_PING" ] && LOADED_PING="$IDLE_PING"

if [ "$STATUS" = "ok" ] && [ "$DOWN" = "null" ] && [ "$UP" = "null" ] && [ "$IDLE_PING" = "null" ]; then
  STATUS="failed"
fi

cat > "$OUT.tmp" <<EOF
{"status":"$STATUS","down_mbps":$DOWN,"up_mbps":$UP,"up_note":"$UP_NOTE","ping_idle_ms":$IDLE_PING,"ping_loaded_ms":$LOADED_PING,"ts":$TS,"source":"$SRC"}
EOF
mv -f "$OUT.tmp" "$OUT"
if [ -d "$DATA" ]; then
  cp -f "$OUT" "$DATA/speedtest.json" 2>/dev/null || true
fi
