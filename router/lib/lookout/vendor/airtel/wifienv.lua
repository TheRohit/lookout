-- vendor/airtel/wifienv: the channel picture (lib/lookout/wifienv.lua) on the AOT5222ZY, from the
-- Realtek rtk_wifi6 driver's proc files under /proc/net/rtk_wifi6/<if>/. The driver is
-- crash-prone when asked to scan (profile quirk wifi_survey), so this never writes to a proc
-- file and never runs iw; it shows what the driver holds from its own last scan. apply() (below)
-- changes a radio through the vendor settings service only.
--   survey_info  neighbours: index bssid ch wmode RSSI SdBm Noise age flag ssid
--   acs          the same neighbours with width and secondary-channel offset (1 above, 3 below)
--   chan_info    ch:score per allowed channel; read as the share of time the channel was clear,
--                so busy = 100 - score (matches: the quiet radar channels score 99, the radio's
--                own channel the lowest). 0 is no reading, not 100% busy: after the 2026-12-08
--                reboot the radio's own block (36-64) and every 2.4 GHz channel read 0 while
--                149-161 read 96-100; the same file read 65-99 everywhere before it
--   chan_plan    the allowed channels with DFS flags and the radar ban (non_ocp)
--   ap_info      SSID and the channel and width in use
--   mib_dfs      radar_detect_count and the uptime of the last channel change
-- The width and channel set come from the vendor's hostapd config, /var/hostapd.conf.<if>.
-- Plain parsers (pinned by tests): parse_survey, parse_acs, parse_chan_info, parse_chan_plan,
--   parse_ap_info, parse_dfs(text, uptime, now) -> { count, at? }
local sys = require "lookout.sys"
local W = require "lookout.wifienv"

local M = { SRC = "rtk_wifi6" }
local MAC = "(%x%x:%x%x:%x%x:%x%x:%x%x:%x%x)"

function M.parse_survey(t)
  local out = {}
  for line in (t or ""):gmatch("[^\n]+") do
    local mac, ch, mode, _, dbm, _, age, _, ssid =
      line:match("^%s*%d+%s+" .. MAC .. "%s+(%d+)%s+(%S+)%s+(%d+)%s+(%-?%d+)%s+(%-?%d+)%s+(%d+)%s+(%S+)(.*)$")
    if mac then
      ssid = ssid:match("^%s*(.-)%s*$")
      out[#out + 1] = { bssid = mac:lower(), ch = tonumber(ch), gen = W.gen(mode), signal_dbm = tonumber(dbm),
                        ssid = ssid ~= "" and ssid or nil, age = tonumber(age) }
    end
  end
  return out
end

function M.parse_acs(t)
  local out = {}
  for line in (t or ""):gmatch("[^\n]+") do
    local mac, bw, off = line:match("^%s*%d+%s+" .. MAC .. "%s+%d+%s+%d+%s+(%d+)MHz%s+(%d+)")
    if mac then out[mac:lower()] = { width_mhz = tonumber(bw), below = tonumber(off) == 3 or nil } end
  end
  return out
end

function M.parse_chan_info(t)
  local out = {}
  for ch, v in (t or ""):gmatch("(%d+):(%d+)") do
    v = tonumber(v)
    if v and v > 0 and v <= 100 then out[tonumber(ch)] = 100 - v end
  end
  return out
end

function M.parse_chan_plan(t)
  local out = {}
  for line in (t or ""):gmatch("[^\n]+") do
    local ch, f, nonocp, _, flags = line:match("^%s*(%d+)%s+(%d+)%s+(%d+)%s+(%d+)%s*(.-)%s*$")
    if ch and W.freq_ch(tonumber(f)) then
      out[#out + 1] = { ch = tonumber(ch), dfs = flags:find("DFS", 1, true) and true or nil,
                        barred = tonumber(nonocp) > 0 or nil }
    end
  end
  return out
end

function M.parse_ap_info(t)
  t = t or ""
  local ch = tonumber(t:match("cur_channel=(%d+)") or "")
  if not ch then return nil end
  return { ssid = t:match("SSID=([^\n]*)"), channel = ch, width_mhz = tonumber(t:match("cur_bwmode=%d+%((%d+)MHz%)") or "") }
end

-- radar_detect_count: N; "last change channel time: S s" is how long ago the radio last moved
-- (or narrowed, as it does when it hears radar): it counts up, 60 more a minute later (checked on
-- the router 2026-12-08). count resets at boot.
function M.parse_dfs(t, uptime, now)
  local n = tonumber((t or ""):match("radar_detect_count:%s*(%d+)") or "")
  if not n then return nil end
  local s = tonumber(t:match("last change channel time:%s*(%d+)") or "")
  local at = (n > 0 and s and uptime and now and s <= uptime) and math.floor(now - s) or nil
  return { count = n, at = at }
end

local function rd(ifn, f) return sys.readf("/proc/net/rtk_wifi6/" .. ifn .. "/" .. f) end
local function ifaces(ctx)
  local out = {}
  for _, ifn in ipairs(ctx.cfg.wifi or {}) do if type(ifn) == "string" and ifn:match("^[%w%-_]+$") then out[#out + 1] = ifn end end
  return out
end
local function uptime() return tonumber((sys.readf("/proc/uptime") or ""):match("^(%S+)") or "") end

function M.radios(ctx)
  local out, up = {}, uptime()
  for _, ifn in ipairs(ifaces(ctx)) do
    local ap = M.parse_ap_info(rd(ifn, "ap_info"))
    if ap then
      local band = ap.channel <= 14 and "2.4" or "5"
      local conf = sys.readf("/var/hostapd.conf." .. ifn) or ""
      local cs = tonumber(conf:match("\nchannel=(%d+)") or "")
      local env = M.parse_acs(rd(ifn, "acs"))
      local nets, newest = {}, nil
      for _, n in ipairs(M.parse_survey(rd(ifn, "survey_info"))) do
        local e = env[n.bssid] or {}
        n.width_mhz, n.below = e.width_mhz or 20, e.below
        if n.age and (not newest or n.age < newest) then newest = n.age end
        n.age = nil; nets[#nets + 1] = n
      end
      local busy = M.parse_chan_info(rd(ifn, "chan_info"))
      out[#out + 1] = { id = ifn, band = band, ssid = ap.ssid, channel = ap.channel, width_mhz = ap.width_mhz,
                        width_set_mhz = W.conf_width(conf), channel_set = cs == 0 and "auto" or cs,
                        allowed = M.parse_chan_plan(rd(ifn, "chan_plan")), busy = busy, busy_src = next(busy) and "chan_info" or nil,
                        nets = nets,
                        -- age is in ms (it grows 1000 a second); the newest entry dates the scan
                        scanned_at = (newest and up and newest / 1000 <= up) and math.floor(ctx.now - newest / 1000) or nil }
    end
  end
  return out
end

-- Changes go through the vendor settings service, as a person changing them in the web UI would
-- (ccctest; the same path that set these radios to 36/160 and 11 on 2026-12-05): its Wi-Fi
-- daemon writes the hostapd config and restarts the radio. Auto channel goes off so the choice
-- stays put.
-- A restore must change something: the daemon takes a request that rewrites the same values
-- ("SAVE: success") but leaves the radio running as it was (seen on the router 2026-12-08). So a
-- restore moves the primary channel to another channel of the same block that is never shared
-- with radar (36 <-> 40 for 36-64): same block, same width, one restart, back at the set width.
M.WLAN = { ["2.4"] = 1, ["5"] = 5 }   -- InternetGatewayDevice.LANDevice.1.WLANConfiguration.<n>
function M.ccc(p)
  local n = M.WLAN[p.band]
  local ch, w = tonumber(p.ch), tonumber(p.width)
  if not n or not ch or ch ~= math.floor(ch) then return nil end
  local t = { "RDMNAME config;", "REQUEST;", "SEL InternetGatewayDevice.LANDevice.1.WLANConfiguration." .. n .. ";",
              "SET AutoChannelEnable boolean 0;", "SET Channel uint8 " .. ch .. ";" }
  if w then t[#t + 1] = "SET X_5067F0_Bandwidth string " .. math.floor(w) .. "MHz;" end
  t[#t + 1] = "SAVE;"; t[#t + 1] = "SEND;"
  return table.concat(t, "\n") .. "\n"
end
-- the primary a restore moves to: another non-radar channel of the block, nil when there is none
function M.restore_ch(p)
  for _, c in ipairs(p.cs or {}) do if c ~= p.ch then return c end end
  return nil
end
function M.apply(ctx, p)
  if p.restore then
    local alt = M.restore_ch(p)
    if not alt then return nil, "no_restart" end
    p.ch = alt
  end
  local text = M.ccc(p)
  if not text then return nil, "band" end
  local run = ctx.run or ctx.cfg.run_dir
  local f = run .. "/chan.ccc"
  if not sys.writef(f, text) then return nil, "write" end
  -- a moment later, in the background: the API answers before the radio goes down
  sys.exec("(sleep 2; ccctest -f " .. f .. " > " .. run .. "/chan.log 2>&1; rm -f " .. f .. ") </dev/null >/dev/null 2>&1 &")
  return true
end

function M.radar(ctx)
  local out, up = {}, uptime()
  local boot = up and math.floor(ctx.now - up) or nil
  for _, ifn in ipairs(ifaces(ctx)) do
    local d = M.parse_dfs(rd(ifn, "mib_dfs"), up, ctx.now)
    if d then out[ifn] = { count = d.count, boot = boot, events = d.at and { { at = d.at } } or {} } end
  end
  return out
end

return M
