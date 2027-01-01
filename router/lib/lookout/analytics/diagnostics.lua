-- diagnostics: real-time router-wide and per-device latency, throughput, and Wi-Fi link anomaly detector.
local sys = require "lookout.sys"

local M = {}
local MAX_ROUTER_EVENTS = 25
local MAX_DEV_EVENTS = 12
local COOLDOWN_S = 45

local state = {
  base_isp_ms = nil,
  peak_wan_bps = 10e6,
  wan_link_ts = 0,
  wan_link = nil,
  router_events = {},
  dev_events = {},
  last_fire = {},
  hold_until = {},
  hold_item = {},
}

local function label_of(L, d)
  local mac = (d.mac or ""):lower()
  local nm = (L.names and L.names[mac]) or d.name or d.host
  if type(nm) == "string" and nm ~= "" and nm ~= mac then return nm end
  return d.ip4 or mac
end

local function push_bounded(list, item, max_n)
  table.insert(list, 1, item)
  while #list > max_n do table.remove(list) end
end

local function can_fire(key, t)
  local prev = state.last_fire[key]
  if prev and (t - prev) < COOLDOWN_S then return false end
  state.last_fire[key] = t
  return true
end

local function read_wan_sta_link(L, t)
  local wan_if = L.wan_if or (L.cfg and L.cfg.wan_if)
  if type(wan_if) ~= "string" or not wan_if:match("sta") then return nil end
  if (t - state.wan_link_ts) < 10 and state.wan_link ~= nil then return state.wan_link end
  state.wan_link_ts = t
  local out = sys.run("iw dev " .. wan_if .. " link 2>/dev/null") or ""
  if out == "" or out:find("Not connected", 1, true) then
    state.wan_link = { ifname = wan_if, connected = false }
    return state.wan_link
  end
  local sig = tonumber((out:match("signal:%s*(%-?%d+)")))
  local tx_mbps = tonumber((out:match("tx bitrate:%s*([%d%.]+)%s*MBit/s")))
  local rx_mbps = tonumber((out:match("rx bitrate:%s*([%d%.]+)%s*MBit/s")))
  local freq = tonumber((out:match("freq:%s*(%d+)")))
  state.wan_link = { ifname = wan_if, connected = true, signal_dbm = sig, tx_mbps = tx_mbps, rx_mbps = rx_mbps, freq = freq }
  return state.wan_link
end

function M.evaluate(L, doc, x)
  local t = math.floor(x.t or sys.now())
  local wan = doc.wan or {}
  local rtr = doc.router or {}
  local devs = doc.devices or {}
  local down_bps = tonumber(wan.down_bps) or 0
  local up_bps = tonumber(wan.up_bps) or 0
  local tot_bps = down_bps + up_bps
  if tot_bps > state.peak_wan_bps then state.peak_wan_bps = tot_bps end

  local isp_ms = (L.lat and tonumber(L.lat.isp)) or nil
  if isp_ms and isp_ms > 0 then
    if not state.base_isp_ms then
      state.base_isp_ms = isp_ms
    elseif isp_ms < (state.base_isp_ms * 2.2) then
      state.base_isp_ms = state.base_isp_ms * 0.92 + isp_ms * 0.08
    end
  end

  local top_dev, top_bps = nil, 0
  for _, d in ipairs(devs) do
    local b = (tonumber(d.down_bps) or 0) + (tonumber(d.up_bps) or 0)
    if b > top_bps then top_bps = b; top_dev = d end
  end

  local router_active = {}
  local base_ms = state.base_isp_ms or 25
  local high_isp = isp_ms and (isp_ms >= 100 or (isp_ms >= 65 and isp_ms > base_ms * 2.8))

  -- 1. Router-level checks
  if high_isp then
    if tot_bps >= 8e6 then
      local who = top_dev and label_of(L, top_dev) or "active traffic"
      local mbps = math.floor(tot_bps / 1e5 + 0.5) / 10
      local detail = string.format("WAN ping jumped to %d ms (baseline ~%d ms) while %s was using %.1f Mbps — likely bufferbloat/queue saturation.",
        math.floor(isp_ms + 0.5), math.floor(base_ms + 0.5), who, mbps)
      router_active[#router_active + 1] = { code = "bufferbloat", severity = "warn", title = "WAN Bufferbloat / Queue Spike", detail = detail }
      if can_fire("rtr:bufferbloat", t) then
        push_bounded(state.router_events, { ts = t, scope = "router", code = "bufferbloat", severity = "warn", title = "WAN Bufferbloat / Queue Spike", detail = detail, mac = top_dev and top_dev.mac or nil }, MAX_ROUTER_EVENTS)
      end
    elseif tot_bps < 2e6 then
      local detail = string.format("WAN ping spiked to %d ms (baseline ~%d ms) while local traffic was idle (< 2 Mbps) — issue originates upstream of the router.",
        math.floor(isp_ms + 0.5), math.floor(base_ms + 0.5))
      router_active[#router_active + 1] = { code = "isp_jitter", severity = "warn", title = "Upstream ISP / Modem Latency Spike", detail = detail }
      if can_fire("rtr:isp_jitter", t) then
        push_bounded(state.router_events, { ts = t, scope = "router", code = "isp_jitter", severity = "warn", title = "Upstream ISP / Modem Latency Spike", detail = detail }, MAX_ROUTER_EVENTS)
      end
    end
  end

  local sta = read_wan_sta_link(L, t)
  if sta and sta.connected then
    if sta.tx_mbps and sta.tx_mbps < 150 then
      local detail = string.format("Wireless WAN (%s) link rate dropped to %.0f Mbps (signal %s dBm), capping total router speed.",
        sta.ifname, sta.tx_mbps, sta.signal_dbm and tostring(sta.signal_dbm) or "?")
      router_active[#router_active + 1] = { code = "wan_sta_rate", severity = "warn", title = "Wireless Uplink Rate Drop", detail = detail }
      if can_fire("rtr:wan_sta_rate", t) then
        push_bounded(state.router_events, { ts = t, scope = "router", code = "wan_sta_rate", severity = "warn", title = "Wireless Uplink Rate Drop", detail = detail }, MAX_ROUTER_EVENTS)
      end
    elseif sta.signal_dbm and sta.signal_dbm <= -73 then
      local detail = string.format("Wireless WAN (%s) signal is weak (%d dBm), increasing packet retries and latency.", sta.ifname, sta.signal_dbm)
      router_active[#router_active + 1] = { code = "wan_sta_sig", severity = "warn", title = "Weak Wireless Uplink Signal", detail = detail }
      if can_fire("rtr:wan_sta_sig", t) then
        push_bounded(state.router_events, { ts = t, scope = "router", code = "wan_sta_sig", severity = "warn", title = "Weak Wireless Uplink Signal", detail = detail }, MAX_ROUTER_EVENTS)
      end
    end
  end

  local cpu_pct = tonumber(rtr.cpu_pct) or 0
  if cpu_pct >= 85 then
    local detail = string.format("Router CPU load reached %d%% during active forwarding — packet queueing or SoftIRQ saturation.", math.floor(cpu_pct + 0.5))
    router_active[#router_active + 1] = { code = "cpu_sat", severity = "warn", title = "Router CPU / SoftIRQ Load Spike", detail = detail }
    if can_fire("rtr:cpu_sat", t) then
      push_bounded(state.router_events, { ts = t, scope = "router", code = "cpu_sat", severity = "warn", title = "Router CPU / SoftIRQ Load Spike", detail = detail }, MAX_ROUTER_EVENTS)
    end
  end

  -- 2. Per-device checks
  local affected_devices = 0
  for _, d in ipairs(devs) do
    local mac = (d.mac or ""):lower()
    if mac ~= "" then
      local lk = d.link or {}
      local issues = {}
      local sig = tonumber(lk.signal_dbm)
      local tx_bps = tonumber(lk.tx_rate_bps)
      local tx_mbps = tx_bps and (tx_bps / 1e6) or nil
      local retry = tonumber(lk.retry_pct)
      local dlat = tonumber(d.latency_ms)
      local band = tostring(lk.band or "")
      local dname = label_of(L, d)

      if lk.type == "wifi" then
        local min_rate = (band == "5" or band == "6") and 45 or 18
        if tx_mbps and tx_mbps > 0 and tx_mbps < min_rate and (not sig or sig > -68) then
          local detail = string.format("%s GHz link rate collapsed to %.0f Mbps despite %s dBm signal — likely channel interference or airtime contention.",
            band ~= "" and band or "Wi-Fi", tx_mbps, sig and tostring(sig) or "good")
          issues[#issues + 1] = { code = "phy_drop", severity = "warn", title = "Wi-Fi Link Rate Drop", detail = detail }
        end
        if sig and sig <= -73 then
          local detail = string.format("Weak %s GHz signal (%d dBm)%s — speeds will drop and ping may spike.",
            band ~= "" and band or "Wi-Fi", sig, tx_mbps and string.format(" at %.0f Mbps link", tx_mbps) or "")
          issues[#issues + 1] = { code = "weak_signal", severity = "warn", title = "Weak Wi-Fi Signal", detail = detail }
        end
        if retry and retry >= 18 then
          local detail = string.format("%.1f%% of Wi-Fi packets had to be resent — causes stutter and sudden latency spikes on this device.", retry)
          issues[#issues + 1] = { code = "high_retry", severity = "warn", title = "High Packet Retransmissions", detail = detail }
        end
      end

      local lat_thresh = (band == "5" or band == "6") and 115 or 90
      if dlat and dlat >= lat_thresh and (not isp_ms or isp_ms < 55) then
        local detail = string.format("Device hop latency spiked to %d ms while router WAN ping stayed normal (%s ms) — local link bottleneck on this device.",
          math.floor(dlat + 0.5), isp_ms and tostring(math.floor(isp_ms + 0.5)) or "ok")
        issues[#issues + 1] = { code = "dev_latency", severity = "warn", title = "Isolated Device Latency Spike", detail = detail }
      end

      state.dev_events[mac] = state.dev_events[mac] or {}
      local seen_codes = {}
      for _, iss in ipairs(issues) do
        local hk = "dev:" .. mac .. ":" .. iss.code
        seen_codes[iss.code] = true
        state.hold_until[hk] = t + 20
        state.hold_item[hk] = iss
        if can_fire(hk, t) then
          push_bounded(state.dev_events[mac], { ts = t, code = iss.code, severity = iss.severity, title = iss.title, detail = iss.detail }, MAX_DEV_EVENTS)
          push_bounded(state.router_events, { ts = t, scope = "device", mac = mac, device = dname, code = iss.code, severity = iss.severity, title = dname .. ": " .. iss.title, detail = iss.detail }, MAX_ROUTER_EVENTS)
        end
      end
      for _, code in ipairs({ "phy_drop", "weak_signal", "high_retry", "dev_latency" }) do
        local hk = "dev:" .. mac .. ":" .. code
        if not seen_codes[code] and state.hold_until[hk] and t <= state.hold_until[hk] and state.hold_item[hk] then
          issues[#issues + 1] = state.hold_item[hk]
        end
      end

      if #issues > 0 then affected_devices = affected_devices + 1 end
      d.diag = {
        status = #issues > 0 and "warn" or "ok",
        issues = issues,
        events = state.dev_events[mac],
        wan_sta = sta,
      }
    end
  end

  local status = (#router_active > 0 or affected_devices > 0) and "warn" or "ok"
  doc.diagnostics = {
    status = status,
    isp_ping_ms = isp_ms and math.floor(isp_ms + 0.5) or nil,
    baseline_ping_ms = state.base_isp_ms and math.floor(state.base_isp_ms + 0.5) or nil,
    affected_devices = affected_devices,
    wan_sta = sta,
    active = router_active,
    events = state.router_events,
  }
end

return M
