-- doctor: the detection engine (plan section 16.3). Runs detect() of every probe (through
-- caps.select), reads the router's identity and matches it against the profiles, runs one
-- check per capability, and returns one report. caps.reduce(report) is the `caps` object of
-- the state document; the wizard (phase 7), `lookout doctor` (phase 6) and Settings → Health
-- read the same report. Wording is in doctor_text.lua.
--
-- Never runs a command that changes anything (no sys.exec): only reads files and runs
-- read-only commands, so it is safe on any router at any time and in replay.
--
-- Public:
--   run(ctx) -> report, probes     ctx = { cfg, vcall, vendor (module list), base, scriptenv,
--                                  coverage (analytics/coverage.lua state, optional) }
--                                  probes: domain -> chosen probe object (caps.select, the one
--                                  probe selection mechanism)
--   identity(cfg, sys_p) -> router table (board, release, RAM, CPUs, profile and confidence)
--   check(id, group, status, why, src, arg) -> one check { id, group, status, src, why, summary, fix, affects }
--   STATUS = { ok, degraded, unavailable }
--   coverage(check, cov) -> the flows.offload check updated with a byte-coverage measurement
--   offload_why(off, quirks) -> the flows.offload reason (nil when offload is known to be off)
--   text(report) -> plain-text rendering (for the CLI)
--
-- Report (version 1):
--   { v, ts, running, duration_ms, router = { board_name, model, release, target, kernel, hostname,
--     ram_bytes, cpus, profile = { id, name, confidence, matched_by, tested } },
--     topology, tier, probes = { [domain] = name }, detections = { { domain, name, score, why, pinned, chosen } },
--     checks = { ... }, vendor = { cap names of the profile's vendor modules } }
local sys = require "lookout.sys"
local caps = require "lookout.caps"
local TXT = require "lookout.doctor_text"

local M = { V = 1, STATUS = { ok = true, degraded = true, unavailable = true } }
-- checks an access point always fails with why = "ap_mode": traffic is bridged here, not routed,
-- so the connection table, DNS, the firewall and the map belong to the router that has the
-- internet link
M.AP_OFF = { ["wan.detect"] = true, ["wan.counters"] = true, ["flows.table"] = true, ["flows.offload"] = true, ["dns.source"] = true,
             ["adblock.engine"] = true, ["fw.block"] = true, ["geo.db"] = true }

------------------------------------------------------------------ checks
function M.check(id, group, status, why, src, arg)
  local summary, fix = TXT.say(id, status == "ok" and why == nil and "ok" or why, arg)
  return { id = id, group = group, status = status, src = src, why = why, summary = summary, fix = fix, affects = TXT.AFFECTS[id] }
end
local check = M.check

local function rel_version(s)
  local a, b = tostring(s or ""):match("^(%d+)%.(%d+)")
  return tonumber(a), tonumber(b)
end

-- package manager command for a fix (platform.lua), or nil on vendor firmware (nothing can be installed)
local PL = require "lookout.platform"
local platform
local function pkg(name) return platform and platform:install_cmd(name) or nil end

-- the measured byte coverage (analytics/coverage.lua state) on the flows.offload check: ok at
-- 90 % and above, degraded below (partial_coverage, low_coverage), acct_off when conntrack keeps
-- no byte counts. Without a measurement the check keeps what the offload settings say.
function M.coverage(c, cov)
  if not c or type(cov) ~= "table" or c.status == "unavailable" then return c end
  local why
  if cov.acct == false then why = "acct_off"
  elseif cov.pct >= 90 then why = "measured_ok"
  elseif cov.pct >= 30 then why = "partial_coverage"
  else why = "low_coverage" end
  c.status, c.why = why == "measured_ok" and "ok" or "degraded", why
  c.summary, c.fix = TXT.say(c.id, why, cov.pct)
  c.coverage_pct, c.measured = cov.acct ~= false and cov.pct or nil, cov.at
  return c
end

-- the flows.offload reason from the offload state ({ software, hardware }: booleans, nil =
-- unknown) and the profile quirks: nil (ok: counts are complete) only when both are known to be
-- off; "not_measured" while either is unknown
function M.offload_why(off, quirks)
  if (quirks or {}).flow_bytes == false then return "hw_fastpath" end
  if off.hardware then return "hw_offload" end
  if off.software then return "sw_offload" end
  if off.hardware == false and off.software == false then return nil end
  return "not_measured"
end

------------------------------------------------------------------ identity
local function trim(s) s = s and s:match("^%s*(.-)%s*$"); return s ~= "" and s or nil end

-- a profile's `match`: a function (vendor firmware) or a list of declarative rules (16.11)
local function profile_matches(p, r)
  if type(p.match) == "function" then local ok, yes = pcall(p.match, sys); return ok and yes and "match" or nil end
  return require("lookout.config").match_rules(p.match, r)
end

-- "exact" needs a tested entry for this firmware family: the same OpenWrt major.minor for an
-- OpenWrt profile, any entry for vendor firmware (a profile without firmware.openwrt)
local function tested_here(P, r)
  if not P.tested or #P.tested == 0 then return false end
  if PL.declared(P) == "vendor" then return true end
  local mm = tostring(r.release_version or ""):match("^(%d+%.%d+)")
  if not mm then return false end
  for _, t in ipairs(P.tested) do
    if (t.status == nil or t.status == "works") and tostring(t.firmware or ""):find(mm, 1, true) then return true end
  end
  return false
end

function M.identity(cfg, sys_p)
  local b = sys_p and sys_p:board() or {}
  local ub = sys.ubus("system", "board") or {}
  local relf = sys.readf("/etc/openwrt_release") or ""
  local rel = type(ub.release) == "table" and ub.release or {}
  local mem = (sys.readf("/proc/meminfo") or ""):match("MemTotal:%s*(%d+)")
  local cpus = 0
  for line in (sys.readf("/proc/cpuinfo") or ""):gmatch("[^\n]+") do if line:match("^processor%s*:") then cpus = cpus + 1 end end
  local r = {
    board_name = trim(ub.board_name) or b.board_name,
    model = trim(ub.model) or b.model,
    release = trim(rel.description) or relf:match("DISTRIB_DESCRIPTION='([^']*)'"),
    release_version = trim(rel.version) or relf:match("DISTRIB_RELEASE='([^']*)'"),
    target = trim(rel.target) or relf:match("DISTRIB_TARGET='([^']*)'"),
    kernel = trim(ub.kernel) or b.kernel,
    hostname = trim(ub.hostname) or b.hostname,
    ram_bytes = mem and tonumber(mem) * 1024 or nil,
    cpus = cpus > 0 and cpus or nil,
  }
  -- profile and confidence
  local P = cfg.P or {}
  local id = P.id or cfg.profile or "generic"
  local matched_by = id ~= "generic" and ((cfg.src and cfg.src.profile == "auto") and profile_matches(P, r) or "config") or nil
  local confidence
  if id ~= "generic" then
    confidence = tested_here(P, r) and "exact" or "family"
  else
    local a, m = rel_version(r.release_version)
    -- registry-only profiles (data, no code) that claim this family of hardware
    local C = require "lookout.config"
    for _, pid in ipairs(C.PROFILES) do
      local q = C.profile(pid)
      if q and q.family and q.family.target and r.target and r.target == q.family.target then confidence = "family"; break end
    end
    if not confidence then
      confidence = (a and (a > 24 or (a == 24 and (m or 0) >= 10))) and "generic" or "unsupported"
    end
  end
  r.profile = { id = id, name = P.name, confidence = confidence, matched_by = matched_by, tested = P.tested and (function()
    local l = {}; for _, t in ipairs(P.tested) do l[#l + 1] = t.firmware end; return l end)() or nil }
  return r
end

------------------------------------------------------------------ run
local function det_of(dets, dom)
  for _, d in ipairs(dets) do if d.domain == dom and d.chosen then return d end end
  return { score = 0, why = "fallback" }
end

-- fixarg: the argument of the fix text when unavailable (a package command)
local function from_detect(id, group, d, src, arg, fixarg)
  if d.score > 0 then return check(id, group, "ok", nil, src, arg) end
  return check(id, group, "unavailable", d.why or "fallback", nil, fixarg)
end

local function count(l) local n = 0; for _ in pairs(l or {}) do n = n + 1 end; return n end

function M.run(ctx)
  local t0 = sys.now()
  local cfg = ctx.cfg
  local probes, dets, names = caps.select(ctx)
  local router = M.identity(cfg, probes.system)
  local P = cfg.P or {}
  platform = PL.open({ cfg = cfg })
  local checks = {}
  local function add(c) checks[#checks + 1] = c; return c end
  local function safe(fn, ...) local ok, a, b = pcall(fn, ...); if ok then return a, b end; return nil, "error" end

  -- internet and local network
  local topo = safe(probes.net.topology, probes.net) or {}
  local counters = safe(probes.net.counters, probes.net) or {}
  -- access point (config.lua): another router has the internet link, hands out addresses and
  -- answers DNS. What only that router can see is reported as ap_mode, whatever a probe found here
  local ap = cfg.topology == "ap"
  local wan_ok = not ap and cfg.wan ~= nil and topo.wan ~= nil
  local gw = ap and ((topo.uplink and topo.uplink.gateway) or cfg.gateway) or nil
  -- bridge mode (a modem passing the line through): counted at its internet-side port
  local bridge = ap and cfg.bridge
  if bridge then
    add(check("wan.detect", "internet", "unavailable", "bridge_mode", nil, gw and ("the router at " .. gw) or "another router"))
    add(check("wan.counters", "internet", counters[bridge] and "ok" or "unavailable", counters[bridge] and "bridge_mode" or "not_counted", probes.net.SRC, bridge))
  else
  add(wan_ok and check("wan.detect", "internet", "ok", nil, cfg.src and cfg.src.wan, cfg.wan)
      or check("wan.detect", "internet", "unavailable", ap and "ap_mode" or "no_wan", nil, gw and ("the router at " .. gw) or "another router"))
  local hws = wan_ok and probes.net.hw_status and safe(probes.net.hw_status, probes.net) or nil
  if wan_ok and counters[cfg.wan] and hws and hws.offload and not hws.ethtool then
    add(check("wan.counters", "internet", "degraded", "offload_no_ethtool", nil, pkg("ethtool")))
  elseif wan_ok and counters[cfg.wan] then add(check("wan.counters", "internet", "ok", nil, probes.net.SRC, cfg.wan))
  else add(check("wan.counters", "internet", "unavailable", ap and "ap_mode" or wan_ok and "not_counted" or "no_wan", nil, cfg.wan)) end
  end
  local segs = topo.segments or {}
  add(#segs > 0 and check("lan.segments", "lan", "ok", nil, probes.net.SRC, segs[1].ifname) or check("lan.segments", "lan", "unavailable", "no_lan"))

  -- hosts
  local hd = det_of(dets, "hosts")
  local n4 = hd.score > 0 and #(safe(probes.hosts.neighbours, probes.hosts, { family = 4 }) or {}) or 0
  add(from_detect("hosts.neigh", "lan", hd, probes.hosts.SRC, n4 == 1 and "1 device" or (n4 .. " devices")))
  local leases = safe(probes.hosts.leases, probes.hosts) or {}
  local srcs, seen = {}, {}
  for _, l in ipairs(leases) do if l.hostname and l.source and not seen[l.source] then seen[l.source] = true; srcs[#srcs + 1] = l.source end end
  add(#srcs > 0 and check("hosts.leases", "lan", "ok", nil, table.concat(srcs, "+"), table.concat(srcs, ", ")) or check("hosts.leases", "lan", "degraded", "no_names"))
  local ports = safe(probes.hosts.ports, probes.hosts)
  add(ports and check("hosts.ports", "lan", "ok", nil, "fdb") or check("hosts.ports", "lan", "unavailable", "no_fdb"))

  -- Wi-Fi
  local radios = safe(probes.wifi.radios, probes.wifi) or {}
  add(#radios > 0 and check("wifi.radios", "wifi", "ok", nil, probes.wifi.SRC, #radios) or check("wifi.radios", "wifi", "unavailable", "no_radios"))
  local ws = add(from_detect("wifi.stations", "wifi", det_of(dets, "wifi"), probes.wifi.SRC, probes.wifi.SRC, pkg("iw")))
  ws.retries = ws.status == "ok" and probes.wifi.RETRIES or nil

  -- connections
  local fd = det_of(dets, "flows")
  add(from_detect("flows.table", "connections", fd, probes.flows.SRC))
  if fd.score > 0 then
    -- fw_nft reads fw4's live flowtable (hardware only when it has `flags offload`); the flows
    -- probe only knows the UCI settings and profile quirks
    local off
    if probes.fw.offload then
      local o = safe(probes.fw.offload, probes.fw)
      if o then off = { software = o.software, hardware = o.hardware, wed = o.wed } end
    end
    off = off or safe(probes.flows.offload, probes.flows) or {}
    local q = cfg.quirks or {}
    local why = M.offload_why(off, q)
    local c = add(check("flows.offload", "connections", why and "degraded" or "ok", why, probes.flows.SRC))
    c.offload = off
    if q.flow_bytes ~= false then M.coverage(c, ctx.coverage) end
  else
    add(check("flows.offload", "connections", "unavailable", "no_flows"))
  end

  -- DNS and ad block
  local dd = det_of(dets, "dns")
  local dsrc = probes.dns.SRC
  if dsrc == "none" or dd.score <= 1 then add(check("dns.source", "dns", "unavailable", dd.why == "fallback" and "no_dns_source" or dd.why or "no_dns_source"))
  elseif dd.score >= 10 then add(check("dns.source", "dns", "ok", nil, dsrc, dsrc))
  else add(check("dns.source", "dns", "degraded", dd.why, dsrc, dsrc)) end
  do -- whether the source sees every client (AdGuard behind dnsmasq sees only the router)
    local c = checks[#checks]
    local st = c.status ~= "unavailable" and safe(probes.dns.status, probes.dns)
    if type(st) == "table" then
      c.all_clients = st.covers_all_clients
      if st.covers_all_clients == false and c.status == "ok" then
        c.status, c.why = "degraded", st.note or "not_all_clients"
        c.summary, c.fix = TXT.say("dns.source", c.why, dsrc)
      end
    end
  end
  local ad = det_of(dets, "adblock")
  local ac
  if probes.adblock.read_only and ad.score > 0 then
    -- AdGuard Home blocks; lookout shows its state and never changes it (plan 8.5)
    ac = add(check("adblock.engine", "adblock", "ok", "read_only", probes.adblock.SRC))
    ac.managed = false
  else
    ac = add(from_detect("adblock.engine", "adblock", ad, probes.adblock.SRC))
    ac.managed = ac.status == "ok" or nil
  end

  -- actions
  add(from_detect("fw.block", "actions", det_of(dets, "fw"), probes.fw.SRC, probes.fw.SRC))
  local tcpd = sys.exists("/usr/sbin/tcpdump") or sys.exists("/usr/bin/tcpdump")
  if sys.replay then
    add(tcpd and check("capture.tool", "actions", "ok", nil, "tcpdump") or check("capture.tool", "actions", "unavailable", "tcpdump_missing", nil, pkg("tcpdump-mini")))
  end

  -- discovery, crash, map, sync, IPv6
  add(sys.exists(cfg.data_dir .. "/mdns.off") and check("mdns.socket", "discovery", "unavailable", "off") or check("mdns.socket", "discovery", "ok", nil, "lookout"))
  local cd = det_of(dets, "crash")
  local cc = cd.score > 0 and check("crash.pstore", "crash", "ok", cd.why == "crash_kept" and "crash_kept" or nil, probes.crash.SRC)
             or check("crash.pstore", "crash", "unavailable", cd.why or "no_pstore")
  if cc.status == "ok" then cc.why = nil end
  add(cc)
  add(require("lookout.isp").geo_path(cfg) and check("geo.db", "map", "ok", nil, "geo.bin") or check("geo.db", "map", "unavailable", "geo_db_missing"))
  -- cloud sync: any enabled upload destination (sync/sinks.lua; turso.env counts until migrated)
  local push
  local okS, sinks = pcall(require("lookout.sync.sinks").list, cfg)
  for _, s in ipairs(okS and sinks or {}) do if s.enabled and s.type ~= "metrics" then push = s; break end end
  add(push and (push.id == "turso" and check("sync.config", "sync", "ok", nil, "turso", "Turso") or check("sync.config", "sync", "ok", nil, push.type, push.id))
      or check("sync.config", "sync", "unavailable", "not_configured"))
  local n6 = #(safe(probes.hosts.neighbours, probes.hosts, { family = 6, ifname = cfg.lan }) or {})
  add(n6 > 0 and check("net.ipv6", "lan", "ok", nil, probes.hosts.SRC) or check("net.ipv6", "lan", "unavailable", "no_ipv6"))

  -- system
  local mb = router.ram_bytes and math.floor(router.ram_bytes / 1048576)
  add(not mb and check("sys.ram", "system", "degraded", "unknown") or mb >= 128 and check("sys.ram", "system", "ok", nil, "meminfo", mb)
      or check("sys.ram", "system", "degraded", mb < 64 and "very_low_ram" or "low_ram", "meminfo", mb))
  add(router.cpus and check("sys.cpu", "system", "ok", nil, "cpuinfo", router.cpus) or check("sys.cpu", "system", "degraded", "unknown"))
  add(sys.time() > 1704067200 and check("sys.clock", "system", "ok") or check("sys.clock", "system", "degraded", "clock_unset"))
  add(sys.stat("/etc/ssl/certs") and check("sys.runtime", "system", "ok") or check("sys.runtime", "system", "degraded", "no_ca_certs", nil, pkg("ca-bundle")))

  -- v2.0.0-alpha31 dependency & runtime invariant audit (read-only, skipped in fixture replay)
  if not sys.replay then
    local function rchk(id, grp, status, req, summary, cmd, fix_txt)
      local c = { id = id, group = grp, status = status, required = req, summary = summary }
      if status ~= "ok" and (fix_txt or cmd) then
        c.fix = { text = fix_txt or "", cmd = cmd }
      end
      return add(c)
    end
    local function run_ro(cmd)
      local ok, out = pcall(sys.run, cmd)
      return ok and tostring(out or "") or ""
    end
    local function has_mod(mn)
      local ok = pcall(require, mn)
      return ok
    end

    -- Packages & Lua modules (OpenWrt 24.10 opkg & OpenWrt 25.12+ apk aware)
    local is_apk = sys.exists("/usr/bin/apk") or sys.exists("/sbin/apk") or sys.exists("/bin/apk")
    local function pkg_hint(p_opkg, p_apk)
      return is_apk and ("apk add " .. (p_apk or p_opkg)) or ("opkg update && opkg install " .. p_opkg)
    end
    local dm_v = run_ro("dnsmasq -v 2>/dev/null || true")
    local has_nftset = dm_v:find("nftset", 1, true) ~= nil and dm_v:find("no%-nftset") == nil
    rchk("pkg.dnsmasq_full", "packages", has_nftset and "ok" or "degraded", true,
      has_nftset and "dnsmasq-full with nftset support installed." or "dnsmasq lacks nftset support (per-device app blocking needs dnsmasq-full).",
      is_apk and "apk del dnsmasq && apk add dnsmasq-full" or "opkg update && opkg remove dnsmasq && opkg install dnsmasq-full",
      "Replace stripped dnsmasq with dnsmasq-full.")

    local has_nft = sys.exists("/usr/sbin/nft") or sys.exists("/sbin/nft")
    rchk("pkg.nftables", "packages", has_nft and "ok" or "unavailable", true,
      has_nft and "nftables (nft) available." or "nft command missing (required for device & app blocking; iptables-only routers run monitoring only).",
      pkg_hint("nftables-json"),
      "Install nftables.")

    local has_iw = sys.exists("/usr/sbin/iw") or sys.exists("/usr/bin/iw")
    local has_iwinfo = sys.exists("/usr/bin/iwinfo") or sys.exists("/usr/sbin/iwinfo")
    rchk("pkg.wifi_scan", "packages", (has_iw or has_iwinfo) and "ok" or "degraded", true,
      (has_iw and has_iwinfo) and "Both iw and iwinfo available for dual-band scanning."
        or (has_iw or has_iwinfo) and ("Scan tool available (" .. (has_iw and "iw" or "iwinfo") .. ").")
        or "Neither iw nor iwinfo found for Wi-Fi telemetry & scanning.",
      pkg_hint("iw iwinfo"),
      "Install iw and iwinfo.")

    local has_ct_bin = sys.exists("/usr/sbin/conntrack") or sys.exists("/usr/bin/conntrack")
    local has_ct_proc = sys.stat("/proc/net/nf_conntrack") ~= nil
    rchk("pkg.conntrack", "packages", (has_ct_bin or has_ct_proc) and "ok" or "degraded", false,
      has_ct_bin and "conntrack CLI and /proc/net/nf_conntrack available."
        or has_ct_proc and "/proc/net/nf_conntrack readable (install conntrack to flush active flows immediately on block)."
        or "conntrack unavailable.",
      has_ct_bin and nil or pkg_hint("conntrack"),
      "Optional: install conntrack for instant cutoff of open connections.")

    local has_curl = sys.exists("/usr/bin/curl") or sys.exists("/bin/curl")
    local has_ufetch = sys.exists("/bin/uclient-fetch") or sys.exists("/usr/bin/uclient-fetch")
    rchk("pkg.http_fetch", "packages", (has_curl or has_ufetch) and "ok" or "degraded", false,
      has_curl and "curl available (Speedtest download + upload supported)."
        or has_ufetch and "uclient-fetch available (Speedtest download works; curl is Optional for upload)."
        or "Neither curl nor uclient-fetch found.",
      has_curl and nil or pkg_hint("curl"),
      "Optional: install curl for Speedtest upload measurement.")

    rchk("pkg.tcpdump", "packages", tcpd and "ok" or "unavailable", false,
      tcpd and "tcpdump available for raw .pcap packet capture."
        or "tcpdump-mini not installed (Optional; 30s Live Flow & DNS Capture works without it).",
      pkg_hint("tcpdump-mini"),
      "Optional: install tcpdump-mini for raw .pcap exports.")

    local has_nixio = has_mod("nixio")
    local has_jsonc = has_mod("luci.jsonc") or has_mod("cjson")
    rchk("pkg.lua_mods", "packages", (has_nixio and has_jsonc) and "ok" or "degraded", true,
      (has_nixio and has_jsonc) and "Required Lua modules (nixio, JSON codec) loaded."
        or ("Missing Lua module: " .. (not has_nixio and "nixio " or "") .. (not has_jsonc and "luci.jsonc" or "")),
      pkg_hint("luci-lib-nixio luci-lib-jsonc"),
      "Install required Lua runtime libraries.")

    -- Runtime invariants (BusyBox-safe: use nixio.fs, never assume `stat` binary exists!)
    local ok_nx, nx = pcall(require, "nixio")
    local nfs = ok_nx and nx and nx.fs or nil
    local dns_log = "/tmp/lookout/dns.log"
    local dst = nfs and nfs.stat(dns_log) or nil
    if not dst then
      rchk("inv.dns_log", "invariants", "degraded", true,
        "/tmp/lookout/dns.log missing (DNS app history paused).",
        "/etc/init.d/lookout-prep start",
        "Run lookout-prep to create dns.log and attach dnsmasq.")
    else
      local d_ino = tostring(dst.ino or "")
      local d_mode = tostring(dst.modedec or "")
      local d_sz = tonumber(dst.size) or 0
      local dm_pids = trim(run_ro("pidof dnsmasq 2>/dev/null || true"))
      local live_pid, found_deleted = nil, false
      if dm_pids ~= "" and nfs then
        for pid in dm_pids:gmatch("%d+") do
          local fd_dir = "/proc/" .. pid .. "/fd"
          local it = nfs.dir(fd_dir)
          if it then
            for ent in it do
              local tgt = nfs.readlink(fd_dir .. "/" .. ent)
              if tgt and tgt:find("dns.log", 1, true) then
                if tgt:find("(deleted)", 1, true) then
                  found_deleted = true
                elseif tgt == dns_log or tgt:sub(-8) == "/dns.log" then
                  local fdst = nfs.stat(fd_dir .. "/" .. ent)
                  if not fdst or not d_ino or d_ino == "" or tostring(fdst.ino or "") == d_ino then
                    live_pid = pid
                    break
                  end
                end
              end
            end
          end
          if live_pid then break end
        end
      end
      local bad_perm = (tonumber(d_mode) ~= nil) and ((tonumber(d_mode) % 100) < 40)
      if found_deleted and not live_pid then
        rchk("inv.dns_log", "invariants", "degraded", true,
          "/tmp/lookout/dns.log is attached to a deleted inode (restart dnsmasq via lookout-prep).",
          "/etc/init.d/lookout-prep start",
          "Reattach dnsmasq to the live dns.log inode.")
      elseif dm_pids ~= "" and not live_pid then
        rchk("inv.dns_log", "invariants", "degraded", true,
          "/tmp/lookout/dns.log (inode " .. (d_ino ~= "" and d_ino or "?") .. ", " .. tostring(d_sz) .. " B) is not open by any running dnsmasq PID (" .. dm_pids .. ").",
          "/etc/init.d/lookout-prep start",
          "Reattach dnsmasq to the live dns.log inode.")
      elseif bad_perm then
        rchk("inv.dns_log", "invariants", "degraded", true,
          "/tmp/lookout/dns.log permissions restrictive (mode " .. d_mode .. "; expected dnsmasq:root 0664).",
          "/etc/init.d/lookout-prep start",
          "Restore dnsmasq:root 0664 permissions on dns.log.")
      else
        rchk("inv.dns_log", "invariants", "ok", true,
          "dns.log attached to dnsmasq" .. (live_pid and (" PID " .. live_pid) or "") .. " (inode " .. (d_ino ~= "" and d_ino or "?") .. ", " .. tostring(d_sz) .. " B).")
      end
    end

    local prep_ok = sys.exists("/etc/init.d/lookout-prep")
    local prep_en = run_ro("ls /etc/rc.d/S*lookout-prep 2>/dev/null || true")
    rchk("inv.lookout_prep", "invariants", (prep_ok and prep_en ~= "") and "ok" or "degraded", true,
      (prep_ok and prep_en ~= "") and "lookout-prep init script installed and enabled at boot."
        or "lookout-prep init script missing or not enabled at boot.",
      "/etc/init.d/lookout-prep enable && /etc/init.d/lookout-prep start",
      "Enable lookout-prep so dns.log permissions survive reboot.")

    local cdir = trim(run_ro("grep -h '^conf-dir=' /var/etc/dnsmasq.conf* 2>/dev/null | head -n1 | cut -d= -f2 || true")) or "/tmp/dnsmasq.d"
    local gconf = sys.exists(cdir .. "/lookout-apps-deny.conf")
    local dconf = sys.exists(cdir .. "/lookout-v2-devblock.conf")
    rchk("inv.dnsmasq_conf", "invariants", (gconf and dconf) and "ok" or "degraded", true,
      (gconf and dconf) and ("Active dnsmasq conf-dir rules present (" .. cdir .. ").")
        or ("Missing Lookout conf files in " .. cdir .. "."),
      "lua -e 'require(\"lookout.v2\").reapply_blocks()'",
      "Regenerate dnsmasq blocking rule files.")

    -- nftables lookout_devblk vs v2-blocks.json parity check
    local blk_doc = sys.loadjson("/etc/lookout/v2-blocks.json", nil)
    local active_macs, dom_total = 0, 0
    if type(blk_doc) == "table" and type(blk_doc.devices) == "table" then
      for _, dm in pairs(blk_doc.devices) do
        local c = 0
        if type(dm) == "table" then
          for _, v in pairs(dm) do if v == true then c = c + 1 end end
        end
        if c > 0 then active_macs = active_macs + 1; dom_total = dom_total + c end
      end
    end
    local nft_cnt = tonumber((trim(run_ro("nft list table inet lookout_devblk 2>/dev/null | grep -c 'ether saddr' || echo 0")))) or 0
    local expected_rules = dom_total * 2 -- IPv4 + IPv6 per device-domain
    if active_macs == 0 then
      rchk("inv.nft_devblk", "invariants", "ok", true, "No per-device app blocks configured (0 nft rules needed).")
    elseif nft_cnt == 0 then
      rchk("inv.nft_devblk", "invariants", "degraded", true,
        "Mismatch: " .. active_macs .. " blocked device(s) saved (" .. dom_total .. " domains) but 0 rules in inet lookout_devblk.",
        "lua -e 'require(\"lookout.v2\").reapply_blocks()'",
        "Reload nftables device blocking rules.")
    elseif nft_cnt < expected_rules then
      rchk("inv.nft_devblk", "invariants", "degraded", true,
        "Partial nftables rules: " .. nft_cnt .. " ether saddr rules active for " .. active_macs .. " device(s) (" .. expected_rules .. " expected IPv4+IPv6).",
        "lua -e 'require(\"lookout.v2\").reapply_blocks()'",
        "Sync missing device rules into inet lookout_devblk.")
    else
      rchk("inv.nft_devblk", "invariants", "ok", true,
        "inet lookout_devblk synced (" .. nft_cnt .. " rules across " .. active_macs .. " device(s)).")
    end

    -- ui-prefs.json validity, mode, and 60,000 B cap
    local up_path = "/etc/lookout/ui-prefs.json"
    local up_st = sys.stat(up_path)
    if not up_st then
      rchk("inv.ui_prefs", "invariants", "ok", false, "ui-prefs.json not created yet (using defaults).")
    else
      local up_raw = sys.readf(up_path) or ""
      local up_sz = #up_raw
      local up_ok = sys.loadjson(up_path, nil) ~= nil
      local up_st2 = nfs and nfs.stat(up_path) or nil
      local up_mode = up_st2 and tostring(up_st2.modedec or "") or ""
      if not up_ok then
        rchk("inv.ui_prefs", "invariants", "degraded", true,
          "ui-prefs.json is invalid JSON (" .. up_sz .. " B).",
          "chmod 644 /etc/lookout/ui-prefs.json",
          "Inspect or reset layouts in Settings → General.")
      elseif up_sz >= 45000 then
        rchk("inv.ui_prefs", "invariants", "degraded", false,
          "ui-prefs.json nearing 60 KB cap (" .. up_sz .. " / 60,000 B).",
          nil,
          "Use Reset All Layouts in Settings → General to compact.")
      elseif up_mode ~= "" and up_mode ~= "644" then
        rchk("inv.ui_prefs", "invariants", "degraded", true,
          "ui-prefs.json mode is " .. up_mode .. " (expected 644 so web UI can read).",
          "chmod 644 /etc/lookout/ui-prefs.json",
          "Fix permissions on ui-prefs.json.")
      else
        rchk("inv.ui_prefs", "invariants", "ok", false,
          "ui-prefs.json valid (" .. up_sz .. " / 60,000 B, mode " .. (up_mode ~= "" and up_mode or "0644") .. ").")
      end
    end

    -- syslog.txt ownership (via nixio.fs.stat uid) & zero hung logread processes under user lookout
    local sl_uid = nfs and nfs.stat("/tmp/lookout/syslog.txt", "uid") or nil
    local sl_own = sl_uid == 0 and "root" or (sl_uid ~= nil and ("uid " .. tostring(sl_uid)) or nil)
    local hung_lr = tonumber((trim(run_ro("ps w 2>/dev/null | grep '[l]ogread' | grep -c 'lookout' || echo 0")))) or 0
    if hung_lr > 0 then
      rchk("inv.syslog_logread", "invariants", "degraded", true,
        hung_lr .. " hung logread process(es) running under user lookout.",
        "pkill -u lookout logread",
        "Kill stuck lookout-owned logread processes.")
    elseif sl_own and sl_own ~= "root" then
      rchk("inv.syslog_logread", "invariants", "degraded", false,
        "/tmp/lookout/syslog.txt owned by " .. sl_own .. " (expected root).",
        nil,
        "Restart lookout service to refresh root-owned syslog.txt.")
    else
      rchk("inv.syslog_logread", "invariants", "ok", false,
        "syslog.txt clean (owner " .. (sl_own or "pending") .. ", 0 hung lookout logread processes).")
    end

    -- /srv/lookout USB mount, swapfile, and /overlay free space (via df -k / for overlayfs root)
    local usb_df = trim(run_ro("df -k /srv/lookout 2>/dev/null | awk 'NR==2{print $4}' || true")) or ""
    local usb_avail_kb = tonumber(usb_df)
    local sw_act = sys.readf("/proc/swaps") or ""
    local has_sw = sw_act:find("/srv/lookout", 1, true) ~= nil or sw_act:find("swap", 1, true) ~= nil
    local ov_df = trim(run_ro("df -k / 2>/dev/null | awk 'END{print $4}' || true")) or ""
    local ov_avail_kb = tonumber(ov_df)
    local ov_mb = ov_avail_kb and math.floor(ov_avail_kb / 1024 * 10 + 0.5) / 10 or nil
    local usb_gb = usb_avail_kb and math.floor(usb_avail_kb / 1048576 * 10 + 0.5) / 10 or nil
    local st_ok = (ov_avail_kb == nil or ov_avail_kb >= 1536)
    rchk("inv.storage_swap", "invariants", st_ok and "ok" or "degraded", false,
      "USB /srv/lookout: " .. (usb_gb and (tostring(usb_gb) .. " GB free") or "unmounted")
        .. " · Swap: " .. (has_sw and "active" or "inactive")
        .. " · /overlay: " .. (ov_mb and (tostring(ov_mb) .. " MB free") or "?"),
      st_ok and nil or "rm -f /tmp/*.ipk",
      "Free space on /overlay before installing updates.")

    -- lookoutd heartbeat freshness (15s active polling / 75s idle 60s cadence) & speed_src interface
    local st_path = (cfg.run_dir or "/tmp/lookout") .. "/state.json"
    local st_mt = sys.mtime(st_path)
    local st_age = st_mt and (sys.time() - st_mt) or nil
    local st_json = st_age and sys.loadjson(st_path, nil) or nil
    local sp_src = st_json and st_json.wan and st_json.wan.speed_src or nil
    local hb_mt = sys.mtime((cfg.run_dir or "/tmp/lookout") .. "/heartbeat") or sys.mtime((cfg.run_dir or "/tmp/lookout") .. "/viewing")
    local is_live = (st_json and st_json.live == true) or (hb_mt and (sys.time() - hb_mt) <= 20)
    local max_age = is_live and 15 or 75
    local hb_ok = st_age ~= nil and st_age <= max_age
    local hb_msg
    if not st_age then
      hb_msg = "lookoutd state.json missing (waiting for initial collector tick)."
    elseif hb_ok then
      hb_msg = "lookoutd heartbeat fresh (" .. tostring(st_age) .. "s ago" .. (is_live and ", live" or ", idle") .. (sp_src and (", speed_src=" .. tostring(sp_src)) or "") .. ")."
    else
      hb_msg = "lookoutd state.json stale (" .. tostring(st_age) .. "s ago; threshold " .. tostring(max_age) .. "s " .. (is_live and "live" or "idle") .. ")."
    end
    rchk("inv.heartbeat", "invariants", hb_ok and "ok" or "degraded", true,
      hb_msg,
      "/etc/init.d/lookout restart",
      "Restart lookoutd if heartbeat stalls above " .. tostring(max_age) .. "s.")
  end

  -- hardware tier and topology
  local tier = not router.ram_bytes and "standard" or (mb >= 256 and (router.cpus or 2) >= 2) and "full" or mb >= 128 and "standard" or "light"
  local topology = ap and "ap" or (cfg.topology == "router" or wan_ok) and "router" or (#segs > 0 and "ap") or "unknown"
  if ap then
    for _, c in ipairs(checks) do
      if M.AP_OFF[c.id] and c.why ~= "ap_mode" and not (bridge and c.id:match("^wan%.")) then
        c.status, c.why, c.src = "unavailable", "ap_mode", nil
        c.summary, c.fix = TXT.say(c.id, "ap_mode")
        c.offload, c.coverage_pct, c.measured, c.managed, c.all_clients = nil, nil, nil, nil, nil
      end
    end
  end

  local vendor = {}
  for _, v in ipairs(ctx.vendor or {}) do if v.cap then vendor[#vendor + 1] = v.cap end end
  local report = { v = M.V, ts = sys.time(), running = false, duration_ms = math.floor((sys.now() - t0) * 1000 + 0.5),
                   router = router, topology = topology, tier = tier, probes = names, detections = dets, checks = checks, vendor = vendor }
  return report, probes
end

-- plain text for a terminal
function M.text(r)
  local o = {}
  local p = r.router.profile
  o[#o + 1] = string.format(TXT.CONFIDENCE[p.confidence] or "%s", p.name or r.router.model or p.id)
  o[#o + 1] = string.format("router: %s | %s | %s | tier %s, topology %s", r.router.model or "?", r.router.release or "?", r.router.target or "?", r.tier, r.topology)
  local mark = { ok = "ok  ", degraded = "WARN", unavailable = "--  " }
  for _, c in ipairs(r.checks) do
    local tag = c.required == true and " [REQ]" or (c.required == false and " [OPT]" or "")
    o[#o + 1] = string.format("[%s] %-18s%s %s%s", mark[c.status] or "?", c.id, tag, c.summary or (c.why or ""), c.src and ("  (" .. c.src .. ")") or "")
    if c.status ~= "ok" and c.fix then o[#o + 1] = "                          fix: " .. (c.fix.text or "") .. (c.fix.cmd and ("  " .. c.fix.cmd) or "") end
  end
  return table.concat(o, "\n") .. "\n"
end

return M
