#!/bin/sh
# Run the whole lookout test suite inside both OpenWrt test images (25.12 apk, 24.10 opkg).
#   dev/test.sh                 all tests, both images
#   dev/test.sh golden config   only test files matching these words
#   LOOKOUT_IMAGES="lookout-test:25.12.6" dev/test.sh    one image
# Builds the images on first use (dev/openwrt-test/). Needs Docker (OrbStack is fine).
# The router's Lua is 5.1; the Mac's lua is not, so tests never run on the host.
set -u
cd "$(dirname "$0")/.."
IMAGES=${LOOKOUT_IMAGES:-"lookout-test:25.12.6 lookout-test:24.10.4"}
plat() { case "$1" in *24.10*) echo "--platform linux/aarch64_generic" ;; *) echo "" ;; esac; }
build() {
  case "$1" in
    *25.12*) docker build -q -t "$1" -f dev/openwrt-test/Dockerfile.25.12 dev/openwrt-test >/dev/null ;;
    *24.10*) docker pull -q --platform linux/aarch64_generic openwrt/rootfs:armsr-armv8-24.10.4 >/dev/null &&
             docker build -q --platform linux/aarch64_generic -t "$1" -f dev/openwrt-test/Dockerfile.24.10 dev/openwrt-test >/dev/null ;;
  esac
}
rc=0
for img in $IMAGES; do
  docker image inspect "$img" >/dev/null 2>&1 || { echo "building $img ..."; build "$img" || { echo "could not build $img"; rc=1; continue; }; }
  echo "== $img"
  # --init: a real init reaps exited background processes (the rename test starts some)
  # shellcheck disable=SC2046
  out=$(docker run --rm --init $(plat "$img") -v "$PWD":/src -w /src "$img" lua tests/run.lua "$@" 2>&1); r=$?
  printf '%s\n' "$out" | tail -n 60
  [ $r -eq 0 ] || rc=1
done
# repository-wide guards (old name, Airtel-only strings) and the state schema check (dev/fixture.json, dev/mock.py)
[ -f dev/check-names.sh ] && { sh dev/check-names.sh || rc=1; }
python3 dev/check-schema.py || rc=1
exit $rc
