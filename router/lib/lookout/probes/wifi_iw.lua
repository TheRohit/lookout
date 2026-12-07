-- probes/wifi_iw: radios and associated stations from `iw dev <if> info` / `station dump`.
-- Phase 2 shape (the fields the v1 collector used); phase 3 maps it to wifi_p:radios() /
-- wifi_p:stations() of plan section 4, phase 5 adds wifi_hostapd and wifi_iwinfo.
--   radios(ifnames)  -> { { ifname, ssid, channel, band (5 | 2.4), width, txpower } }  (only interfaces that answer)
--   stations(radios) -> { [mac] = { mac, band, ifname, channel, ssid, rxb, txb, txp, txr, sig,
--                                    inactive (ms), link_tx, link_rx (Mbit/s), conn (s) } }
--   parse_info(ifname, text) / parse_stations(radio, text, out)   the parsers alone (tests)
local sys = require "lookout.sys"
local sh = sys.sh

local M = {}

function M.parse_info(ifn, o)
  local ch, mhz, w = o:match("channel (%d+) %((%d+) MHz%), width: (%d+)")
  if not ch then return nil end
  return { ifname = ifn, ssid = o:match("ssid ([^\n]+)") or "", channel = tonumber(ch),
           band = tonumber(mhz) > 4000 and 5 or 2.4, width = tonumber(w),
           txpower = tonumber(o:match("txpower ([%d%.]+)")) }
end

function M.radios(ifnames)
  local r = {}
  for _, ifn in ipairs(ifnames or {}) do
    local x = M.parse_info(ifn, sh("iw dev " .. ifn .. " info"))
    if x then r[#r + 1] = x end
  end
  return r
end

function M.parse_stations(r, text, st)
  local cur
  for line in text:gmatch("[^\n]+") do
    local mac = line:match("^Station (%S+)")
    if mac then cur = { mac = mac, band = r.band, ifname = r.ifname, channel = r.channel, ssid = r.ssid }; st[mac] = cur
    elseif cur then
      local k, v = line:match("^%s*([%a %-]+):%s*(.-)%s*$")
      if k == "rx bytes" then cur.rxb = tonumber(v)
      elseif k == "tx bytes" then cur.txb = tonumber(v)
      elseif k == "tx packets" then cur.txp = tonumber(v)
      elseif k == "tx retries" then cur.txr = tonumber(v)
      elseif k == "signal" then cur.sig = tonumber(v:match("(%-?%d+)"))
      elseif k == "inactive time" then cur.inactive = tonumber(v:match("(%d+)"))
      elseif k == "tx bitrate" then cur.link_tx = tonumber(v:match("([%d%.]+)"))
      elseif k == "rx bitrate" then cur.link_rx = tonumber(v:match("([%d%.]+)"))
      elseif k == "connected time" then cur.conn = tonumber(v:match("(%d+)")) end
    end
  end
  return st
end

function M.stations(rad)
  local st = {}
  for _, r in ipairs(rad) do M.parse_stations(r, sh("iw dev " .. r.ifname .. " station dump"), st) end
  return st
end

return M
