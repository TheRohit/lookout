#!/bin/sh
# Build dist/netdash.tgz, the bundle that gets unpacked into /tmp/app/netdash on the router.
set -e
cd "$(dirname "$0")"
mkdir -p dist
find router -name '._*' -delete
for f in geo.bin geohints.txt probe.lua; do
  [ -s router/$f ] || echo "warning: router/$f is missing; the data map will stay empty (see README, Install)" >&2
done
COPYFILE_DISABLE=1 tar czf dist/netdash.tgz -C router --exclude schema.sql --exclude turso.env.example .
ls -l dist/netdash.tgz | awk '{print "dist/netdash.tgz", $5, "bytes"}'
