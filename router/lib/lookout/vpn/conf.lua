-- vpn/conf: a WireGuard connection's fields, checked, and the uci commands that make it (pure).
--
-- The page parses the provider's file and sends fields; nothing else from a request reaches a
-- command line. Every accepted pattern excludes quotes, spaces and shell characters, and every
-- value is single-quoted after its check anyway.
--
--   check(f) -> clean | nil, "conf", field     f = { private_key?, addresses (one IPv4 at least), dns4?, mtu?, public_key,
--                                   preshared_key?, endpoint_host, endpoint_port, allowed_all,
--                                   keepalive? }; any other key is dropped (PostUp and the like)
--   iface(slot) -> "lkvpn<N>"      peer(slot) -> "lkvpn<N>_peer"
--   uci(slot, f) -> { "uci ..." }  the network interface and its peer; private_key only when given
--                                   (an edit without one keeps the stored key). No `dns` option: it
--                                   would send the whole router's lookups through the VPN
--   remove_cmds(slot) -> { "uci ..." }
--   exit_rule_cmds(on) -> { "uci ..." }   lookout's exit rules as netifd rule / rule6 sections
--   home_zones(fw_secs) -> { name }   the zones whose devices may use a connection: "lan" first,
--                                   then every other zone that forwards to "wan" (a guest network)
--   zone_cmds(slots, zones[, extra]) -> { "uci ..." }   zone lookout_vpn holding lkvpn<N> of every
--                                   slot, and one forwarding per home zone (lookout_vpn_lan,
--                                   lookout_vpn_f2..). extra (tunnels set up outside lookout, round 6):
--                                   devices = { dev } join the zone (`list device`: a tunnel in no
--                                   zone); forwards = { { slot, zone, from = { home zone } } }: a
--                                   tunnel already in a zone gets lookout_vpn_c<N>_<k> from each home
--                                   zone that doesn't reach it yet; drop = { section } goes first.
--                                   The zone exists only while it holds a slot or a device
--   zone_remove_cmds([names]) -> { "uci ..." }   every section the above can make (and names)
--   zone_conflict(fw_secs, slot) -> zone name | nil   another zone already covers lkvpn<N>
--   batch(cmds) -> text            the same commands as `uci batch` input (secrets stay off the
--                                   command line: the job feeds this through a root-only file)
--   KEEPALIVE                      persistent_keepalive (a file's shorter value is kept)
local M = { KEEPALIVE = 25, ZONE = "lookout_vpn", MAX_ZONES = 8 }

local KEY = "^[A-Za-z0-9+/]+=$"
local function key(v) return type(v) == "string" and #v == 44 and v:match(KEY) ~= nil end
M.key = key

local function ip4(v)
  if type(v) ~= "string" then return nil end
  local a, b, c, d = v:match("^(%d+)%.(%d+)%.(%d+)%.(%d+)$")
  if not d then return nil end
  for _, x in ipairs({ a, b, c, d }) do if #x > 3 or tonumber(x) > 255 or (#x > 1 and x:sub(1, 1) == "0") then return nil end end
  return v
end
M.ip4 = ip4
-- a full IPv6 literal: eight groups of 1-4 hex digits, or fewer around one "::" (no zone id, no
-- embedded IPv4)
local function groups(t)   -- "a:b:c" -> 3, "" -> 0, nil when a group is empty or longer than 4
  if t == "" then return 0 end
  local n = 0
  for g in (t .. ":"):gmatch("([^:]*):") do
    if #g < 1 or #g > 4 then return nil end
    n = n + 1
  end
  return n
end
local function ip6(v)
  if type(v) ~= "string" or #v < 2 or #v > 39 or not v:match("^[%x:]+$") or not v:find(":", 1, true) then return nil end
  local a, b = v:find("::", 1, true)
  if a then
    if v:find("::", b + 1, true) or v:find(":::", 1, true) then return nil end
    local h, t = groups(v:sub(1, a - 1)), groups(v:sub(b + 1))
    if not h or not t or h + t > 7 then return nil end
  elseif groups(v) ~= 8 then return nil end
  return v:lower()
end
M.ip6 = ip6
local function int(v, lo, hi)
  if type(v) == "string" and v:match("^%d+$") and #v <= 6 then v = tonumber(v) end
  if type(v) ~= "number" or v ~= math.floor(v) or v < lo or v > hi then return nil end
  return v
end
local function cidr(v)
  if type(v) ~= "string" then return nil end
  local a, m = v:match("^([^/]+)/(%d+)$")
  if not a or #m > 3 then return nil end
  m = tonumber(m)
  if ip4(a) and m <= 32 then return a .. "/" .. m end
  if ip6(a) and m <= 128 then return ip6(a) .. "/" .. m end
  return nil
end
local function host(v)
  if type(v) ~= "string" then return nil end
  local b = v:match("^%[([%x:]+)%]$")   -- [v6] as a file writes it
  if b then return ip6(b) end
  if ip4(v) then return v end
  if ip6(v) then return ip6(v) end
  if #v <= 253 and v:match("^[%w][%w%-%.]*$") and not v:find("..", 1, true) then return v:lower() end
  return nil
end
M.host = host

-- a list of 1..max items (one string is a list of one)
local function list(v, max)
  if type(v) == "string" then v = { v } end
  if type(v) ~= "table" or #v > max then return nil end
  local n = 0
  for _ in pairs(v) do n = n + 1 end
  if n ~= #v then return nil end
  return v
end

function M.check(f)
  if type(f) ~= "table" then return nil, "conf", "conf" end
  local o = {}
  local function bad(k) return nil, "conf", k end
  if f.private_key ~= nil then if not key(f.private_key) then return bad("private_key") end; o.private_key = f.private_key end
  if not key(f.public_key) then return bad("public_key") end
  o.public_key = f.public_key
  if f.preshared_key ~= nil then if not key(f.preshared_key) then return bad("preshared_key") end; o.preshared_key = f.preshared_key end
  local a = list(f.addresses, 2)
  if not a or #a == 0 then return bad("addresses") end
  o.addresses = {}
  local v4 = false
  for _, x in ipairs(a) do
    local c = cidr(x); if not c then return bad("addresses") end
    o.addresses[#o.addresses + 1] = c
    if ip4(c:match("^[^/]+")) then v4 = true end
  end
  if not v4 then return bad("addresses") end   -- (devices go through it over IPv4 only)
  local d = f.dns4 == nil and {} or list(f.dns4, 2)
  if not d then return bad("dns4") end
  o.dns4 = {}
  for _, x in ipairs(d) do if not ip4(x) then return bad("dns4") end; o.dns4[#o.dns4 + 1] = x end
  if f.mtu ~= nil then o.mtu = int(f.mtu, 1280, 1500); if not o.mtu then return bad("mtu") end end
  o.endpoint_host = host(f.endpoint_host)
  if not o.endpoint_host then return bad("endpoint_host") end
  o.endpoint_port = int(f.endpoint_port, 1, 65535)
  if not o.endpoint_port then return bad("endpoint_port") end
  if f.allowed_all ~= true then return bad("allowed_all") end
  o.allowed_all = true
  if f.keepalive ~= nil then o.keepalive = int(f.keepalive, 0, 600); if not o.keepalive then return bad("keepalive") end end
  return o
end

------------------------------------------------------------------ network
function M.iface(slot) return "lkvpn" .. slot end
function M.peer(slot) return "lkvpn" .. slot .. "_peer" end
local function slotn(slot) slot = tonumber(slot); assert(slot and slot >= 1 and slot <= 4 and slot == math.floor(slot), "slot"); return slot end

-- one value, single-quoted; refuses anything a check above would not have passed
local function v(x)
  x = tostring(x)
  assert(x:match("^[%w%.:/+=_%-]+$"), "value")
  return "'" .. x .. "'"
end

function M.uci(slot, f)
  slot = slotn(slot)
  local i, p = "network." .. M.iface(slot), "network." .. M.peer(slot)
  local ka = (f.keepalive and f.keepalive >= 1 and f.keepalive < M.KEEPALIVE) and f.keepalive or M.KEEPALIVE
  local c = {
    "uci -q delete " .. p,
    "uci set " .. i .. "=interface",
    "uci set " .. i .. ".proto='wireguard'",
    "uci -q delete " .. i .. ".disabled",
  }
  if f.private_key then c[#c + 1] = "uci set " .. i .. ".private_key=" .. v(f.private_key) end
  c[#c + 1] = "uci -q delete " .. i .. ".addresses"
  for _, a in ipairs(f.addresses) do c[#c + 1] = "uci add_list " .. i .. ".addresses=" .. v(a) end
  c[#c + 1] = "uci -q delete " .. i .. ".mtu"
  if f.mtu then c[#c + 1] = "uci set " .. i .. ".mtu=" .. v(f.mtu) end
  c[#c + 1] = "uci -q delete " .. i .. ".dns"
  c[#c + 1] = "uci set " .. i .. ".delegate='0'"
  c[#c + 1] = "uci set " .. p .. "=wireguard_" .. M.iface(slot)
  c[#c + 1] = "uci set " .. p .. ".description='lookout'"
  c[#c + 1] = "uci set " .. p .. ".public_key=" .. v(f.public_key)
  if f.preshared_key then c[#c + 1] = "uci set " .. p .. ".preshared_key=" .. v(f.preshared_key) end
  c[#c + 1] = "uci set " .. p .. ".endpoint_host=" .. v(f.endpoint_host)
  c[#c + 1] = "uci set " .. p .. ".endpoint_port=" .. v(f.endpoint_port)
  c[#c + 1] = "uci add_list " .. p .. ".allowed_ips='0.0.0.0/0'"
  c[#c + 1] = "uci set " .. p .. ".route_allowed_ips='0'"
  c[#c + 1] = "uci set " .. p .. ".persistent_keepalive=" .. v(ka)
  return c
end

function M.remove_cmds(slot)
  slot = slotn(slot)
  return { "uci -q delete network." .. M.peer(slot), "uci -q delete network." .. M.iface(slot) }
end

-- lookout's rules for a Tailscale exit node (vpn.lua EXIT_RULES) as netifd sections
-- network.lookout_vpn_exit<4|6>_<pref> (`config rule` / `rule6`): on, set (netifd puts them in place
-- when the network starts at boot, before Tailscale does, and again after a network restart); off,
-- deleted. Every value is a number, a table name or a mark from EXIT_RULES, never a request's.
function M.exit_rule_cmds(on)
  local V = require "lookout.vpn"
  local c = {}
  for _, r in ipairs(V.EXIT_RULES) do
    local n = "network." .. V.exit_section(r)
    c[#c + 1] = "uci -q delete " .. n
    if on then
      c[#c + 1] = "uci set " .. n .. "=" .. (r.v == 6 and "rule6" or "rule")
      c[#c + 1] = "uci set " .. n .. ".priority='" .. r.pref .. "'"
      local keys = {}
      for k in pairs(r.uci) do keys[#keys + 1] = k end
      table.sort(keys)
      for _, k in ipairs(keys) do c[#c + 1] = "uci set " .. n .. "." .. k .. "='" .. r.uci[k] .. "'" end
    end
  end
  return c
end

-- `uci batch` input: the same commands without the program name (a failed delete of something
-- absent is harmless there too)
function M.batch(cmds)
  local o = {}
  for _, c in ipairs(cmds) do o[#o + 1] = (c:gsub("^uci %-q ", ""):gsub("^uci ", "")) end
  return table.concat(o, "\n") .. "\n"
end

------------------------------------------------------------------ firewall
local function list_of(x) if type(x) == "table" then return x end; if x == nil or x == "" then return {} end; local o = {}; for w in tostring(x):gmatch("%S+") do o[#o + 1] = w end; return o end
local function zname(n) return type(n) == "string" and #n <= 32 and n:match("^[%w_%-]+$") ~= nil end

function M.home_zones(secs)
  local zones, fwd = {}, {}
  for _, s in ipairs(secs or {}) do
    local o = s.o or {}
    if s.type == "zone" and zname(o.name) then zones[#zones + 1] = o.name end
    if s.type == "forwarding" and o.dest == "wan" and o.enabled ~= "0" and zname(o.src) then fwd[o.src] = true end
  end
  local out, seen = {}, {}
  for _, z in ipairs(zones) do if z == "lan" then out[1] = "lan"; seen.lan = true end end
  for _, z in ipairs(zones) do
    if not seen[z] and fwd[z] and z ~= "wan" and not z:match("^lookout_") and #out < M.MAX_ZONES then out[#out + 1] = z; seen[z] = true end
  end
  return out
end

function M.zone_conflict(secs, slot)
  local n = M.iface(slotn(slot))
  for _, s in ipairs(secs or {}) do
    local o = s.o or {}
    if s.type == "zone" and s.name ~= M.ZONE and o.name ~= M.ZONE then
      for _, x in ipairs(list_of(o.network)) do if x == n then return o.name or "?" end end
      for _, x in ipairs(list_of(o.device)) do if x == n then return o.name or "?" end end
    end
    if s.type == "zone" and o.name == M.ZONE and s.name ~= M.ZONE then return M.ZONE end
  end
end

local function fwd_name(i, zone) return i == 1 and zone == "lan" and (M.ZONE .. "_lan") or (M.ZONE .. "_f" .. i) end

function M.zone_remove_cmds(names)
  local f = "firewall." .. M.ZONE
  local c = { "uci -q delete " .. f, "uci -q delete " .. f .. "_lan" }
  for i = 1, M.MAX_ZONES do c[#c + 1] = "uci -q delete " .. f .. "_f" .. i end
  for _, n in ipairs(names or {}) do
    assert(type(n) == "string" and n:match("^" .. M.ZONE .. "[%w_]*$"), "section name")
    c[#c + 1] = "uci -q delete firewall." .. n
  end
  return c
end
-- a tunnel's forwarding from a home zone: lookout_vpn_c<slot>_<k>
function M.fwd_name(slot, k) return M.ZONE .. "_c" .. slotn(slot) .. "_" .. k end

local DEVNAME = "^[%w_.][%w_.%-]*$"
function M.zone_cmds(slots, zones, extra)
  extra = extra or {}
  local f = "firewall." .. M.ZONE
  local c = M.zone_remove_cmds(extra.drop)
  local ss = {}
  for _, s in ipairs(slots) do ss[#ss + 1] = slotn(s) end
  table.sort(ss)
  local devs = {}
  for _, d in ipairs(extra.devices or {}) do assert(type(d) == "string" and #d <= 15 and d:match(DEVNAME), "device name"); devs[#devs + 1] = d end
  table.sort(devs)
  if #ss > 0 or #devs > 0 then
    for _, x in ipairs({ "=zone", ".name='" .. M.ZONE .. "'", ".input='REJECT'", ".output='ACCEPT'", ".forward='REJECT'", ".masq='1'", ".mtu_fix='1'" }) do
      c[#c + 1] = "uci set " .. f .. x
    end
    for _, s in ipairs(ss) do c[#c + 1] = "uci add_list " .. f .. ".network='" .. M.iface(s) .. "'" end
    for _, d in ipairs(devs) do c[#c + 1] = "uci add_list " .. f .. ".device='" .. d .. "'" end
    for i, z in ipairs(zones) do
      assert(zname(z), "zone name")
      if i > M.MAX_ZONES then break end
      local n = "firewall." .. fwd_name(i, z)
      c[#c + 1] = "uci set " .. n .. "=forwarding"
      c[#c + 1] = "uci set " .. n .. ".src='" .. z .. "'"
      c[#c + 1] = "uci set " .. n .. ".dest='" .. M.ZONE .. "'"
    end
  end
  for _, w in ipairs(extra.forwards or {}) do
    assert(zname(w.zone) and w.zone ~= M.ZONE, "zone name")
    for k, src in ipairs(w.from or {}) do
      assert(zname(src), "zone name")
      if k > M.MAX_ZONES then break end
      local n = "firewall." .. M.fwd_name(w.slot, k)
      c[#c + 1] = "uci set " .. n .. "=forwarding"
      c[#c + 1] = "uci set " .. n .. ".src='" .. src .. "'"
      c[#c + 1] = "uci set " .. n .. ".dest='" .. w.zone .. "'"
    end
  end
  return c
end

return M
