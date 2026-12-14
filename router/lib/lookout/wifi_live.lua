-- Evidence for a local AP change. Keep generated hostapd settings (including
-- credentials) inside this module. Never return or log the configuration.
local sys = require "lookout.sys"
local M = {}

local function status(n)
  if not n.ifname or n.ifname == "" then return end
  local st = sys.rpc("hostapd." .. n.ifname, "get_status")
  if st and st.status == "ENABLED" and st.ssid == n.ssid and type(st.phy) == "string"
    and st.phy:match("^phy%d+$") then return st.phy end
end

-- Only the simple, single-phy mac80211 layout. A BSS is delimited by interface=
-- or bss=; do not match a key or a flag from another network on the same radio.
local function generated(phy, n, cfg)
  local text = sys.readf("/var/run/hostapd-" .. phy .. ".conf")
  if not text or not cfg then return false end
  local active, b
  for line in text:gmatch("[^\n]+") do
    local k, v = line:match("^([%w_]+)=(.*)$")
    if k == "interface" or k == "bss" then
      active = v == n.ifname
      if active then if b then return false end; b = {} end
    elseif active and k then b[k] = v end
  end
  local live = sys.rpc("hostapd", "bss_info", { iface=n.ifname })
  if not b or not live or live.ssid ~= n.ssid or live.wpa_key_mgmt ~= b.wpa_key_mgmt
    or tostring(live.wpa) ~= tostring(b.wpa) or b.ssid ~= n.ssid or cfg.ssid ~= n.ssid or cfg.device ~= n.radio
    or (b.ignore_broadcast_ssid or "0") ~= (cfg.hidden or "0")
    -- Some drivers set ap_isolate for bridge hairpin forwarding by
    -- default. An explicit isolation setting still has to match exactly.
    or (cfg.isolate ~= nil and (b.ap_isolate or "0") ~= cfg.isolate) then return false end
  local enc = (cfg.encryption or ""):gsub("%+ccmp$", "")
  if enc == "none" then return not b.wpa or b.wpa == "0" end
  if b.wpa ~= "2" then return false end
  if enc == "owe" then return b.wpa_key_mgmt == "OWE" end
  local types = {}
  for word in (b.wpa_key_mgmt or ""):gmatch("%S+") do types[word] = true end
  if (types.SAE == true) ~= (enc == "sae" or enc == "sae-mixed")
    or (types["WPA-PSK"] == true) ~= (enc == "psk2" or enc == "sae-mixed") then return false end
  if type(cfg.key) ~= "string" or #cfg.key < 8 then return false end
  return (#cfg.key < 64 and b.wpa_passphrase == cfg.key) or (#cfg.key == 64 and b.wpa_psk == cfg.key)
end

function M.matches(n, cfg)
  local phy = status(n)
  return phy and generated(phy, n, cfg)
end

-- A separate combination may allow e.g. one AP plus a station, but not two
-- APs. Require both limits in the same combination, and no other active modes.
local function capacity(phy, count)
  local actual, here = 0, false
  for line in sys.sh("iw dev"):gmatch("[^\n]+") do
    local id = line:match("^phy#(%d+)")
    if id then here = phy == "phy" .. id end
    if here and line:match("^%s*type ") then
      if not line:match("^%s*type AP%s*$") then return false end
      actual = actual + 1
    end
  end
  if actual ~= count then return false end
  local info = sys.sh("iw phy " .. phy .. " info")
  local combinations = info:match("valid interface combinations:%s*(.*)") or ""
  for group in combinations:gmatch("%*%s*(#[^*]+)") do
    local total = tonumber(group:match("total%s*<=%s*(%d+)"))
    if total and total > count then
      for modes, limit in group:gmatch("#{([^}]+)}%s*<=%s*(%d+)") do
        for mode in modes:gmatch("[^,]+") do
          if mode:match("^%s*AP%s*$") and tonumber(limit) > count then return true end
        end
      end
    end
  end
  return false
end

local function watcher(ctx)
  local base = ctx.base or ctx.cfg.base
  if type(base) ~= "string" or not base:match("^/[%w_./%-]+$") or not ctx.run:match("^/[%w_./%-]+$") then return end
  return "ucode " .. base .. "/lib/lookout/wifi-watch.uc"
end

function M.watch(ctx, marker, ifname)
  local command = watcher(ctx)
  if not command or not ifname:match("^[%w_.%-]+$") then return false end
  sys.exec(command .. " " .. marker .. " " .. ifname .. " </dev/null >/dev/null 2>&1 &")
  for _ = 1, 20 do
    if sys.readf(marker) == "waiting" then return true end
    sys.sleep(0.025)
  end
  return false
end

function M.restrict(doc, settings, ctx)
  local cmd = watcher(ctx)
  local events = cmd and sys.sh(cmd .. " >/dev/null 2>&1 && echo yes") == "yes\n"
  local allowed = {}
  for _, radio in ipairs(doc.radios) do
    local phy, count, ok = nil, 0, true
    for _, n in ipairs(doc.networks) do
      if n.radio == radio.id and n.enabled then
        local p = status(n)
        if not p or (phy and phy ~= p) or not generated(p, n, settings[n.live_id or n.id]) then ok = false; break end
        phy, count = p, count + 1
      end
    end
    if ok and phy then
      radio.can_add = capacity(phy, count)
      allowed[radio.id] = radio
    else radio.can_add = false end
  end
  for _, n in ipairs(doc.networks) do
    local radio = allowed[n.radio]
    if not radio then n.editable, n.removable = false, false end
    n.can_password = events and n.editable and n.enabled and n.can_password or false
    n.can_enable = n.editable and not n.enabled and radio.can_add and doc[n.network] == true or false
    n.can_options = events and n.editable and n.enabled or false
    local key = settings[n.id] and settings[n.id].key
    n.can_security = n.can_password and type(key) == "string" and #key >= 8 and #key <= 63 or false
  end
  return next(allowed) ~= nil
end
return M
