#!/bin/sh
# Build tests/fixtures/airtel-real/ from a raw read-only capture of the Airtel AOT5222ZY
# (dev/capture-fixtures.sh, copied off the router). The raw folder holds MACs, SSIDs, host names
# and addresses: keep it outside the repository and delete it when done.
#   dev/fixtures/airtel-real.sh <raw capture dir>
# Steps, all in the 25.12 test image (Lua 5.1):
#   1. dev/redact-fixture.lua <raw> -> tests/fixtures/airtel-real
#   2. dev/check-redaction.lua <raw> <out>: must report 0 leaks, or nothing is written
#   3. replay additions, all derived from the capture itself:
#      - an empty marker file fs/<path> for each program the capture's `which` list found
#        (doctor checks such as capture.tool and fw.block look for the file);
#      - cmd/df_-k_BASE, the `df -k <base dir>` the collector runs (the base dir is /tmp/app/lookout,
#        so it is the capture's `df -k /tmp/app`);
#      - an empty run/dns.log: the capture's dnsmasq.conf logs queries into the run dir, but the log
#        itself (every domain looked up) is not captured; the empty file tells the doctor that
#        logging is on, as it is on the router.
# Prints counts only.
set -eu
cd "$(dirname "$0")/../.."
RAW=${1:?usage: airtel-real.sh <raw capture dir>}
RAW=$(cd "$RAW" && pwd)
OUT=tests/fixtures/airtel-real
IMG=${LOOKOUT_IMAGE:-lookout-test:25.12.6}
docker run --rm -v "$PWD":/src -v "$RAW":/raw:ro -w /src "$IMG" sh -c "
  lua dev/redact-fixture.lua /raw /tmp/red >/dev/null &&
  if lua dev/check-redaction.lua /raw /tmp/red; then rm -rf $OUT && cp -R /tmp/red $OUT; else echo 'not written: the redaction check failed' >&2; exit 1; fi"
# markers for the programs found (paths only; `name: -` means not found)
awk '/^== which/ { on = 1; next } /^== / { on = 0 } on && $2 ~ /^\// { print $2 }' "$OUT/unknowns.txt" | while read -r p; do
  mkdir -p "$OUT/fs${p%/*}"; : > "$OUT/fs$p"
done
cp "$OUT/cmd/df_-k_tmp_app" "$OUT/cmd/df_-k_BASE"
mkdir -p "$OUT/run"; : > "$OUT/run/dns.log"
echo "wrote $OUT ($(find "$OUT" -type f | wc -l | tr -d ' ') files)"
