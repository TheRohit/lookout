// A changed config file alone does not prove that hostapd reloaded the BSS.
// Observe one local interface during a password/options trial. No credentials,
// raw event data or session IDs are passed in or written to the marker.
const fs = require('fs'), loop = require('uloop'), ubus = require('ubus');
loop.init();
const conn = ubus.connect();
const file = ARGV[0], ifname = ARGV[1];
const sub = conn.subscriber(function(event) {
    if (event.data.name != ifname || (event.type != 'bss.reload' && event.type != 'bss.add'))
        return;
    // Subscription readiness precedes apply. Ignore earlier notifications.
    if (fs.readfile(file) == 'armed') {
        fs.writefile(file, 'seen');
        loop.end();
    }
});
if (!sub || !sub.subscribe('hostapd'))
    exit(1);
if (!file)
    exit(0);
if (!fs.writefile(file, 'waiting'))
    exit(1);
const timeout = loop.timer(90000, function() { loop.end(); });
loop.run();
