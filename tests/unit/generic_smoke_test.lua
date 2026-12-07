-- lookoutd.lua on the synthetic stock-OpenWrt fixture: the generic profile with everything
-- auto-detected still produces a sane schema v2 document, and the v1 document api.lua builds
-- from it (no golden: phase 5 changes the probes).
local T = ...
local G = require "golden"
local json = require "luci.jsonc"

T.test("lookoutd --oneshot on generic-synthetic (v2, and v1 built from it)", function()
  local r = G.run("native", "oneshot", T.fixture("generic-synthetic"))
  local out = T.readf(r.tmp .. "/stdout") or ""
  G.cleanup(r)
  T.eq(r.stderr, "", "stderr")
  local s = json.parse(out)
  T.ok(type(s) == "table", "state document is JSON: " .. out:sub(1, 200))
  T.eq(s.schema, 2)
  T.eq(s.v, nil, "no v1 version field in v2")
  T.eq(s.wan.ifname, "pppoe-wan")
  T.eq(s.lan.segments[1].role, "lan")
  T.eq(s.lan.segments[1].ip4, "192.168.1.1")
  T.eq(#s.radios, 2)
  T.eq(s.radios[1].id, "phy0-ap0")
  T.eq(s.caps.profile, "generic")
  T.eq(s.caps.wifi.ok, true); T.eq(s.caps.wifi.src, "iw")
  T.ok(type(s.health) == "table" and #s.health == 0, "health[] placeholder")
  local wifi = 0
  for _, d in ipairs(s.devices) do
    T.ok(d.ip4 == nil or d.ip4:match("^192%.168%.1%."), "device ip in the LAN")
    T.ok(d.link and d.link.type, "every device has link.type")
    if d.link.type == "wifi" then wifi = wifi + 1 end
    -- public default: no per-device site lists (config per_device_domains)
    T.eq(d.dns and d.dns.domains, nil, "no per-device domains by default")
  end
  T.ok(wifi >= 2, "stations seen")
  local v1 = require("lookout.v1").from_v2(s)
  T.eq(v1.v, 1)
  T.eq(v1.router.lan_ip, "192.168.1.1")
  T.eq(v1.radios[1].ifname, "phy0-ap0")
  T.eq(#v1.devices, wifi, "v1 lists Wi-Fi stations only")
end)
