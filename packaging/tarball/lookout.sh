#!/bin/sh
# The lookout command line in a tarball install (`./lookout help`); /usr/bin/lookout on a package.
case $0 in */*) H=${0%/*} ;; *) H=. ;; esac   # (busybox builds without dirname exist)
B=$(cd "$H" && pwd)
LOOKOUT_BASE=$B exec lua "$B/cli.lua" "$@"
