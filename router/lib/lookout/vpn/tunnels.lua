-- vpn/tunnels: what else on the router a connection can use (plan round 6, section 15 A8/A9 and
-- 11 item 7c): tunnels set up outside lookout (a WireGuard interface made by hand or by another
-- tool, an OpenVPN client's tun device), and Tailscale's exit nodes when lookout set Tailscale up.
--
--   find(sys, used) -> { { dev, iface?, kind, zone?, up, ok, why? } }   root (reads the network,
--       firewall and openvpn configs and sysfs). used: { dev = true } of the connections that exist.
--       Found: netifd interfaces with proto wireguard and no listen_port (one with a listen port is
--       a server: left out); kernel devices whose uevent says DEVTYPE=wireguard; tun and tap devices
--       (tun_flags, or a tunN/tapN name: not tunl0, the IP-in-IP device); the devices OpenVPN
--       instances in /etc/config/openvpn name (in their options or the file their `config` names).
--       Left out: lookout's own lkvpnN, tailscale0, anything else (Ethernet, bridges, Wi-Fi).
--       ok only for a point-to-point device (flags bit 0x10, or a WireGuard or tun device that does
--       not exist yet): "default dev X" needs no gateway there. why: "not_p2p" (a tap or other
--       multi-access device: no gateway is guessed), "server" (an OpenVPN server's device).
--       zone: the firewall zone that holds it (its network interface or its device), lookout's own
--       zone left out. At most MAX, the usable ones first.
--   live(sys, list) -> list    up again from sysfs (any user can read it; the API's reader)
--   ts(E, used) -> { state, nodes?, zone?, current?, why? }   root. state: "none" (no Tailscale),
--       "outside" (set up outside lookout: lookout leaves it alone), "off" (lookout's, not signed in
--       or not running), "ready". nodes: the peers that offer to be an exit node ({ ip, name,
--       online }); zone: the firewall zone holding tailscale0; current: the exit node Tailscale
--       uses now when no lookout connection set it ({ ip, online }): the whole router goes there,
--       and lookout leaves that as it is (why "exit_in_use")
--   p2p(flags) up(flags, operstate) -> bool   (pure; flags as sysfs prints them, "0x1091")
local U = require "lookout.probes.putil"
local M = { MAX = 8, NET = "/sys/class/net/" }

local DEV = "^[%w_.][%w_.%-]*$"
local function devname(v) return type(v) == "string" and #v <= 15 and v:match(DEV) and v or nil end
local function flags(t) return tonumber((t or ""):match("^%s*(%S+)") or "") end
function M.p2p(t) local f = flags(t); return f ~= nil and math.floor(f / 16) % 2 == 1 end
local DOWN = { down = true, lowerlayerdown = true, notpresent = true, dormant = true }
function M.up(t, op)
  local f = flags(t)
  if not f or f % 2 ~= 1 then return false end
  op = (op or ""):match("^%s*(%S+)")
  return not (op and DOWN[op])
end
local function ours(n) return n == "lo" or n == "tailscale0" or n:match("^lkvpn%d$") ~= nil end

-- the zone that holds a network interface or a device (lookout's own VPN zone left out)
local function zone_of(fw, iface, dev)
  for _, z in ipairs(U.all(fw, "zone")) do
    local o = z.o or {}
    if o.name ~= "lookout_vpn" and z.name ~= "lookout_vpn" then
      for _, n in ipairs(U.list(o.network)) do if iface and n == iface then return o.name end end
      for _, n in ipairs(U.list(o.device)) do if dev and n == dev then return o.name end end
    end
  end
end
M.zone_of = zone_of

function M.find(sys, used)
  used = used or {}
  local net = U.uci(sys.uci_show("network"))
  local fw = U.uci(sys.uci_show("firewall"))
  local ov = U.uci(sys.uci_show("openvpn"))
  local out, seen = {}, {}
  local function sysfs(dev) local b = M.NET .. dev .. "/"; return sys.readf(b .. "flags"), sys.readf(b .. "operstate"), sys.exists(b .. "ifindex") end
  local function add(t)
    if seen[t.dev] or used[t.dev] or ours(t.dev) then return end
    seen[t.dev] = true
    local fl, op, here = sysfs(t.dev)
    t.up = here and M.up(fl, op) or false
    if t.ok == nil then
      if here then t.ok = M.p2p(fl) else t.ok = not t.dev:match("^tap") end
      if not t.ok then t.why = "not_p2p" end
    end
    t.zone = zone_of(fw, t.iface, t.dev)
    out[#out + 1] = t
  end
  -- the device each netifd interface sits on (a tunnel's interface often has proto none)
  local iface_of = {}
  for _, s in ipairs(U.all(net, "interface")) do
    for _, d in ipairs(U.list((s.o or {}).device)) do if devname(d) and not iface_of[d] then iface_of[d] = s.name end end
  end
  -- WireGuard in the network settings: a client (no listen port) is its own device
  for _, s in ipairs(U.all(net, "interface")) do
    local o = s.o or {}
    if o.proto == "wireguard" and devname(s.name) and not ours(s.name) and (o.listen_port == nil or o.listen_port == "") then
      add({ dev = s.name, iface = s.name, kind = "wireguard" })
    elseif o.proto == "wireguard" then seen[s.name] = true end   -- (a server, or lookout's own)
  end
  -- OpenVPN instances: their devices, and which are servers (the options, or the configuration
  -- file an instance points at: `dev`, `server`, `server-bridge`, `mode server`)
  local server = {}
  local named = {}
  for _, s in ipairs(U.all(ov, "openvpn")) do
    local o = s.o or {}
    local d, srv = devname(o.dev), o.server or o.server_bridge or o.mode == "server"
    local f = type(o.config) == "string" and o.config:match("^/[%w_.%-/]+$") and not o.config:match("%.%.") and sys.readf(o.config) or nil
    for line in (f or ""):gmatch("[^\n]+") do
      local k, v = line:match("^%s*([%w%-]+)%s*(%S*)")
      if k == "dev" and not d then d = devname(v) end
      if k == "server" or k == "server-bridge" or (k == "mode" and v == "server") then srv = true end
    end
    if d and d:match("^t[ua][np]%d+$") and o.enabled == "1" then
      if srv then server[d] = true end
      named[#named + 1] = d
    end
  end
  -- the kernel's devices
  for _, n in ipairs(sys.ls(M.NET) or {}) do
    if devname(n) and not ours(n) and not seen[n] then
      local ue = sys.readf(M.NET .. n .. "/uevent") or ""
      local kind
      if ue:match("DEVTYPE=wireguard") then kind = "wireguard"
      elseif sys.exists(M.NET .. n .. "/tun_flags") or n:match("^tun%d+$") or n:match("^tap%d+$") then kind = "tunnel" end
      if kind then
        local t = { dev = n, iface = iface_of[n], kind = kind }
        if server[n] then t.ok, t.why = false, "server" end
        add(t)
      end
    end
  end
  -- an OpenVPN client that isn't running now still has its device's name
  for _, d in ipairs(named) do
    if not seen[d] then
      local t = { dev = d, iface = iface_of[d], kind = "tunnel" }
      if server[d] then t.ok, t.why = false, "server" end
      add(t)
    end
  end
  table.sort(out, function(a, b) if a.ok ~= b.ok then return a.ok end; return a.dev < b.dev end)
  while #out > M.MAX do out[#out] = nil end
  return out
end

function M.live(sys, list)
  local out = {}
  for _, t in ipairs(type(list) == "table" and list or {}) do
    if type(t) == "table" and devname(t.dev) then
      local c = {}
      for k, v in pairs(t) do c[k] = v end
      local b = M.NET .. t.dev .. "/"
      c.up = sys.exists(b .. "ifindex") and M.up(sys.readf(b .. "flags"), sys.readf(b .. "operstate")) or false
      out[#out + 1] = c
    end
  end
  return out
end

function M.ts(E, used_exit)
  local sys = E.sys
  local TS = require "lookout.remote.tailscale"
  local C = require "lookout.remote.common"
  local sec = C.section(E, "tailscale")
  local bin = TS.bin(E)
  local fw = U.uci(sys.uci_show("firewall"))
  local r = { zone = zone_of(fw, "tailscale", TS.DEV) }
  if not bin then r.state = "none"; return r end
  if sec.owner ~= "lookout" then r.state = "outside"; return r end
  local st = sec.enabled == "1" and C.rss_kb(sys, "tailscaled") and require("lookout.vpn").parse_ts(sys.sh(bin .. " status --json"), sys.json) or nil
  if not st or st.backend ~= "Running" then r.state = "off"; return r end
  r.state = "ready"
  r.nodes = {}
  for _, n in ipairs(st.nodes) do r.nodes[#r.nodes + 1] = { ip = n.ip, name = n.name, online = n.online } end
  if st.exit and not used_exit then
    r.current = { ip = st.exit.ips[1], online = st.exit.online }
    r.why = "exit_in_use"
  end
  return r
end

return M
