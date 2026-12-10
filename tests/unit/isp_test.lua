-- isp: lib/lookout/isp.lua (who the internet provider is when the config and profile name none),
-- the junk host names every profile drops (normalize.junk_name), and the Map page's download of
-- geo.bin (the geo_update action).
local T = ...
local sys = require "lookout.sys"
local ISP = require "lookout.isp"
local NZ = require "lookout.normalize"

-- behind carrier-grade NAT with PPPoE: no public IPv4, a link-local IPv6, a global delegated prefix
local CGNAT = { proto = "pppoe", ip4 = "100.97.12.34", ip6 = "fe80::1", prefix6 = "2401:4900:1c2b:7a00::/56" }

T.test("isp: public addresses only, best first; the delegated prefix counts", function()
  T.same(ISP.addrs(CGNAT), { "2401:4900:1c2b:7a00:0000:0000:0000:0000" })
  T.same(ISP.addrs({ ip4 = "49.36.1.2", ip6 = "2405:201:a::5", prefix6 = "2405:201:b::/56" }),
    { "49.36.1.2", "2405:0201:000a:0000:0000:0000:0000:0005", "2405:0201:000b:0000:0000:0000:0000:0000" })
  for _, ip in ipairs({ "10.0.0.1", "172.16.0.1", "172.31.9.9", "192.168.1.2", "100.64.0.1", "100.127.255.1", "127.0.0.1", "169.254.1.1", "0.0.0.0", "224.0.0.1" }) do
    T.eq(ISP.public4(ip), false, ip)
  end
  T.eq(ISP.public4("172.32.0.1"), true); T.eq(ISP.public4("100.128.0.1"), true); T.eq(ISP.public4("nope"), false)
  T.same(ISP.addrs({ ip4 = "192.168.1.2", ip6 = "fd00::1", prefix6 = "fd12::/48" }), {}, "nothing private or local")
  T.same(ISP.addrs(nil), {})
end)

T.test("isp: the geo.bin owner first, then a known IPv6 range, then the PPPoE login's domain", function()
  local asked = {}
  local where = function(ip) asked[#asked + 1] = ip; return "IN", "Bharti Airtel Ltd." end
  T.same({ ISP.detect(CGNAT, where, "airtelbroadband.in") }, { "Bharti Airtel Ltd.", "geo" })
  T.same(asked, { "2401:4900:1c2b:7a00:0000:0000:0000:0000" })
  -- geo.bin missing, or it knows no owner for the address
  T.same({ ISP.detect(CGNAT, nil, nil) }, { "Airtel", "range" })
  T.same({ ISP.detect(CGNAT, function() return "IN", "" end, nil) }, { "Airtel", "range" })
  T.same({ ISP.detect(CGNAT, function() error("geo.bin unreadable") end, nil) }, { "Airtel", "range" })
  T.same({ ISP.detect({ prefix6 = "2405:207:1::/48" }, nil, nil) }, { "Jio", "range" }, "inside 2405:200::/29")
  T.eq(ISP.detect({ prefix6 = "2405:208:1::/48" }, nil, nil), nil, "just outside it")
  T.eq(ISP.detect({ ip6 = "2401:4901::1" }, nil, nil), nil)
  -- no public address at all: only the login is left
  local wan = { proto = "pppoe", ip4 = "100.97.12.34" }
  T.same({ ISP.detect(wan, nil, "airtelbroadband.in") }, { "Airtel", "login" })
  T.eq(ISP.detect(wan, nil, "example.net"), nil, "an unknown provider: nil, the dashboard says your internet provider")
  T.eq(ISP.realm("0123456789_dsl@AirtelBroadband.in"), "airtelbroadband.in")
  T.eq(ISP.realm("plainuser"), nil); T.eq(ISP.realm(nil), nil)
end)

T.test("host names: interface and placeholder names are dropped in every profile", function()
  for _, n in ipairs({ "wlan0", "eth1", "br-lan", "localhost", "localhost.localdomain" }) do T.eq(NZ.junk_name(n), true, n) end
  for _, n in ipairs({ "wlan0-tv", "my-wlan0", "Pixel-8", "ethan" }) do T.eq(NZ.junk_name(n), false, n) end
  T.eq(NZ.junk_name("android-1234", { "^android%-%x+$" }), true, "and the profile's own list")
end)

T.test("actions: geo_update runs lookout geo update and says why it failed", function()
  local actions = require "lookout.actions"
  local CMD = require "lookout.commands"
  T.eq(CMD.LIST.geo_update, "lookout.actions")
  T.same(CMD.validate("geo_update", { x = 1 }), {}, "no arguments")
  local d = T.tmpdir()
  os.execute("mkdir -p " .. d .. "/run " .. d .. "/data")
  local function with(out)
    T.writef(d .. "/cli.lua", "assert(arg[1] == 'geo' and arg[2] == 'update'); print(" .. string.format("%q", out) .. ")\n")
    return actions.new({ cfg = { run_dir = d .. "/run", data_dir = d .. "/data" }, base = d, data = d .. "/data", run = d .. "/run" })
  end
  T.same(with("geo.bin saved (5.1 MB), checksum verified").geo_update({}), { ok = true })
  T.ok(sys.exists(d .. "/run/reload"), "the collector reloads")
  T.same({ with("no checksum published for 0.9.6").geo_update({}) }, { nil, "geo_unpublished" })
  T.same({ with("download failed: timeout").geo_update({}) }, { nil, "geo_failed" })
end)
