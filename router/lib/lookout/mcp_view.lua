-- Read-only projections. Never pass a collector table or an event message to the caller.
local sys = require "lookout.sys"
local M = {}

local function clean(s)
  if type(s) ~= "string" then return nil end
  if #s <= 64 and not s:find("[^ -~]") then return s end
  -- Accept shortest-form UTF-8 only. Skip invalid bytes, controls and formatting marks.
  local out, i, bytes = {}, 1, 0
  while i <= #s and #out < 64 do
    local c, b, e, f = s:byte(i, i + 3)
    local n = 0
    if c >= 32 and c <= 126 then n = 1
    elseif b and b >= 128 and b <= 191 then
      if c >= 194 and c <= 223 and (c ~= 194 or b >= 160) then n = 2
      elseif e and e >= 128 and e <= 191 then
        if c >= 224 and c <= 239 and not (c == 224 and b < 160 or c == 237 and b >= 160) then
          if not (c == 226 and (b == 128 and (e >= 139 and e <= 143 or e >= 168 and e <= 174)
            or b == 129 and e >= 160 and e <= 169) or c == 239 and b == 187 and e == 191) then n = 3 end
        elseif c >= 240 and c <= 244 and f and f >= 128 and f <= 191
          and not (c == 240 and b < 144 or c == 244 and b >= 144) then n = 4 end
      end
    end
    if n > 0 then
      bytes = bytes + n
      if bytes > 192 then break end
      out[#out + 1] = s:sub(i, i + n - 1)
    end
    i = i + math.max(1, n)
  end
  return table.concat(out)
end
local function number(n) if type(n) == "number" then return n end end

local function label(d)
  local name = clean(d.name)
  local host = (clean(d.host) or ""):match("^[^.]+")
  return name and name ~= "" and name or host, host
end

local function boolean(v) if type(v) == "boolean" then return v end end

-- Bound each file before decoding it, especially on routers with long retention.
local function read(path, cap)
  cap = cap or (sys.low_mem and 524288 or 2097152)
  if (sys.fsize(path) or 0) > cap then return nil, "oversized" end
  local file, _, errno = sys.open(path, "r")
  if not file then return nil, errno ~= 2 and "unreadable" or nil end
  local raw = file:read(cap + 1)
  file:close()
  if not raw then return nil, "unreadable" end
  if #raw > cap then return nil, "oversized" end
  local ok, doc = pcall(sys.json.parse, raw)
  if ok and type(doc) == "table" then return doc end
  return nil, "invalid"
end

local function status(s, cfg, now)
  local run = cfg.run_dir
  local r, w, issues = s.router or {}, s.wan or {}, {}
  local problems_total = 0
  local function issue(id, level)
    problems_total = problems_total + 1
    if #issues < (sys.low_mem and 3 or 6) and type(id) == "string" and id:match("^[%w_.%-]+$") then
      issues[#issues + 1] = { id = clean(id), level = level }
    end
  end
  for _, h in ipairs(s.health or {}) do
    if h.level == "warn" or h.level == "error" then issue(h.id, h.level) end
  end
  local doctor = read(run .. "/doctor.json")
  for _, c in ipairs(doctor and doctor.checks or {}) do
    if c.status == "degraded" or c.status == "unavailable" then issue(c.id, c.status) end
  end
  local isp = clean(w.isp)
  local version = sys.readf_head(cfg.base .. "/VERSION", 64) or "dev"
  return { internet_up = boolean(w.up), isp = isp, down_bps = number(w.down_bps), up_bps = number(w.up_bps),
    uptime_s = number(r.uptime_s), cpu_pct = number(r.cpu_pct), load1 = number(r.load1),
    mem_total_bytes = number(r.mem_total_bytes), mem_avail_bytes = number(r.mem_avail_bytes),
    online = #(s.devices or {}), offline = #(s.offline or {}), version = clean(version),
    age_s = s.ts and math.max(0, now - s.ts), checks_unknown = not (doctor and doctor.checks) or nil, problems = issues, problems_total = problems_total, problems_truncated = problems_total > #issues }
end

local function insights(events_in, cfg, today, now, known, new)
  local ins, why
  if today ~= "" then ins, why = read(cfg.run_dir .. "/ins.json") end
  if today ~= "" and not ins then
    local saved, err = read(cfg.data_dir .. "/ins.json")
    ins, why = saved, why or err
  end
  local kinds = { drop = true, power = true, crash = true, restart = true, reboot = true }
  local out, events, ne, no = {}, {}, 0, 0
  local allowed = { join = true, leave = true, roam = true, warn = true, wan = true }
  for i = #events_in, 1, -1 do
    local e = events_in[i]
    local name = known[e[2]]
    if allowed[e[3]] and (e[2] == "router" or name) and number(e[1]) then
      local weak = e[3] == "warn" and type(e[4]) == "string" and e[4]:match("^Weak signal:")
      ne = ne + 1
      if #events < (sys.low_mem and 4 or 8) then events[#events + 1] = { ts = e[1], kind = weak and "weak_signal" or e[3], name = name, mac = name and clean(e[2]) }
      end
    end
  end
  local peak
  if ins then
    for i = #(ins.out or {}), 1, -1 do
      local o = ins.out[i]
      if number(o[1]) and number(o[2]) and o[2] >= now - 604800 then
        no = no + 1
        if #out < (sys.low_mem and 3 or 5) then out[#out + 1] = { start = o[1], finish = o[2], kind = kinds[o[3]] and o[3] or "unknown" }
        end
      end
    end
    local day = (ins.days or {})[today] or {}
    for h, n in ipairs(day.pn or {}) do
      if n > 0 and (day.p or {})[h] then peak = math.max(peak or 0, math.floor(day.p[h] / n + 0.5)) end
    end
  end
  return { history_partial = why and true, history_reason = why, events = events, events_total = ne, events_truncated = ne > #events, outages_total = no, outages_truncated = no > #out, new_online_24h = new, outages = out, history_available = ins ~= nil,
    down_kind = ins and ins.down and kinds[ins.down[2]] and ins.down[2] or nil,
    down_since = ins and ins.down and number(ins.down[1]), peak_hourly_latency_ms = peak }
end

-- Flat lists keep response size independent of the number of devices and sources.
local function extra(cfg, what, s, p, known, private, incomplete)
  local d, limit = {}, sys.low_mem and 12 or 32
  local function list(key, source, emit)
    if not source then d[key .. "_unknown"] = true; return end
    local rows, n = {}, 0
    emit(function(row)
      n = n + 1
      if n <= limit then rows[n] = row end
    end, function() return n >= limit end)
    d[key] = { items = rows, total = n, truncated = n > limit }
  end
  local function devices(key, fn)
    list(key, s.devices, function(add, full)
      for _, set in ipairs({ s.devices, s.offline or {} }) do
        for _, x in ipairs(set) do
          if type(x) == "table" and type(x.mac) == "string" then
            local mac = x.mac:lower()
            if known[mac] and not x.private then fn(add, x, p.devices and known[mac] or nil, full) end
          end
        end
      end
    end)
  end
  if what == "wifi" then
    list("radios", s.radios, function(add)
      for _, r in ipairs(s.radios) do add({ band = tonumber(r.band), channel = number(r.channel), width_mhz = number(r.width_mhz) }) end
    end)
    local scan = read(cfg.run_dir .. "/channels.json")
    list("nearby", scan and not scan.pending and not scan.error and scan.radios, function(add)
      for _, r in ipairs(scan.radios) do
        if not r.nets then d.nearby_unknown = true end
        for _, n in ipairs(r.nets or {}) do add({ ssid = clean(n.ssid), channel = number(n.ch), signal_dbm = number(n.signal_dbm) }) end
      end
    end)
    local rooms = read(cfg.data_dir .. "/wifi.json")
    list("coverage", rooms and rooms.rooms, function(add)
      for _, r in ipairs(rooms.rooms) do
        for band, v in pairs(r.r or {}) do
          if not v.dev or known[tostring(v.dev):lower()] then add({ room = clean(r.n), band = tonumber(band), signal_dbm = number(v.sig) }) end
        end
      end
    end)
    devices("moves", function(add, x, name)
      if number(x.roams_today) then add({ name = name, moves = x.roams_today }) end
    end)
    if not s.roaming and d.moves and d.moves.total == 0 then d.moves, d.moves_unknown = nil, true end
  elseif what == "activity" then
    local function samples(k, source)
      local seen = false
      devices(k, function(add, x, name, full)
        local rows = source(x)
        if not rows then return end
        seen = true
        for _, v in ipairs(rows) do
          if type(v) == "table" and type(v[1]) == "string" then
            if full() then add() else
              local row = { name = name, label = clean(v[1]) }
              if k == "connections" then row.port, row.app = number(v[3]), clean(v[5])
              else row.count = number(v[2]) end
              add(row)
            end
          end
        end
      end)
      if not seen then d[k], d[k .. "_unknown"] = nil, true end
    end
    local caps = s.caps or {}
    samples("lookups", function(x) return (not caps.dns or caps.dns.ok) and s.features and s.features.per_device_domains and x.dns and x.dns.domains end)
    samples("apps", function(x) return (not caps.flows or caps.flows.ok) and x.using and x.using.apps end)
    samples("connections", function(x) return (not caps.flows or caps.flows.ok) and x.flows end)
  elseif what == "blocking" then
    local ab = s.adblock or {}
    d.enabled, d.blocked_today = boolean(ab.on), number(ab.blocked_today) or number(s.dns and s.dns.today and s.dns.today.blocked)
    if d.enabled == nil then d.blocking_unknown = true end
    if p.devices and s.caps and s.caps.block and not s.caps.block.ok then d.blocked_unknown = true
    elseif p.devices then devices("blocked", function(add, x, name) if x.blocked then add({ name = name }) end end) end
    -- Aggregate domains cannot be unattributed after a device opts out.
    if p.activity and private then d.domains_withheld = "private_device"
    elseif p.activity then list("domains", not incomplete and ab.top, function(add)
      for _, r in ipairs(ab.top) do add({ label = clean(r[1]), count = number(r[2]) }) end
    end) end
  elseif what == "access" then
    d.remote_unknown = true
    local conns = s.vpn and s.vpn.conns
    list("vpn", conns, function(add)
      for _, c in ipairs(conns) do add({ up = c.state and c.state == "up", slot = clean(c.id) }) end
    end)
    if p.devices and conns then devices("assigned", function(add,x,name)
      if x.vpn and x.vpn.via then add({ name = name, slot = clean(x.vpn.via), active = x.vpn.state == "on" }) end
    end) end
  elseif what == "events" then
    local doctor = read(cfg.run_dir .. "/doctor.json")
    list("checks", doctor and doctor.checks, function(add)
      for _, c in ipairs(doctor.checks) do
        if c.status == "ok" or c.status == "degraded" or c.status == "unavailable" then add({ id = clean(c.id), status = c.status }) end
      end
    end)
    local messages = { doctor = "The router check failed", storage = "Lookout could not read saved data",
      channels = "The channel check failed", vpn = "The VPN check failed", feed = "The access point update failed",
      peers = "The router discovery check failed", radar = "The radar check failed" }
    local f = sys.open(cfg.run_dir .. "/err.log", "r")
    local text
    if f then
      local n, cap = f:seek("end"), sys.low_mem and 4096 or 16384
      if n and f:seek("set", math.max(0,n-cap)) then
        text = f:read(cap) or (n == 0 and "")
        if n > cap and text then text = text:match("^[^\n]*\n(.*)") or ""; d.log_partial = true end
      end
      f:close()
    end
    list("log", text, function(add)
      for line in text:gmatch("[^\n]+") do
        local k = line:match("^lookout: ([a-z]+): .+")
        if messages[k] and (k ~= "vpn" or p.access) and (k ~= "channels" or p.wifi) then add({ message = messages[k] }) end
      end
    end)
    local e = insights(s.events or {}, cfg, "", sys.time(), p.devices and known or {}, 0)
    if s.events then d.events = { items = e.events, total = e.events_total, truncated = e.events_truncated }
    else d.events_unknown = true end
  end
  return d
end

function M.view(cfg, what, query, p, req)
  local extra_view = what == "wifi" or what == "activity" or what == "blocking" or what == "access" or what == "events"
  if not p or not p[what] then return nil, "400 Bad Request", "what" end
  if not extra_view and what ~= "status" and what ~= "devices" and what ~= "device" and what ~= "usage" and what ~= "insights" then
    return nil, "400 Bad Request", "what"
  end
  -- Both API routes run in one-request workers. Keep the advisory lock on the
  -- request through encoding and sending. Process exit releases it even on SIGKILL.
  local run = cfg.run_dir
  if req then
    if not sys.exists(run .. "/mcp") then sys.mkdir(run .. "/mcp") end
    req.mcp_lock = sys.try_lock(run .. "/mcp/decode.lock")
    if not req.mcp_lock then return nil, "503 Service Unavailable", "busy" end
  end
  local full, slim = run .. "/state.json", run .. "/state-slim.json"
  local cap = sys.low_mem and 262144 or 2097152
  local s
  -- state.ev is removed when the collector stops publishing a slim snapshot.
  if what ~= "events" and what ~= "insights" and sys.exists(run .. "/state.ev") then
    local a, b = sys.mtime(full), sys.mtime(slim)
    if a and b and math.abs(a-b) <= 1 then s = read(slim, cap) end
  end
  s = s or read(full, cap)
  if not s then return nil, "503 Service Unavailable", "state" end
  if not s.devices or not s.offline then
    if what == "device" or what == "devices" or what == "usage" then return nil,"503 Service Unavailable","inventory" end
  end
  local now = sys.time()
  local today = sys.date("%Y-%m-%d", now)
  if what == "status" then
    local d = status(s, cfg, now)
    if not p.devices or not s.devices or not s.offline then d.online, d.offline = nil, nil end
    if not p.events then d.problems, d.problems_total, d.problems_truncated, d.checks_unknown = {}, nil, nil, nil end
    return d
  end
  local privacy_path = cfg.data_dir .. "/privacy.json"
  local privacy = (sys.fsize(privacy_path) or 0) <= (sys.low_mem and 65536 or 131072) and sys.loadjson_checked(privacy_path)
  if not privacy then return nil, "503 Service Unavailable", "privacy" end
  for k, v in pairs(privacy) do
    if type(k) ~= "string" or k ~= k:lower() or v ~= true then return nil, "503 Service Unavailable", "privacy" end
  end
  -- A stale duplicate in the other inventory must not undo a live privacy flag.
  for _, inventory in ipairs({s.devices or {}, s.offline or {}}) do
    for _, x in ipairs(inventory) do
      if type(x) == "table" and x.private and type(x.mac) == "string" then privacy[x.mac:lower()] = true end
    end
  end
  local private_seen = next(privacy) ~= nil
  local known, rows, totals = {}, {}, {}
  local cap = sys.low_mem and 128 or 512
  local limit = sys.low_mem and 50 or 100
  local count, new, online_count, matches, exact = 0, 0, 0, 0, 0
  local address, max_matches = nil, sys.low_mem and 3 or 5
  if what == "device" then
    query = (clean(query) or ""):lower()
    if query == "" then return nil, "400 Bad Request", "query" end
  end
  -- A later exact address supersedes all name matches. Keep only five candidate rows.
  local function position(d, mac, name, host)
    if what == "devices" then return #rows < limit and #rows + 1 or nil end
    if query == mac or query == d.ip4 then
      if not address then rows, matches, address = {}, 0, true end
    elseif address then return
    else
      name, host = (name or ""):lower(), (host or ""):lower()
      if name == query or host == query then
        exact, matches = exact + 1, matches + 1
        return exact <= max_matches and exact or nil
      end
      if not name:find(query, 1, true) and not host:find(query, 1, true) then return end
    end
    matches = matches + 1
    if #rows < max_matches then return #rows + 1 end
  end
  local function collect(d, online)
    if type(d) ~= "table" or type(d.mac) ~= "string" then return end
    local mac = d.mac:lower()
    local private = d.private or privacy[mac]
    if private then private_seen = true end
    count = count + 1
    if online then online_count = online_count + 1 end
    if extra_view or what == "usage" or what == "insights" then
      if not private and count <= cap and (extra_view or p.devices) then
        known[mac] = label(d) or clean(mac)
        if online and number(d.first_seen) and d.first_seen >= now - 86400 then new = new + 1 end
      end
      return
    end
    if what == "devices" and #rows >= limit then return end
    local name, host = label(d)
    local pos = position(d, mac, name, host)
    if not pos then return end
    local row = { mac = clean(mac), name = name, ip = clean(d.ip4), online = online }
    table.insert(rows, pos, row)
    if what == "device" then rows[max_matches+1] = nil end
    if private then row.private = true; return end
    local l = d.link or {}
    row.link, row.band, row.signal_dbm = clean(l.type), tonumber(l.band), number(l.signal_dbm)
    if p.usage then row.down_bps, row.up_bps = number(d.down_bps), number(d.up_bps) end
    row.last_seen = online and number(s.ts) or number(d.last_seen)
    if p.blocking then row.blocked = boolean(d.blocked) end
    if what == "device" then
      row.first_seen, row.connected_s, row.channel = number(d.first_seen), number(l.connected_s), number(l.channel)
      row.latency_ms, row.retry_pct = number(l.latency_ms), number(l.retry_pct)
    end
  end
  for _, d in ipairs(s.devices or {}) do collect(d, true) end
  for _, d in ipairs(s.offline or {}) do collect(d, false) end
  if extra_view then
    local d = extra(cfg, what, s, p, known, private_seen, count > cap or not s.devices or not s.offline)
    if count > cap or not s.devices or not s.offline then d.inventory_partial = true end
    return d
  end
  local s_devices = s.devices ~= nil
  local events, w, has_events = what == "insights" and s.events or {}, s.wan or {}, s.events ~= nil
  s = nil -- release the snapshot before decoding history
  if what == "insights" then
    local d = insights(p.events and events or {}, cfg, today, now, p.devices and known or {}, new)
    if p.events and not has_events then d.events_unknown = true end
    if count > cap then d.inventory_partial = true end
    if not p.devices or count > cap or not s_devices then d.new_online_24h = nil end
    return d
  end
  local dir = cfg.data_dir .. "/days/"
  local path = dir .. today .. ".json"
  local current, why
  if p.usage and (what == "usage" or #rows > 0) then current, why = read(path); if not current then why = why or "missing" end end
  local as_of = current and sys.mtime(path)
  if what ~= "usage" then
    for _, r in ipairs(rows) do
      local v = current and (current.dev or {})[r.mac]
      if v and not r.private then r.today_bytes = number(v.b) end
    end
    local result = { as_of = as_of, history_partial = why and true, history_reason = why }
    if what == "device" then
      result.matches, result.count, result.truncated = rows, matches, matches > #rows
    else
      result.devices, result.truncated = rows, count > #rows
      result.total_online, result.total_offline = online_count, count - online_count
    end
    return result
  end

  -- Only rank devices still in the non-private inventory. Never retain day documents together.
  local bytes = number(w.today_rx_bytes) and number(w.today_tx_bytes) and w.today_rx_bytes + w.today_tx_bytes
  local days = 1
  local function add(doc)
    for mac, v in pairs(doc.dev or {}) do
      if known[mac] and number(v.b) then totals[mac] = (totals[mac] or 0) + v.b end
    end
  end
  local function ranking()
    local top, total, max = {}, 0, sys.low_mem and 5 or 10
    for mac, b in pairs(totals) do
      if b > 0 then
        total = total + 1
        local i = 1
        while top[i] and top[i].bytes >= b do i = i + 1 end
        if i <= max then
          table.insert(top, i, { name = known[mac], mac = clean(mac), bytes = b })
          top[max+1] = nil
        end
      end
    end
    return { bytes = bytes, days = days, top = top, breakdown_unknown = (not p.devices or not as_of) or nil, total = total, truncated = count > cap or total > max,
      history_partial = why and true, history_reason = why }
  end
  if current then add(current); current = nil end
  local result = { today = ranking(), as_of = as_of }
  local first_day = require("lookout.store").first_day
  for i = 2, 7 do
    local doc, err = read(dir .. first_day(now, i) .. ".json")
    why = why or err or (not doc and "missing" or nil)
    if doc then
      add(doc)
      bytes, days = bytes and number(doc.rx) and number(doc.tx) and bytes + doc.rx + doc.tx, days + 1
    end
  end
  result["7d"] = ranking()
  return result
end
return M
