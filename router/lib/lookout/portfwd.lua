-- portfwd: the router's port forwards, by device. A device sent through a VPN connection can't be
-- reached by one (its answers to a connection that came in over the WAN are routed into the
-- tunnel, not back out the WAN, so they never reach the other end; letting them out the WAN would
-- let an app that opens a port by itself leave the VPN; plan section 2), so the device page and
-- the VPN page's picker say which ports stop working.
--
-- Two sources, both plain files (no command is run):
--   /etc/config/firewall   `config redirect` sections: enabled, target DNAT (the default), `src` a
--                          WAN zone (named wan*, or a zone whose networks include a wan* one),
--                          `dest_ip` an IPv4 address (an IPv6 one, `family ipv6`, or none: the
--                          router itself, skipped); the port is `src_dport`, else `dest_port`
--                          (fw4's default), none: every port
--   miniupnpd's lease file the ports apps opened by themselves (UPnP IGD, NAT-PMP, PCP); its path
--                          is /etc/config/upnpd `upnp_lease_file` (default /var/run/miniupnpd.leases),
--                          read only while that file has an enabled `config upnpd`. A line is
--                          PROTO:EXT_PORT:INT_IP:INT_PORT:EXPIRES:DESC (miniupnpd 2.x up to 2.3.11,
--                          OpenWrt's; EXPIRES 0: no end), before 2.0 PROTO:EXT_PORT:INT_IP:INT_PORT:DESC,
--                          and after 2.3.11 (SUPPORT_REMOTEHOST, which OpenWrt's nftables and
--                          iptables builds define) PROTO:EXT_PORT:REMOTE_HOST:INT_IP:INT_PORT:EXPIRES:DESC
--                          with REMOTE_HOST often empty. EXPIRES is a Unix time (upnpredirect.c
--                          lease_file_add converts its monotonic time), or the seconds left in a
--                          build with LEASEFILE_USE_REMAINING_TIME (not OpenWrt's): a value below
--                          REL_MAX is read as that.
--
--   new(o) -> P               o = { sys, firewall?, upnpd?, every? (s, default 300), check? (s, default 30) }
--     P:due(t) -> bool        a check is due (every `check` seconds)
--     P:read(t) -> list       the forwards: { {ip, proto, port?, last?, name?, upnp?} }. The files are
--                             stat'ed; they are parsed again only when one changed (mtime, size) or
--                             `every` seconds passed (a lease's end), else the last list is kept
--   pure (tests):
--     redirects(secs) -> list         secs: settings.parse of /etc/config/firewall
--     leases(text, now) -> list       a miniupnpd lease file; ended leases left out
--     lease_path(secs) -> path | nil  secs: settings.parse of /etc/config/upnpd
--     bymac(list, ip2mac, cap) -> { [mac] = { {proto, port?, last?, name?, upnp?} } }   at most cap
--                                     (default 8) per device, the owner's forwards first, one entry
--                                     per port (tcp and udp on one port: proto "both")
local M = { FIREWALL = "/etc/config/firewall", UPNPD = "/etc/config/upnpd", LEASES = "/var/run/miniupnpd.leases", CAP = 8,
            REL_MAX = 1000000000 }   -- (2001-09-09: no clock that a lease's end is compared with is set before that)

local S = require "lookout.settings"

local function words(v)
  local o = {}
  if type(v) == "table" then for _, x in ipairs(v) do for w in tostring(x):gmatch("%S+") do o[#o + 1] = w end end
  elseif v ~= nil then for w in tostring(v):gmatch("%S+") do o[#o + 1] = w end end
  return o
end
local function off(v) return v == "0" or v == "false" or v == "no" or v == "off" end
local function ip4(s)
  if type(s) ~= "string" then return nil end
  local a, b, c, d = s:match("^(%d+)%.(%d+)%.(%d+)%.(%d+)$")
  if not a then return nil end
  for _, n in ipairs({ a, b, c, d }) do if tonumber(n) > 255 then return nil end end
  return s
end
-- a name for the page: printable, short
local function label(s)
  if type(s) ~= "string" then return nil end
  s = s:gsub("[%c]", ""):match("^%s*(.-)%s*$")
  if s == "" then return nil end
  return #s > 40 and s:sub(1, 40) or s
end
-- "8080" or "8000-8010" (fw's range; ":" also read) -> first, last (nil when one port)
local function ports(spec)
  local a, b = tostring(spec):match("^(%d+)[%-:](%d+)$")
  a, b = tonumber(a), tonumber(b)
  if not a then a = tonumber((tostring(spec):match("^(%d+)$"))) end
  if not a or a < 1 or a > 65535 then return nil end
  if b and (b <= a or b > 65535) then b = nil end
  return a, b
end
-- "tcp udp", "tcpudp", "all", a list -> "tcp" | "udp" | "both" | nil (nothing a port forward carries)
local function proto(v)
  local t, u = false, false
  local l = words(v)
  if #l == 0 then t, u = true, true end   -- fw4's default: tcp udp
  for _, p in ipairs(l) do
    p = p:lower()
    if p == "tcp" then t = true elseif p == "udp" then u = true
    elseif p == "tcpudp" or p == "all" or p == "any" or p == "*" then t, u = true, true end
  end
  return (t and u) and "both" or t and "tcp" or u and "udp" or nil
end

-- a WAN zone: named wan*, or holding a wan* network (stock OpenWrt: zone wan, networks wan wan6)
local function wanzones(secs)
  local z = {}
  for _, s in ipairs(secs or {}) do
    if s.type == "zone" and type(s.o.name) == "string" then
      local w = s.o.name:match("^wan") ~= nil
      for _, n in ipairs(words(s.o.network)) do if n:match("^wan") then w = true end end
      if w then z[s.o.name] = true end
    end
  end
  return z
end

function M.redirects(secs)
  local out, wan = {}, wanzones(secs)
  for _, s in ipairs(secs or {}) do
    local o = s.o
    if s.type == "redirect" and not off(o.enabled) and (o.target == nil or tostring(o.target):upper() == "DNAT")
       and type(o.src) == "string" and (wan[o.src] or o.src:match("^wan")) and o.family ~= "ipv6" then
      local ip, pr = ip4(o.dest_ip), proto(o.proto)
      if ip and pr then
        local name = label(o.name)
        local specs = words(o.src_dport)
        if #specs == 0 then specs = words(o.dest_port) end
        if #specs == 0 then out[#out + 1] = { ip = ip, proto = pr, name = name }
        else
          for _, sp in ipairs(specs) do
            local a, b = ports(sp)
            if a then out[#out + 1] = { ip = ip, proto = pr, port = a, last = b, name = name } end
          end
        end
      end
    end
  end
  return out
end

function M.leases(text, now)
  local out = {}
  for line in (text or ""):gmatch("[^\n]+") do
    local p, ep, ip, _, rest = line:match("^(%a+):(%d+):([%d%.]+):(%d+):(.*)$")
    -- (with a remote host field: empty, or an address, before the internal one)
    if not p then p, ep, ip, _, rest = line:match("^(%a+):(%d+):[^:]*:([%d%.]+):(%d+):(.*)$") end
    local pr = p and (p:upper() == "TCP" and "tcp" or p:upper() == "UDP" and "udp") or nil
    local port = tonumber(ep)
    if pr and ip4(ip) and port and port >= 1 and port <= 65535 then
      local ends, desc = rest:match("^(%d+):(.*)$")
      ends = tonumber(ends)
      if not ends then desc = rest end
      -- (seconds left: a lease still in the file has not ended)
      if ends and ends < M.REL_MAX then ends = 0 end
      if not (ends and ends > 0 and now and ends < now) then
        out[#out + 1] = { ip = ip, proto = pr, port = port, name = label(desc), upnp = true }
      end
    end
  end
  return out
end

function M.lease_path(secs)
  for _, s in ipairs(secs or {}) do
    if s.type == "upnpd" and s.o.enabled ~= nil then
      if off(s.o.enabled) then return nil end
      local p = s.o.upnp_lease_file
      return (type(p) == "string" and p:match("^/[%w%._/%-]+$")) and p or M.LEASES
    end
  end
  return nil
end

function M.bymac(list, ip2mac, cap)
  cap = cap or M.CAP
  local out, seen = {}, {}
  -- the owner's forwards first, then the apps' ones (the list holds them in that order already)
  for _, f in ipairs(list or {}) do
    local mac = ip2mac and ip2mac[f.ip]
    if mac then
      local l = out[mac] or {}
      out[mac] = l
      local k = mac .. "#" .. tostring(f.port or "*") .. "-" .. tostring(f.last or "")
      local e = seen[k]
      if e then
        if e.proto ~= f.proto then e.proto = "both" end
      elseif #l < cap then
        e = { proto = f.proto, port = f.port, last = f.last, name = f.name, upnp = f.upnp or nil }
        seen[k] = e
        l[#l + 1] = e
      end
    end
  end
  return out
end

local P = {}
P.__index = P

function M.new(o)
  o = o or {}
  return setmetatable({ sys = o.sys or require "lookout.sys", fw = o.firewall or M.FIREWALL, up = o.upnpd or M.UPNPD,
                        every = o.every or 300, check = o.check or 30, list = {}, sig = nil, parsed = nil, checked = nil }, P)
end

function P:due(t) return self.checked == nil or t - self.checked >= self.check end

local function sig1(sys, p)
  local st = p and sys.stat(p)
  return st and (tostring(st.mtime) .. "/" .. tostring(st.size)) or "-"
end

function P:read(t)
  local sys = self.sys
  self.checked = t
  -- where the lease file is can only change with /etc/config/upnpd: read that again only then
  local usig = sig1(sys, self.up)
  if usig ~= self.usig then
    self.usig = usig
    self.lpath = usig ~= "-" and M.lease_path(S.parse(sys.readf(self.up) or "")) or nil
  end
  local sig = sig1(sys, self.fw) .. "|" .. usig .. "|" .. sig1(sys, self.lpath)
  if sig == self.sig and self.parsed and t - self.parsed < self.every then return self.list end
  self.sig, self.parsed = sig, t
  local l = M.redirects(S.parse(sys.readf(self.fw) or ""))
  if self.lpath then for _, f in ipairs(M.leases(sys.readf(self.lpath), sys.time())) do l[#l + 1] = f end end
  self.list = l
  return l
end

return M
