-- lookoutd.lua on the synthetic stock-OpenWrt fixture: the generic profile with everything
-- auto-detected still produces a sane v1 document (no golden: phase 5 changes the probes).
local T = ...
local G = require "golden"
local json = require "luci.jsonc"

T.test("lookoutd --oneshot on generic-synthetic", function()
  local r = G.run("native", "oneshot", T.fixture("generic-synthetic"))
  local out = T.readf(r.tmp .. "/stdout") or ""
  G.cleanup(r)
  T.eq(r.stderr, "", "stderr")
  local s = json.parse(out)
  T.ok(type(s) == "table", "state document is JSON: " .. out:sub(1, 200))
  T.eq(s.v, 1)
  T.eq(s.wan.ifname, "pppoe-wan")
  T.eq(s.router.lan_ip, "192.168.1.1")
  T.eq(#s.radios, 2)
  T.eq(s.radios[1].ifname, "phy0-ap0")
  T.ok(#s.devices >= 2, "stations seen")
  for _, d in ipairs(s.devices) do T.ok(d.ip == nil or d.ip:match("^192%.168%.1%."), "device ip in the LAN") end
end)
