-- config.lua: the parsers, the LAN pattern, load order and profile detection on the fixtures.
local T = ...
local sys = require "lookout.sys"
local config = require "lookout.config"

T.test("parse_conf reads config/option/list with quotes and comments", function()
  local s = config.parse_conf([[
# a comment
config lookout 'main'
	option enabled '1'
	option data_dir '/srv/lookout'     # trailing comment
	option profile auto

config interface
	option name 'wan'
	option role "wan"
config wifi 'wifi'
	list ifname 'phy0-ap0'
	list ifname 'phy1-ap0'
]])
  T.eq(#s, 3)
  T.same(s[1], { type = "lookout", name = "main", o = { enabled = "1", data_dir = "/srv/lookout", profile = "auto" } })
  T.same(s[2], { type = "interface", o = { name = "wan", role = "wan" } })
  T.same(s[3].o.ifname, { "phy0-ap0", "phy1-ap0" })
end)

T.test("parse_uci_show reads named, anonymous and list values", function()
  local s = config.parse_uci_show([[
lookout.main=lookout
lookout.main.run_dir='/tmp/lookout'
lookout.@interface[0]=interface
lookout.@interface[0].name='wan'
lookout.@interface[0].kind='device'
lookout.wifi=wifi
lookout.wifi.ifname='phy0-ap0' 'phy1-ap0'
]])
  T.eq(#s, 3)
  T.same(s[1], { type = "lookout", name = "main", o = { run_dir = "/tmp/lookout" } })
  T.same(s[2], { type = "interface", o = { name = "wan", kind = "device" } })
  T.same(s[3].o.ifname, { "phy0-ap0", "phy1-ap0" })
end)

T.test("lan_pattern is octet-aligned", function()
  T.eq(config.lan_pattern("192.168.1.1", 24), "^192%.168%.1%.")
  T.eq(config.lan_pattern("10.0.0.1", 16), "^10%.0%.")
  T.eq(config.lan_pattern("10.0.0.1", 8), "^10%.")
  T.eq(config.lan_pattern("10.1.2.1", 23), "^10%.1%.2%.")
  T.eq(config.lan_pattern("nope"), nil)
  T.ok(("192.168.1.23"):match(config.lan_pattern("192.168.1.1", 24)))
  T.ok(not ("192.168.10.23"):match(config.lan_pattern("192.168.1.1", 24)))
end)

local function load_on(fixture, env, conf)
  local tmp = T.tmpdir()
  if conf then T.writef(tmp .. "/lookout.conf", conf) end
  local getenv = sys.getenv
  sys.getenv = function(k) if env and env[k] ~= nil then return env[k] end; if k:match("^LOOKOUT_") then return nil end; return getenv(k) end
  sys.setup({ replay = T.fixture(fixture), own = { BASE = tmp } })
  local ok, cfg = pcall(config.load, { base = tmp })
  sys.getenv = getenv
  sys.setup({})
  os.execute("rm -rf " .. tmp)
  if not ok then error(cfg, 0) end
  return cfg, tmp
end

T.test("Airtel fixture: profile detected, today's values", function()
  local c, base = load_on("airtel")
  T.eq(c.profile, "airtel-aot5222zy"); T.eq(c.src.profile, "auto")
  T.eq(c.wan, "ppp111"); T.eq(c.lan, "br0"); T.eq(c.lan_ip, "192.168.1.1")
  T.eq(c.lan4, "^192%.168%.1%."); T.same(c.wifi, { "wlan0", "wlan1" })
  T.eq(c.run_dir, "/tmp/lookout"); T.eq(c.data_dir, base .. "/data")
  T.eq(c.home_cc, "IN"); T.eq(c.fw_chain, "LOOKOUT_BLOCK")
  T.eq(c.board.model, "AOT5222ZY")
  T.eq(c.src.wan, "profile")
end)

T.test("generic fixture: everything auto-detected from ubus", function()
  local c = load_on("generic-synthetic")
  -- the synthetic Jio-shaped router has /tmp/sysinfo: the registry-only Jio profile (extends generic)
  T.eq(c.profile, "jiorouter-ax6000-jidu6101"); T.eq(c.src.profile, "auto")
  T.same(c.vendor, {}, "generic behaviour: no vendor modules")
  T.eq(c.wan, "pppoe-wan"); T.eq(c.src.wan, "auto")
  T.eq(c.lan, "br-lan"); T.eq(c.lan_ip, "192.168.1.1"); T.eq(c.lan_mask, 24)
  T.same(c.wifi, { "phy0-ap0", "phy1-ap0" })
  T.eq(c.home_cc, nil); T.eq(c.run_dir, "/tmp/lookout"); T.eq(c.tick_active, 2)
end)

T.test("load order: environment > lookout.conf > profile", function()
  local conf = "config lookout 'main'\n\toption run_dir '/run/x'\n\toption tick_idle '30'\nconfig interface\n\toption name 'eth9'\n\toption kind 'device'\n\toption role 'wan'\n"
  local c = load_on("airtel", { LOOKOUT_PROFILE = "airtel-aot5222zy" }, conf)
  T.eq(c.wan, "eth9"); T.eq(c.src.wan, "file")
  T.eq(c.run_dir, "/run/x"); T.eq(c.tick_idle, 30)
  T.eq(c.lan, "br0"); T.eq(c.src.lan, "profile"); T.eq(c.src.profile, "env")
  c = load_on("airtel", { LOOKOUT_WAN = "eth7", LOOKOUT_RUN = "/run/y" }, conf)
  T.eq(c.wan, "eth7"); T.eq(c.src.wan, "env"); T.eq(c.run_dir, "/run/y")
end)

T.test("an unknown pinned profile falls back to generic", function()
  local c = load_on("generic-synthetic", { LOOKOUT_PROFILE = "no-such-router" })
  T.eq(c.profile, "generic"); T.eq(c.src.profile, "fallback")
end)

T.test("per_device_domains: off by default, on in the Airtel profile, a features switch", function()
  T.eq(load_on("generic-synthetic").per_device_domains, false)
  T.eq(load_on("airtel").per_device_domains, true)
  T.eq(load_on("generic-synthetic", nil, "config features 'features'\n\toption per_device_domains '1'\n").per_device_domains, true)
  T.eq(load_on("airtel", nil, "config features 'features'\n\toption per_device_domains '0'\n").per_device_domains, false)
end)

T.test("Jio-shaped stock 25.12 router: topology from netifd + firewall zones", function()
  local c = load_on("generic/jio-pppoe")
  T.eq(c.profile, "generic")
  T.eq(c.wan, "pppoe-wan"); T.eq(c.src.wan, "auto"); T.eq(c.wans, nil, "one WAN")
  T.eq(c.lan, "br-lan"); T.eq(c.lan_ip, "192.168.1.1"); T.eq(c.lan_mask, 24)
  T.same(c.wifi, { "phy0-ap0", "phy1-ap0", "phy1-ap1" })
  T.eq(c.topology, "router"); T.eq(c.src.topology, "auto"); T.eq(c.uplink, nil)
end)

T.test("Jio-shaped router as an access point: no WAN, uplink is the LAN bridge", function()
  local c = load_on("generic/jio-ap")
  T.eq(c.topology, "ap")
  T.eq(c.wan, nil); T.eq(c.uplink, "br-lan")
  T.eq(c.lan, "br-lan"); T.eq(c.lan_ip, "192.168.1.2")
end)

T.test("real netifd (25.12 lab): two WANs ranked by metric", function()
  local c = load_on("generic/container-25.12.6")
  T.eq(c.wan, "wan"); T.same(c.wans, { "wan", "eth1.100" }); T.eq(c.topology, "router"); T.eq(c.lan, "br-lan")
end)

T.test("features: conf_set adds or replaces one option, read_features reads it back (file wins over the old spelling)", function()
  T.eq(config.conf_set("", "features", "features", "per_device_domains", "1"), "config features 'features'\n\toption per_device_domains '1'\n")
  local t = "config lookout 'main'\n\toption per_device_domains '1'\n\nconfig features\n\toption per_device_domains '1'\n"
  T.eq(config.conf_set(t, "features", "features", "per_device_domains", "0"),
       "config lookout 'main'\n\toption per_device_domains '1'\n\nconfig features\n\toption per_device_domains '0'\n")
  T.eq(config.conf_set("config features 'features'\n", "features", "features", "per_device_domains", "0"),
       "config features 'features'\n\toption per_device_domains '0'\n")
  local tmp = T.tmpdir()
  T.writef(tmp .. "/lookout.conf", "config features 'features'\n\toption per_device_domains '0'\nconfig lookout 'main'\n\toption per_device_domains '1'\n")
  T.eq(config.read_features(tmp).per_device_domains, false, "`config features` wins over the lookout section")
  T.writef(tmp .. "/lookout.conf", "config lookout 'main'\n\toption per_device_domains 'on'\n")
  T.eq(config.read_features(tmp).per_device_domains, true)
  T.writef(tmp .. "/lookout.conf", "config lookout 'main'\n")
  T.eq(config.read_features(tmp).per_device_domains, nil)
  local ok, how = config.set_feature(tmp, "per_device_domains", true)
  T.eq(ok, true); T.eq(how, "file"); T.eq(config.read_features(tmp).per_device_domains, true)
  T.eq((config.set_feature(tmp, "per_device_domains", "1")), nil, "only booleans")
  T.eq((config.set_feature(tmp, "nope", true)), nil, "only known switches")
  os.execute("rm -rf " .. tmp)
end)
