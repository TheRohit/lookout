#!/bin/sh
# Screenshot every dashboard view in light and dark, at desktop and phone width, from a running
# dev/mock.py. Needs agent-browser (npm i -g agent-browser). THEMES="dark" limits the themes; CLASSIC=1 shoots the classic design (the New design is the default).
#   dev/shoot.sh http://127.0.0.1:8765 dev/shots-phase4/after [prefix] [views...]
set -u
URL=${1:-http://127.0.0.1:8765}; OUT=${2:-dev/shots}; PRE=${3:-}; shift 3 2>/dev/null || shift $#
VIEWS=${*:-"dash ins map wifi topo radios clients flows logs settings"}
DX=; [ -n "${CLASSIC:-}" ] && DX=',"design":false'
S="lkshoot$$"; AB="agent-browser --session $S"
mkdir -p "$OUT"
$AB open "$URL/" >/dev/null
$AB cookies set lookout_key devkey --url "$URL/" >/dev/null
for theme in ${THEMES:-light dark}; do
  for size in 1440x1200 390x844; do
    w=${size%x*}; h=${size#*x}; $AB set viewport "$w" "$h" >/dev/null
    for v in $VIEWS; do
      $AB storage local set lookout_ui "{\"view\":\"$v\",\"range\":\"d1\",\"theme\":\"$theme\"$DX}" >/dev/null
      $AB open "$URL/" >/dev/null; $AB wait 2600 >/dev/null
      f="$OUT/${PRE}${v}-${theme}-${w}.png"; $AB screenshot "$f" >/dev/null && echo "$f"
    done
  done
done
$AB close >/dev/null 2>&1
