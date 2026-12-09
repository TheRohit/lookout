#!/bin/sh
# The dashboard in a real browser (agent-browser) against dev/mock.py: what dev/test-ui.mjs cannot
# reach because it needs the page (app.js). Each check prints "ok" or "FAIL"; exit 1 on a failure.
#   - Capture 30 seconds: a device with an IPv4 address (every network, and the vendor firmware),
#     a device seen over IPv6 only (by MAC, every network), and a device with no address on an
#     access point (refused in the page). No page error on any path; the mock then has the capture.
#   - The Network filter: shown with names and subnets where devices are on two networks or more,
#     hidden on the vendor firmware, on a single-network router and on an access point.
#   - Other lookouts: the one Home line while none is in the menu (Review, then gone), the line above
#     the rows on a page not opened at a home address, Add to menu (the row stays put, its focus too),
#     the ones in the menu first, the same box at two addresses, a box gone, the access point icon.
#   - Roaming (--aps=3 --ubus --roams): the device page's Roaming card (the router's count past the
#     50 moves kept, Show all, a run cut while still switching), one 24-hour chart with a line per
#     access point and labelled dBm lines, Connectivity logs without the moves, an access point
#     removed since in a colour of its own, an offline device's card and a one-reading series.
#   - lookout on the access point (--aps=6 --feeder): a feeder's row and dialog, a lookout too old,
#     and setting one up the new way (the choice of way, the pairing command, Check).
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

echo "test-browser: other lookouts, none in the menu yet (--nodes=4 --confirmed=none; a page not opened at a home address)"
start --nodes=4 --confirmed=none
js "document.querySelector('button[data-view=\"dash\"]').click()" >/dev/null; ab wait 600 >/dev/null
check "Home: one line, a count only, until it is dismissed" "$(js "document.querySelector('#hBanner .phint').textContent.trim().replace(/\s+/g, ' ')")" \
  '"Note: 3 other boxes on your network answer as lookout. Add the ones that are yours to the menu to switch between their dashboards. Review"'
js "document.querySelector('#hBanner [data-phint][data-apsec]').click()" >/dev/null; ab wait 700 >/dev/null
check "Review opens Other lookouts, marked in the index" "$(js "[document.activeElement.textContent, document.querySelector('#sIdx a.on').textContent].join()")" '"Other lookouts,Other lookouts"'
check "the line above the rows names this box's address (no menu on this page)" "$(js "document.getElementById('pIntro').textContent.split('. ').pop()")" \
  '"Add the ones that are yours to the menu; you can switch to them when you open this dashboard at 192.168.1.1."'
check "count, labels, no Open on this page, glyph lines" "$(js "[document.getElementById('pNote').textContent, [...document.querySelectorAll('#pUn [data-pconf]')].map(b => b.textContent).join('/'), document.querySelectorAll('#sPeers a[target]').length, document.querySelector('#pUn .pst.itx.drop .gl') ? 1 : 0].join()")" \
  '"3 on your network,Add to menu/Add to menu/Add to menu,0,1"'
js "document.querySelector('#pUn [data-pconf=\"1\"][data-paddr=\"192.168.1.3\"]').click()" >/dev/null; ab wait 900 >/dev/null
check "Add to menu: one toast, the row stays where it was, its button now Remove from menu and focused" \
  "$(js "[document.getElementById('toast').textContent, document.querySelector('#pUn > li .dm').textContent, document.activeElement.textContent, document.getElementById('pList').hidden].join()")" \
  '"attic added to the menu.,attic,Remove from menu,true"'
check "the Home line is not back once one is in the menu" "$(js "localStorage.getItem('lookout_peerhint')")" '"1"'
check "no page errors" "$(errs)" '"[]"'

echo "test-browser: other lookouts, yours first (in the menu, then gone) (--nodes=4 --missing=3 --same-id)"
start --nodes=4 --missing=3 --same-id
js "document.querySelector('button[data-view=\"settings\"]').click()" >/dev/null; ab wait 700 >/dev/null
check "count: on the network, and the ones of yours gone" "$(js "document.getElementById('pNote').textContent")" '"4 on your network · 3 gone"'
check "yours (in the menu, then gone), then the others under their own line" \
  "$(js "[[...document.querySelectorAll('#pList .dm, #pMiss .dm, #pUnH:not([hidden]), #pUn .dm')].map(e => e.textContent).join('/')].join()")" \
  '"attic/basement/garage/old-attic-ap/shed/Not in the menu/attic/garden-office"'
check "the same box at two addresses: plain on the one in the menu, a warning on the other" \
  "$(js "[document.querySelector('#pList > li .pst').className, document.querySelector('#pList > li .pst').textContent, document.querySelector('#pUn > li .pst').className, document.querySelector('#pUn > li [data-pconf]').textContent].join()")" \
  '"pst,Also answering at 192.168.1.66,pst itx slow,Use this address"'
check "a box gone: Remove, and when it was last seen" "$(js "[document.querySelector('#pMiss [data-pconf]').textContent, document.querySelector('#pMiss .pst').textContent.replace(/^Off: /, '').slice(0, 34)].join()")" \
  '"Remove,Gone from your network · Last seen"'
check "the access point icon on access point rows" "$(js "document.querySelector('#pList .sq svg path').getAttribute('d').startsWith('M8 17h.01')")" true

echo "test-browser: moves between access points (--aps=3 --ubus --roams)"
start --aps=3 --ubus --roams
dev() { js "document.querySelector('li[data-dev=\"$1\"]').click()" >/dev/null; ab wait 700 >/dev/null; }
dev 9a:31:c2:5e:10:02
check "more moves today than the 50 kept: the router's count" "$(js "document.querySelector('#roamCard .rmsum').textContent")" '"Moved 60 times today between Upstairs and Garage."'
check "the Roaming card lists 6 runs, then Show all" "$(js "[document.querySelectorAll('#roamCard .rmt li').length, document.querySelector('#roamCard .rmall').textContent].join()")" '"6,Show all 9"'
js "document.querySelector('#roamCard .rmall').click()" >/dev/null; ab wait 400 >/dev/null
check "Show all lists every run, the cut one says it was still switching" "$(js "[document.querySelectorAll('#roamCard .rmt li').length, [...document.querySelectorAll('#roamCard .rmt li')].some(l => /still switching/.test(l.textContent))].join()")" '"9,true"'
check "one 24-hour chart: a line per access point, labelled dBm lines" "$(js "[document.querySelectorAll('#detail svg[role=img]').length, document.querySelectorAll('#detail .health .ln-r:not(.dot)').length, document.querySelectorAll('#detail .health .sgy').length > 1, /dBm$/.test([...document.querySelectorAll('#detail .health .sgy')].at(-1).textContent)].join()")" '"1,2,true,true"'
check "Connectivity logs leave the moves to the Roaming card" "$(js "[...document.querySelectorAll('#detail .tblwrap td')].some(td => /Switched between|Moved from|more times/.test(td.textContent))")" false
check "signal values never wrap inside" "$(js "[...document.querySelectorAll('#roamCard .rmt .nw')].every(e => getComputedStyle(e).whiteSpace === 'nowrap')")" true
dev 62:be:31:20:1e:69
check "an access point removed since: its own colour, named as an access point" "$(js "(() => { const c = [...document.querySelectorAll('#detail .hhead .chipx i[style]')].map(i => i.style.background); return [c.length, new Set(c).size, [...document.querySelectorAll('#detail .hhead .chipx')].some(x => x.textContent === 'Access point')].join() })()")" '"3,3,true"'
js "(() => { const i = document.querySelector('#fpane input[data-status=off]'); if (i && !i.checked) i.click(); })()" >/dev/null; ab wait 500 >/dev/null
m=$(js "(() => { const l = document.querySelector('li[data-dev=\"f8:ab:05:17:44:94\"]'); if (l) l.click(); return !!l })()")
ab wait 700 >/dev/null
if [ "$m" = true ]; then
  check "an offline device with moves: its Roaming card, its one reading a dot" "$(js "[!!document.getElementById('roamCard'), !!document.querySelector('#detail .health .ln-r.dot')].join()")" '"true,true"'
else
  check "the offline device with moves is listed" "$m" true
fi
check "no page errors" "$(errs)" '"[]"'

echo "test-browser: lookout on the access point (--aps=6 --feeder)"
start --aps=6 --feeder
js "document.querySelector('button[data-view=\"settings\"]').click()" >/dev/null; ab wait 700 >/dev/null
check "a feeder's row: connected, like one read over its admin page" "$(js "document.querySelectorAll('#aList > li .ast > span:last-child')[1].textContent.startsWith('Connected')")" true
check "a lookout too old: one sentence, update it or read its list" "$(js "document.querySelectorAll('#aList > li .ast > span:last-child')[4].textContent")" '"Its lookout is too old to share its devices. Run the command on it again: it updates lookout there. Or read its device list instead."'
js "document.querySelector('#aList [data-aset=\"5ea1ab01\"]').click()" >/dev/null; ab wait 400 >/dev/null
check "a feeder's dialog: both ways on offer (its own picked), Connect again" "$(js "[document.getElementById('apsVia').hidden, document.querySelector('#apsVia .on').dataset.via, document.getElementById('apsAgain').textContent, /lookout runs on it/.test(document.getElementById('apsB').textContent)].join()")" '"false,lookout,Connect again,true"'
js "document.getElementById('apsAgain').click()" >/dev/null; ab wait 600 >/dev/null
check "Connect again: a new pairing code, the old one stops working" "$(js "[/new pairing code/.test(document.getElementById('apsB').textContent), /feeder [0-9a-f]{64} \\)$/.test(document.getElementById('apsCmd').textContent)].join()")" '"true,true"'
js "document.getElementById('apsX').click()" >/dev/null; ab wait 300 >/dev/null
js "document.querySelector('#aList [data-aset=\"5ea1ab00\"]').click()" >/dev/null; ab wait 400 >/dev/null
js "document.getElementById('apsStop').click()" >/dev/null; ab wait 600 >/dev/null
# (the list shows the stop once the page has read the state again: it reads every 2 s)
js "document.getElementById('apsX').click()" >/dev/null; ab wait 2500 >/dev/null
js "document.querySelector('#aList [data-aset=\"5ea1ab00\"]').click()" >/dev/null; ab wait 1500 >/dev/null
check "set up: two ways, the device list first" "$(js "[document.getElementById('apsVia').hidden, document.querySelector('#apsVia .on').dataset.via, /rpcd/.test(document.getElementById('apsCmd').textContent)].join()")" '"false,ubus,true"'
js "document.querySelector('#apsVia [data-via=\"lookout\"]').click()" >/dev/null; ab wait 600 >/dev/null
check "Install lookout on it: the pairing command" "$(js "[document.querySelector('#apsVia [data-via=\"lookout\"]').getAttribute('aria-pressed'), / feeder [0-9a-f]{64} \)$/.test(document.getElementById('apsCmd').textContent), /about 2 MB of free storage/.test(document.getElementById('apsB').textContent)].join()")" '"true,true,true"'
js "document.getElementById('apsOk').click()" >/dev/null; ab wait 6000 >/dev/null
check "Check: connected the new way" "$(js "document.querySelector('#apsRes .itx > span:last-child').textContent.replace(/ · .*/, '')")" '"Connected"'
check "no page errors" "$(errs)" '"[]"'

echo "test-browser: $((n - bad)) of $n passed"
[ $bad -eq 0 ]
