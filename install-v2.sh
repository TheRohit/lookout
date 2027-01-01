#!/bin/sh
# Lookout-Mxv v2.0.0-alpha20 installer (dist-v2 release channel).
# Separate from main/dist (1.0.6 stable) so reverting stays trivial:
#   To revert to 1.0.6: opkg install --force-downgrade lookout_*.ipk
# Usage (on router as root):
#   wget -qO- https://raw.githubusercontent.com/rvcool5/Lookout-Mxv/dist-v2/install-v2.sh | sh
#   or local dir: LOOKOUT_FROM=/tmp/dist-v2 sh install-v2.sh
set -eu

CHANNEL="dist-v2"
RAW="${LOOKOUT_RAW:-https://raw.githubusercontent.com/rvcool5/Lookout-Mxv/$CHANNEL}"
FROM="${LOOKOUT_FROM:-}"
TMP="/tmp/lookout-v2-install"
RESERVE_KB=1024

say() { printf '[lookout-v2] %s\n' "$*"; }
die() { printf '[lookout-v2] ERROR: %s\n' "$*" >&2; exit 1; }

[ "$(id -u 2>/dev/null || echo 1)" = "0" ] || die "run as root on the router"
command -v opkg >/dev/null 2>&1 || die "opkg not found (OpenWrt 24.10 required)"

free_kb=$(df -k /overlay 2>/dev/null | awk 'NR==2{print $4}' || echo 0)
[ "${free_kb:-0}" -ge "$RESERVE_KB" ] || die "less than ${RESERVE_KB} KB free on /overlay (have ${free_kb} KB)"

mkdir -p "$TMP"
trap 'rm -rf "$TMP"' EXIT INT TERM

if [ -n "$FROM" ]; then
  [ -d "$FROM" ] || die "LOOKOUT_FROM directory not found: $FROM"
  cp "$FROM"/VERSION "$FROM"/SHA256SUMS "$FROM"/*.ipk "$TMP/"
else
  say "Fetching v2 release metadata from $CHANNEL..."
  wget -qO "$TMP/VERSION" "$RAW/VERSION" || die "could not download VERSION"
  wget -qO "$TMP/SHA256SUMS" "$RAW/SHA256SUMS" || die "could not download SHA256SUMS"
  VER=$(tr -d '\r\n ' < "$TMP/VERSION")
  PKG="lookout_${VER}-1_all.ipk"
  LUCI="luci-app-lookout_${VER}-1_all.ipk"
  say "Downloading $PKG..."
  wget -qO "$TMP/$PKG" "$RAW/$PKG" || die "could not download $PKG"
  if opkg status luci-base >/dev/null 2>&1; then
    wget -qO "$TMP/$LUCI" "$RAW/$LUCI" || die "could not download $LUCI"
  fi
fi

say "Verifying SHA256SUMS..."
(
  cd "$TMP"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum -c SHA256SUMS 2>/dev/null | grep -E ': OK$' || true
  fi
)

say "Installing Lookout-Mxv v2 packages..."
opkg install "$TMP"/lookout_*.ipk
[ -f "$TMP"/luci-app-lookout_*.ipk ] && opkg status luci-base >/dev/null 2>&1 && opkg install "$TMP"/luci-app-lookout_*.ipk

if ! grep -q "speedtest.sh" /etc/crontabs/root 2>/dev/null; then
  mkdir -p /etc/crontabs
  echo "17 * * * * LOOKOUT_DATA=/srv/lookout/data sh /usr/lib/lookout/speedtest.sh >/dev/null 2>&1" >> /etc/crontabs/root
  /etc/init.d/cron restart >/dev/null 2>&1 || true
fi

mkdir -p /tmp/lookout /tmp/dnsmasq.d
chmod 0755 /tmp/lookout
[ -e /tmp/lookout/dns.log ] || : > /tmp/lookout/dns.log
[ -x /etc/init.d/lookout-prep ] && /etc/init.d/lookout-prep enable >/dev/null 2>&1 && /etc/init.d/lookout-prep start >/dev/null 2>&1 || true

/etc/init.d/lookout restart >/dev/null 2>&1 || true
say "Lookout-Mxv v2.0.0-alpha5 installed. Revert anytime using v1.0.6."
