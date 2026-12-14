-- Local APs only. Neither UCI nor netifd's config tables may cross this boundary.
local sys = require "lookout.sys"
local U = require "lookout.probes.putil"
local utf8_ok = require("lookout.peers").utf8_ok
local M = {}

local labels = { none = "Open", owe = "Enhanced Open", psk = "WPA", psk2 = "WPA2",
  ["psk-mixed"] = "WPA/WPA2", sae = "WPA3", ["sae-mixed"] = "WPA2/WPA3",
  wpa2 = "WPA2 Enterprise", wpa3 = "WPA3 Enterprise" }
local simple = { none = true, psk2 = true, sae = true, ["sae-mixed"] = true, owe = true }
local function name(s)
  return type(s) == "string" and #s <= 63 and s:match("^[%w_]+$") or nil
end
local function iface(s)
  return type(s) == "string" and #s <= 15 and s:match("^[%w_.%-]+$") or ""
end
local function ssid(s)
  return type(s) == "string" and #s <= 32 and not s:find("%c") and utf8_ok(s) and s or ""
end
local function valid_ssid(s)
  return ssid(s) ~= "" and not s:find("^ ") and not s:find(" $") and not s:find("\194[\128-\159]")
end
local function managed(id)
  return name(id) and #id == 20 and id:match("^lookout_%x+$") ~= nil
end
local function band(s)
  return ({ ["2.4"] = "2.4", ["5"] = "5", ["6"] = "6", ["60"] = "60" })[s] or U.band(s) or ""
end
local function yes(v) return v == true or v == 1 or v == "1" or v == "on" or v == "true" or v == "yes" end
local function flag(v) return v == nil or v == "0" or v == "1" end
local function tab(v) return type(v) == "table" and v or {} end

-- Keep section selectors (including anonymous ones for display) and only public options.
-- Reject broken quoting rather than interpreting a continuation of a secret as a new line.
local public = { device=true, mode=true, network=true, encryption=true, ssid=true, disabled=true,
  hidden=true, band=true, hwmode=true, type=true, isolate=true, ieee80211w=true, dtim_period=true,
  lookout_managed=true }
-- Allow ordinary tuning without ever retaining its values. Unknown AP options
-- (FT, WDS, RADIUS, per-station keys, MLO, etc.) need their own planner.
local tuning = { key=true, ifname=true, macaddr=true, wmm=true, uapsd=true, multicast_to_unicast=true,
  disassoc_low_ack=true, maxassoc=true, short_preamble=true, wpa_group_rekey=true,
  wpa_disable_eapol_key_retries=true, sae_pwe=true, ieee80211k=true, bss_transition=true,
  rrm_neighbor_report=true, rrm_beacon_report=true, ocv=true, beacon_prot=true }
local function complex(key)
  return key:find("mlo") or key:find("mld") or key:find("backhaul") or key == "multi_ap" or key == "wds"
end
local function parse(text)
  local sections, order = {}, {}
  for line in (text or ""):gmatch("[^\n]+") do
    local id, kind = line:match("^wireless%.([^.=]+)=([%w_-]+)$")
    if id then
      if sections[id] then return end
      sections[id] = { kind=kind, o={} }
      order[#order+1] = id
    else
      local sec, key, raw = line:match("^wireless%.([^.=]+)%.([%w_]+)=(.*)$")
      local s = sections[sec]
      if not s then return end
      local value = raw:match("^'(.*)'$")
      if not value then return end
      local stripped = value:gsub("'\\''", ""):gsub("' '", "")
      if stripped:find("'", 1, true) then return end
      if complex(key) or value:find("' '", 1, true) then s.complex = true end
      if public[key] then
        s.o[key] = value:gsub("'\\''", "'")
      elseif s.kind == "wifi-iface" and not tuning[key] then
        s.complex = true
      end
    end
  end
  return sections, order
end

local function fallback(radios)
  local out = {}
  for _, r in ipairs(tab(radios)) do
    if not r.node then
      for _, b in ipairs(tab(r.bss)) do
        local up
        if type(r.up) == "boolean" then up = r.up end
        out[#out+1] = { id="live:" .. (#out+1), radio=iface(r.id), band=band(r.band), ifname=iface(b.ifname),
          ssid=ssid(b.ssid), up=up, hidden=yes(b.hidden), security="Unknown",
          network=name(b.segment) or "", editable=false }
      end
    end
  end
  return { networks=out, supported=false, radios={}, lan=false, guest=false }
end

local function device_band(d, c)
  return band(d.band or c.band or (d.hwmode == "11g" and "2g" or d.hwmode == "11a" and "5g"))
end

local function simple_live(c)
  for k in pairs(tab(c)) do
    if type(k) ~= "string" or complex(k) then return false end
  end
  return true
end

function M.inventory(wirelessText, status, radios)
  local sections, order = parse(wirelessText)
  if not sections then return fallback(radios) end
  local out, shared, counts = {}, {}, {}
  local observed = fallback(radios).networks
  local function key(rid, label) return rid .. ":" .. label end
  for _, id in ipairs(order) do
    local s = sections[id]
    if s.kind == "wifi-iface" and s.o.device then
      local k = key(s.o.device, ssid(s.o.ssid))
      counts[k] = (counts[k] or 0) + 1
      if s.o.mode ~= "ap" or s.complex or counts[k] > 1 or not valid_ssid(s.o.ssid)
        or not name(s.o.network) or not simple[(s.o.encryption or ""):gsub("%+ccmp$", "")] then
        shared[s.o.device] = true
      end
    end
  end
  local active, candidates, unmatched = {}, {}, {}
  for _, id in ipairs(order) do
    local s, r = sections[id], tab(tab(status)[id])
    local d, c = s.o, tab(r.config)
    local b = device_band(d, c)
    if s.kind == "wifi-device" and name(id) and d.type == "mac80211" and not s.complex
      and not shared[id] and (b == "2.4" or b == "5") and (not c.band or band(c.band) == b)
      and flag(d.disabled) and not yes(d.disabled) and yes(r.up) and type(r.interfaces) == "table"
      and not yes(r.pending) and not yes(r.disabled) and not yes(c.disabled) and simple_live(c) then
      active[id] = b
      for _, i in ipairs(r.interfaces) do
        unmatched[i] = id
        local conf = tab(tab(i).config)
        if (conf.mode and conf.mode ~= "ap") or not simple_live(conf) then active[id] = nil end
      end
    end
  end
  for _, id in ipairs(order) do
    local s = sections[id]
    local o = s.o
    if s.kind == "wifi-iface" and o.mode == "ap" and (name(id) or id:match("^@wifi%-iface%[%d+%]$")) then
      local rid = name(o.device) or ""
      local dev = sections[rid] or {}
      local d, r = dev.o or {}, tab(status)[rid]
      local enabled = not yes(o.disabled) and not yes(d.disabled)
      local label, live, duplicate = ssid(o.ssid)
      local unique = label ~= "" and counts[key(rid, label)] == 1
      for _, i in ipairs(tab(tab(r).interfaces)) do
        local c = tab(tab(i).config)
        -- Anonymous sections have a generated cfg… name in netifd, not UCI's @… selector.
        if tab(i).section == id or (id:sub(1,1) == "@" and unique and c.ssid == label and c.mode == "ap") then
          unmatched[i] = nil
          duplicate, live = live ~= nil, i
        end
      end
      local i = live or {}
      local c = tab(i.config)
      local conflict = duplicate or (c.mode and c.mode ~= "ap") or (c.ssid and c.ssid ~= label)
        or (c.encryption and c.encryption ~= o.encryption)
      local ifn = not conflict and iface(i.ifname) or ""
      local up
      if not enabled or tab(r).up == false or yes(tab(r).disabled) or yes(tab(tab(r).config).disabled)
        or yes(i.disabled) or yes(c.disabled) or i.up == false then up = false
      elseif ifn ~= "" and yes(tab(r).up) then up = true end
      -- A missing status reply isn't evidence of a stopped radio. Reconcile only
      -- a unique local observation; never guess between two same-name interfaces.
      local match
      for _, b in ipairs(observed) do
        if ifn ~= "" and b.ifname == ifn then
          if b.ssid ~= "" and b.ssid ~= label then conflict, ifn, up = true, "", nil
          else match = b end
          break
        elseif not live and unique and enabled and b.radio == rid and b.ssid == label then
          if match then match = nil; break end
          match = b
        end
      end
      if match then
        match.matched = true
        ifn = match.ifname
        if up == nil then up = match.up end
      end
      local enc = (o.encryption or ""):gsub("%+ccmp$", "")
      local net = name(o.network) or ""
      local ready = not conflict and ((enabled and live and up == true)
        or (not enabled and (not live or yes(i.disabled) or yes(c.disabled))))
      if not ready or not flag(o.disabled) or not flag(o.hidden) or not flag(o.isolate) then active[rid] = nil end
      local editable = name(id) ~= nil and unique and active[rid] ~= nil
      -- Keep the display selector read-only. rpcd and netifd identify a
      -- live anonymous sibling by its generated cfg… section name instead.
      local live_id = not name(id) and not conflict and name(i.section) or nil
      out[#out+1] = { id=id, live_id=live_id, radio=rid, band=device_band(d, tab(tab(r).config)),
        ifname=ifn, ssid=label, enabled=enabled, up=up, hidden=yes(o.hidden),
        security=labels[enc] or "Unknown", network=net, editable=editable, isolate=yes(o.isolate),
        can_password=editable and (enc == "psk2" or enc == "sae" or enc == "sae-mixed"),
        removable=editable and managed(id) and o.lookout_managed == "1" }
    end
  end
  for _, b in ipairs(observed) do
    if not b.matched then out[#out+1] = b; active[b.radio] = nil end
  end
  -- An unaccounted live interface may be a backhaul or a stale AP.
  for _, rid in pairs(unmatched) do active[rid] = nil end
  for _, n in ipairs(out) do
    if not active[n.radio] then n.editable, n.can_password, n.removable = false, false, false end
  end
  for _, id in ipairs(order) do
    if active[id] then candidates[#candidates+1] = { id=id, band=active[id] } end
  end
  return { networks=out, supported=#candidates > 0, radios=candidates, lan=false, guest=false }
end

-- Do not infer bridge membership from a device name. netifd reports both
-- the active L3 device and the kernel bridge's member list.
function M.bridge(segment, member)
  if segment ~= "lan" and segment ~= "guest" then return end
  local st = tab(sys.ubus("network.interface." .. segment, "status"))
  local dev = iface(st.device or st.l3_device)
  if st.up ~= true or yes(st.pending) or not dev:match("^br%-.+")
    or (st.l3_device and st.l3_device ~= dev) then return end
  local info = tab(sys.ubus("network.device", "status", { name=dev }))
  if info.type ~= "bridge" or type(info["bridge-members"]) ~= "table" then return end
  if not member then return dev end
  for _, port in ipairs(info["bridge-members"]) do if port == member then return dev end end
end

function M.collect(cfg, radios)
  cfg = cfg or {}
  local p = cfg.P or (cfg.profile and require("lookout.config").profile(cfg.profile)) or {}
  if cfg.profile == "airtel-aot5222zy" or p.id == "airtel-aot5222zy"
    or p.wifi_change == false or cfg.wifi_change == false then
    return fallback(radios)
  end
  local doc = M.inventory(sys.uci_show("wireless"), sys.ubus("network.wireless", "status"), radios)
  if doc.supported then
    -- Only attach to existing, distinct bridges. This says nothing about firewall policy.
    local lan, guest = M.bridge("lan"), M.bridge("guest")
    doc.lan, doc.guest = lan ~= nil, lan ~= nil and guest ~= nil and guest ~= lan
  end
  return doc
end

local existing = { options=true, rename=true, password=true, enable=true, disable=true, remove=true }
function M.validate(args)
  args = tab(args)
  local action = args.action
  local a = { action=action }
  if action == "confirm" or action == "rollback" then
    if type(args.id) ~= "string" or #args.id ~= 32 or not args.id:match("^%x+$") then return nil, "invalid_id" end
    a.id = args.id
  else
    if not existing[action] and action ~= "add" then return nil, "invalid_action" end
    if not name(args.radio) then return nil, "invalid_radio" end
    a.radio = args.radio
    if action == "add" then
      if args.network ~= "lan" and args.network ~= "guest" then return nil, "invalid_network" end
      a.network = args.network
    else
      if not name(args.id) then return nil, "invalid_id" end
      if not valid_ssid(args.expected_ssid) then return nil, "invalid_ssid" end
      a.id, a.expected_ssid = args.id, args.expected_ssid
    end
    if action == "add" or action == "rename" then
      if not valid_ssid(args.ssid) then return nil, "invalid_ssid" end
      a.ssid = args.ssid
    end
    if action == "add" or action == "options" then
      for _, k in ipairs({ "hidden", "isolate" }) do
        if action == "options" or args[k] ~= nil then
          if type(args[k]) ~= "boolean" then return nil, "invalid_args" end
          a[k] = args[k]
        end
      end
      if args.security ~= nil then
        if args.security ~= "psk2" and args.security ~= "sae" and args.security ~= "sae-mixed" then return nil, "unsupported" end
        a.security = args.security
      end
    end
    if a.network == "guest" and a.isolate == false then return nil, "unsupported" end
    if action == "add" or action == "password" then
      local p = args.password
      if type(p) ~= "string" or #p < 8 or #p > 63 or p:find("[^ -~]") then return nil, "invalid_password" end
      a.password = p
    end
  end
  for k in pairs(args) do if a[k] == nil then return nil, "invalid_args" end end
  return a
end

-- Recollect just before planning. Plans may contain credentials; never publish them.
function M.plan(doc, args, new_id)
  local a, why = M.validate(args)
  if not a then return nil, why end
  local action = a.action
  if action ~= "add" and not existing[action] then return nil, "invalid_action" end
  if tab(doc).supported ~= true or type(doc.networks) ~= "table" then return nil, "unsupported" end
  local radio
  for _, r in ipairs(tab(doc.radios)) do
    if r.id == a.radio then
      if radio or (r.band ~= "2.4" and r.band ~= "5") then return nil, "unsupported" end
      radio = r
    end
  end
  if not radio or (action == "add" and radio.can_add == false) then return nil, "unsupported" end
  if a.security and a.security ~= "psk2" and not doc.sae then return nil, "unsupported" end
  local target, other
  for _, n in ipairs(doc.networks) do
    if action ~= "add" and n.id == a.id then
      if target then return nil, "stale" end
      target = n
    else
      if action == "add" and n.id == new_id then return nil, "duplicate" end
      if n.radio == a.radio and (n.ssid == a.ssid or n.ssid == a.expected_ssid) then return nil, "duplicate" end
      if n.enabled == true and n.up == true then other = true end
    end
  end
  if action == "add" then
    if not managed(new_id) then return nil, "invalid_id" end
    if doc[a.network] ~= true then return nil, "unsupported" end
    return { id=new_id, radio=a.radio, values={ device=a.radio, mode="ap", network=a.network,
      ssid=a.ssid, encryption=a.security or "psk2", key=a.password, lookout_managed="1",
      hidden=a.hidden and "1" or nil, isolate=(a.network == "guest" or a.isolate) and "1" or nil } }
  end
  if not target or target.ssid ~= a.expected_ssid or target.radio ~= a.radio then return nil, "stale" end
  if target.editable ~= true or (action == "enable" and target.can_enable == false)
    or (action == "options" and target.can_options == false)
    or (not target.enabled and action ~= "enable" and action ~= "remove") then return nil, "unsupported" end
  if type(target.enabled) ~= "boolean" or target.enabled ~= target.up then return nil, "stale" end
  local option, value
  if action == "rename" then
    if a.ssid == target.ssid then return nil, "unchanged" end
    option, value = "ssid", a.ssid
  elseif action == "options" then
    if a.security and (not target.can_password or target.can_security == false) then return nil, "unsupported" end
    if target.network == "guest" and not a.isolate then return nil, "unsupported" end
    local values = {}
    if target.hidden ~= a.hidden then values.hidden = a.hidden and "1" or "0" end
    if target.isolate ~= a.isolate then values.isolate = a.isolate and "1" or "0" end
    if a.security and labels[a.security] ~= target.security then
      values.encryption = a.security
      values.ieee80211w = a.security == "sae" and "2" or "1"
    end
    if not next(values) then return nil, "unchanged" end
    return { id=a.id, radio=a.radio, values=values }
  elseif action == "password" then
    if target.can_password ~= true then return nil, "unsupported" end
    option, value = "key", a.password
  elseif action == "remove" then
    if not managed(a.id) or target.removable ~= true then return nil, "unsupported" end
    if target.enabled and not other then return nil, "last_network" end
    return { id=a.id, radio=a.radio, remove=true }
  else
    local disable = action == "disable"
    if target.enabled ~= disable then return nil, "stale" end
    if disable and not other then return nil, "last_network" end
    option, value = "disabled", disable and "1" or "0"
  end
  return { id=a.id, radio=a.radio, option=option, value=value }
end

return M
