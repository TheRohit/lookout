#!/bin/sh
# Builds the static demo (snapshot.py) and deploys it. ./build.sh dev serves it locally instead.
set -eu
cd "$(dirname "$0")"
python3 snapshot.py
if [ "${1:-}" = dev ]; then exec npx --yes wrangler@4.172.1 dev; fi
npx --yes wrangler@4.172.1 deploy
