#!/bin/sh
# Build dist/netdash.tgz, the bundle that gets unpacked into /tmp/app/netdash on the router.
set -e
cd "$(dirname "$0")"
mkdir -p dist
find router -name '._*' -delete
COPYFILE_DISABLE=1 tar czf dist/netdash.tgz -C router --exclude schema.sql --exclude turso.env.example .
ls -l dist/netdash.tgz | awk '{print "dist/netdash.tgz", $5, "bytes"}'
