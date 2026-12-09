-- v1: the schema v1 state document, built from a schema v2 document. api.lua serves it on
-- `op=state&v=1` for one release (plan section 12, phase 3) so a dashboard that still reads
-- v1 keeps working; phase 4 moves the UI to v2 and removes this file.
--
-- Byte parity: for the vendor-profile fixture (tests/fixtures/airtel) the output equals the pre-refactor collector's
-- (tests/golden/airtel), including the JSON key order. luci.jsonc writes keys in Lua table
-- order, and Lua 5.1 lays a table out by how it was built, so every object below is built with
-- the same constructor (or the same sequence of assignments) as the code that used to build
-- it; nothing from the parsed v2 document is passed through as an object, only arrays and
-- scalars. Keep the constructors exactly as they are, nil-valued keys included.
--
-- Unit conversions are exact: kB = bytes / 1024 of a kB count; Mbit/s = bits/s / 1e6 of a
-- rate that was rounded from the Mbit/s value iw printed; load is printed with two decimals
-- as in /proc/loadavg.
--
-- Public: from_v2(doc) -> v1 table (doc as parsed from <run>/state.json)
local M = {}

local function kb(b) return (b or 0) / 1024 end
local function mbit(b) return b and b / 1e6 end
local function md(m) if type(m) ~= "table" then return nil end; return { n = m.name, m = m.model, mf = m.maker, s = m.services } end
local function arr(v) return type(v) == "table" and v or {} end

local function ssh(s)
  if type(s) ~= "table" then return nil end
  -- the order the SSH guard (vendor/airtel/sshguard.lua) fills its status table in
  local g = {}
  g.listening, g.checked = s.listening, s.checked
  g.iface, g.type, g.port = s.iface, s.type, s.port
  g.sw = s.firmware
  g.ok = s.ok
  return g
end

local function df(e) e = e or {}; return { total = kb(e.total_bytes), used = kb(e.used_bytes), free = kb(e.free_bytes) } end

local function storage(r, role)
  for _, e in ipairs(arr(r.storage)) do if e.role == role then return e end end
  return nil
end

local function device(d)
  local l, dn, u = d.link or {}, d.dns or {}, d.using or {}
  local dev = {
    mac = d.mac, ip = d.ip4, host = d.host, name = d.name, band = tonumber(l.band), channel = l.channel, ssid = l.ssid or "",
    sig = l.signal_dbm, link_tx = mbit(l.tx_rate_bps), link_rx = mbit(l.rx_rate_bps), inactive = l.inactive_ms, conn = l.connected_s,
    down = d.down_bps, up = d.up_bps, retry = l.retry_pct, spark = d.spark_down_mbps,
    act = d.act, sigh = d.sig_hist, first = d.first_seen, blocked = d.blocked or false,
    doms = dn.domains or {}, apps = dn.apps, flows = d.flows, blk = dn.blocked_today or 0,
    using = { apps = u.apps, sites = u.sites, ips = u.ips, p2p = u.p2p },
    md = md(d.mdns)
  }
  if type(u.cast) == "table" then dev.using.cast = { from = u.cast.from, kind = u.cast.kind } end
  if type(u.castto) == "table" then dev.using.castto = { to = u.castto.to, kind = u.castto.kind } end
  return dev
end

function M.from_v2(doc)
  local r, w, c = doc.router or {}, doc.wan or {}, (doc.router or {}).conntrack or {}
  local self = r.self or {}
  local lan_ip
  -- (an access point lists networks it only bridges: no address there)
  for _, s in ipairs(arr(doc.lan and doc.lan.segments)) do if s.role == "lan" and s.ip4 then lan_ip = s.ip4; break end end
  if not lan_ip then for _, s in ipairs(arr(doc.lan and doc.lan.segments)) do if s.ip4 then lan_ip = s.ip4; break end end end
  local lm = w.latency_ms or {}
  local lat = {}
  lat.cf = lm.cloudflare; lat.g = lm.google; lat.isp = lm.isp

  local radios = {}
  for _, x in ipairs(arr(doc.radios)) do
    for _, b in ipairs(arr(x.bss)) do
      radios[#radios + 1] = { ifname = b.ifname, ssid = b.ssid or "", channel = x.channel, band = tonumber(x.band), width = x.width_mhz, txpower = x.txpower_dbm }
    end
  end
  local devices, offline = {}, {}
  for _, d in ipairs(arr(doc.devices)) do if d.link and d.link.type == "wifi" then devices[#devices + 1] = device(d) end end
  for _, o in ipairs(arr(doc.offline)) do
    offline[#offline + 1] = { mac = o.mac, last = o.last_seen, name = o.name, ip = o.ip4, blocked = o.blocked or false, md = md(o.mdns) }
  end
  local h = doc.history or {}
  local tot = {}
  for _, k in ipairs({ "h1", "d1", "w1", "m1" }) do
    local v = (h.totals or {})[k]
    if v then tot[k] = { rx = v.rx_bytes, tx = v.tx_bytes, w = v.wifi_bytes, span = v.span_s } end
  end
  local function series(s) s = s or {}; return { d = s.d, u = s.u, w = s.w, c = s.c } end
  local rh = (doc.wifi_health or {}).retry_hist or {}
  local dn, dt = doc.dns or {}, (doc.dns or {}).today or {}
  local s = doc.sync or {}
  local sync = s.on and { on = true, queued = s.queued, last_ok = s.last_ok, err = s.err } or { on = false }
  local a = doc.adblock or {}
  local adblock = { on = a.on or false, count = a.count or 0, updated = a.updated, busy = a.busy or false, msg = a.msg, allow = a.allow or {},
                    today = a.blocked_today or 0, top = a.top or {} }

  local state = {
    v = 1, ts = doc.ts,
    router = { model = r.model, fw = r.firmware, ssh = ssh((doc.vendor or {}).ssh_guard), soc = r.soc, uptime = r.uptime_s,
               cpu = r.cpu_pct, mem_total = kb(r.mem_total_bytes), mem_avail = kb(r.mem_avail_bytes), load = r.load1 and string.format("%.2f", r.load1),
               conntrack = c.count or 0, conntrack_max = c.max or 0, lan_ip = lan_ip,
               cpu_hist = r.cpu_hist, mem_hist = r.mem_hist, flash = df(storage(r, "data")), ramdisk = df(storage(r, "run")),
               nd = { collector_kb = kb(self.collector_rss_bytes), httpd_kb = kb(self.httpd_rss_bytes), data_kb = kb(self.data_bytes), tmp_kb = kb(self.run_bytes) } },
    wan = { ifname = w.ifname, ip = w.ip4, peer = w.peer,
            down = w.down_bps, up = w.up_bps, today_rx = w.today_rx_bytes, today_tx = w.today_tx_bytes,
            spark = w.spark_down_mbps, lat = lat },
    radios = radios,
    hist = { h1 = series(h.h1), d1 = series(h.d1), w1 = series(h.w1), m1 = series(h.m1), tot = tot },
    devices = devices, offline = offline,
    retry = { ["5"] = rh["5"], ["2.4"] = rh["2.4"] },
    dns = { today = dt.queries, cached = dt.cached, fwd = dt.forwarded, fail = dt.failed, apps = dn.apps,
            logging = dn.logging },
    feed = doc.feed,
    sync = sync,
    adblock = adblock,
    days = doc.days,
    events = doc.events,
  }
  return state
end

return M
