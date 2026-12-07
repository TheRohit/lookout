#!/bin/sh
# stamp-index.sh <www dir>: give each script and stylesheet in index.html a content version
# (src="app.js" -> src="app.js?v=<8 hex>"), so a changed file always gets a new address.
# httpd.lua does the same at request time (file mtime) on tarball installs; uhttpd serves files
# as they are, so the package build does it once (plan section 3.2).
set -e
cd "$1"
# icons.js is the optional lookout-icons package: its address stays plain, so the page finds
# it whenever that package is installed (and gets a 404 it ignores when it is not)
for f in *.js *.css; do
  [ -f "$f" ] && [ "$f" != icons.js ] || continue
  h=$(md5sum "$f" | cut -c1-8)
  sed -i -e "s|src=\"$f\"|src=\"$f?v=$h\"|g" -e "s|href=\"$f\"|href=\"$f?v=$h\"|g" index.html
done
