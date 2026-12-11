-- lib/lookout/portfwd.lua: the router's port forwards by device (/etc/config/firewall redirects and
-- miniupnpd's lease file), read only when the files change; and normalize puts them on the device
-- objects (devices[].fwd, offline[].fwd) only while lookoutd has them (a VPN connection exists).
local T = ...
local PF = require "lookout.portfwd"
local S = require "lookout.settings"

local FX = T.ROOT .. "/tests/fixtures/portfwd/"
local NOW = 1800000000

T.test("portfwd: firewall redirects: enabled DNAT from a WAN zone to an IPv4 address", function()
  local l = PF.redirects(S.parse(T.readf(FX .. "firewall")))
  T.same(l, {
    { ip = "192.168.1.8", proto = "tcp", port = 32400, name = "Plex" },
    { ip = "192.168.1.20", proto = "both", port = 27015, name = "Game server" },   -- no target, no proto, dest_port only, zone lte (network wanb)
    { ip = "192.168.1.20", proto = "udp", port = 8000, last = 8010, name = "Range" },
    { ip = "192.168.1.50", proto = "both", name = "Server" },                     -- every port
  }, "disabled, SNAT, IPv6, from the LAN, to the router itself and icmp-only are left out")
  -- uci show style values (a list as a table), a bad port, a range the wrong way round
  T.same(PF.redirects({ { type = "zone", o = { name = "wan" } },
                        { type = "redirect", o = { src = "wan", dest_ip = "10.0.0.5", src_dport = "70000", proto = { "tcp", "udp" } } },
                        { type = "redirect", o = { src = "wan", dest_ip = "10.0.0.5", src_dport = "90-80", proto = { "tcp" } } },
                        { type = "redirect", o = { src = "wan", dest_ip = "10.0.0.256", src_dport = "80" } },
                        { type = "redirect", o = { src = "wan", dest_ip = "10.0.0.6", src_dport = "80 443", target = "dnat" } } }),
         { { ip = "10.0.0.5", proto = "tcp", port = 90 },
           { ip = "10.0.0.6", proto = "both", port = 80 }, { ip = "10.0.0.6", proto = "both", port = 443 } })
  T.same(PF.redirects(nil), {}); T.same(PF.redirects(S.parse("")), {})
end)

T.test("portfwd: miniupnpd's lease file (2.x with an end time, older without, newer with a remote host); ended leases left out", function()
  T.same(PF.leases(T.readf(FX .. "miniupnpd.leases"), NOW), {
    { ip = "192.168.1.20", proto = "udp", port = 3074, name = "Call of Duty", upnp = true },
    { ip = "192.168.1.20", proto = "tcp", port = 3074, name = "Call of Duty", upnp = true },
    { ip = "192.168.1.21", proto = "tcp", port = 51413, name = "Transmission at 192.168.1.21:51413", upnp = true },
    { ip = "192.168.1.22", proto = "udp", port = 5353, name = "old format, no time", upnp = true },
  })
  T.same(PF.leases(nil, NOW), {}); T.same(PF.leases("", NOW), {})
  -- after 2.3.11 (SUPPORT_REMOTEHOST, which OpenWrt's builds define): a remote host field, often empty
  T.same(PF.leases("TCP:8080::192.168.1.30:80:4102444800:web\nUDP:500:203.0.113.9:192.168.1.31:500:0:vpn\nTCP:81::192.168.1.32:81:1700000000:ended\n", NOW), {
    { ip = "192.168.1.30", proto = "tcp", port = 8080, name = "web", upnp = true },
    { ip = "192.168.1.31", proto = "udp", port = 500, name = "vpn", upnp = true } })
  -- a build that stores the seconds left (LEASEFILE_USE_REMAINING_TIME, not OpenWrt's): not ended
  T.same(PF.leases("TCP:8081:192.168.1.33:81:3600:an hour left\n", NOW), { { ip = "192.168.1.33", proto = "tcp", port = 8081, name = "an hour left", upnp = true } })
  -- the lease file's path: /etc/config/upnpd, only while it is enabled
  T.eq(PF.lease_path(S.parse(T.readf(FX .. "upnpd"))), "/var/run/miniupnpd.leases")
  T.eq(PF.lease_path(S.parse("config upnpd 'config'\n\toption enabled '1'\n\toption upnp_lease_file '/var/upnp.leases'\n")), "/var/upnp.leases")
  T.eq(PF.lease_path(S.parse("config upnpd 'config'\n\toption enabled '1'\n")), PF.LEASES, "no path: the default")
  T.eq(PF.lease_path(S.parse("config upnpd 'config'\n\toption enabled '0'\n\toption upnp_lease_file '/var/upnp.leases'\n")), nil, "turned off")
  T.eq(PF.lease_path(S.parse("config upnpd 'config'\n\toption enabled '1'\n\toption upnp_lease_file '/tmp/$(reboot)'\n")), PF.LEASES, "an odd path is not used")
  T.eq(PF.lease_path(S.parse("")), nil, "no miniupnpd")
end)

T.test("portfwd: by device: the owner's first, one entry per port, at most 8, unknown addresses dropped", function()
  local l = PF.redirects(S.parse(T.readf(FX .. "firewall")))
  for _, f in ipairs(PF.leases(T.readf(FX .. "miniupnpd.leases"), NOW)) do l[#l + 1] = f end
  l[#l + 1] = { ip = "192.168.1.20", proto = "tcp", port = 27015, name = "dup", upnp = true }   -- an app asked for a port the owner forwards
  local m = PF.bymac(l, { ["192.168.1.8"] = "aa:00:00:00:00:08", ["192.168.1.20"] = "aa:00:00:00:00:20" })
  T.same(m, {
    ["aa:00:00:00:00:08"] = { { proto = "tcp", port = 32400, name = "Plex" } },
    ["aa:00:00:00:00:20"] = { { proto = "both", port = 27015, name = "Game server" }, { proto = "udp", port = 8000, last = 8010, name = "Range" },
                              { proto = "both", port = 3074, name = "Call of Duty", upnp = true } },
  })
  local many = {}
  for i = 1, 12 do many[i] = { ip = "10.0.0.2", proto = "tcp", port = 1000 + i } end
  local c = PF.bymac(many, { ["10.0.0.2"] = "m" })
  T.eq(#c.m, 8); T.eq(c.m[8].port, 1008)
  T.eq(#PF.bymac(many, { ["10.0.0.2"] = "m" }, 3).m, 3)
  T.same(PF.bymac(l, {}), {})
end)

-- a sys stand-in: files from a table, stat from their (mtime, size), reads counted
local function fakesys(files)
  local s = { reads = 0, t = NOW }
  function s.stat(p) local f = files[p]; return f and { mtime = f.mtime, size = #f.text } or nil end
  function s.readf(p) s.reads = s.reads + 1; local f = files[p]; return f and f.text or nil end
  function s.time() return s.t end
  return s
end

T.test("portfwd: read: parsed again only when a file changes or every 5 minutes; checked every 30 s", function()
  local files = { ["/etc/config/firewall"] = { mtime = 1, text = T.readf(FX .. "firewall") },
                  ["/etc/config/upnpd"] = { mtime = 1, text = T.readf(FX .. "upnpd") },
                  ["/var/run/miniupnpd.leases"] = { mtime = 1, text = T.readf(FX .. "miniupnpd.leases") } }
  local sys = fakesys(files)
  local P = PF.new({ sys = sys })
  T.ok(P:due(100))
  local l = P:read(100)
  T.eq(#l, 8); T.eq(sys.reads, 3, "upnpd, firewall, leases")
  T.ok(not P:due(129)); T.ok(P:due(130))
  T.eq(P:read(130), l); T.eq(sys.reads, 3, "nothing changed: no read")
  files["/var/run/miniupnpd.leases"] = { mtime = 2, text = "TCP:8443:192.168.1.9:443:0:NAS\n" }
  l = P:read(160)
  T.eq(#l, 5); T.eq(l[5].port, 8443); T.eq(sys.reads, 5, "the lease file changed: firewall and leases again, not upnpd")
  P:read(400); T.eq(sys.reads, 5, "under 5 minutes")
  P:read(460); T.eq(sys.reads, 7, "5 minutes: read again (a lease may have ended)")
  -- miniupnpd turned off: its lease file is no longer read
  files["/etc/config/upnpd"] = { mtime = 3, text = "config upnpd 'config'\n\toption enabled '0'\n" }
  l = P:read(500)
  T.eq(#l, 4); T.eq(sys.reads, 9, "upnpd and firewall")
  -- nothing there at all (no firewall config: vendor firmware)
  P = PF.new({ sys = fakesys({}) })
  T.same(P:read(1), {})
end)

T.test("portfwd: normalize puts them on online and offline devices, only while lookoutd has them", function()
  local N = require "lookout.normalize"
  local Days = require "lookout.analytics.days"
  local day = Days.DAY
  Days.DAY = day or {}
  local tmp = T.tmpdir()
  local P = require("lookout.analytics.history").load(tmp)
  local function L(fwd)
    return { cfg = { lan = "br-lan", quirks = {}, wifi = {}, base = tmp }, P = P, names = {}, ip2name = {}, rad = {},
             rsys = {}, live = { spark = {} }, lat = {}, vcall = function() end, mac2ip = {}, blocked = {}, fwd = fwd }
  end
  local x = { t = NOW, up_s = 10, cpu_pct = 1, down_bps = 0, up_bps = 0, devs = { { mac = "aa:00:00:00:00:07", ip = "192.168.1.7", ifname = "phy0-ap0", using = {} } }, apps = {}, stations = {}, retryhist = {},
              offline = { { mac = "aa:00:00:00:00:08", last = NOW - 600, ip = "192.168.1.8" }, { mac = "aa:00:00:00:00:09", last = NOW - 600, ip = "192.168.1.9" } } }
  local ok, err = pcall(function()
    local fwd = { ["aa:00:00:00:00:08"] = { { proto = "tcp", port = 32400, name = "Plex" } }, ["aa:00:00:00:00:07"] = { { proto = "both", port = 3074, upnp = true } } }
    local doc = N.build(L(fwd), x)
    T.eq(doc.devices[1].mac, "aa:00:00:00:00:07"); T.same(doc.devices[1].fwd, fwd["aa:00:00:00:00:07"], "online")
    local by = {}
    for _, o in ipairs(doc.offline) do by[o.mac] = o end
    T.same(by["aa:00:00:00:00:08"].fwd, fwd["aa:00:00:00:00:08"])
    T.eq(by["aa:00:00:00:00:09"].fwd, nil, "no forward: no key")
    doc = N.build(L(nil), x)
    for _, o in ipairs(doc.offline) do T.eq(o.fwd, nil, "no VPN connection: never") end
    T.eq(doc.devices[1].fwd, nil)
  end)
  Days.DAY = day
  os.execute("rm -rf '" .. tmp .. "'")
  if not ok then error(err, 0) end
end)
