#!/bin/sh
# The dashboard in a real browser (agent-browser) against dev/mock.py: what dev/test-ui.mjs cannot
# reach because it needs the page (app.js). Each check prints "ok" or "FAIL"; exit 1 on a failure.
#   - Capture 30 seconds: a device with an IPv4 address (every network, and the vendor firmware),
#     a device seen over IPv6 only (by MAC, every network), and a device with no address on an
#     access point (refused in the page). No page error on any path; the mock then has the capture.
#   - The Network filter: shown with names and subnets where devices are on two networks or more,
#     hidden on the vendor firmware, on a single-network router and on an access point.
#     sh dev/test-browser.sh          (skipped when agent-browser is not installed)
set -u
cd "$(dirname "$0")/.." || exit 1
command -v agent-browser >/dev/null 2>&1 || { echo "test-browser: agent-browser not installed: skipped"; exit 0; }
P=${PORT:-8871}
S="lktb$$"
n=0; bad=0; pid=
ab() { agent-browser --session "$S" "$@"; }
check() {   # what, got, want
  n=$((n + 1))
  if [ "$2" = "$3" ]; then echo "  ok    $1"; else bad=$((bad + 1)); echo "  FAIL  $1"; echo "        expected $3"; echo "        got      $2"; fi
}
stop() { [ -n "$pid" ] && kill "$pid" 2>/dev/null; wait "$pid" 2>/dev/null; pid=; }
start() {   # mock switches...
  stop
  python3 dev/mock.py "$P" "$@" >/dev/null 2>&1 & pid=$!
  i=0; while [ $i -lt 50 ] && ! curl -s -o /dev/null "http://127.0.0.1:$P/"; do i=$((i + 1)); sleep 0.1; done
  ab open "http://127.0.0.1:$P/" >/dev/null
  ab cookies set lookout_key devkey --url "http://127.0.0.1:$P/" >/dev/null
  ab storage local set lookout_ui '{"view":"clients","range":"d1"}' >/dev/null
  ab open "http://127.0.0.1:$P/" >/dev/null; ab wait 2200 >/dev/null
  # page errors from here on (the page redraws every second: an error in a draw shows up)
  js "window.__errs = []; addEventListener('error', e => __errs.push(e.message)); addEventListener('unhandledrejection', e => __errs.push(String(e.reason)))" >/dev/null
  js "document.querySelector('button[data-view=\"clients\"]').click()" >/dev/null; ab wait 1500 >/dev/null
}
js() { ab eval "$1" 2>/dev/null; }
# open a device, press Capture 30 seconds; prints the toast and whether the mock now has a capture
capture() {
  js "document.querySelector('li[data-dev=\"$1\"]').click()" >/dev/null; ab wait 600 >/dev/null
  js "document.querySelector('#detail [data-act=\"capture\"]').click()" >/dev/null; ab wait 900 >/dev/null
  js "(async () => document.getElementById('toast').textContent + ' | ' + (await fetch('api/x?op=pcap&mac=$1')).status)()"
}
errs() { js "JSON.stringify(window.__errs)"; }
trap 'stop; ab close >/dev/null 2>&1' EXIT

echo "test-browser: every network (--vlans)"
start --vlans
check "the Network filter: names and subnets" "$(js "JSON.stringify([...document.querySelectorAll('#fNet label')].map(l => l.querySelector('i').textContent))")" \
  '"[\"Main192.168.1.0/24\",\"IoT192.168.20.0/24\",\"Guest192.168.30.0/24\",\"cameras192.168.40.0/24\",\"work192.168.50.0/24\"]"'
check "the Network filter shows" "$(js "document.getElementById('fNet').parentNode.hidden")" false
check "a device row names its network" "$(js "document.querySelector('li[data-dev=\"44:65:0d:2a:71:c3\"] .netl').textContent")" '"IoT"'
check "capture: a device on another network (IPv4)" "$(capture 44:65:0d:2a:71:c3)" '"Capturing 30 seconds of traffic | 200"'
check "capture: a device seen over IPv6 only (by MAC)" "$(capture 00:55:da:61:4f:20)" '"Capturing 30 seconds of traffic | 200"'
check "the device page names its network" "$(js "document.querySelector('#detail .dtitle p').textContent.includes('IoT network')")" true
check "no page errors" "$(errs)" '"[]"'

echo "test-browser: one network, stock firmware (--device generic)"
start --device generic
check "no Network filter" "$(js "document.getElementById('fNet').parentNode.hidden")" true
check "no page errors" "$(errs)" '"[]"'

echo "test-browser: vendor firmware (--device airtel)"
start --device airtel
check "no Network filter" "$(js "document.getElementById('fNet').parentNode.hidden")" true
m=$(js "(async () => { const s = await (await fetch('api/x?op=state')).json(); return s.devices.find(d => d.ip4 && d.link && d.link.type === 'wifi').mac; })()" | tr -d '"')
check "capture: a device with an address" "$(capture "$m")" '"Capturing 30 seconds of traffic | 200"'
check "no page errors" "$(errs)" '"[]"'

echo "test-browser: access point (--device airtel --ap: it has tcpdump)"
start --device airtel --ap
check "no Network filter" "$(js "document.getElementById('fNet').parentNode.hidden")" true
m=$(js "(async () => { const s = await (await fetch('api/x?op=state')).json(); const d = s.devices.find(d => !d.ip4 && d.link && d.link.type === 'wifi'); return d ? d.mac : ''; })()" | tr -d '"')
if [ -n "$m" ]; then
  check "capture: no address on an access point is refused in the page" "$(capture "$m")" '"This device has no IP address yet. | 404"'
else
  check "the access point has a Wi-Fi device with no address to try" "none" "one"
fi
check "no page errors" "$(errs)" '"[]"'

echo "test-browser: $((n - bad)) of $n passed"
[ $bad -eq 0 ]
