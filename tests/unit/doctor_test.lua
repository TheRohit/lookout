-- doctor.lua (plan section 16.3): the report on both fixtures, its statuses, the router
-- identity and profile confidence, and caps derived from it (caps.reduce). The full Airtel
-- report is pinned byte for byte by golden_test (tests/golden/airtel-v2/doctor.json).
local T = ...
local json = require "luci.jsonc"
local G2 = require "golden2"
local caps = require "lookout.caps"

local STATUS = { ok = true, degraded = true, unavailable = true }
local IDS = { "wan.detect", "wan.counters", "lan.segments", "hosts.neigh", "hosts.leases", "hosts.ports", "wifi.radios",
              "wifi.stations", "flows.table", "flows.offload", "dns.source", "adblock.engine", "fw.block", "capture.tool",
              "mdns.socket", "crash.pstore", "geo.db", "sync.config", "net.ipv6", "sys.ram", "sys.cpu", "sys.clock", "sys.runtime" }

local function report(fixture, env)
  local out, err = G2.doctor(T.fixture(fixture), env)
  T.eq(err, "", "stderr")
  local r = json.parse(out)
  T.ok(type(r) == "table", "doctor prints JSON: " .. out:sub(1, 200))
  return r
end

local function shape(r)
  T.eq(r.v, 1); T.ok(type(r.ts) == "number", "ts"); T.eq(r.running, false)
  T.ok(r.tier == "full" or r.tier == "standard" or r.tier == "light", "tier " .. tostring(r.tier))
  T.ok(r.topology == "router" or r.topology == "ap" or r.topology == "unknown", "topology")
  local seen = {}
  for _, c in ipairs(r.checks) do
    T.ok(STATUS[c.status], c.id .. ": status " .. tostring(c.status))
    T.ok(type(c.summary) == "string" and c.summary ~= "", c.id .. ": summary")
    if c.status ~= "ok" then T.ok(c.why, c.id .. ": a reason when not ok") end
    if c.fix and c.fix.cmd then T.ok(c.fix.cmd ~= "", c.id .. ": no empty fix command") end
    seen[c.id] = c
  end
  for _, id in ipairs(IDS) do T.ok(seen[id], "check " .. id) end
  return seen
end

T.test("doctor: Airtel fixture, exact profile match, vendor firmware has no package fixes", function()
  local r = report("airtel")
  local c = shape(r)
  T.eq(r.router.profile.id, "airtel-aot5222zy")
  T.eq(r.router.profile.confidence, "exact")
  T.eq(r.router.profile.matched_by, "match")
  T.eq(c["wifi.stations"].status, "ok"); T.eq(c["wifi.stations"].retries, true)
  T.eq(c["dns.source"].status, "ok"); T.eq(c["fw.block"].src, "iptables")
  T.eq(c["flows.offload"].status, "degraded")
  -- tcpdump is on the firmware (the real capture's which list, 2026-12-07)
  T.eq(c["capture.tool"].status, "ok"); T.eq(c["capture.tool"].src, "tcpdump")
  for id, x in pairs(c) do if x.fix then T.eq(x.fix.cmd, nil, id .. ": no package manager on vendor firmware") end end
  T.eq(c["sys.runtime"].fix.text, "This firmware cannot install packages.")
  T.eq(r.probes.dns, "dns_dnsmasq")
  local pinned = report("airtel", { LOOKOUT_PROFILE = "airtel-aot5222zy" })
  T.eq(pinned.router.profile.matched_by, "config")
end)

T.test("doctor: generic fixture, registry-only profile, apk fixes on 25.12", function()
  local r = report("generic-synthetic")
  local c = shape(r)
  -- a Jio-shaped board with /tmp/sysinfo: the registry entry (data only, extends generic), untested
  T.eq(r.router.profile.id, "jiorouter-ax6000-jidu6101")
  T.eq(r.router.profile.confidence, "family")
  T.eq(r.router.profile.matched_by, "board_name")
  T.eq(c["dns.source"].status, "ok"); T.eq(c["dns.source"].src, "dnsmasq")
  T.eq(c["fw.block"].status, "unavailable"); T.eq(c["fw.block"].why, "iptables_missing")
  T.eq(c["crash.pstore"].status, "unavailable")
  T.eq(c["capture.tool"].fix.cmd, "apk add tcpdump-mini")
  T.eq(r.probes.dns, "dns_dnsmasq")
end)

T.test("doctor: caps.reduce derives caps from the checks", function()
  local r = report("airtel")
  local k = caps.reduce(r)
  T.eq(k.profile, "airtel-aot5222zy")
  T.same(k.wifi, { ok = true, src = "iw" })
  T.eq(k.flow_bytes.ok, false); T.eq(k.flow_bytes.why, "hw_fastpath"); T.eq(k.flow_bytes.offload.hardware, true)
  T.same(k.capture, { ok = true, src = "tcpdump" })
  T.eq(k.dns.ok, true); T.eq(k.dns_blocked.ok, true)
  local g = caps.reduce(report("generic-synthetic"))
  T.eq(g.profile, "jiorouter-ax6000-jidu6101")
  T.same(g.dns, { ok = true, src = "dnsmasq" })
  T.same(g.block, { ok = false, why = "iptables_missing" })
  T.eq(g.crash.ok, false)
  T.same(g.vendor, {})
  -- every feature is { ok, src | why }
  for _, f in ipairs(caps.FEATURES) do
    local x = g[f[1]]
    T.ok(type(x) == "table" and type(x.ok) == "boolean", f[1] .. ".ok")
    if not x.ok then T.ok(type(x.why) == "string", f[1] .. ".why") end
  end
end)

T.test("doctor: text rendering", function()
  local out = G2.doctor(T.fixture("generic-synthetic"), { LOOKOUT_DOCTOR_TEXT = "1" })
  T.match(out, "Looks like a JioRouter AX6000 %(JIDU6101%)%. Similar routers work%.")
  T.match(out, "%[ok  %] wan%.detect")
  T.match(out, "fix: Install it%.  apk add tcpdump%-mini")
  T.match(G2.doctor(T.fixture("generic/container-25.12.6"), { LOOKOUT_DOCTOR_TEXT = "1" }), "Unknown router, using generic mode")
end)

T.test("doctor: flows.offload is ok when offload is known to be off", function()
  local DOC = require "lookout.doctor"
  T.eq(DOC.offload_why({ software = false, hardware = false }, {}), nil)
  T.eq(DOC.offload_why({ software = false, hardware = false, wed = false }, nil), nil)
  T.eq(DOC.offload_why({ software = true, hardware = false }, {}), "sw_offload")
  T.eq(DOC.offload_why({ software = true, hardware = true }, {}), "hw_offload")
  T.eq(DOC.offload_why({ software = false, hardware = false }, { flow_bytes = false }), "hw_fastpath")
  -- unknown state (no firewall config readable): not measured yet
  T.eq(DOC.offload_why({}, {}), "not_measured")
  T.eq(DOC.offload_why({ software = false }, {}), "not_measured")
  -- the check and caps: ok with the "complete" text; byte figures still wait for a measurement
  local c = DOC.check("flows.offload", "connections", "ok", nil, "procfs+nlbwmon")
  c.offload = { software = false, hardware = false }
  T.match(c.summary, "No flow offload")
  local r = { checks = { DOC.check("flows.table", "connections", "ok", nil, "procfs+nlbwmon"), c } }
  local k = caps.reduce(r)
  T.eq(k.flow_bytes.ok, false); T.eq(k.flow_bytes.why, "not_measured")
  DOC.coverage(c, { pct = 97, at = 1, acct = true })
  T.eq(c.status, "ok"); T.eq(c.why, "measured_ok")
  T.eq(caps.reduce(r).flow_bytes.ok, true)
end)
