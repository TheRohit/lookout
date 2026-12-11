-- lib/lookout/health.lua: every banner item (state.health) comes from one list of sources, in
-- one order, with ids from one list.
local T = ...
local HEALTH = require "lookout.health"

T.test("health: sources in order (storage, setup, remote, sync, aps); a failing source is left out", function()
  HEALTH.register("remote", function() return { { id = "remote_missing", level = "warn", text = "r" } } end)
  HEALTH.register("setup", function() return { { id = "setup_unfinished", level = "warn", text = "s" } } end)
  local ids = {}
  for _, h in ipairs(HEALTH.items({ data_free = 1048576 })) do ids[#ids + 1] = h.id end
  T.same(ids, { "storage_full", "setup_unfinished", "remote_missing" })
  HEALTH.register("setup", function() error("boom") end)
  T.eq(HEALTH.items({})[1].id, "remote_missing")
  T.ok(not pcall(HEALTH.register, "nope", function() end), "only the listed sources")
  HEALTH.register("setup", function() return {} end); HEALTH.register("remote", function() return {} end)
  T.same(HEALTH.items({ data_free = 200 * 1048576 }), {})
end)

T.test("health: vpn_down while devices on a stopped connection have no internet; vpn_missing", function()
  local VH = require "lookout.vpn.handlers"
  local conn = function(id, name, down) return { id = id, name = name, down = down } end
  local V = { conns = { conn("c1", "Home VPN", "block"), conn("c2", "Work", "direct"), conn("c3", "Travel", "block") },
              health = { c1 = { state = "down", since = 100 }, c2 = { state = "down", since = 90 }, c3 = { state = "up", since = 50 } },
              devs = { a = { via = "c1" }, b = { via = "c1", down = "direct" }, c = { via = "c2" }, d = { via = "c2", down = "block" }, e = { via = "c3" } } }
  local h = VH.health_items(V)
  T.eq(#h, 1); T.eq(h[1].id, "vpn_down"); T.eq(h[1].level, "error"); T.eq(h[1].action, "view:vpn"); T.eq(h[1].since, 90)
  T.eq(h[1].text, "Home VPN and Work aren't working, so 2 devices have no internet until they're back.")
  V.health.c2.state = "up"; V.health.c1.state = "stalled"
  T.eq(VH.health_items(V)[1].text, "Home VPN isn't working, so 1 device has no internet until it's back.")
  V.devs.a = nil
  T.same(VH.health_items(V), {}, "no device without internet: no item")
  V.health.c3.state = "missing"
  h = VH.health_items(V)
  T.eq(h[1].id, "vpn_missing"); T.eq(h[1].action, "view:vpn")
  T.eq(h[1].text, "WireGuard is no longer installed, so Travel is off. Firmware upgrades remove added packages.")
  T.same(VH.health_items({ conns = {}, health = {}, devs = {} }), {})
end)

-- the count is the connection card's: connected now, not blocked by the owner, effective "block"
-- (the mock's --vpn=down: the TV online, the desktop offline, the Mac on "direct" -> 1)
T.test("health: vpn_down counts only connected devices the owner has not blocked", function()
  local VH = require "lookout.vpn.handlers"
  local here = { tv = true, mac = true, ps5 = true }
  local V = { conns = { { id = "c1", name = "Home VPN", down = "block" } }, health = { c1 = { state = "down", since = 100 } },
              devs = { tv = { via = "c1" }, mac = { via = "c1", down = "direct" }, desktop = { via = "c1" }, ps5 = { via = "c1" } },
              online = function(m) return here[m] == true end, blocked = function() return { "ps5" } end }
  local h = VH.health_items(V)
  T.eq(#h, 1); T.eq(h[1].text, "Home VPN isn't working, so 1 device has no internet until it's back.")
  here.tv = nil
  T.same(VH.health_items(V), {}, "every block device offline or blocked: no item")
  here.desktop = true
  T.eq(VH.health_items(V)[1].text, "Home VPN isn't working, so 1 device has no internet until it's back.")
  V.blocked = function() return {} end; here.tv = true
  T.eq(VH.health_items(V)[1].text, "Home VPN isn't working, so 3 devices have no internet until it's back.")
end)

T.test("health: storage_full under 5 MB free where history is kept", function()
  local ST = require "lookout.store"
  T.same(ST.health({ data_free = ST.FULL_BYTES }), {})
  local h = ST.health({ data_free = 3 * 1048576 })
  T.eq(h[1].id, "storage_full"); T.match(h[1].text, "3%.0 MB"); T.match(h[1].fix, "Settings → Storage")
  T.same(ST.health(), {}, "no figure: no item")
end)

T.test("health: DNS warns only with corroborated traffic and clears when the log resumes", function()
  local DNS = require "lookout.analytics.dnsstate"
  local sys = require "lookout.sys"
  local clock, total, events = 1000, 100, {}
  local saved = sys.time
  sys.time = function() return clock end
  local probe = { poll = function() return events end, activity = function() return total end }
  local ok, err = pcall(function()
    DNS.init({ probes = { dns = probe }, P = { today = {} } })
    local function health(t, count, on)
      clock, total = t, count
      return HEALTH.items({ t = t, dns_status = { logging = on ~= false } })
    end
    T.same(health(1000, 100), {})
    T.same(health(1060, 100), {}, "quiet network")
    T.same(health(1090, 120), {})
    T.same(health(1119, 140), {}, "before two minutes")
    local h = health(1120, 140)
    T.eq(h[1].id, "dns_silent"); T.eq(h[1].since, 1120)
    T.eq(h[1].text, "Devices are still looking up sites, but app and site activity stopped updating.")
    T.eq(health(1121, 140)[1].since, 1120, "episode timestamp does not move")
    events = { { kind = "query", qtype = "AAAA", name = "example.test", client = "192.0.2.5" } }
    DNS.read()
    T.same(health(1122, 141), {}, "fresh AAAA log counts even when it isn't in the A totals")
    T.same(health(1150, 170, false), {}, "logging disabled")
    T.same(health(1180, nil), {}, "no independent counter")
    T.same(health(1210, 10), {}, "counter restarted")
    T.same(health(1240, 10), {}, "still quiet")
    T.same(health(1270, 11), {}, "one late query is not sustained activity")
  end)
  sys.time = saved
  DNS.init({ probes = { dns = {} }, P = {} })
  if not ok then error(err, 0) end
end)

T.test("health: AdGuard samples activity every 120 seconds with a matching rise window", function()
  local DNS = require "lookout.analytics.dnsstate"
  local sys = require "lookout.sys"
  local clock, reads = 1000, 0
  local saved = sys.time
  sys.time = function() return clock end
  local probe = require("lookout.probes.dns_adguard").new({ cfg = {} })
  probe.activity = function() reads = reads + 1; return reads end
  local ok, err = pcall(function()
    DNS.init({ probes = { dns = probe }, P = {} })
    local function health(t)
      clock = t
      return DNS.health({ t = t, dns_status = { logging = true } })
    end
    T.same(health(1000), {})
    T.same(health(1119), {}); T.eq(reads, 1)
    T.same(health(1120), {}); T.eq(reads, 2)
    T.same(health(1239), {}); T.eq(reads, 2)
    T.eq(health(1240)[1].id, "dns_silent"); T.eq(reads, 3)
    T.same(health(1481), {}, "a gap longer than twice the interval resets the streak")
  end)
  sys.time = saved
  DNS.init({ probes = { dns = {} }, P = {} })
  if not ok then error(err, 0) end
end)

T.test("health: the Airtel DNS watcher log still works without UCI or ubus metrics", function()
  local sys = require "lookout.sys"
  local dir = T.tmpdir()
  T.writef(dir .. "/dns.log", T.readf(T.fixture("airtel/run/dns.log")))
  sys.setup({ replay = T.fixture("airtel"), own = { RUN = dir } })
  local ok, err = pcall(function()
    local p = require("lookout.probes.dns_dnsmasq").new({ cfg = { run_dir = dir } })
    T.eq(p:activity(), nil)
    T.same(p:status(), { source = "dnsmasq", logging = true })
    T.ok(#p:seed() > 0, "vendor DNS records are still read")
  end)
  sys.setup({})
  os.execute("rm -rf " .. dir)
  if not ok then error(err, 0) end
end)

-- every id a source can raise is in health.IDS, and every listed id is raised somewhere
T.test("health: one list of ids", function()
  local files = { "router/lib/lookout/store.lua", "router/lib/lookout/setupd.lua", "router/lib/lookout/analytics/dnsstate.lua", "router/lib/lookout/remote/handlers.lua", "router/lib/lookout/sync/queue.lua", "router/lib/lookout/nodes.lua", "router/lib/lookout/apfeed.lua", "router/lib/lookout/vpn/handlers.lua" }
  local found = {}
  for _, f in ipairs(files) do
    local src = T.readf(T.ROOT .. "/" .. f)
    local body = src:match("function M%.health.-\nend\n") or src:match("function M%.health_items.-\nend\n")
    T.ok(body, f)
    for id in body:gmatch('id = "([%w_]+)"') do found[id] = true end
    for id in body:gmatch('add%("([%w_]+)",') do found[id] = true end
    if body:find('add("lost_" ..', 1, true) then found["lost_*"] = true end
  end
  for id in pairs(found) do T.ok(HEALTH.IDS[id], "listed: " .. id) end
  for id in pairs(HEALTH.IDS) do T.ok(found[id], "raised: " .. id) end
  T.ok(HEALTH.known("lost_dns_log")); T.ok(not HEALTH.known("bogus"))
end)
