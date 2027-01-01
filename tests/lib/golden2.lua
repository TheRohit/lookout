-- Schema v2 golden helpers (phase 3). A native run now produces v2 (stdout.json in one-shot
-- mode, run/state.json in loop mode). split() takes the v2 documents out of a snapshot,
-- replaces each with the v1 document api.lua would serve for it (lib/lookout/v1.lua), so the
-- rest of the snapshot is compared with the v1 golden files as before, and returns the v2
-- documents with the run's temp dirs written as $BASE / $RUN for the v2 golden files.
local M = {}
local T = require "t"
local json = require "luci.jsonc"

M.V2FILES = { "stdout.json", "run/state.json" }
M.DIR = "tests/golden/airtel-v2"

local function replace(s, from, to)
  local out, i = {}, 1
  while true do
    local a, b = s:find(from, i, true)
    if not a then break end
    out[#out + 1] = s:sub(i, a - 1); out[#out + 1] = to; i = b + 1
  end
  out[#out + 1] = s:sub(i)
  return table.concat(out)
end

function M.untemp(s, r)
  for _, p in ipairs({ { r.base, "$BASE" }, { r.run, "$RUN" } }) do
    s = replace(s, p[1], p[2]); s = replace(s, (p[1]:gsub("/", "\\/")), p[2])
  end
  return s
end

function M.split(snap, r)
  local V1 = require "lookout.v1"
  local v2 = {}
  for _, k in ipairs(M.V2FILES) do
    if snap[k] then
      v2[k] = M.untemp(snap[k], r)
      snap[k] = json.stringify(V1.from_v2(json.parse(snap[k])))
    end
  end
  return v2
end

-- the doctor report for a fixture (tests/harness/doctor.lua in replay), temp dirs untemped
function M.doctor(fixture, env)
  local tmp = T.tmpdir()
  local r = { base = tmp .. "/base", run = tmp .. "/run" }
  os.execute("mkdir -p " .. r.base .. "/data " .. r.run)
  os.execute("cp -R '" .. fixture .. "'/data/. " .. r.base .. "/data/ 2>/dev/null; cp -R '" .. fixture .. "'/run/. " .. r.run .. "/ 2>/dev/null")
  local e = { "LOOKOUT_REPLAY='" .. fixture .. "'", "LOOKOUT_BASE=" .. r.base, "LOOKOUT_RUN=" .. r.run, "TZ=IST-5:30" }
  for k, v in pairs(env or {}) do e[#e + 1] = k .. "='" .. v .. "'" end
  local out = T.sh("env " .. table.concat(e, " ") .. " lua " .. T.ROOT .. "/tests/harness/doctor.lua 2>" .. tmp .. "/err")
  local err = T.readf(tmp .. "/err") or ""
  os.execute("rm -rf " .. tmp)
  return M.untemp(out, r), err
end

-- Compare a golden snapshot against a native Lookout Mxv run, keeping strict equality for
-- everything upstream while allowing Mxv's intentional runtime additions:
--   * initial seeded join events ("Connected to ..." / "Connected via Wired LAN...")
--     and their derived sync.queued row count / router.self.written_today_bytes delta
--   * v2 device.diag and root diagnostics objects
local EVENTS_SQL = "INSERT INTO events(ts,mac,kind,text) VALUES "

local function is_mxv_join_text(s)
  return type(s) == "string" and (s:match("^Connected to ") ~= nil or s:match("^Connected via Wired LAN") ~= nil)
end

local function is_mxv_join_tuple(tup)
  return tup:match("^%(%d+,'[^']+','join','Connected to ") ~= nil
      or tup:match("^%(%d+,'[^']+','join','Connected via Wired LAN") ~= nil
end

local function event_key(ev)
  if type(ev) ~= "table" then return tostring(ev) end
  return tostring(#ev) .. "\0" .. tostring(ev[1]) .. "\0" .. tostring(ev[2]) .. "\0" .. tostring(ev[3]) .. "\0" .. tostring(ev[4])
end

local function event_less(x, y)
  local tx, ty = tonumber(type(x) == "table" and x[1]) or 0, tonumber(type(y) == "table" and y[1]) or 0
  if tx ~= ty then return tx < ty end
  return event_key(x) < event_key(y)
end

local function copy_sorted_events(list)
  local out = {}
  for i, ev in ipairs(list) do out[i] = ev end
  table.sort(out, event_less)
  return out
end

local function strip_extra_events(want, got)
  if type(want) ~= "table" or type(got) ~= "table" then return got, 0, 0 end
  local counts = {}
  for _, ev in ipairs(want) do
    local k = event_key(ev)
    counts[k] = (counts[k] or 0) + 1
  end
  local out, stripped_n, stripped_b = {}, 0, 0
  for _, ev in ipairs(got) do
    local k = event_key(ev)
    if counts[k] and counts[k] > 0 then
      counts[k] = counts[k] - 1
      out[#out + 1] = ev
    elseif type(ev) == "table" and ev[3] == "join" and is_mxv_join_text(ev[4]) then
      -- intentional Mxv initial seeded join event
      stripped_n = stripped_n + 1
      stripped_b = stripped_b + #json.stringify(ev) + 1
    else
      out[#out + 1] = ev
    end
  end
  return out, stripped_n, stripped_b
end

local function split_sql_tuples(s)
  local out, i, n = {}, 1, #s
  while i <= n do
    if s:sub(i, i) ~= "(" then return nil end
    local j, inq = i + 1, false
    while j <= n do
      local c = s:sub(j, j)
      if c == "'" then
        if inq and s:sub(j + 1, j + 1) == "'" then j = j + 1
        else inq = not inq end
      elseif c == ")" and not inq then
        break
      end
      j = j + 1
    end
    if j > n then return nil end
    out[#out + 1] = s:sub(i, j)
    i = j + 1
    if i <= n then
      if s:sub(i, i) ~= "," then return nil end
      i = i + 1
    end
  end
  return out
end

local function strip_extra_events_sql(want_sql, got_sql)
  if want_sql:sub(1, #EVENTS_SQL) ~= EVENTS_SQL or got_sql:sub(1, #EVENTS_SQL) ~= EVENTS_SQL then
    return got_sql, 0
  end
  local wt = split_sql_tuples(want_sql:sub(#EVENTS_SQL + 1))
  local gt = split_sql_tuples(got_sql:sub(#EVENTS_SQL + 1))
  if not wt or not gt then return got_sql, 0 end
  local counts = {}
  for _, tup in ipairs(wt) do counts[tup] = (counts[tup] or 0) + 1 end
  local out, stripped = {}, 0
  for _, tup in ipairs(gt) do
    if counts[tup] and counts[tup] > 0 then
      counts[tup] = counts[tup] - 1
      out[#out + 1] = tup
    elseif is_mxv_join_tuple(tup) then
      -- intentional Mxv initial seeded join event
      stripped = stripped + 1
    else
      out[#out + 1] = tup
    end
  end
  return EVENTS_SQL .. table.concat(out, ","), stripped
end

local function same_path(a, b, path)
  if a == b then return nil end
  if type(a) ~= "table" or type(b) ~= "table" then
    return string.format("%s differs (golden=%s got=%s)", path, tostring(a), tostring(b))
  end
  for k, v in pairs(a) do
    local err = same_path(v, b[k], path .. "." .. tostring(k))
    if err then return err end
  end
  for k in pairs(b) do
    if a[k] == nil then
      return string.format("%s.%s unexpected in got (%s)", path, tostring(k), tostring(b[k]))
    end
  end
  return nil
end

local function mxv_file_diff(k, a_str, b_str, is_v2, state)
  local a, b = json.parse(a_str), json.parse(b_str)
  if type(a) ~= "table" or type(b) ~= "table" then return nil end
  if k == "stdout.json" or k == "run/state.json" or k == "base/data/hist.json" then
    if is_v2 then
      if b.diagnostics ~= nil then
        if type(b.diagnostics) ~= "table" then return "$.diagnostics is not an object" end
        b.diagnostics = nil
      end
      if type(b.wan) == "table" then
        if type(b.wan.speed_dt) == "number" then b.wan.speed_dt = nil end
        if type(b.wan.speed_ts) == "number" then b.wan.speed_ts = nil end
        if type(b.wan.peak_down_bps) == "number" then b.wan.peak_down_bps = nil end
      end
      for _, d in ipairs(type(b.devices) == "table" and b.devices or {}) do
        if type(d) == "table" then d.diag = nil end
      end
    end
    local stripped_n, stripped_b = 0, 0
    if type(a.events) == "table" and type(b.events) == "table" then
      -- P.events uses Lua's unstable table.sort when seeded join events backdate entries,
      -- so verify non-decreasing timestamps and compare sorted event lists after stripping joins.
      for i = 2, #b.events do
        if (tonumber(b.events[i][1]) or 0) < (tonumber(b.events[i - 1][1]) or 0) then
          return string.format("$.events[%d] out of chronological order", i)
        end
      end
      local evs
      evs, stripped_n, stripped_b = strip_extra_events(a.events, b.events)
      b.events = copy_sorted_events(evs)
      a.events = copy_sorted_events(a.events)
    end
    if k == "run/state.json" then
      local eq = (state and state.extra_queued and state.extra_queued > 0) and state.extra_queued or stripped_n
      if eq > 0 and type(a.sync) == "table" and type(b.sync) == "table" then
        local aq, bq = a.sync.queued, b.sync.queued
        if type(aq) == "number" and type(bq) == "number" and bq == aq + eq then
          b.sync.queued = aq
        end
      end
      if is_v2 and stripped_b > 0
          and type(a.router) == "table" and type(a.router.self) == "table"
          and type(b.router) == "table" and type(b.router.self) == "table" then
        local aw, bw = a.router.self.written_today_bytes, b.router.self.written_today_bytes
        if type(aw) == "number" and type(bw) == "number" and bw > aw and (bw - aw) <= stripped_b then
          b.router.self.written_today_bytes = aw
        end
      end
    end
    return same_path(a, b, "$") or false
  elseif k == "run/ipdom.json" then
    if type(a) == "table" and type(b) == "table" and b.v == 2 and type(b.m) == "table" then
      local bm = b.m
      -- lookoutd v2.0.0 purges unversioned flat ipdom.json seeds on startup
      if a["203.0.113.99"] == "old.example.com" and bm["203.0.113.99"] == nil then
        a["203.0.113.99"] = nil
      end
      if next(a) == nil and next(bm) == nil then return false end
      return same_path(a, bm, "$") or false
    end
  elseif k:match("^run/q/.*%.json$") then
    if type(a.requests) == "table" and type(b.requests) == "table" then
      for i = 1, math.max(#a.requests, #b.requests) do
        local ar, br = a.requests[i], b.requests[i]
        if type(ar) == "table" and type(br) == "table"
            and type(ar.stmt) == "table" and type(br.stmt) == "table"
            and type(ar.stmt.sql) == "string" and type(br.stmt.sql) == "string" then
          local sql, sn = strip_extra_events_sql(ar.stmt.sql, br.stmt.sql)
          br.stmt.sql = sql
          if state then state.extra_queued = state.extra_queued + sn end
        end
      end
      return same_path(a, b, "$") or false
    end
  end
  return nil
end

function M.diff_mxv(golden, got, norm, is_v2)
  local d = {}
  local state = { extra_queued = 0 }
  local function n(s) for _, p in ipairs(norm or {}) do s = s:gsub(p[1], p[2]) end; return s end
  local keys = {}
  for k in pairs(golden) do keys[#keys + 1] = k end
  for k in pairs(got) do if golden[k] == nil then keys[#keys + 1] = k end end
  table.sort(keys)
  for _, k in ipairs(keys) do
    local a, b = golden[k], got[k]
    if a == nil then d[#d + 1] = "extra file: " .. k
    elseif b == nil then d[#d + 1] = "missing file: " .. k
    else
      a = n(a)
      if a ~= b then
        local res = mxv_file_diff(k, a, b, is_v2, state)
        if res == false then
          -- matched strictly after removing Mxv's intentional additions
        elseif type(res) == "string" then
          d[#d + 1] = k .. ": " .. res
        else
          local i = 1; while i <= #a and a:sub(i, i) == b:sub(i, i) do i = i + 1 end
          d[#d + 1] = string.format("%s differs at byte %d (%d vs %d bytes)\n          golden: %s\n          got:    %s",
            k, i, #a, #b, a:sub(math.max(1, i - 60), i + 80):gsub("\n", "\\n"), b:sub(math.max(1, i - 60), i + 80):gsub("\n", "\\n"))
        end
      end
    end
  end
  return d
end

return M
