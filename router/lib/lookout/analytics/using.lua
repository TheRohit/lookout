-- analytics/using: the conntrack scan. Per device: the top flows (state.devices[].flows), the
-- live connections feed, and "using now" (open connections per app / site, new ones since
-- the last scan, a P2P guess); destinations per device for the data map (geo.lua).
-- Connections come from the flows probe (L.probes.flows: flows_p:scan / limits, plan section 4).
-- Public:
--   init(L)
--   ct                      { seen, feed, byip, count, max, using, dl }
--   scan(v6map)             one conntrack pass (v6map: IPv6 address -> device key: its IPv4
--                           address, or its MAC when it has none, lans.lua)
-- A device's source address is on the LAN (cfg.lan4), or, on a router that reads every network it
-- serves (lookoutd: L.lanip, lans.lua), on one of those; a destination on any of them is not the
-- internet (traffic between two of its networks).
--   now_for(ip, t)          -> ua, cu: the "using now" list of one device (apps by open
--                           connections, then recent lookups) and its raw connection summary
-- Byte deltas (phase 8): per internet-bound flow, the growth of its conntrack byte counters since
-- the previous scan. Their sum goes to analytics/coverage.lua (how much of the WAN traffic the
-- counters see); per device and per app they are kept in ct.dbytes / ct.appbytes for the last
-- scan (ct.dt seconds), used only when coverage says the counters are usable.
--   ct.dbytes[ip] = { up, down }   bytes since the last scan (up = original direction)
--   ct.appbytes[ip] = { [app] = bytes }
local sys = require "lookout.sys"
local U = require "lookout.util"
local Q = require "lookout.sync.queue"
local A = require "lookout.analytics.apps"
local LANS = require "lookout.lans"
local DNS = require "lookout.analytics.dnsstate"
local COV = require "lookout.analytics.coverage"
local ring, now = U.ring, sys.now
local dns = DNS.dns

local M = {}
local L, cfg, LAN4, F, MEASURE
function M.init(L_)
  L, cfg = L_, L_.cfg; LAN4 = cfg.lan4 or "^192%.168%."; F = L.probes.flows
  -- byte deltas are pointless where the profile says the counters are stale (hardware fast path)
  MEASURE = not (cfg.quirks and cfg.quirks.flow_bytes == false)
end

local ct = { seen = {}, feed = {}, byip = {}, count = 0, max = 0, using = {}, dbytes = {}, appbytes = {} }
M.ct = ct
local prev_out, prev_in, lastscan = nil, nil, nil   -- flow key -> out / in bytes at the previous scan
local resume, baseline = {}, {}
function M.resume(mac) resume[mac] = true end

function M.erase(keys)
  for _, k in ipairs({ "byip", "using", "dbytes", "appbytes", "dl" }) do
    if ct[k] then for key in pairs(keys) do ct[k][key] = nil end end
  end
  for i = #ct.feed, 1, -1 do if keys[ct.feed[i][2]] then table.remove(ct.feed, i) end end
end

local TOP_FLOWS = 20

local function ctscan(v6map)
  local byip, byip_min, byip_mini, seen, use, dls = {}, {}, {}, {}, {}, {}
  local now_out, now_in, dbytes, appb, total, acct = {}, {}, {}, {}, 0, false
  local offsets, aggregate, dcache = {}, {}, {}
  local lanip, privacy, lan_ip = L.lanip, L.privacy, cfg.lan_ip
  local ct_seen = ct.seen
  local had_seen = next(ct_seen) ~= nil
  local tstamp = math.floor(now())
  local n = F:scan(function(e)
    local proto, src, dst = e.proto, e.src, e.dst
    local sport_n, dport_n = e.sport, e.dport
    local bytes = (e.bytes_out or 0) + (e.bytes_in or 0)
    local dev = (src:match(LAN4) or (lanip and lanip(src))) and src or v6map[src]
    if dev and not dst:match(LAN4) and not v6map[dst] and not dst:match("^fe80") and not dst:match("^ff0") and dst ~= lan_ip and not (lanip and lanip(dst)) then
      local mac = LANS.mac(L, dev)
      local private = privacy and mac and privacy[mac]
      local resuming = mac and resume[mac]
      local key = proto .. src .. (sport_n or "") .. dst .. (dport_n or "")
      seen[key] = true
      local dc = dcache[dst]
      if not dc then
        local name = dns.name(dst) or dst
        local app = name ~= dst and A.appof(name) or nil
        local site = (not app and name ~= dst) and (name:match("([^%.]+%.[^%.]+)$") or name) or nil
        dc = { name, app, site, { dst, app or site or dst, app } }
        dcache[dst] = dc
      end
      local name, app, site = dc[1], dc[2], dc[3]
      -- byte growth since the last scan (flows new since then count from zero)
      if MEASURE and (e.bytes_out or e.bytes_in) then
        acct = true
        local bo, bi = e.bytes_out or 0, e.bytes_in or 0
        now_out[key], now_in[key] = bo, bi
        if prev_out then
          local po, pi = prev_out[key], prev_in[key]
          local du, dd = bo - (po or 0), bi - (pi or 0)
          if du < 0 or dd < 0 then du, dd = bo, bi end   -- a reused tuple: a new flow
          if du + dd > 0 then
            total = total + du + dd
            local db = dbytes[dev]; if not db then db = { up = 0, down = 0 }; dbytes[dev] = db end
            db.up, db.down = db.up + du, db.down + dd
            if app then
              if resuming then aggregate[app] = (aggregate[app] or 0) + du + dd
              else local ab = appb[dev]; if not ab then ab = {}; appb[dev] = ab end; ab[app] = (ab[app] or 0) + du + dd end
            end
          end
        end
      end
      if private or resuming then offsets[key] = bytes; return end
      local base = baseline[key]
      if base and bytes >= base then offsets[key], bytes = base, bytes - base end
      local dp = dport_n or 0
      -- Bounded top-20 flows per device: avoid allocating tables for rejected flows and O(N log N) sorts
      local t = byip[dev]
      if not t then
        byip[dev] = { { name, proto, dp, bytes, app } }
      elseif #t < TOP_FLOWS then
        local idx = #t + 1
        t[idx] = { name, proto, dp, bytes, app }
        if idx == TOP_FLOWS then
          local mb, mi = t[1][4], 1
          for i = 2, TOP_FLOWS do
            if t[i][4] < mb then mb, mi = t[i][4], i end
          end
          byip_min[dev], byip_mini[dev] = mb, mi
        end
      elseif bytes > byip_min[dev] then
        local mi = byip_mini[dev]
        local slot = t[mi]
        slot[1], slot[2], slot[3], slot[4], slot[5] = name, proto, dp, bytes, app
        local mb = slot[4]
        for i = 1, TOP_FLOWS do
          if t[i][4] < mb then mb, mi = t[i][4], i end
        end
        byip_min[dev], byip_mini[dev] = mb, mi
      end
      -- "using now": open connections per app / site. Byte counters can't be used: the
      -- Realtek hardware fast path forwards most packets without updating conntrack.
      if dp ~= 53 and dp ~= 123 then
        local u = use[dev]; if not u then u = { apps = {}, sites = {}, ips = 0, sp = {}, nb = {} }; use[dev] = u end
        if app and not ct_seen[key] then u.nb[app] = (u.nb[app] or 0) + 1 end  -- new since the last scan
        local dl = dls[dev]; if not dl then dl = {}; dls[dev] = dl end    -- for the data map
        dl[#dl + 1] = dc[4]
        if app then u.apps[app] = (u.apps[app] or 0) + 1
        elseif site then u.sites[site] = (u.sites[site] or 0) + 1
        else u.ips = u.ips + 1; if sport_n then u.sp[sport_n] = (u.sp[sport_n] or 0) + 1 end end
      end
      if had_seen and not ct_seen[key] then
        ring(ct.feed, { tstamp, dev, name, proto, dp, bytes }, 80)
        Q.uprow("flows", tstamp, mac, mac == dev and src or dev, name, proto, dp, bytes)
      end
    end
  end)
  if not n then return end
  baseline, resume = offsets, {}
  local tnow = now()
  if prev_out then COV.flows(total, acct) end
  ct.dt = lastscan and (tnow - lastscan) or nil
  ct.dbytes, ct.appbytes = prev_out and dbytes or {}, prev_out and appb or {}
  ct.aggregate_appbytes = aggregate
  if MEASURE then prev_out, prev_in, lastscan = now_out, now_in, tnow end
  for _, t in pairs(byip) do
    table.sort(t, function(a, b) return a[4] > b[4] end)
  end
  local function top(m, k) local l = {}; for x, c in pairs(m) do l[#l + 1] = { x, c } end
    table.sort(l, function(a, b) return a[2] > b[2] end); while #l > k do table.remove(l) end; return l end
  local using = {}
  for dev, u in pairs(use) do
    local sp, spn = nil, 0; for p, c in pairs(u.sp) do if c > spn then sp, spn = p, c end end
    using[dev] = { apps = top(u.apps, 12), sites = top(u.sites, 6), ips = u.ips, p2p = spn >= 15 and { tonumber(sp), spn } or nil, nb = u.nb }
  end
  ct.byip, ct.seen, ct.count, ct.using, ct.dl = byip, seen, n, using, dls
  ct.max = (F:limits() or {}).max or 0
end
M.scan = ctscan

-- using now: apps with open connections, then apps looked up in the last 10 minutes
-- lookups with no connection go last; [4] = 1 when they were only background check-ins
function M.now_for(ip, t)
  local cu, rec, ua, useen = ip and ct.using[ip] or {}, ip and dns.recent[ip] or {}, {}, {}
  local recf = ip and dns.recentfg[ip] or {}
  for _, a in ipairs(cu.apps or {}) do ua[#ua + 1] = { a[1], a[2], math.floor(t), 0 }; useen[a[1]] = true end
  for app, ts in pairs(recf) do if t - ts > 600 then recf[app] = nil end end
  for app, ts in pairs(rec) do
    if t - ts > 600 then rec[app] = nil
    elseif not useen[app] then ua[#ua + 1] = { app, 0, math.floor(recf[app] or ts), recf[app] and 0 or 1 } end
  end
  table.sort(ua, function(a, b2) if a[2] ~= b2[2] then return a[2] > b2[2] end; return a[3] > b2[3] end)
  return ua, cu
end

return M
