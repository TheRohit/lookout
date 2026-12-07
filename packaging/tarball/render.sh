#!/bin/sh
# render.sh <profile> <dir>: write a tarball bundle's lifecycle scripts for one profile into <dir>
# (plan 11.2). build.sh calls it; tests/unit/tarball_test.lua checks its output.
#   packaging/tarball/profiles/<profile>.conf          values (shell variables)
#   packaging/tarball/profiles/<profile>.lookout.conf  copied as <dir>/lookout.conf
#   packaging/tarball/{install,start,stop,uninstall}.sh.in   templates (syntax: render.awk)
#   packaging/tarball/rename-from-netdash.sh           copied when RENAME_TOOL=1
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
P=${1:?usage: render.sh <profile> <dir>}; OUT=${2:?usage: render.sh <profile> <dir>}
[ -f "$HERE/profiles/$P.conf" ] || { echo "render.sh: unknown profile $P ($(cd "$HERE/profiles" && ls *.conf | sed 's/\.conf$//' | tr '\n' ' '))" >&2; exit 1; }
mkdir -p "$OUT"
set -a; . "$HERE/profiles/$P.conf"; set +a
for t in install start stop uninstall; do
  awk -f "$HERE/render.awk" "$HERE/$t.sh.in" > "$OUT/$t.sh"
  chmod 755 "$OUT/$t.sh"
done
cp "$HERE/profiles/$P.lookout.conf" "$OUT/lookout.conf"; chmod 644 "$OUT/lookout.conf"
if [ "${RENAME_TOOL:-0}" = 1 ]; then cp "$HERE/rename-from-netdash.sh" "$OUT/"; chmod 755 "$OUT/rename-from-netdash.sh"; fi
