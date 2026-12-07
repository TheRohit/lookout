#!/bin/sh
# Build dist/lookout.tgz, the bundle that gets unpacked on the router.
#   ./build.sh                      Airtel AOT5222ZY tarball (unpacks into /tmp/app/lookout)
#   ./build.sh generic              plain bundle, profile auto-detected (install scripts: phase 6)
# The Airtel bundle carries the vendor's install/start/stop/uninstall scripts, the one-time
# rename-from-netdash.sh and a lookout.conf that pins the profile, all at the bundle root.
set -e
cd "$(dirname "$0")"
PROFILE=${1:-airtel-aot5222zy}
case "$PROFILE" in airtel-aot5222zy|generic) ;; *) echo "unknown profile: $PROFILE (airtel-aot5222zy, generic)" >&2; exit 1 ;; esac
mkdir -p dist
find router -name '._*' -delete
for f in geo.bin geohints.txt probe.lua; do
  [ -s router/$f ] || echo "warning: router/$f is missing; the data map will stay empty (see README, Install)" >&2
done
STAGE=dist/stage
rm -rf $STAGE; mkdir -p $STAGE
cp -R router/. $STAGE/
rm -f $STAGE/schema.sql $STAGE/turso.env.example
if [ "$PROFILE" = airtel-aot5222zy ]; then
  cp router/lib/lookout/vendor/airtel/tarball/* $STAGE/ && rm -rf $STAGE/lib/lookout/vendor/airtel/tarball
  chmod 755 $STAGE/*.sh $STAGE/lookoutd.lua $STAGE/collector.lua $STAGE/httpd.lua
fi
COPYFILE_DISABLE=1 tar czf dist/lookout.tgz -C $STAGE .
rm -rf $STAGE
ls -l dist/lookout.tgz | awk -v p="$PROFILE" '{print "dist/lookout.tgz", $5, "bytes (" p ")"}'
