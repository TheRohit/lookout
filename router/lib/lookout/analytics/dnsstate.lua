-- analytics/dnsstate: what the DNS log says. Per-IP lookups (decaying), the address -> name map
-- that names conntrack destinations, apps looked up recently ("using now"), today's counters
-- and the per-day domain lists. Events come from the DNS probe (L.probes.dns: poll / seed).
-- Public:
--   init(L)
--   dns                     the state table: byip, apps, ip2dom/old (two generations), lastq,
--                           recent/recentfg (ip -> app -> ts), cn/cnip (CNAME chain)
--   dns.put(name, answer)   one answer line; dns.name(ip) -> name or nil
--   read()                  new log lines since the last call (every tick)
--   seed()                  at startup: learn addresses from the existing log without counting
--   decay()                 ~37 min half-life for the per-IP and per-app counts
local sys = require "lookout.sys"
local U = require "lookout.util"
local Q = require "lookout.sync.queue"
local A = require "lookout.analytics.apps"
local LANS = require "lookout.lans"
local Days = require "lookout.analytics.days"
local full6, now = U.full6, sys.now
local floor = math.floor
local appof, background = A.appof, A.background
local lans_mac, daydev = LANS.mac, Days.daydev
local uprow = Q.uprow

local M = {}
local L, P, D, activity
local poll_mtime, poll_ino, ag_last_mono
local SAMPLE_S, SILENT_S = 30, 120
function M.init(L_)
  L, P = L_, L_.P; D = L.probes.dns
  poll_mtime, poll_ino, ag_last_mono = nil, nil, nil
  activity = { last_query = sys.time(), rises = 0 }
end

local dns = { off = 0, byip = {}, ip_owner = {}, byclient_ipdom = {}, tx = {}, ntx = 0, apps = {}, ip2dom = {}, old = {}, ndom = 0, lastq = {}, nlq = 0, recent = {}, recentfg = {}, cn = nil, cnip = false,
              -- apps that keep connections open in the background; they never count as time in apps
              sys = A.SYSTEM }
M.dns = dns
function M.erase(keys)
  for key in pairs(keys) do
    dns.byip[key], dns.ip_owner[key], dns.byclient_ipdom[key], dns.recent[key], dns.recentfg[key] = nil, nil, nil, nil, nil
  end
  for dom, key in pairs(dns.lastq) do
    if keys[key] then dns.lastq[dom] = nil; dns.nlq = dns.nlq - 1 end
  end
end

local function tx_key(e)
  if e and e.id and e.client and e.sport then
    return tostring(e.id) .. "|" .. tostring(e.client) .. "|" .. tostring(e.sport)
  end
  return nil
end

local function tx_put(k, rec)
  if not k then return end
  if not dns.tx[k] then
    dns.ntx = dns.ntx + 1
    if dns.ntx > 256 then
      local cut = (rec.ts or 0) - 30
      for oldk, oldv in pairs(dns.tx) do
        if not oldv or (oldv.ts or 0) < cut then dns.tx[oldk] = nil; dns.ntx = dns.ntx - 1 end
      end
      if dns.ntx > 384 then dns.tx = {}; dns.ntx = 0 end
    end
  end
  dns.tx[k] = rec
end

-- Record one dnsmasq answer/cname line, scoped strictly by (txid, client_ip, src_port) when available.
-- Never uses a shared global CNAME state across interleaved transactions or different clients!
function dns.put(d2, ans, ev)
  d2 = d2:lower()
  if ans == "NODATA" or ans == "NODATA-IPv4" or ans == "NODATA-IPv6" or ans == "NXDOMAIN" then return end
  local tk = tx_key(ev)
  local tx = tk and dns.tx[tk] or nil
  local cip = ev and ev.client or (tx and tx.client) or nil
  -- Skip HTTPS (type 65) / SVCB / PTR / TXT transactions so interleaved NODATA/HTTPS lines never clobber A/AAAA
  if tx and (tx.qtype == "HTTPS" or tx.qtype == "SVCB" or tx.qtype == "PTR" or tx.qtype == "TXT") then return end
  if ans == "<CNAME>" then
    if tk then
      if tx and not tx.cname then tx.cname = d2 end
    else
      -- Plain log-queries (no txid/sport prefix) fallback: keep sequential CNAME chain
      if not dns.cn or dns.cnip then dns.cn = d2 end
      dns.cnip = false
    end
    return
  end
  local is6 = ans:find(":", 1, true) ~= nil
  if not is6 and not ans:match("^%d+%.%d+%.%d+%.%d+$") then return end
  if is6 then ans = full6(ans) end
  local name = tk and ((tx and tx.cname) or d2) or (dns.cn or d2)
  if not tk then dns.cnip = dns.cn ~= nil end
  local tsec = (ev and ev.ts) or sys.time()
  -- 1. Client-scoped ip -> domain map (prevents cross-client CDN/IP misattribution!)
  if cip and cip ~= "" and cip ~= "127.0.0.1" and cip ~= "::1" and not cip:match("^127%.") then
    local cm = dns.byclient_ipdom[cip]
    if not cm then cm = {}; dns.byclient_ipdom[cip] = cm end
    cm[ans] = { name = name, ts = tsec }
  end
  -- 2. Bounded global fallback map (never let a system/unknown name overwrite an app name)
  local ip2dom = dns.ip2dom
  local had = ip2dom[ans] or dns.old[ans]
  if had and had ~= name then
    local a0 = appof(had)
    if a0 and not dns.sys[a0] then local a1 = appof(name); if not a1 or dns.sys[a1] then return end end
  end
  if not ip2dom[ans] then dns.ndom = dns.ndom + 1 end
  ip2dom[ans] = name
  if not sys.replay and dns.ndom > (sys.low_mem and 1500 or 3000) then
    dns.old, dns.ip2dom, dns.ndom = ip2dom, {}, 0
  end
end

function dns.name(ip, client_ip)
  if client_ip then
    local cm = dns.byclient_ipdom[client_ip]
    local ent = cm and cm[ip]
    if ent then
      if (sys.time() - (ent.ts or 0)) <= 3600 then return ent.name end
      cm[ip] = nil
    end
  end
  local n = dns.ip2dom[ip]; if n then return n, false end
  n = dns.old[ip]; if n then dns.ip2dom[ip] = n; dns.ndom = dns.ndom + 1 end; return n, false
end

-- one poll of the DNS probe (L.probes.dns: dns_p:poll() events, plan section 4)
local function dnsread(live_, force)
  -- AdGuard Home query log is HTTP + 50-entry JSON; poll on conntrack scan cadence
  -- (10 s active / 30 s idle, or forced right before a scan) instead of every 2 s tick.
  if not sys.replay and not force and D.SRC == "adguard" then
    local m = sys.mono()
    local cadence = live_ and 10 or 30
    if ag_last_mono and m >= ag_last_mono and m - ag_last_mono < cadence then return end
    ag_last_mono = m
  elseif not sys.replay and D.SRC == "adguard" then
    ag_last_mono = sys.mono()
  end
  -- Live dnsmasq log fast path: avoid open/seek/read/close when the log file has not changed
  local st
  if not sys.replay and D.SRC == "dnsmasq" and type(D.off) == "number" then
    local dm = package.loaded["lookout.probes.dns_dnsmasq"]
    local path = dm and dm.PATH
    if path then
      st = sys.stat(path)
      if not st then poll_mtime, poll_ino = nil, nil; return end
      if st.size == D.off and st.size <= 524288 and st.mtime == poll_mtime and st.ino == poll_ino then return end
    end
  end
  local evs = D:poll()
  if st then
    if D.off == 0 then poll_mtime, poll_ino = nil, nil
    else poll_mtime, poll_ino = st.mtime, st.ino end
  end
  local n = #evs
  if n == 0 then return end
  local perdom = L.perdom
  local today = P.today
  local k6, v6nb, privacy = L.v6key, L.v6nb, L.privacy
  local byip, d_apps, lastq, recent, recentfg = dns.byip, dns.apps, dns.lastq, dns.recent, dns.recentfg
  local tnow, tsec, tfloor
  for i = 1, n do
    local e = evs[i]
    local kind = e.kind
    if kind == "query" then
      if not tnow then tnow = now(); tsec = sys.time(); tfloor = floor(tnow) end
      activity.last_query, activity.rises, activity.since = tsec, 0, nil
      local tk = tx_key(e)
      if tk then tx_put(tk, { qtype = e.qtype, qname = e.name, client = e.client, ts = tsec }) end
      local dom, ip = e.name, e.client
      -- a device that asks over IPv6 counts under its own key (its IPv4 address, or its MAC when
      -- it has none): lookoutd's L.v6key, on a router that reads every network it serves
      if k6 and ip and ip:find(":", 1, true) then ip = k6[full6(ip)] or ip end
      if e.qtype == "A" and ip and dom ~= "localhost" and ip ~= "127.0.0.1" and ip ~= "::1" and not ip:match("^127%.") then
        local key = v6nb and v6nb[e.client]
        local raw_mac = lans_mac(L, ip) or lans_mac(L, key) or (key and privacy and privacy[tostring(key):lower()] and key)
        local mac = raw_mac and tostring(raw_mac):lower() or nil
        -- Guard against DHCP IP recycling: if an IP now belongs to a different MAC, wipe prior IP-keyed history!
        if mac and dns.ip_owner[ip] and dns.ip_owner[ip] ~= mac then
          dns.byip[ip], dns.byclient_ipdom[ip], dns.recent[ip], dns.recentfg[ip] = nil, nil, nil, nil
        end
        if mac then dns.ip_owner[ip] = mac end
        local private = privacy and mac and privacy[mac]
        if private then
          if lastq[dom] ~= nil then lastq[dom] = nil; dns.nlq = math.max(0, dns.nlq - 1) end
        else
          today.dns = today.dns + 1
          if lastq[dom] == nil then dns.nlq = dns.nlq + 1 end
          lastq[dom] = ip  -- who asked, for ad block counts
          local app = appof(dom)
          local t = byip[ip]
          if not t then t = {}; byip[ip] = t end
          t[dom] = (t[dom] or 0) + 1
          if app then  -- for "using now"
            local r = recent[ip]; if not r then r = {}; recent[ip] = r end; r[app] = tnow
            if not background(dom) then local rf = recentfg[ip]; if not rf then rf = {}; recentfg[ip] = rf end; rf[app] = tnow end
            local ak = "@" .. app; t[ak] = (t[ak] or 0) + 1
          end
          uprow("dns", tfloor, mac, mac == ip and e.client or ip, dom, app)
          if mac then
            local dd = daydev(mac); dd.q = dd.q + 1
            if perdom then   -- per-device site lists (cfg.per_device_domains)
              local ddom = dd.dom
              local dom_cap = sys.low_mem and 200 or 400
              if ddom[dom] then ddom[dom] = ddom[dom] + 1
              elseif dd.nd < dom_cap then ddom[dom] = 1; dd.nd = dd.nd + 1
              else ddom["(other)"] = (ddom["(other)"] or 0) + 1 end
            end
            if app then dd.app[app] = (dd.app[app] or 0) + 1 end
          end
          if app then
            local da = Days.DAY.apps
            da[app] = (da[app] or 0) + 1
            d_apps[app] = (d_apps[app] or 0) + 1
          end
        end
      end
    elseif kind == "blocked" then  -- answered from the ad block list
      local bd = e.name
      local day = Days.DAY
      today.blocked = (today.blocked or 0) + 1; day.blocked = (day.blocked or 0) + 1
      local bk = day.blk; if not bk then bk = {}; day.blk = bk end
      if bk[bd] then bk[bd] = bk[bd] + 1 elseif (day.nblk or 0) < 300 then bk[bd] = 1; day.nblk = (day.nblk or 0) + 1 end
      local mac = lans_mac(L, lastq[bd] or "")
      if mac and not (privacy and privacy[mac]) then local dd = daydev(mac); dd.blk = (dd.blk or 0) + 1 end
    elseif kind == "nodata" or kind == "nxdomain" then
      -- Ignore NODATA/NXDOMAIN replies completely so they never touch ip -> domain maps or CNAME chains
    elseif kind == "answer" or kind == "cname" or kind == "failed" then
      if e.cached then today.cached = today.cached + 1 end
      if kind == "failed" then today.fail = today.fail + 1 else dns.put(e.name, e.value, e) end
    else
      if not tx_key(e) then dns.cn = nil end
      if kind == "forwarded" then today.fwd = today.fwd + 1 end
    end
  end
  -- two generations, so a long stream whose address was learned an hour ago keeps its name
  local dom_max = sys.low_mem and 1500 or 3000
  local lq_max = sys.low_mem and 500 or 1000
  if dns.ndom > dom_max then dns.old = dns.ip2dom; dns.ip2dom = {}; dns.ndom = 0 end
  if dns.nlq > lq_max then dns.lastq = {}; dns.nlq = 0 end
end

function M.health(ctx)
  if not activity then return {} end
  local t, ds = ctx.t, ctx.dns_status
  if not t or not ds or ds.logging ~= true or not D or not D.activity then
    activity.last_query, activity.at, activity.total, activity.rises, activity.since = t or sys.time(), nil, nil, 0, nil
    return {}
  end
  local interval = D.activity_interval_s or SAMPLE_S
  if not activity.at or t < activity.at or t - activity.at >= interval then
    local ok, total = pcall(D.activity, D)
    if not ok or type(total) ~= "number" then total = nil end
    local elapsed = activity.at and t - activity.at
    if total and activity.total and elapsed >= interval and elapsed <= interval * 2 and total > activity.total then
      activity.rises = activity.rises + 1
    else
      activity.rises, activity.since = 0, nil
    end
    activity.at, activity.total = t, total
  end
  if activity.rises < 2 or t - activity.last_query < SILENT_S then return {} end
  activity.since = activity.since or t
  return { { id = "dns_silent", level = "warn", since = activity.since,
    text = "Devices are still looking up sites, but app and site activity stopped updating.", action = "setup:features" } }
end

-- on start, read the existing log only to learn which IP belongs to which name; counting it
-- again would double today's lookups, re-send rows to Turso and mark every app "just looked up"
local function dnsseed()
  poll_mtime, poll_ino = nil, nil
  local evs = D:seed()
  for i = 1, #evs do
    local e = evs[i]
    if e.kind == "query" then
      local tk = tx_key(e)
      if tk then tx_put(tk, { qtype = e.qtype, qname = e.name, client = e.client, ts = e.ts or sys.time() }) end
    elseif e.kind == "answer" or e.kind == "cname" then
      dns.put(e.name, e.value, e)
    elseif e.kind ~= "nodata" and e.kind ~= "nxdomain" and not tx_key(e) then
      dns.cn = nil
    end
  end
end

local function dnsdecay() -- ~37 min half-life so "recent" means roughly the last hour
  for ip, t in pairs(dns.byip) do
    local any = false
    for k, v in pairs(t) do v = v * 0.83; if v < 0.5 then t[k] = nil else t[k] = v; any = true end end
    if not any then dns.byip[ip] = nil end
  end
  for k, v in pairs(dns.apps) do v = v * 0.83; if v < 0.5 then dns.apps[k] = nil else dns.apps[k] = v end end
  -- "using now" keeps lookups for 10 minutes (using.now_for), but only prunes the devices it is
  -- asked about: wired devices and IPv6 clients would otherwise keep every app they ever used
  local t = now()
  for _, m in ipairs({ dns.recent, dns.recentfg }) do
    for ip, r in pairs(m) do
      for app, ts in pairs(r) do if t - ts > 600 then r[app] = nil end end
      if next(r) == nil then m[ip] = nil end
    end
  end
end
function M.stats()
  local nold, nbyip, nbyip_k = 0, 0, 0
  for _ in pairs(dns.old) do nold = nold + 1 end
  for _, t in pairs(dns.byip) do nbyip = nbyip + 1; for _ in pairs(t) do nbyip_k = nbyip_k + 1 end end
  return { ip2dom = dns.ndom, old = nold, lastq = dns.nlq, byip = nbyip, byip_entries = nbyip_k }
end
M.read, M.seed, M.decay = dnsread, dnsseed, dnsdecay

return M
