-- roaming: a Wi-Fi device's moves between this router's radios and the access points that share
-- their devices (Round D of several access points). apfeed.lua decides who owns a device and calls
-- move() on an owner change and sample() for every owned device's signal; this module keeps:
--
--   * the moves of the last 24 h, at most MAX_MOVES per device, MAX_DEVICES devices and MAX_KEPT
--     in all, and today's counts (per device; per node in and out), in P.roam: saved with
--     hist.json on its cadence (no write of its own), so a restart of the collector keeps them;
--   * each device's signal in STEP (5 min) buckets, one series per node it was on: 24 h for a
--     device that moved in the last 24 h (at most SIG_DEVICES of them, the latest movers), PRE_N
--     buckets (2 h, in memory only) for the others, so a first move still shows where it came from.
--     A series is run-length coded: a negative number is a bucket's reading (dBm), a positive one
--     that many buckets with no reading (on that node), and buckets no node has a reading in are
--     not kept at its head;
--   * the Logs lines (kind roam). A move undone or followed by another within BOUNCE_S is not logged
--     on its own: the run is one line when it settles ("switched between X and Y 4 times in 2 min,
--     then stayed on X"); a run still going after RUN_MAX_S is logged then ("... and is still
--     switching") and the next move starts another. At most EVENTS_HOUR lines a device an hour
--     (like nodes.lua): the next is one closing line, and when that hour is over a line says how
--     many moves were not logged and where it is now.
--
-- Clock: moves are counted by the router's own clock (the move's time comes from the association
-- time the access point reported, normalised on receipt); "today" is since local midnight on the
-- router. A router with no clock battery starts on an old time and jumps forward when NTP answers,
-- or steps back a little: nothing kept is reset by that. A day earlier than the one counted is
-- the clock being behind (the counts stay); a later one starts today's counts from the moves kept
-- with a time since its midnight. A signal bucket at or before a series' last is dropped; only a
-- forward gap longer than the series starts it again. Moves later than now + FUTURE_S go, but
-- only while the clock is not behind the day counted.
--
-- Public:
--   init(P, o)          P: hist.json's table (P.roam is created); o = { event(who, kind, text), name(node) -> text }
--   move(mac, ts, from, to, o, t)    o = { band, sig_to, sig_from }; ts: when it moved, t: now (wall)
--   sample(mac, node, dbm, t)        one reading of its signal on that node
--   tick(t)             each merge: closes finished buckets, logs settled runs, prunes; before sample()
--   moves(mac) -> { { ts, from, to, band, sig_to, sig_from } } | nil   the last 24 h, oldest first
--   today(mac) -> n | nil            its moves today (the same count summary() adds up)
--   series(mac) -> { step, t, len, nodes = { { id, v } } } | nil   v run-length coded (t: the last bucket's start)
--   summary(t, nodes) -> { since, moves, nodes = { { id, moves_in, moves_out } }, top = { ... } }
--   keep_nodes(ids)     ids = { [id] = true }: today's counts of any other node go (an access point removed)
--   state, reset()
local sys = require "lookout.sys"

local M = {}
M.KEEP_S = 86400          -- moves and the signal series are kept this long
M.MAX_MOVES = 50          -- moves kept per device
M.MAX_DEVICES = 512       -- devices whose moves are kept (and devices with a short series)
M.MAX_KEPT = 2048         -- moves kept in all (the oldest go first): bounds hist.json
M.STEP = 300              -- one signal bucket
M.SIG_N = 288             -- 24 h of buckets, for a device that moved
M.PRE_N = 24              -- 2 h, for one that has not
M.SIG_DEVICES = 64        -- devices with a 24-h series
M.SIG_NODES = 10          -- nodes in one device's series
M.BOUNCE_S = 60           -- a move followed by another within this is part of one run
M.RUN_MAX_S = 600         -- a run still going is logged this long after it began
M.EVENTS_HOUR = 6         -- roam lines a device an hour
M.TOP = 5                 -- devices in summary().top
M.TOP_MIN = 3             -- moves today to be listed there
M.CLOSE_DB = 6            -- signals this close before and after a move: "similar"
M.FUTURE_S = 300          -- a move this far past now is a bad time

local R                   -- P.roam: { v, day, dev = { [mac] = { m, n, s } }, nodes = { [id] = { i, o } } }
local PT                  -- hist.json's table: P.roam is there only while a device has moves (the
                          -- documents of a router with no access point keep their bytes)
local st = { acc = {}, pre = {}, pend = {}, lim = {} }
M.state = st
local event, name

local function num(v) return type(v) == "number" and v == v and v > -1e15 and v < 1e15 and v or nil end
local function str(v) return type(v) == "string" and #v > 0 and #v <= 64 and v or nil end
local function dbm(v) v = num(v); return v and v >= -120 and v < 0 and v or nil end
local function day(t) return sys.date("%Y-%m-%d", t) end
-- local midnight of t's day on the router
local function midnight(t)
  local d = sys.date("*t", t)
  if type(d) ~= "table" then return t - t % 86400 end
  return sys.mktime({ year = d.year, month = d.month, day = d.day, hour = 0, min = 0, sec = 0, isdst = d.isdst })
end
M.midnight = midnight
-- local midnight of a "YYYY-MM-DD" day
local function day_start(s)
  local y, m, d = tostring(s):match("^(%d%d%d%d)%-(%d%d)%-(%d%d)$")
  if not y then return nil end
  return sys.mktime({ year = tonumber(y), month = tonumber(m), day = tonumber(d), hour = 0, min = 0, sec = 0 })
end
local function count(t) local c = 0; for _ in pairs(t) do c = c + 1 end; return c end

------------------------------------------------------------------ run-length coded series
-- one node's list: a reading (dBm < 0) per bucket, k > 0 for k buckets with no reading
local function rl_add(v, x, k)
  if x == 0 then
    if v[#v] and v[#v] > 0 then v[#v] = v[#v] + k else v[#v + 1] = k end
  else for _ = 1, k do v[#v + 1] = x end end
end
-- the first k buckets go
local function rl_cut(v, k)
  while k > 0 and v[1] do
    local f = v[1]
    if f > 0 and f > k then v[1] = f - k; return end
    table.remove(v, 1)
    k = k - (f > 0 and f or 1)
  end
end
local function rl_lead(v) return v[1] and v[1] > 0 and v[1] or (v[1] and 0 or math.huge) end
local function rl_any(v) for i = 1, #v do if v[i] < 0 then return true end end; return false end
local function rl_len(v) local n = 0; for i = 1, #v do n = n + (v[i] > 0 and v[i] or 1) end; return n end

------------------------------------------------------------------ what hist.json holds
-- read back as written, but hist.json is a file: every field is checked, anything else dropped;
-- one device's moves are put in time order (a bad time must not stop its pruning)
local function clean_moves(l)
  local out = {}
  if type(l) ~= "table" then return out end
  for i = 1, M.MAX_MOVES * 4 do
    local r = l[i]
    if r == nil then break end
    if type(r) == "table" and num(r[1]) and str(r[2]) and str(r[3]) and r[2] ~= r[3] then
      out[#out + 1] = { math.floor(r[1]), r[2], r[3], str(r[4]), dbm(r[5]), dbm(r[6]), i }
    end
  end
  table.sort(out, function(x, y) if x[1] ~= y[1] then return x[1] < y[1] end; return x[7] < y[7] end)
  for _, r in ipairs(out) do r[7] = nil end
  while #out > M.MAX_MOVES do table.remove(out, 1) end
  return out
end
-- a series as written (or the dense lists of the first version: 0 for no reading)
local function clean_series(s)
  if type(s) ~= "table" or not num(s.t) or type(s.n) ~= "table" then return nil end
  local len = math.floor(num(s.len) or 0)
  if len < 1 then return nil end
  local n, k = {}, 0
  for id, v in pairs(s.n) do
    if str(id) and type(v) == "table" and k < M.SIG_NODES then
      local c = {}
      for i = 1, math.min(#v, M.SIG_N + 1) do
        local x = num(v[i])
        if x and x < 0 and x >= -120 then rl_add(c, math.floor(x), 1)
        elseif x and x >= 1 and x <= M.SIG_N then rl_add(c, 0, math.floor(x))
        else rl_add(c, 0, 1) end
      end
      -- every node's list as long as the series, aligned on its newest bucket
      local have = rl_len(c)
      if have > len then rl_cut(c, have - len)
      elseif have < len then
        local c2 = {}
        rl_add(c2, 0, len - have)
        for _, x in ipairs(c) do if x > 0 then rl_add(c2, 0, x) else c2[#c2 + 1] = x end end
        c = c2
      end
      if rl_any(c) then n[id] = c; k = k + 1 end
    end
  end
  if k == 0 then return nil end
  local s2 = { t = math.floor(s.t), len = len, n = n }
  if len > M.SIG_N then for _, v in pairs(n) do rl_cut(v, len - M.SIG_N) end; s2.len = M.SIG_N end
  return s2
end

function M.init(P, o)
  o = o or {}
  P = P or {}
  local r = type(P.roam) == "table" and P.roam or {}
  R = { v = 2, day = type(r.day) == "string" and day_start(r.day) and r.day or nil, dev = {}, nodes = {} }
  local k = 0
  for mac, d in pairs(type(r.dev) == "table" and r.dev or {}) do
    if k >= M.MAX_DEVICES then break end
    if type(mac) == "string" and mac:match("^%x%x:%x%x:%x%x:%x%x:%x%x:%x%x$") and type(d) == "table" then
      local m = clean_moves(d.m)
      if #m > 0 then R.dev[mac] = { m = m, n = math.max(0, math.floor(num(d.n) or 0)), s = clean_series(d.s) }; k = k + 1 end
    end
  end
  for id, c in pairs(type(r.nodes) == "table" and r.nodes or {}) do
    if str(id) and type(c) == "table" then R.nodes[id] = { i = math.max(0, math.floor(num(c.i) or 0)), o = math.max(0, math.floor(num(c.o) or 0)) } end
  end
  PT = P
  P.roam = next(R.dev) and R or nil
  st.acc, st.pre, st.pend, st.lim = {}, {}, {}, {}
  event = o.event
  st.private = o.private
  name = o.name or function(id) return tostring(id) end
end
function M.erase(mac)
  if not R then return end
  R.dev[mac], st.acc[mac], st.pre[mac], st.pend[mac], st.lim[mac] = nil, nil, nil, nil, nil
  if not next(R.dev) and not next(R.nodes) then PT.roam = nil end
end
function M.reset() M.init({}, { event = event, name = name }) end

------------------------------------------------------------------ the day's counts
local function bump(from, to)
  local a, b = R.nodes[from] or { i = 0, o = 0 }, R.nodes[to] or { i = 0, o = 0 }
  R.nodes[from], R.nodes[to] = a, b
  a.o, b.i = a.o + 1, b.i + 1
end
-- a later day than the one counted: its counts from the moves kept since its midnight (a clock
-- that jumped forward keeps them; a device past MAX_MOVES today counts only the ones kept). An
-- earlier day is the clock being behind: nothing changes
local function today(t)
  local d = day(t)
  if R.day ~= nil and d <= R.day then return end
  R.day = d
  local since = midnight(t)
  R.nodes = {}
  for _, x in pairs(R.dev) do
    local n = 0
    for _, r in ipairs(x.m) do if r[1] >= since then n = n + 1; bump(r[2], r[3]) end end
    x.n = n
  end
end

------------------------------------------------------------------ Logs lines
local function span(s)
  s = math.max(0, math.floor(s + 0.5))
  if s < 90 then return s .. " s" end
  return math.floor(s / 60 + 0.5) .. " min"
end
local function detail(band, sig)
  local l = {}
  if band then l[#l + 1] = band .. " GHz" end
  if sig then l[#l + 1] = string.format("%d dBm", sig) end
  return #l > 0 and (" · " .. table.concat(l, ", ")) or ""
end
local function list_names(ids)
  local l = {}
  for _, id in ipairs(ids) do l[#l + 1] = name(id) end
  if #l <= 2 then return table.concat(l, " and ") end
  return table.concat(l, ", ", 1, #l - 1) .. " and " .. l[#l]
end
-- the line for one run of moves: settled, or cut while it is still going (RUN_MAX_S)
local function text(p, cut)
  if p.n == 1 then return "Moved from " .. name(p.from) .. " to " .. name(p.to) .. detail(p.band, p.sig) .. "." end
  local took = span(p.last - p.ts)
  if cut then return "Switched between " .. list_names(p.nodes) .. " " .. p.n .. " times in " .. took .. " and is still switching." end
  if p.to == p.from then
    return "Switched between " .. list_names(p.nodes) .. " " .. p.n .. " times in " .. took .. ", then stayed on " .. name(p.to) .. "."
  end
  return "Moved from " .. name(p.from) .. " to " .. name(p.to) .. " after switching " .. p.n .. " times in " .. took .. detail(p.band, p.sig) .. "."
end
M.text = text   -- (for the mock's check: dev/mock.py writes the same lines)
-- an hour's limit that is over: how many moves it did not log, and where the device is now
local function lim_over(mac, l)
  if l.missed > 0 and event then
    local d = R.dev[mac]
    local now = d and d.m[#d.m] and d.m[#d.m][3]
    pcall(event, mac, "roam", "Moved " .. l.missed .. (l.missed == 1 and " more time" or " more times") .. " in the last hour" .. (now and ("; on " .. name(now) .. " now.") or "."))
  end
end
-- a run to log: its line while this device has had fewer than EVENTS_HOUR this hour; the next
-- run gets the closing line instead, and later ones are only counted (lim_over says how many)
local function settle(mac, p, t, cut)
  st.pend[mac] = nil
  if not event then return end
  local l = st.lim[mac]
  if l and t - l.since >= 3600 then lim_over(mac, l); l = nil end
  if not l then l = { since = t, n = 0, missed = 0 }; st.lim[mac] = l end
  l.n = l.n + 1
  if l.n <= M.EVENTS_HOUR then pcall(event, mac, "roam", text(p, cut)); return end
  if l.n == M.EVENTS_HOUR + 1 then
    pcall(event, mac, "roam", "Keeps moving between access points: its moves are not logged for the rest of this hour.")
  end
  l.missed = l.missed + p.n
end

------------------------------------------------------------------ moves
-- at most MAX_KEPT moves in all: the oldest one goes (its device too when it was its last)
local function trim_all()
  local total = 0
  for _, x in pairs(R.dev) do total = total + #x.m end
  while total > M.MAX_KEPT do
    local om, ot
    for mac, x in pairs(R.dev) do if x.m[1] and (not ot or x.m[1][1] < ot) then om, ot = mac, x.m[1][1] end end
    if not om then return end
    table.remove(R.dev[om].m, 1); total = total - 1
    if #R.dev[om].m == 0 then R.dev[om] = nil end
  end
end
function M.move(mac, ts, from, to, o, t)
  if not R or not str(mac) or not str(from) or not str(to) or from == to then return end
  if st.private and st.private[mac] then return end
  o = o or {}
  t = math.floor(num(t) or sys.time()); ts = math.floor(num(ts) or t)
  today(t)
  local d = R.dev[mac]
  if not d then
    if count(R.dev) >= M.MAX_DEVICES then return end
    d = { m = {}, n = 0 }
    R.dev[mac] = d
    -- its short series becomes its 24-h one (it came from somewhere: that is in it)
    d.s, st.pre[mac] = st.pre[mac], nil
  end
  -- never later than now; one device's moves keep their order (with the clock behind the moves
  -- kept, a move takes the last one's time)
  if ts > t then ts = t end
  local last = d.m[#d.m]
  if last and ts < last[1] then ts = last[1] end
  d.m[#d.m + 1] = { ts, from, to, str(o.band), dbm(o.sig_to), dbm(o.sig_from) }
  PT.roam = R
  while #d.m > M.MAX_MOVES do table.remove(d.m, 1) end
  if R.day == day(t) and ts >= midnight(t) then d.n = (d.n or 0) + 1; bump(from, to) end
  trim_all()
  if not R.dev[mac] then return end
  -- at most SIG_DEVICES 24-h series: the one whose last move is oldest gives its series up
  if d.s == nil then d.s = { t = 0, len = 0, n = {} } end
  local with, oldest, om = 0, nil, nil
  for m2, x in pairs(R.dev) do
    if x.s then with = with + 1; local lt = x.m[#x.m][1]; if m2 ~= mac and (not om or lt < om) then oldest, om = m2, lt end end
  end
  if with > M.SIG_DEVICES and oldest then R.dev[oldest].s = nil end
  -- the Logs line: one per run of moves
  local p = st.pend[mac]
  if p and ts - p.last > M.BOUNCE_S then settle(mac, p, t, false); p = nil
  elseif p and t - p.at >= M.RUN_MAX_S then settle(mac, p, t, true); p = nil end
  if p then
    p.to, p.n, p.last, p.band, p.sig = to, p.n + 1, ts, str(o.band), dbm(o.sig_to)
    local seen = false
    for _, id in ipairs(p.nodes) do if id == to then seen = true end end
    if not seen then p.nodes[#p.nodes + 1] = to end
    p.lastt = t
  else
    st.pend[mac] = { from = from, to = to, n = 1, ts = ts, last = ts, at = t, lastt = t, band = str(o.band), sig = dbm(o.sig_to), nodes = { from, to } }
  end
end

function M.moves(mac)
  local d = R and R.dev[mac]
  return d and #d.m > 0 and d.m or nil
end
function M.today(mac)
  local d = R and R.dev[mac]
  return d and d.n or nil
end

------------------------------------------------------------------ signal
-- one finished bucket into a series. A bucket at or before its last is dropped (the clock went
-- back, or a bucket stamped before NTP set the clock); a forward gap longer than the series
-- starts it again. Buckets at its head that no node has a reading in go; so does a node with none
local function push(s, b, vals, cap)
  if s.len > 0 then
    if b <= s.t then return end
    if b - s.t > cap * M.STEP then s.t, s.len, s.n = 0, 0, {} end
  end
  local gap = s.len > 0 and math.floor((b - s.t) / M.STEP) - 1 or 0
  for id in pairs(vals) do
    if not s.n[id] and count(s.n) < M.SIG_NODES then s.n[id] = s.len > 0 and { s.len } or {} end
  end
  for id, v in pairs(s.n) do
    if gap > 0 then rl_add(v, 0, gap) end
    rl_add(v, vals[id] or 0, 1)
  end
  s.t, s.len = b, s.len + gap + 1
  local lead = math.huge
  for _, v in pairs(s.n) do lead = math.min(lead, rl_lead(v)) end
  local drop = math.max(s.len - cap, lead == math.huge and s.len or lead)
  if drop > 0 then for _, v in pairs(s.n) do rl_cut(v, drop) end; s.len = s.len - drop end
  for id, v in pairs(s.n) do if not rl_any(v) then s.n[id] = nil end end
  if s.len <= 0 or not next(s.n) then s.t, s.len, s.n = 0, 0, {} end
end
local function close(mac, a)
  local vals = {}
  for id, x in pairs(a.n) do vals[id] = math.floor(x[1] / x[2] + 0.5) end
  local d = R.dev[mac]
  if d and d.s then push(d.s, a.b, vals, M.SIG_N)
  elseif not d then
    local s = st.pre[mac]
    if not s then
      if count(st.pre) >= M.MAX_DEVICES then return end
      s = { t = 0, len = 0, n = {} }; st.pre[mac] = s
    end
    push(s, a.b, vals, M.PRE_N)
  end
end

function M.sample(mac, node, sig, t)
  sig = dbm(sig)
  if not R or not str(mac) or not str(node) or not sig then return end
  if st.private and st.private[mac] then return end
  t = num(t) or sys.time()
  local b = t - t % M.STEP
  local a = st.acc[mac]
  if a and b < a.b then b = a.b end      -- (the clock stepped back: still the bucket being filled)
  if a and a.b ~= b then close(mac, a); a = nil end
  if not a then a = { b = b, n = {} }; st.acc[mac] = a end
  local x = a.n[node]
  if not x then x = { 0, 0 }; a.n[node] = x end
  x[1], x[2] = x[1] + sig, x[2] + 1
end

function M.series(mac)
  local d = R and R.dev[mac]
  local s = d and d.s
  if not s or s.len < 1 or not next(s.n) then return nil end
  local ids = {}
  for id in pairs(s.n) do ids[#ids + 1] = id end
  table.sort(ids, function(x, y) if (x == "self") ~= (y == "self") then return x == "self" end; return x < y end)
  local nodes = {}
  for _, id in ipairs(ids) do nodes[#nodes + 1] = { id = id, v = s.n[id] } end
  return { step = M.STEP, t = s.t, len = s.len, nodes = nodes }
end

------------------------------------------------------------------ each merge
function M.tick(t)
  if not R then return end
  t = num(t) or sys.time()
  today(t)
  local b = t - t % M.STEP
  for mac, a in pairs(st.acc) do if b > a.b then close(mac, a); st.acc[mac] = nil end end
  -- an hour's limit that is over says what it did not log before a run settles under a new one
  for mac, l in pairs(st.lim) do
    if t - l.since >= 3600 then st.lim[mac] = nil; lim_over(mac, l) end
  end
  for mac, p in pairs(st.pend) do
    if t - p.lastt >= M.BOUNCE_S then settle(mac, p, t, false)
    elseif t - p.at >= M.RUN_MAX_S then settle(mac, p, t, true) end
  end
  -- the last 24 h only; with the clock not behind the day counted, nothing later than now
  local sane = R.day == day(t)
  for mac, d in pairs(R.dev) do
    while d.m[1] and t - d.m[1][1] > M.KEEP_S do table.remove(d.m, 1) end
    if sane then
      while d.m[#d.m] and d.m[#d.m][1] > t + M.FUTURE_S do table.remove(d.m) end
      if d.s and d.s.len > 0 and d.s.t > t + M.FUTURE_S then d.s = { t = 0, len = 0, n = {} } end
    end
    if #d.m == 0 then R.dev[mac] = nil end
  end
  if not next(R.dev) then PT.roam = nil end
  for mac, s in pairs(st.pre) do if t - s.t > M.PRE_N * M.STEP and not st.acc[mac] then st.pre[mac] = nil end end
end

-- today's counts of nodes no longer listed (an access point removed) go
function M.keep_nodes(ids)
  if not R then return end
  for id in pairs(R.nodes) do if not (ids or {})[id] then R.nodes[id] = nil end end
end

------------------------------------------------------------------ the Wi-Fi page
-- nodes: { [id] = true } the nodes listed now (this router's "self" and the connected access points)
function M.summary(t, nodes)
  if not R then return nil end
  t = num(t) or sys.time()
  today(t)
  local since = day_start(R.day) or midnight(t)
  local total, top = 0, {}
  for mac, d in pairs(R.dev) do
    local n = d.n or 0
    total = total + n
    if n >= M.TOP_MIN then
      -- the two nodes it moved between most today, and whether its signal was about the same on both
      local pair, close_n, known = {}, 0, 0
      for _, r in ipairs(d.m) do
        if r[1] >= since then
          pair[r[2]] = (pair[r[2]] or 0) + 1; pair[r[3]] = (pair[r[3]] or 0) + 1
          if r[5] and r[6] then known = known + 1; if math.abs(r[5] - r[6]) <= M.CLOSE_DB then close_n = close_n + 1 end end
        end
      end
      local ids = {}
      for id in pairs(pair) do ids[#ids + 1] = id end
      table.sort(ids, function(x, y) if pair[x] ~= pair[y] then return pair[x] > pair[y] end; return x < y end)
      top[#top + 1] = { mac = mac, moves = n, between = { ids[1], ids[2] }, similar = known >= M.TOP_MIN and close_n * 2 >= known or nil }
    end
  end
  table.sort(top, function(x, y) if x.moves ~= y.moves then return x.moves > y.moves end; return x.mac < y.mac end)
  while #top > M.TOP do table.remove(top) end
  local ids = {}
  for id in pairs(nodes or {}) do ids[id] = true end
  for id in pairs(R.nodes) do ids[id] = true end
  local l = {}
  for id in pairs(ids) do local c = R.nodes[id] or { i = 0, o = 0 }; l[#l + 1] = { id = id, moves_in = c.i, moves_out = c.o } end
  table.sort(l, function(x, y) if (x.id == "self") ~= (y.id == "self") then return x.id == "self" end; return x.id < y.id end)
  return { since = since, moves = total, nodes = l, top = top }
end

return M
