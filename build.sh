#!/bin/sh
# Build dist/lookout.tgz, the tarball bundle (plan 11.2). The OpenWrt packages (.apk, .ipk) are
# built by dev/build-packages.sh instead.
#   ./build.sh                      same as ./build.sh airtel-aot5222zy
#   ./build.sh airtel-aot5222zy     Airtel AOT5222ZY bundle (unpacks into /tmp/app/lookout)
#   ./build.sh generic-tarball      OpenWrt-based firmware without packages: unpack anywhere
#                                   persistent, run ./install.sh (uhttpd if present, else tcpsvd)
# The bundle is router/ plus the lifecycle scripts rendered for the profile by
# packaging/tarball/render.sh (values in packaging/tarball/profiles/<profile>.conf) and its
# lookout.conf, all at the bundle root.
set -e
cd "$(dirname "$0")"
PROFILE=${1:-airtel-aot5222zy}
[ "$PROFILE" = generic ] && PROFILE=generic-tarball   # the name before phase 6
case "$PROFILE" in airtel-aot5222zy|generic-tarball) ;; *) echo "unknown profile: $PROFILE (airtel-aot5222zy, generic-tarball)" >&2; exit 1 ;; esac
mkdir -p dist
find router -name '._*' -delete
for f in geo.bin geohints.txt probe.lua; do
  [ -s router/$f ] || echo "warning: router/$f is missing; the data map will stay empty (see README, Install)" >&2
done
STAGE=dist/stage
rm -rf $STAGE; mkdir -p $STAGE
cp -R router/. $STAGE/
rm -f $STAGE/schema.sql $STAGE/turso.env.example
sh packaging/tarball/render.sh "$PROFILE" $STAGE
# brand logos (www/icons.js) only when the profile asks for them (ICONS=1, the Airtel bundle);
# on OpenWrt they are the optional lookout-icons package
grep -q '^ICONS=1' "packaging/tarball/profiles/$PROFILE.conf" || rm -f $STAGE/www/icons.js
if [ "$PROFILE" = generic-tarball ]; then
  # uhttpd's CGI entry, the command-line wrapper, version and licence
  mkdir -p $STAGE/www/api
  cp packaging/openwrt/lookout/files/api-cgi $STAGE/www/api/x
  cp packaging/openwrt/lookout/files/api-cgi $STAGE/www/api/setup   # the setup wizard's /api/setup/<name>
  cp packaging/tarball/lookout.sh $STAGE/lookout
  cp packaging/VERSION $STAGE/VERSION
  cp LICENSE $STAGE/LICENSE
  chmod 755 $STAGE/www/api/x $STAGE/www/api/setup $STAGE/lookout $STAGE/cli.lua
fi
chmod 755 $STAGE/*.sh $STAGE/lookoutd.lua $STAGE/collector.lua $STAGE/httpd.lua
COPYFILE_DISABLE=1 tar czf dist/lookout.tgz -C $STAGE .
rm -rf $STAGE
ls -l dist/lookout.tgz | awk -v p="$PROFILE" '{print "dist/lookout.tgz", $5, "bytes (" p ")"}'
