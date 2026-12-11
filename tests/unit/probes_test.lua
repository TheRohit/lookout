-- The probe interface (plan section 4): every probe module has detect(ctx) -> score, why and
-- new(ctx) -> object; caps.select picks one per domain. Run in replay on both fixtures, plus
-- the method shapes the analytics rely on and the dnsmasq line classifier.
local T = ...
local sys = require "lookout.sys"
local caps = require "lookout.caps"

-- fn(ctx) with sys replaying a fixture and the config loaded from it
local function on(fixture, fn, env, norun)
  local tmp = T.tmpdir()
  os.execute("mkdir -p " .. tmp .. "/base/data " .. tmp .. "/run")
  if not norun then os.execute("cp -R '" .. T.fixture(fixture) .. "'/run/. " .. tmp .. "/run/ 2>/dev/null") end
  local getenv = sys.getenv
  sys.getenv = function(k)
    if k == "LOOKOUT_RUN" then return tmp .. "/run" end
    if env and env[k] ~= nil then return env[k] end
    if k:match("^LOOKOUT_") then return nil end
    return getenv(k)
  end
  sys.setup({ replay = T.fixture(fixture), own = { BASE = tmp .. "/base", RUN = tmp .. "/run" } })
  local ok, err = pcall(function()
    local cfg = require("lookout.config").load({ base = tmp .. "/base" })
    fn({ cfg = cfg, vcall = function() end, vendor = {}, base = tmp .. "/base", scriptenv = "", probes = {} })
  end)
  sys.getenv = getenv
  sys.setup({})
  os.execute("rm -rf " .. tmp)
  if not ok then error(err, 0) end
end

local PROBES = { "system_proc", "net_proc", "wifi_iw", "hosts_neigh", "flows_procfs", "dns_dnsmasq", "dns_none",
                 "adblock_hosts", "fw_iptables", "crash_pstore",
                 "system_ubus", "net_ubus", "wifi_hostapd", "hosts_leases", "hosts_fdb", "fw_nft", "dnsmasq_uci", "storage", "crash_ramoops" }

T.test("probes: every module has detect/new, SRC and DOMAIN", function()
  for _, n in ipairs(PROBES) do
    local m = caps.load(n)
    T.ok(m, n .. " loads as a probe")
    T.ok(type(m.SRC) == "string" and m.SRC ~= "", n .. ".SRC")
    T.ok(caps.CANDIDATES[m.DOMAIN], n .. ".DOMAIN is a domain")
    local found = false
    for _, c in ipairs(caps.CANDIDATES[m.DOMAIN]) do if c == n then found = true end end
    T.ok(found, n .. " is a candidate of its domain")
  end
end)

T.test("caps.select on the Airtel fixture (auto-detected)", function()
  on("airtel", function(ctx)
    local chosen, det, names = caps.select(ctx)
    -- the probes this install has always used (profile pins), and none of the optional domains
    T.same(names, { system = "system_proc", net = "net_proc", wifi = "wifi_iw", hosts = "hosts_neigh", flows = "flows_procfs",
                    dns = "dns_dnsmasq", adblock = "adblock_hosts", fw = "fw_iptables", crash = "crash_pstore" })
    for _, d in ipairs(det) do
      T.ok(type(d.score) == "number", d.name .. " score")
      if d.chosen and not d.pinned then T.ok(d.score > 0, d.name .. " chosen with a score") end
    end
    T.eq(chosen.wifi.SRC, "iw"); T.eq(chosen.wifi.RETRIES, true)
    T.eq(chosen.dns.SRC, "dnsmasq")
    -- shapes the analytics use
    local s = chosen.system:sample()
    T.ok(s.cpu_total > 0 and s.mem_total > s.mem_avail and s.mem_avail > 0, "system:sample in bytes")
    T.eq(s.mem_total, 476624 * 1024)
    local c = chosen.net:counters().ppp111
    T.eq(c.rx_bytes, 28210349199); T.eq(c.tx_bytes, 9902047558); T.eq(c.rx_packets, 21000101)
    local topo = chosen.net:topology()
    T.eq(topo.wan.ifname, "ppp111"); T.eq(topo.wan.peer, "198.51.100.1")
    T.eq(topo.segments[1].id, "lan"); T.eq(topo.segments[1].cidr4, "192.168.1.0/24")
    local radios = chosen.wifi:radios()
    T.eq(#radios, 2); T.eq(radios[1].band, "5"); T.eq(radios[2].band, "2.4")
    T.ok(radios[1].bss[1].bssid:match("^%x%x:%x%x:%x%x:%x%x:%x%x:%x%x$"), "bssid")
    local st = chosen.wifi:stations()
    local n = 0
    for mac, e in pairs(st) do
      n = n + 1
      T.eq(mac, mac:lower()); T.ok(e.band == "5" or e.band == "2.4", "band string")
      T.ok(e.tx_rate == nil or e.tx_rate >= 1e6, "rates in bit/s")
    end
    T.ok(n > 0, "stations")
    local nb = chosen.hosts:neighbours({ family = 4 })
    T.ok(#nb > 0, "neighbours")
    for _, e in ipairs(nb) do T.eq(e.family, 4); T.eq(e.mac, e.mac:lower()); T.ok(e.mac ~= "00:00:00:00:00:00", "no zero mac") end
    local p, why = chosen.hosts:ports(); T.eq(p, nil); T.eq(why, "no_fdb")
    local lim = chosen.flows:limits(); T.eq(lim.max, 30000)
    local k = 0
    chosen.flows:scan(function(e) k = k + 1; T.ok(e.proto and e.src and e.dst, "flow entry"); T.ok(type(e.dport) == "number" or e.dport == nil, "dport number") end)
    T.eq(k, 33)
    T.eq(chosen.flows:host_bytes(), nil)
    local ds = chosen.dns:status(); T.eq(ds.source, "dnsmasq"); T.eq(ds.logging, true)
    local ab = chosen.adblock:status(); T.eq(ab.managed, true)
    T.ok(type(chosen.crash:reboots()) == "table", "reboots list")
  end, { LOOKOUT_PROFILE = "airtel-aot5222zy" })
end)

-- generic-synthetic is a stock 25.12 router: hostapd's ubus objects (85) beat iw (10). hostapd
-- has the authoritative client list, per-client bytes and del_client for kicks; iw fills in
-- width, retries and inactive time (src "hostapd+iw"). netifd answers, so net_ubus (80) wins.
T.test("caps.select on the generic fixture without a query log: dns_none", function()
  on("generic-synthetic", function(ctx)
    local chosen, det, names = caps.select(ctx)
    T.eq(names.wifi, "wifi_hostapd"); T.eq(names.dns, "dns_none"); T.eq(names.net, "net_ubus"); T.eq(names.system, "system_ubus")
    T.eq(names.ports, "hosts_fdb"); T.eq(names.leases, "hosts_leases")
    T.eq(chosen.wifi.SRC, "hostapd+iw"); T.eq(chosen.wifi.RETRIES, true)
    local st = chosen.wifi:stations()
    T.eq(st["02:00:5e:20:00:01"].channel, 36, "stations carry the channel (join events)")
    T.eq(st["02:00:5e:20:00:01"].band, "5")
    T.eq(chosen.hosts:ports()["02:00:5e:20:00:30"], "lan2", "hosts_p:ports() from the bridge FDB")
    T.ok(#chosen.hosts:leases() >= 3, "hosts_p:leases() includes the DHCP leases")
    T.ok(chosen.net:ping("1.1.1.1"), "net_ubus:ping()")
    T.same(chosen.dns:poll(), {}); T.same(chosen.dns:seed(), {})
    local why
    for _, d in ipairs(det) do if d.name == "dns_dnsmasq" then why = d.why end end
    T.eq(why, "no_dnsmasq")
    T.eq(chosen.net:topology().wan.ifname, "pppoe-wan")
    local r = chosen.wifi:radios()
    T.eq(r[1].id, "radio0"); T.eq(r[1].bss[1].ifname, "phy0-ap0")
    T.eq(chosen.wifi:radios()[1].id, "radio0", "radios() again (a table field once shadowed the method)")
  end, nil, true)
end)

T.test("caps.select: a config pin wins whatever its score", function()
  on("generic-synthetic", function(ctx)
    ctx.cfg.probe_dns = "dns_dnsmasq"
    local _, det, names = caps.select(ctx)
    T.eq(names.dns, "dns_dnsmasq")
    local n = 0
    for _, d in ipairs(det) do
      if d.domain == "dns" and d.pinned then n = n + 1; T.eq(d.name, "dns_dnsmasq"); T.eq(d.score, 0); T.eq(d.chosen, true) end
      if d.domain == "dns" and not d.pinned then T.eq(d.chosen, nil, d.name .. " not chosen") end
    end
    T.eq(n, 1, "one pinned dns detection")
  end, nil, true)
end)

T.test("dns_dnsmasq.parse_line: every kind", function()
  local D = require "lookout.probes.dns_dnsmasq"
  local function k(l) return D.parse_line(l) end
  local q = k("Dec  5 22:09:00 dnsmasq[1]: query[A] WWW.YouTube.com from 192.168.1.11")
  T.same(q, { kind = "query", qtype = "A", name = "www.youtube.com", client = "192.168.1.11" })
  T.eq(k("Dec  5 22:09:00 dnsmasq[1]: 17 192.168.1.11/5353 query[AAAA] a.example from 192.168.1.11").id, 17)
  T.same(k("dnsmasq[1]: reply a.example is <CNAME>"), { kind = "cname", name = "a.example", value = "<CNAME>", cached = false })
  T.same(k("dnsmasq[1]: cached b.example is 192.0.2.1"), { kind = "answer", name = "b.example", value = "192.0.2.1", cached = true })
  T.eq(k("dnsmasq[1]: reply c.example is SERVFAIL").kind, "failed")
  T.same(k("dnsmasq[1]: /tmp/lookout/adblock.hosts Ads.Example is 0.0.0.0"), { kind = "blocked", name = "ads.example", value = "0.0.0.0" })
  T.eq(k("dnsmasq[1]: forwarded a.example to 1.1.1.1").kind, "forwarded")
  T.eq(k("dnsmasq[1]: query[A] broken").kind, "other")
  T.eq(k("dnsmasq[1]: started, version 2.90").kind, "other")
end)

T.test("sys.ubus: native libubus-lua skips reconnect on ordinary misses and reconnects on transport errors", function()
  local saved_ubus, saved_sh = package.loaded["ubus"], sys.sh
  local connects, closes, sh_calls = 0, 0, 0
  local mode = "ok"
  package.loaded["ubus"] = {
    STATUS_TIMEOUT = 7,
    STATUS_CONNECTION_FAILED = 10,
    connect = function()
      connects = connects + 1
      return {
        call = function(_, obj, method, args)
          if mode == "not_found" then return nil, 4 end
          if mode == "method_missing" then return nil, 3 end
          if mode == "empty" then return end
          if mode == "dead_sock_once" then mode = "ok"; return nil, 2 end
          if mode == "conn_fail_once" then mode = "ok"; return nil, 10 end
          if mode == "throw_once" then mode = "ok"; error("broken pipe") end
          return { obj = obj, method = method, ok = true, n = args and args.n }
        end,
        close = function() closes = closes + 1 end
      }
    end
  }
  sys.sh = function() sh_calls = sh_calls + 1; return '{"shell":true}' end
  sys.setup({})
  local r1 = sys.ubus("network.interface", "dump")
  T.same(r1, { obj = "network.interface", method = "dump", ok = true })
  T.eq(connects, 1); T.eq(closes, 0); T.eq(sh_calls, 0, "no shell-out when native ubus works")
  -- ordinary misses (NOT_FOUND, METHOD_NOT_FOUND, empty reply) must NOT close or reconnect
  mode = "not_found"
  T.eq(sys.ubus("dhcp", "ipv6leases"), nil)
  mode = "method_missing"
  T.eq(sys.ubus("hostapd.phy0-ap0", "nope"), nil)
  mode = "empty"
  T.eq(sys.ubus("hostapd.phy0-ap0", "del_client"), nil)
  T.eq(connects, 1, "no reconnect on ordinary misses"); T.eq(closes, 0)
  -- dead ubusd socket (libubus returns status 2 INVALID_ARGUMENT) reconnects once and retries
  mode = "dead_sock_once"
  local r1b = sys.ubus("network.interface", "dump")
  T.same(r1b, { obj = "network.interface", method = "dump", ok = true })
  T.eq(connects, 2); T.eq(closes, 1); T.eq(sh_calls, 0)
  -- connection failure reconnects once and retries
  mode = "conn_fail_once"
  local r2 = sys.ubus("hostapd.phy0-ap0", "get_clients", { n = 3 })
  T.same(r2, { obj = "hostapd.phy0-ap0", method = "get_clients", ok = true, n = 3 })
  T.eq(connects, 3); T.eq(closes, 2); T.eq(sh_calls, 0)
  -- Lua exception on call reconnects once and retries
  mode = "throw_once"
  local r2b = sys.ubus("network.device", "status")
  T.same(r2b, { obj = "network.device", method = "status", ok = true })
  T.eq(connects, 4); T.eq(closes, 3); T.eq(sh_calls, 0)
  -- fallback to shell when ubus module is unavailable
  package.loaded["ubus"] = false
  sys.setup({})
  local r3 = sys.ubus("network.interface", "dump")
  T.same(r3, { shell = true })
  T.eq(sh_calls, 1)
  package.loaded["ubus"] = saved_ubus
  sys.sh = saved_sh
  sys.setup({})
end)
