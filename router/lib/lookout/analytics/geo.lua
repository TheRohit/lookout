-- analytics/geo: "Where your data goes". geo.bin (dev/build-geodb.py) maps an address to a
-- registry country and, for a curated list, the network that owns it; step() splits each
-- device's bytes over the servers it has open and adds them up per country / owner / app.
-- Where a server really is comes from geoprobe.lua.
-- Public:
--   init(L)
--   geoinit()              load geo.bin (LKGEO1, or NDGEO1 from before the rename)
--   where(ip) -> cc, owner pfx(ip) -> /24 or /48 key
--   step(t)                after each conntrack scan (uses insights.q.gb, the bytes per device)
--   wadd(G, ...) wfix(G)   bytes waiting for a server to be placed, moved once it is
local sys = require "lookout.sys"
local I = require "lookout.analytics.insights"
local GP = require "lookout.analytics.geoprobe"
local DNS = require "lookout.analytics.dnsstate"
local US = require "lookout.analytics.using"
local dns, ct = DNS.dns, US.ct

local M = {}
local L, cfg, BASE, INS, insq
function M.init(L_) L, cfg = L_, L_.cfg; BASE = cfg.base; INS, insq = I.INS, I.q end

-- "Where your data goes". geo.bin (dev/build-geodb.py, DB-IP Lite + iptoasn) maps an address to
-- a country and, for a curated list, the network that owns it. Each device's bytes in an
-- interval (from the Wi-Fi counters; per-connection bytes are not counted by the hardware
-- fast path) are split evenly across the services it has open, then evenly across each
-- service's connections, so 100 idle tabs to one site weigh no more than one stream.
-- Per day: geo = { v = 2, c = {cc=bytes}, o = {owner=bytes}, ca = {cc={app=bytes}}, dg = {mac={c,o}},
--   sr = {how placed=bytes}, ai = bytes served from inside the ISP (cfg.isp_org) };
-- INS.now holds the same for the last interval only.
function M.geoinit()
  local f = sys.open(BASE .. "/geo.bin", "rb"); if not f then return end
  local s = f:read("*a"); f:close()
  local magic = s:sub(1, 7)
  if magic ~= "LKGEO1\n" and magic ~= "NDGEO1\n" then return end   -- NDGEO1: files built before the rename
  local function u16(o) local a, b = s:byte(o, o + 1); return a * 256 + b end
  local function u32(o) local a, b, c, d = s:byte(o, o + 3); return ((a * 256 + b) * 256 + c) * 256 + d end
  local o, g = 8, { s = s, cc = {}, org = {}, sec = {}, cache = {}, nc = 0 }
  local n = u16(o); o = o + 2
  for i = 0, n - 1 do g.cc[i] = s:sub(o + i * 2, o + i * 2 + 1) end; o = o + n * 2
  n = u16(o); o = o + 2
  for i = 0, n - 1 do local l = s:byte(o); g.org[i] = s:sub(o + 1, o + l); o = o + 1 + l end
  for k = 1, 4 do
    local w = k <= 2 and 4 or 8
    n = u32(o); o = o + 4
    g.sec[k] = { n = n, st = o, w = w, va = o + n * w }; o = o + n * w + n
  end
  g.u32 = u32; insq.geo = g
end
-- last start <= (hi, lo) in section k; returns the value byte
function M.gfind(k, hi, lo)
  local g = insq.geo; local x = g.sec[k]; local u32, a, b = g.u32, 1, x.n
  if b < 1 then return 0 end
  while a < b do
    local m = math.floor((a + b + 1) / 2); local p = x.st + (m - 1) * x.w
    local h = u32(p); local le = h < hi or (h == hi and (x.w == 4 or u32(p + 4) <= lo))
    if le then a = m else b = m - 1 end
  end
  local p = x.st + (a - 1) * x.w; local h = u32(p)
  if h > hi or (h == hi and x.w == 8 and u32(p + 4) > lo) then return 0 end
  return g.s:byte(x.va + a - 1)
end
function M.where(ip)
  local g = insq.geo; local c = g.cache[ip]; if c then return c[1], c[2] end
  local cc, og
  local a, b, c3, d = ip:match("^(%d+)%.(%d+)%.(%d+)%.(%d+)$")
  if a then
    local v = ((tonumber(a) * 256 + tonumber(b)) * 256 + tonumber(c3)) * 256 + tonumber(d)
    cc, og = M.gfind(1, v, 0), M.gfind(2, v, 0)
  elseif #ip == 39 then
    -- 16-bit halves: this Lua's tonumber(x, 16) saturates above 2^31
    local h1, h2, h3, h4 = tonumber(ip:sub(1, 4), 16), tonumber(ip:sub(6, 9), 16), tonumber(ip:sub(11, 14), 16), tonumber(ip:sub(16, 19), 16)
    if not (h1 and h2 and h3 and h4) then return nil end
    local hi, lo = h1 * 65536 + h2, h3 * 65536 + h4
    cc, og = M.gfind(3, hi, lo), M.gfind(4, hi, lo)
  else return nil end
  cc, og = g.cc[cc] or "--", g.org[og] or ""
  if g.nc > 20000 then g.cache, g.nc = {}, 0 end
  g.cache[ip] = { cc, og }; g.nc = g.nc + 1
  return cc, og
end
function M.pfx(ip) return ip:match("^(%d+%.%d+%.%d+)%.") or ip:sub(1, 14) end
-- Traffic counted while its server was still unchecked goes to "Couldn't place" (?M). G.w keeps,
-- per server prefix, how much that was (in total, per device and per app) so that once the server
-- is placed the bytes move to the right country. Today only, at most 300 servers.
function M.wadd(G, pf, og, mac, app, v)
  local W = G.w; if not W then W = {}; G.w = W end
  local w = W[pf]
  if not w then
    if (insq.wcount or 0) >= 300 then return end
    w = { o = og, b = 0, d = {}, a = {} }; W[pf] = w; insq.wcount = (insq.wcount or 0) + 1
  end
  w.b = w.b + v; w.d[mac] = (w.d[mac] or 0) + v
  if app then w.a[app] = (w.a[app] or 0) + v end
end
function M.wfix(G)
  local W = G.w; if not W then insq.wcount = 0; return end
  local function mv(mf, kf, mt, kt, v)
    if not mf or not mt then return end
    local x = (mf[kf] or 0) - v; mf[kf] = x > 0.5 and x or nil; mt[kt] = (mt[kt] or 0) + v
  end
  local n = 0
  for pf, w in pairs(W) do
    local e = insq.pr[pf]
    if e and e.cc then
      local cc, b, air = e.cc, w.b or 0, w.o == cfg.isp_org and e.cc == insq.home
      mv(G.c, "?M", G.c, cc, b); mv(G.sr, "wait", G.sr, e.src, b)
      if air then G.ai = (G.ai or 0) + b end
      for mac, v in pairs(w.d or {}) do local dg = G.dg[mac]
        if dg then mv(dg.c, "?M", dg.c, cc, v); if air then dg.ai = (dg.ai or 0) + v end end end
      local from = G.ca["?M"]
      if from then
        G.ca[cc] = G.ca[cc] or {}
        for app, v in pairs(w.a or {}) do mv(from, app, G.ca[cc], app, v) end
        if next(from) == nil then G.ca["?M"] = nil end
      end
      W[pf] = nil
    else n = n + 1 end
  end
  insq.wcount = n
end
function M.step(t)
  local b = insq.gb; insq.gb = nil
  if not insq.geo or not b or not ct.dl then return end
  local d = I.day(t)
  local G = d.geo; if not G or G.v ~= 2 then G = { v = 2, c = {}, o = {}, ca = {}, dg = {}, sr = {} }; d.geo = G end
  local N = { c = {}, o = {}, ca = {}, dg = {}, sr = {}, t = math.floor(t) }
  local function add(m, k, v) m[k] = (m[k] or 0) + v end
  local tp, tx = {}, {}
  for mac, n in pairs(b) do
    local l = n >= 1000 and ct.dl[L.mac2ip[mac] or ""]
    if l and #l > 0 then
      local grp, ng = {}, 0
      for _, x in ipairs(l) do local q = grp[x[2]]; if not q then q = {}; grp[x[2]] = q; ng = ng + 1 end; q[#q + 1] = x end
      local dg = G.dg[mac] or { c = {}, o = {} }; G.dg[mac] = dg
      local ng2 = N.dg[mac] or { c = {}, o = {} }; N.dg[mac] = ng2
      for _, q in pairs(grp) do
        local share = n / ng / #q
        for _, x in ipairs(q) do
          local cc, og = M.where(x[1])
          if cc then
            local pf = M.pfx(x[1]); local pb = insq.pb[pf]
            if pb then pb[2] = pb[2] + share; pb[3] = t else insq.pb[pf] = { x[1], share, t }; insq.npb = insq.npb + 1 end
            local src; cc, src = GP.place(pf, cc, og)
            tp[pf] = (tp[pf] or 0) + share; if not tx[pf] or x[3] then tx[pf] = x end
            add(G.sr, src, share); add(N.sr, src, share)
            if src == "wait" then M.wadd(G, pf, og, mac, x[3], share) end
            if og == cfg.isp_org and cc == insq.home then add(G, "ai", share); add(N, "ai", share); add(dg, "ai", share); add(ng2, "ai", share) end
            og = og ~= "" and og or "~"
            add(G.c, cc, share); add(G.o, og, share); add(dg.c, cc, share); add(dg.o, og, share)
            add(N.c, cc, share); add(N.o, og, share); add(ng2.c, cc, share); add(ng2.o, og, share)
            if x[3] then
              local ca = G.ca[cc] or {}; G.ca[cc] = ca; add(ca, x[3], share)
              local cn = N.ca[cc] or {}; N.ca[cc] = cn; add(cn, x[3], share)
            end
          end
        end
      end
    end
  end
  M.wfix(G)
  local function rnd(m) for k, v in pairs(m) do if type(v) == "table" then rnd(v) elseif type(v) == "number" and k ~= "t" and k ~= "v" then m[k] = math.floor(v + 0.5) end end end
  -- the busiest servers right now, with how each was placed, so the page can show its work
  local l = {}; for pf, v in pairs(tp) do l[#l + 1] = { pf, v } end
  table.sort(l, function(a, c) return a[2] > c[2] end)
  N.top = {}
  for x = 1, math.min(12, #l) do
    local pf, e, y = l[x][1], insq.pr[l[x][1]], tx[l[x][1]]
    local reg, og = M.where(y[1])
    local cc, src = GP.place(pf, reg or "--", og or "")
    N.top[x] = { d = dns.name(y[1]) or y[1], a = y[3], s = l[x][2], cc = cc, h = src, ms = e and e.mm and math.floor(e.mm * 10 + .5) / 10,
      k = e and (e.hcc and e.hcode or e.rcc and e.rcode) or nil, o = og ~= "" and og or nil }
  end
  rnd(G); rnd(N)
  INS.now = N
end
M.geostep = M.step

return M
