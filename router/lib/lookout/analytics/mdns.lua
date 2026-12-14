-- analytics/mdns: mDNS discovery. The router never hears the LAN's multicast chatter, so every
-- 15 min it asks once with the "unicast reply" bit set; devices answer straight to this socket
-- with their friendly name, model and services (AirPlay, Google Cast, HomeKit, IPP...).
-- Answers are read defensively: names, records and TXT strings are bounded, a truncated or
-- malformed one ends that packet instead of the collector, and a TXT key only counts for the
-- service it arrived with (a printer's "ty" is not a TV's model; RAOP's "md" is a mode list,
-- not a model). Identity evidence is ranked, so the exact model from AirPlay/device-info beats a
-- generic Cast/HomeKit "md" whatever order the answers arrive in.
-- Public:
--   init(L)
--   state                  { byip = { ip -> entry }, last = ts of the last query, sock }
--   tick(t)                read answers, ask again every 15 min (touch data/mdns.off to stop)
--   info(ip[, mac])        { n, m, mf, s, category? } for state.devices[].md, or nil; a known mac that is
--                          not the entry's drops it (an address handed to another device)
--   parse(packet, ip)      one answer; dnsname(packet, i) -> name, next index
local sys = require "lookout.sys"
local readf = sys.readf

local M = {}
local cfg, DATA
function M.init(L) cfg = L.cfg; DATA = cfg.data_dir end

local MDNS_SVC = { airplay = "_airplay._tcp.local", raop = "_raop._tcp.local", cast = "_googlecast._tcp.local",
  companion = "_companion-link._tcp.local", homekit = "_hap._tcp.local", spotify = "_spotify-connect._tcp.local",
  info = "_device-info._tcp.local", printer = "_ipp._tcp.local", firetv = "_amzn-wplay._tcp.local",
  androidtv = "_androidtvremote2._tcp.local" }
-- asked for above; matched (PTR/SRV/TXT owner names) by this, which also knows the services this
-- box does not ask about: a printer that advertises IPPS alongside IPP is named the same way
local SVC_NAME = {}
for k, v in pairs(MDNS_SVC) do SVC_NAME[k] = v end
SVC_NAME.ipps = "_ipps._tcp.local"
local SVC_OF = {}
for k, v in pairs(SVC_NAME) do SVC_OF[v] = k end

-- Each service defines its own TXT keys. Higher rank wins; a fresh announcement
-- of the same field can update it (for instance, after a speaker is renamed).
local TXT = {
  airplay = { model = { "m", 100 }, am = { "m", 92 }, manufacturer = { "mf", 100 }, mf = { "mf", 100 } },
  info = { model = { "m", 95 }, manufacturer = { "mf", 95 } },
  raop = { model = { "m", 96 }, am = { "m", 90 }, manufacturer = { "mf", 100 }, mf = { "mf", 100 } },
  cast = { fn = { "n", 100 }, md = { "m", 60 }, mf = { "mf", 95 }, manufacturer = { "mf", 95 } },
  homekit = { md = { "m", 50 }, mf = { "mf", 90 }, manufacturer = { "mf", 90 } },
  companion = { model = { "m", 70 }, am = { "m", 66 }, manufacturer = { "mf", 90 }, mf = { "mf", 90 } },
  printer = { usb_mdl = { "m", 80 }, product = { "m", 76 }, ty = { "m", 70 }, md = { "m", 64 },
              usb_mfg = { "mf", 85 }, mf = { "mf", 80 }, manufacturer = { "mf", 80 } },
}
TXT.ipps = TXT.printer
-- Only accept unambiguous fields from other services. Short keys like md and
-- fn have different meanings on different services.
local GENERIC = { model = { "m", 40 }, manufacturer = { "mf", 40 } }
local clean = require("lookout.peers").clean_text
local mdns = { byip = {}, last = -1e9 }

local function svc_of(n)
  local owner = n:lower()
  return SVC_OF[owner] or SVC_OF[owner:match("%.(_[^.]+%._tcp%.local)$")]
end

local function dnsname(d, i)
  local parts, ret, n = {}, nil, 0
  for _ = 1, 40 do
    local l = d:byte(i)
    if not l then return nil, #d + 1 end
    if l == 0 then return table.concat(parts, "."), ret or i + 1 end
    if l >= 192 then
      if i == #d then return nil, i + 1 end
      local o = (l - 192) * 256 + d:byte(i + 1) + 1
      ret = ret or i + 2
      if o > #d or o >= i then return nil, ret end  -- pointers only go backwards; anything else is junk
      i = o
    else
      if l > 63 or i + l > #d then return nil, ret or #d + 1 end  -- not a label, or past the end
      n = n + l + 1
      if n > 255 then return nil, ret or i end
      parts[#parts + 1] = d:sub(i + 1, i + l); i = i + 1 + l
    end
  end
  return nil, ret or i  -- too many labels or a compression cycle
end

-- the strings of a TXT record, within its declared length and the packet: at most 64
local function txts(d, rd, rl)
  local out, k, last = {}, rd, math.min(rd + rl, #d + 1)
  for _ = 1, 64 do
    if k >= last then break end
    local l = d:byte(k)
    if not l or l == 0 or k + l >= last then break end  -- end of the record, or a string that does not fit
    out[#out + 1] = d:sub(k + 1, k + l)
    k = k + 1 + l
  end
  return out
end

-- keep the strongest value for a field (n: friendly name, m: model, mf: maker)
local function put(e, f, rank, val, scope, owner)
  local cur = e.c[f]
  local item = { rank = rank, value = val, owner = owner, scope = scope }
  if not cur or rank >= cur.rank then e.c[f] = item end
  -- Keep a maker per recognised service, never an unbounded table of instance names.
  if f == "mf" then
    local key = scope or "other"
    if not e.makers[key] or rank >= e.makers[key].rank then e.makers[key] = item end
  end
end

local function mdns_parse(d, ip)
  if #d < 12 or d:byte(3) < 128 then return end
  local function u16(i) return (d:byte(i) or 0) * 256 + (d:byte(i + 1) or 0) end
  local i, nrr = 13, math.min(u16(7) + u16(9) + u16(11), 80)
  if u16(5) > 16 then return end
  for _ = 1, u16(5) do
    local question, j = dnsname(d, i)
    if not question or j + 4 > #d + 1 then return end
    i = j + 4
  end
  local e = mdns.byip[ip] or { s = {}, nm = {}, c = {}, makers = {} }
  for _ = 1, nrr do
    local nm, j = dnsname(d, i)
    if not nm or j + 10 > #d + 1 then break end
    local ty, rl, rd = u16(j), u16(j + 8), j + 10
    local nx = rd + rl
    if nx <= i or nx > #d + 1 then break end  -- truncated, or a record that would not move us on
    local k = svc_of(nm)
    if ty == 12 then  -- PTR: service -> instance
      local inst, last = dnsname(d, rd)
      if k and inst and last == nx and svc_of(inst) == k and #inst > #SVC_NAME[k] + 1 then
        e.s[k] = true
        local n = clean(inst:sub(1, #inst - #SVC_NAME[k] - 1), 48)
        if n then e.nm[k] = n end
      end
    elseif ty == 16 or ty == 33 then
      if k then e.s[k] = true end
      if ty == 16 then
        local keys = TXT[k] or GENERIC
        for _, entry in ipairs(txts(d, rd, rl)) do
          local key, val = entry:match("^([^=]+)=(.*)$")
          key = key and key:lower()
          local spec = keys[key]
          if k == "homekit" and key == "ci" and #nm > #MDNS_SVC.homekit + 1 and val:match("^[1-9]%d?$") then
            put(e, "category", 1, tonumber(val), k, nm:lower())
          elseif spec then
            if key == "product" then val = val:gsub("^%((.*)%)$", "%1") end
            val = clean(val, spec[1] == "mf" and 32 or 48)
            if val then put(e, spec[1], spec[2], val, k, nm:lower()) end
          end
        end
      end
    end
    i = nx
  end
  if next(e.s) or next(e.c) or next(e.nm) then e.ts = sys.time(); mdns.byip[ip] = e end
end

local function mdns_tick(t)
  if not mdns.sock then
    local s = sys.udp()
    if not s or not s:bind(cfg.lan_ip, 0) then mdns.last = t; return end
    s:setblocking(false); mdns.sock = s
  end
  for _ = 1, 60 do
    local d, ip = mdns.sock:recvfrom(9000)
    if not d then break end
    if ip and ip:match("^%d+%.%d+%.%d+%.%d+$") then pcall(mdns_parse, d, ip) end
  end
  if t - mdns.last >= 900 then
    mdns.last = t
    local function name(n) local o = {}; for part in n:gmatch("[^%.]+") do o[#o + 1] = string.char(#part) .. part end; return table.concat(o) .. "\0" end
    local q, n = {}, 0
    for _, svc in pairs(MDNS_SVC) do q[#q + 1] = name(svc) .. "\0\12\128\1"; n = n + 1 end  -- PTR, class IN + unicast bit
    -- touch data/mdns.off to stop asking (devices keep the names they already gave)
    if not readf(DATA .. "/mdns.off") then
      mdns.sock:sendto("\0\0\0\0\0" .. string.char(n) .. "\0\0\0\0\0\0" .. table.concat(q), "224.0.0.251", 5353)
    end
    for ip, e in pairs(mdns.byip) do if sys.time() - e.ts > 86400 then mdns.byip[ip] = nil end end
  end
end

local function mdns_info(ip, mac)
  local e = ip and mdns.byip[ip]
  if not e then return nil end
  -- Do not carry old evidence across a DHCP address handover.
  if mac then
    if e.mac and e.mac ~= mac then mdns.byip[ip] = nil; return nil end
    e.mac = mac
  end
  local s = {}
  for k in pairs(e.s) do s[#s + 1] = k end
  table.sort(s)
  -- Spotify Connect instance names are often IDs like "SpZc-528CC6", so they never name a device
  local n = e.c.n and e.c.n.value or e.nm.airplay or e.nm.companion or e.nm.info or e.nm.homekit
    or e.nm.printer or e.nm.ipps
  if not n and e.nm.raop then n = e.nm.raop:match("@(.+)$") end
  -- A second service can be software running on the device. Do not combine
  -- its vendor with an unrelated model (for example, Google Mac16,12).
  local model, maker = e.c.m, e.c.mf
  if model then
    maker = e.makers[model.scope or "other"]
    if maker and maker.owner ~= model.owner then maker = nil end
  end
  local category = e.c.category
  if category and model and model.scope == "homekit" and model.owner ~= category.owner then category = nil end
  return { n = n, m = model and model.value, mf = maker and maker.value, s = s,
           category = category and category.value }
end
M.SVC, M.state, M.dnsname, M.parse, M.tick, M.info = MDNS_SVC, mdns, dnsname, mdns_parse, mdns_tick, mdns_info

return M
