#!/bin/sh
# The lookout command line in a tarball install (`./lookout help`); /usr/bin/lookout on a package.
B=$(cd "$(dirname "$0")" && pwd)
LOOKOUT_BASE=$B exec lua "$B/cli.lua" "$@"
