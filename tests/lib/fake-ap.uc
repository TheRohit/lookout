// tests/unit/ap_poll_test.lua: a stock access point's ubus objects, from the synthetic answers in
// tests/fixtures/aps/. The test images have no radios and no hostapd. Two ways to run it:
//   ucode fake-ap.uc <ubus socket>   publishes system, iwinfo and hostapd.* on that socket, before
//                                    rpcd starts there (rpcd's own iwinfo then cannot take the
//                                    name). Needs ucode's uloop module (25.12; not in 24.10)
//   as an rpcd ucode plugin          (a link in /usr/share/rpcd/ucode/): returns system and
//                                    hostapd.*, and rpcd's real iwinfo answers (no interfaces)
// hostapd.phy1-ap1 is left out on purpose: an AP interface whose hostapd object is missing.
'use strict';
import { readfile, realpath, dirname } from 'fs';

const dir = dirname(realpath(sourcepath())) + '/../fixtures/aps';
function fx(name) { return json(readfile(dir + '/' + name)); }
const sysinfo = fx('system-info.json'), board = fx('system-board.json'), devices = fx('iwinfo-devices.json');
const info = fx('iwinfo-info.json'), assoc = fx('iwinfo-assoclist.json');
const clients = fx('hostapd-get-clients.json'), status = fx('hostapd-get-status.json');

// uhttpd adds ubus_rpc_session to every call's arguments; a ucode method refuses arguments it
// does not declare (a C object ignores them), so each one declares it
const S = { ubus_rpc_session: '' };
let objects = {
	system: {
		info: { args: S, call: function(req) { return sysinfo; } },
		board: { args: S, call: function(req) { return board; } },
	},
};
for (let ifn in [ 'phy0-ap0', 'phy1-ap0' ]) {
	let n = ifn;
	objects['hostapd.' + n] = {
		get_clients: { args: S, call: function(req) { return clients[n]; } },
		get_status: { args: S, call: function(req) { return status[n]; } },
		del_client: { args: { ...S, addr: '' }, call: function(req) { return 0; } },
	};
}

const argv = global.ARGV ?? [];   // rpcd's plugin has none
if (length(argv) == 0)
	return objects;

objects.iwinfo = {
	devices: { args: S, call: function(req) { return devices; } },
	info: { args: { ...S, device: '' }, call: function(req) { return info[req.args.device] ?? 4; } },
	assoclist: { args: { ...S, device: '', mac: '' }, call: function(req) { return assoc[req.args.device] ?? (info[req.args.device] ? { results: [] } : 4); } },
};
const uloop = require('uloop'), ubus = require('ubus');
uloop.init();
const c = ubus.connect(argv[0]);
let held = [];
for (let name, methods in objects)
	push(held, c.publish(name, methods));
print('published\n');
uloop.run();
