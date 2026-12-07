#!/bin/sh
# Screenshot the first-run setup wizard (www/setup.html) against dev/mock.py --setup <scenario>.
# Needs agent-browser (npm i -g agent-browser). Starts and stops its own mock servers.
#   dev/shoot-setup.sh [outdir] [parts...]
#   parts: jio ap bare airtel errors fail banner   (default: all)
# jio: every step in light and dark at 1440 and 390 wide. ap, bare, airtel: the steps that differ.
# errors: wrong setup code and the rate-limit pause. fail: a failed step during apply.
# banner: the dashboard's health banner with its Fix link into setup.html#step=...
# Shots are full-page with the sticky bars let go, so nothing overlaps the content.
set -u
cd "$(dirname "$0")/.."
OUT=${1:-dev/shots-phase7}; shift 2>/dev/null
PARTS=${*:-"jio ap bare airtel errors fail banner"}
CODE=7kq2m-9xd4w-fpr3t-zh8cn-v6jep2
PORT=8770
S="lksetup$$"
mkdir -p "$OUT"
ab() { agent-browser --session "$S" "$@"; }
MOCK=
mock() {   # mock <args...>: (re)start the mock server on $PORT
  [ -n "$MOCK" ] && kill "$MOCK" 2>/dev/null && wait "$MOCK" 2>/dev/null
  python3 dev/mock.py "$PORT" "$@" >/dev/null 2>&1 & MOCK=$!
  i=0; until curl -s -o /dev/null "http://127.0.0.1:$PORT/api/setup/status" || [ $i -gt 40 ]; do i=$((i + 1)); sleep 0.1; done
}
cleanup() { [ -n "$MOCK" ] && kill "$MOCK" 2>/dev/null; ab close >/dev/null 2>&1; }
trap cleanup EXIT INT TERM
U() { echo "http://127.0.0.1:$PORT/$1"; }
unstick() { ab eval "document.head.insertAdjacentHTML('beforeend','<style>.top,.su .abar,.su .pbar,.su .stepper{position:static !important}</style>')" >/dev/null; }
theme() { ab storage local set lookout_ui "{\"theme\":\"$1\"}" >/dev/null; }
size() { case $1 in 1440) ab set viewport 1440 1000 >/dev/null ;; 390) ab set viewport 390 844 >/dev/null ;; esac; }
shotv() { ab wait 250 >/dev/null; f="$OUT/$1.png"; ab screenshot "$f" >/dev/null && echo "$f"; }   # viewport only (the dashboard scrolls inside its own pane)
shot() { unstick; ab wait 250 >/dev/null; f="$OUT/$1.png"; ab screenshot --full "$f" >/dev/null && echo "$f"; }
step() { ab eval "location.hash='step=$1'" >/dev/null; ab wait "${2:-900}" >/dev/null; }
reload() { ab eval "location.reload()" >/dev/null; ab wait 1500 >/dev/null; }
pw() { ab eval "(()=>{const i=document.getElementById('pw'); if(!i) return; i.value='lookout-at-home-24'; i.dispatchEvent(new Event('input',{bubbles:true}))})()" >/dev/null; }
claim() { ab open "$(U "#setup=$CODE")" >/dev/null; ab wait 3800 >/dev/null; }   # the installer's link; detection takes about 3 s in the mock
fresh() { ab close >/dev/null 2>&1; S="lksetup$$x$1"; ab open "$(U setup.html)" >/dev/null; }   # a page first, so localStorage can be set

# walk the steps before apply in one theme and width: shoot <prefix> <theme> <width> [steps...]
walk() {
  p=$1; t=$2; w=$3; shift 3
  theme "$t"; size "$w"; reload
  for s in "$@"; do
    step "$s"
    case $s in
      interfaces) shot "$p-2-interfaces-$t-$w"
                  if [ "$p" = jio ]; then ab eval "document.querySelector('[data-act=addopen]')?.click()" >/dev/null; ab wait 2300 >/dev/null; shot "$p-2b-interfaces-manual-$t-$w"
                     ab eval "document.querySelector('[data-act=addclose]')?.click()" >/dev/null; fi ;;
      router) shot "$p-1-router-$t-$w"
              if [ "$p" = jio ]; then ab eval "document.querySelectorAll('[data-det]')[4]?.click()" >/dev/null; ab wait 300 >/dev/null; shot "$p-1b-router-details-$t-$w"
                 ab eval "document.querySelectorAll('[data-det][aria-expanded=true]').forEach(b=>b.click())" >/dev/null; fi ;;
      storage) shot "$p-3-storage-$t-$w" ;;
      features) shot "$p-4-features-$t-$w" ;;
      privacy) pw; shot "$p-5-privacy-$t-$w" ;;
      review) ab wait 600 >/dev/null; shot "$p-6-review-$t-$w" ;;
    esac
  done
}
applynow() { ab eval "document.querySelector('[data-act=next]')?.click()" >/dev/null; }

for part in $PARTS; do case $part in
jio)
  mock --setup jio; fresh jio; size 1440; claim
  for t in light dark; do for w in 1440 390; do walk jio "$t" "$w" router interfaces storage features privacy review; done; done
  # apply from the light desktop view, catch it mid-way, then the first-data checklist filling in and done
  theme light; size 1440; reload; step privacy; pw; step review 1200
  applynow; ab wait 1500 >/dev/null; shot jio-6b-applying-light-1440
  ab wait 6800 >/dev/null; shot jio-7-firstdata-partial-light-1440
  ab wait 8000 >/dev/null
  for t in light dark; do for w in 1440 390; do theme "$t"; size "$w"; reload; ab wait 1200 >/dev/null; shot "jio-7-firstdata-$t-$w"; done; done
  ;;
ap)
  mock --setup ap; fresh ap; size 1440; claim
  walk ap light 1440 router interfaces features review
  walk ap dark 390 router interfaces
  theme light; size 1440; reload; step privacy; pw; step review 1200; applynow; ab wait 12000 >/dev/null; shot ap-7-firstdata-light-1440
  ;;
bare)
  mock --setup bare; fresh bare; size 1440; claim
  walk bare light 1440 router interfaces storage features
  walk bare dark 390 router interfaces storage features
  ;;
airtel)
  mock --setup airtel; fresh airtel; size 1440; claim
  walk airtel light 1440 router storage features privacy review
  walk airtel dark 390 router storage features
  ;;
errors)
  mock --setup jio; fresh err
  # four wrong codes, one per theme and width (each counts towards the limit of 5 a minute)
  for t in light dark; do for w in 1440 390; do
    theme "$t"; size "$w"; ab open "$(U setup.html)" >/dev/null; ab wait 600 >/dev/null; shot "claim-empty-$t-$w"
    ab fill '#code' 'zzzzz-zzzzz-zzzzz-zzzzz-zzzzzz' >/dev/null; ab click '#claimB' >/dev/null; ab wait 500 >/dev/null; shot "claim-badcode-$t-$w"
  done; done
  ab fill '#code' '7kq2m-9xd4w' >/dev/null; ab click '#claimB' >/dev/null; ab wait 400 >/dev/null; shot claim-tooshort-dark-390
  ab fill '#code' 'zzzzz-zzzzz-zzzzz-zzzzz-zzzzzy' >/dev/null; ab click '#claimB' >/dev/null; ab wait 1400 >/dev/null; shot claim-ratelimited-dark-390
  for t in light dark; do theme "$t"; size 1440; ab open "$(U setup.html)" >/dev/null; ab wait 600 >/dev/null
    ab fill '#code' "$CODE" >/dev/null; ab click '#claimB' >/dev/null; ab wait 1400 >/dev/null; shot "claim-ratelimited-$t-1440"; done
  ;;
fail)
  export MOCK_APPLY=fail; mock --setup jio; unset MOCK_APPLY; fresh fail; size 1440; theme light; claim
  step privacy; pw; step review 1200; applynow; ab wait 6000 >/dev/null; shot jio-6c-apply-failed-light-1440
  ;;
banner)
  mock --device generic --health; fresh banner; size 1440; theme light
  ab open "$(U '')" >/dev/null; ab cookies set lookout_key devkey --url "$(U '')" >/dev/null; ab open "$(U '')" >/dev/null; ab wait 2500 >/dev/null; shotv banner-fix-light-1440
  ab eval "document.querySelector('#hBanner a.btn2')?.click()" >/dev/null; ab wait 3500 >/dev/null; shot banner-fix-opens-router-light-1440
  ;;
esac; done
