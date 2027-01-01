-- The real Airtel AOT5222ZY capture (tests/fixtures/airtel-real, 2026-12-07) in replay:
--   * lookoutd's v2 document validates against docs/schema/state.v2.schema.json;
--   * the v1 document built from it is byte-identical to what the pre-refactor collector
--     (tests/legacy/collector_v1.lua, the code the router runs today) produces on the same
--     capture, together with every file written and every command run (golden_test's NORM only);
--   * the v2 documents and the doctor report equal tests/golden/airtel-real/ (lua tests/golden/make_v2.lua);
--   * the doctor picks the profile's probes although the firmware's ubus would rank others first,
--     sees tcpdump, and keeps the empty vendor bridges br1/br2 out of the LAN;
--   * every command a run starts is one of a short read-only list, and never a Wi-Fi survey or scan.
local T = ...
local json = require "luci.jsonc"
local G = require "golden"
local G2 = require "golden2"
local V = require "jsonschema"

local FX = "airtel-real"
local GOLD = "tests/golden/airtel-real"
local PIN = { LOOKOUT_PROFILE = "airtel-aot5222zy" }
local NORM = {
  { "NETDASH_BLOCK", "LOOKOUT_BLOCK" },   -- rename-shim: the legacy collector names the chain the old way
  { "exec %$BASE/([%w%-]+)%.sh", "exec LOOKOUT_RUN=$RUN $BASE/%1.sh" },
}
local function schema() return json.parse(T.readf(T.ROOT .. "/docs/schema/state.v2.schema.json")) end

-- one native run: { snap (v1 view), v2 (untemped), trace }
local function native(mode, env)
  local e = {}
  for k, v in pairs(env or PIN) do e[k] = v end
  e.LOOKOUT_REPLAY_HITS = "1"
  local r = G.run("native", mode, T.fixture(FX), { env = e })
  T.eq(r.stderr, "", "stderr")
  local snap = G.snapshot(r)
  local v2 = G2.split(snap, r)
  -- answered commands are traced too (LOOKOUT_REPLAY_HITS); the golden snapshot keeps exec lines only
  local out = { snap = snap, v2 = v2, trace = r.trace }
  G.cleanup(r)
  return out
end

for _, mode in ipairs({ "oneshot", "loop" }) do
  T.test("airtel-real " .. mode .. ": v1 from v2 is identical to the legacy collector's output", function()
    local L = G.run("legacy", mode, T.fixture(FX))
    T.eq(L.stderr, "", "legacy stderr")
    local ls = G.snapshot(L); G.cleanup(L)
    local n = native(mode)
    local d = G2.diff_mxv(ls, n.snap, NORM)
    if #d > 0 then error(#d .. " difference(s):\n  " .. table.concat(d, "\n  "), 0) end
  end)

  T.test("airtel-real " .. mode .. ": v2 validates and equals the golden file", function()
    local n = native(mode)
    local k = mode == "oneshot" and "stdout.json" or "run/state.json"
    T.ok(n.v2[k], "v2 document written")
    local ok, errs = V.validate(json.parse(n.v2[k]), schema())
    if not ok then error(table.concat(errs, "\n  "), 0) end
    local g = G.load(T.ROOT .. "/" .. GOLD .. "/" .. mode)
    T.ok(next(g) ~= nil, "golden files exist")
    local d = G2.diff_mxv(g, n.v2, nil, true)
    if #d > 0 then error(table.concat(d, "\n"), 0) end
  end)
end

T.test("airtel-real: profile auto-detected gives the same v2 document", function()
  local a, b = native("oneshot"), native("oneshot", {})
  T.eq(b.v2["stdout.json"], a.v2["stdout.json"])
end)

T.test("airtel-real: v2 content (LAN br0 only, two radios, WAN on ppp111, capture on)", function()
  local doc = json.parse(T.readf(T.ROOT .. "/" .. GOLD .. "/oneshot/stdout.json"))
  T.eq(#doc.lan.segments, 1); T.eq(doc.lan.segments[1].ifname, "br0"); T.eq(doc.lan.segments[1].cidr4, "192.168.1.0/24")
  for _, s in ipairs(doc.lan.segments) do T.ok(s.ifname ~= "br1" and s.ifname ~= "br2", "empty vendor bridge listed as LAN") end
  T.eq(doc.wan.ifname, "ppp111"); T.eq(doc.wan.isp, "Airtel Fiber")
  T.eq(#doc.radios, 2)
  T.eq(doc.caps.profile, "airtel-aot5222zy")
  T.same(doc.caps.capture, { ok = true, src = "tcpdump" })
  T.eq(doc.caps.wifi.src, "iw"); T.eq(doc.caps.block.src, "iptables"); T.eq(doc.caps.crash.src, "pstore")
  T.eq(doc.caps.flow_bytes.why, "hw_fastpath")
  T.ok(#doc.devices > 0, "devices listed")
end)

T.test("airtel-real: doctor report equals the golden file; pins hold against higher-ranked probes", function()
  local got, err = G2.doctor(T.fixture(FX), PIN)
  T.eq(err, "", "stderr")
  local d = G.diff({ ["doctor.json"] = T.readf(T.ROOT .. "/" .. GOLD .. "/doctor.json") }, { ["doctor.json"] = got })
  if #d > 0 then error(table.concat(d, "\n"), 0) end
  local rep = json.parse(got)
  local chosen, other = {}, {}
  for _, x in ipairs(rep.detections) do if x.chosen then chosen[x.domain] = x.name else other[x.name] = x end end
  T.same(chosen, { system = "system_proc", net = "net_proc", wifi = "wifi_iw", hosts = "hosts_neigh", flows = "flows_procfs",
                   dns = "dns_dnsmasq", adblock = "adblock_hosts", fw = "fw_iptables", crash = "crash_pstore", storage = "storage" })
  -- the vendor firmware answers the stock-OpenWrt probes, and they score higher: only the pins keep them out
  for _, n in ipairs({ "system_ubus", "net_ubus", "wifi_hostapd", "fw_nft", "crash_ramoops" }) do
    T.ok(other[n] and other[n].score > 10, n .. " detected with a higher score")
  end
  local by = {}
  for _, c in ipairs(rep.checks) do by[c.id] = c end
  T.eq(by["capture.tool"].status, "ok"); T.eq(by["capture.tool"].src, "tcpdump")
  T.eq(by["lan.segments"].summary, "Local network on br0.")
  T.eq(by["hosts.ports"].why, "no_fdb")
  T.eq(by["dns.source"].status, "ok"); T.eq(by["fw.block"].status, "ok"); T.eq(by["wifi.stations"].status, "ok")
end)

-- every command a loop run starts, by name; the list is what the router will run every few
-- seconds after the deploy, so it must stay read-only (iptables only for lookout's own chain)
local READONLY = {
  "^ifconfig_ppp111$", "^iw_dev_wlan[01]_station_dump$", "^iw_dev_wlan[01]_info$", "^ping_%-c_1_%-W_1_[%d%.]+$",
  "^ip_%-6_neigh_show_dev_br0$", "^ubus_call_system_board$", "^ubus_list$", "^ubus_call_network%.interface_dump$",
  "^ubus_call_network%.device_status$", "^ubus_call_dhcp_ipv6leases$", "^uci_%-q_show_[a-z]+$", "^nft_list_tables$",
  "^df_%-k_BASE$", "^df_%-k_tmp$", "^ccctest_%-f_RUN_guard%.ccc$", "^ubus_call_iwinfo_devices$",
  "^ubus_call_iwinfo_info_device_wlan[01]$", "^ubus_call_iwinfo_info_device_wlan0%-vap2$",
}
T.test("airtel-real: a loop run starts only read-only commands, never a survey or scan", function()
  local n = native("loop")
  local seen = 0
  for kind, what in n.trace:gmatch("([%w%-]+) ([^\n]+)") do
    if kind == "cmd" or kind == "miss-cmd" then
      local m = what:match("^(%S+)")
      seen = seen + 1
      T.ok(not m:find("survey") and not m:find("scan"), "survey/scan: " .. m)
      local ok = false
      for _, p in ipairs(READONLY) do if m:match(p) then ok = true end end
      T.ok(ok, "command not on the read-only list: " .. m)
    elseif kind == "exec" then
      -- background jobs and lookout's own firewall chain only
      T.ok(what:find("LOOKOUT_BLOCK", 1, true) or what:find("%.sh") or what:find("^mkdir "), "exec: " .. what)
    end
  end
  T.ok(seen > 20, "commands traced")
end)

-- the radios must never be surveyed on this driver, whichever Wi-Fi probe runs
T.test("airtel-real: wifi_hostapd honours quirks.wifi_survey = false", function()
  local sys = require "lookout.sys"
  local tmp = T.tmpdir()
  sys.setup({ replay = T.fixture(FX), own = { RUN = tmp }, trace = tmp .. "/trace", hits = true })
  local ok, err = pcall(function()
    local P = require "lookout.profiles.airtel_aot5222zy"
    T.eq(P.quirks.wifi_survey, false)
    local WH = require "lookout.probes.wifi_hostapd"
    local o = WH.new({ cfg = { quirks = P.quirks } })
    o:radios(); o:stations()
    local tr = T.readf(tmp .. "/trace") or ""
    T.ok(tr:find("iw_dev_wlan0_info", 1, true), "probe ran")
    T.ok(not tr:find("survey", 1, true), "survey dump started")
  end)
  sys.setup({})
  os.execute("rm -rf " .. tmp)
  if not ok then error(err, 0) end
end)

-- The deploy (rename-from-netdash.sh step 8) swaps the DNS watcher /etc/cf-dns.sh. The new one
-- rewrites dnsmasq.conf, and so restarts dnsmasq, whenever a line it wants is missing. Against
-- the router's dnsmasq.conf as captured (written by the old watcher, naming the old run dir) it must
-- find nothing to do. The paths are moved under a temporary root; the logic is the same.
local OLDRUN = "/tmp/netdash/"   -- rename-shim: the old run dir, as the router's dnsmasq.conf names it
T.test("airtel-real: the new DNS watcher accepts the router's dnsmasq.conf (no rewrite, no restart)", function()
  local MP = require "minpath"
  local tmp = T.tmpdir()
  local conf = T.readf(T.fixture(FX) .. "/fs/var/fyi/sys/dnsmasq.conf")
  T.ok(conf and conf:find("addn-hosts=" .. OLDRUN .. "adblock.hosts", 1, true), "captured dnsmasq.conf names the old run dir")
  local q = "'" .. tmp .. "'"
  os.execute("mkdir -p " .. q .. OLDRUN .. " " .. q .. "/stub")
  local C = tmp .. "/dnsmasq.conf"
  T.writef(C, (conf:gsub(OLDRUN, tmp .. OLDRUN)))
  T.writef(tmp .. OLDRUN .. "adblock.hosts", "")
  for _, n in ipairs({ "killall", "dnsmasq", "logger" }) do
    T.writef(tmp .. "/stub/" .. n, "#!/bin/sh\necho " .. n .. " >> '" .. tmp .. "/called'\n")
  end
  os.execute("chmod 755 " .. q .. "/stub/*")
  local path = tmp .. "/stub:" .. MP.fill(tmp .. "/bin")
  local out = T.sh("cd " .. q .. " && PATH='" .. path .. "' CF_DNS_ONCE=1 CF_DNS_CONF='" .. C .. "' LOOKOUT_RUN='" .. tmp ..
                   "/tmp/lookout' sh '" .. T.ROOT .. "/router/lib/lookout/vendor/airtel/cf-dns.sh' 2>&1; echo rc=$?")
  local called = T.readf(tmp .. "/called")
  local after = T.readf(C)
  os.execute("rm -rf " .. q)
  T.eq(out, "rc=0\n", "watcher output")
  T.eq(called, nil, "dnsmasq restarted or logged")
  T.eq(after, (conf:gsub(OLDRUN, tmp .. OLDRUN)), "dnsmasq.conf rewritten")
end)
