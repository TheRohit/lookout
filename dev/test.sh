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
GENERIC="generic-synthetic generic/jio-pppoe generic/jio-ap generic/container-25.12.6 generic/container-24.10.4"
also=$(mktemp -d); trap 'rm -rf "$also"' EXIT
rc=0
first=1
for img in $IMAGES; do
  docker image inspect "$img" >/dev/null 2>&1 || { echo "building $img ..."; build "$img" || { echo "could not build $img"; rc=1; continue; }; }
  echo "== $img"
  # --init: a real init reaps exited background processes (the rename test starts some)
  # shellcheck disable=SC2046
  out=$(docker run --rm --init $(plat "$img") -v "$PWD":/src -w /src "$img" lua tests/run.lua "$@" 2>&1); r=$?
  printf '%s\n' "$out" | tail -n 60
  [ $r -eq 0 ] || rc=1
  # lookoutd --oneshot on the generic fixtures, for the schema check below (one image is enough)
  if [ $first -eq 1 ] && [ $# -eq 0 ]; then
    first=0
    for fx in $GENERIC; do
      # shellcheck disable=SC2046
      docker run --rm $(plat "$img") -v "$PWD":/src -w /src "$img" sh dev/oneshot.sh "tests/fixtures/$fx" \
        > "$also/$(echo "$fx" | tr / _).json" || { echo "oneshot failed: $fx"; rc=1; }
    done
  fi
done
# repository-wide guards (old name, Airtel-only strings) and the state schema check (Airtel goldens,
# dev/fixture.json, dev/mock.py, and the generic fixtures' one-shot output from above)
[ -f dev/check-names.sh ] && { sh dev/check-names.sh || rc=1; }
set -- "$also"/*.json
if [ -f "$1" ]; then python3 dev/check-schema.py --also "$@" || rc=1; else python3 dev/check-schema.py || rc=1; fi
exit $rc
