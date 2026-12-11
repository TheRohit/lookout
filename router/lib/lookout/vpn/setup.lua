-- vpn/setup: add, change and remove a WireGuard connection (the job; root, its own process through
-- remote-job.lua and remote/jobs.lua, kind "vpn"). Same shape as remote/tailscale.lua.
--
--   check(E) -> { kind = "vpn", ok, why?, why_text?, firmware, pkg_manager, nft, installed, module,
--                 proto, install? (dry run), clock, overlay_free_kb, lan_zone, zones, zone, zone_slots,
--                 other, multiwan, guard_off, slots_free, tunnels, ts, adopt_ok, adopt_why?, checked_at }   root
--                 tunnels: vpn/tunnels.lua find(), each with what the firewall needs for it (fw: "zone" |
--                 "forward" | nil, from: the home zones a forwarding comes from); ts: tunnels.ts() (Tailscale's
--                 exit nodes) with fw and from for tailscale0. adopt_ok: nothing stops using a tunnel or an
--                 exit node (no package is needed, so only firmware, nftables, marks and the lan zone count)
--   plan(E, o, chk) -> { actions = [ { id, text, impact, consent, tech } ], consents }
--                 o = { id? (a connection: edit, firewall), verb? ("apply" | "firewall" | "reinstall" | "adopt"),
--                       conf_has_dns?, dev? (adopt: a tunnel), exit? (adopt: a Tailscale exit node's IPv4) }
--   steps(verb, args) -> the steps a job shows before it runs
--   job(J, E, verb, args)   verbs apply | adopt | remove | firewall | reinstall | restart
--                       adopt { name, dev | exit, down?, dns?, dns4?, consents }: a tunnel already on the
--                       router, or a Tailscale exit node, becomes connection c<N> (owner 'outside'). lookout
--                       never starts, stops, edits or deletes the tunnel; it adds only its own firewall
--                       sections (5.3: forwardings into the tunnel's zone, or its device in lookout_vpn) and,
--                       for an exit node, `tailscale set --exit-node=<ip> --exit-node-allow-lan-access=true`.
--                       remove of such a connection takes only lookout's routing and sections (and
--                       `tailscale set --exit-node=`)
--   clean(E) -> bool, warn?   every rule, table, section and record lookout made for the VPN, and
--                       the boot guard (uninstall); warn: a sentence when Tailscale couldn't let go
--                       of an exit node lookout chose
--   parse_rules(text) -> other, clash   `ip -4 rule show`: another tool's fwmark rules; one that
--                       makes per-device VPN impossible (clash)
--   why_text(why, chk)
--
-- Where a connection lives (plan section 4): the interface and its peer in /etc/config/network
-- (lkvpn<N>, lkvpn<N>_peer), the firewall zone and its forwardings in /etc/config/firewall (every
-- section named lookout_vpn*), lookout's record `config vpn 'c<N>'` in lookout's settings, the
-- devices in <data>/vpn.json. lookoutd's engine (vpn.lua) picks changes up on <run>/reload.
--
-- Secrets: the private and preshared keys come in the job's private request (deleted on start)
-- and go only to /etc/config/network, through a root-only `uci batch` file in the job's private
-- directory that is deleted at once. Step texts, tech lines and results never carry them, and
-- nothing here runs `wg show <dev> dump` or `wg showconf` (both print the private key).
local C = require "lookout.remote.common"
local CF = require "lookout.vpn.conf"
local V = require "lookout.vpn"
local M = {}

M.KIND = "vpn"            -- the jobs store's kind (lock: one change at a time); check-vpn.json
M.CHECK_KIND = "vpn_check" -- the check alone (reads only): its own lock
M.PKG = "wireguard-tools"
M.WG = V.WG
M.KEYFILE = "/etc/lookout/vpn-key.new"
M.KEY_MAX_AGE = 86400   -- a day: time to register the public key with the provider
M.CONTACT_S = 30     -- wait for the first handshake
M.IFACE_S = 15       -- for the interface to appear
M.PROTO_S = 30       -- for the network service to come back after a restart
M.ORDER = { "name", "owner", "iface", "dev", "kind", "enabled", "down", "dns", "dns4", "server", "fw", "zone", "exit" }
M.EXIT_S = 15        -- for Tailscale to report the exit node
M.POLICY_TOOLS = { "pbr", "vpn-policy-routing", "mwan3" }
M.MULTIWAN = { "mwan3" }   -- (its rules, pref 1001-2254, send every marked LAN packet to a WAN table first)

local function ok(r) return r == 0 or r == true end
local function secs(E, conf) return require("lookout.config").parse_uci_show(E.sys.uci_show(conf)) end
local function S() return require "lookout.settings" end
local function store(E) return S().load(E.base, { sys = E.sys }) end
local function list(v) if type(v) == "table" then return v end; if v == nil or v == "" then return {} end; local o = {}; for w in tostring(v):gmatch("%S+") do o[#o + 1] = w end; return o end

-- why a check refused: one sentence that says what to do
function M.why_text(why, chk)
  local need = chk and chk.install and chk.install.installed_bytes and chk.install.installed_bytes > 0
    and string.format(" (about %d KB)", math.ceil(chk.install.installed_bytes / 1024)) or ""
  local t = {
    vendor_firmware = "This router's firmware can't add packages, so lookout can't set up a VPN connection here.",
    needs_nftables = "This router's firmware can't send single devices through a VPN. lookout can do that on routers that run OpenWrt 24.10 or newer.",
    marks_in_use = "Another tool on this router already chooses the connection each device uses, and lookout can't work alongside it. The VPN page stays off while that tool is on.",
    clock = "The router's clock is wrong, so downloads and the VPN itself would fail. Check System → Time, then check again.",
    no_space = "There isn't enough free storage for WireGuard" .. need .. ". Free up space, then check again.",
    offline = "Couldn't reach the package server. Check the router's internet connection, then check again.",
    no_pkg = "Your firmware's package list doesn't include WireGuard, so lookout can't install it here.",
    no_pkg_manager = "This firmware has no package manager, so lookout can't install WireGuard.",
    no_lan_zone = "lookout can't find your home network in the firewall (it looks for a zone named \"lan\"), so it can't tell which devices may use a VPN.",
    pkg_busy = "Another install is running on this router. Wait for it to finish, then check again.",
    tunnel_gone = "lookout didn't find this tunnel on the router any more. Check that it is still set up, then try again.",
    not_p2p = "This kind of tunnel needs a gateway address, so lookout can't send devices through it.",
    server = "This tunnel lets other devices in. It isn't a way out to the internet, so lookout can't send devices through it.",
    ts_none = "Tailscale isn't set up on this router. Set up remote access with Tailscale first.",
    ts_outside = "Tailscale was set up on this router outside lookout, so lookout leaves it as it is.",
    ts_off = "Tailscale isn't running or isn't signed in. Check remote access, then try again.",
    exit_in_use = "Tailscale already sends this whole router through an exit node. Turn that off first, then try again.",
    exit_one = "Tailscale uses one exit node at a time, and another connection here already uses one. Stop using that one first.",
    exit_gone = "This exit node isn't in your Tailscale network any more. Choose another one.",
    exit_set = "Tailscale didn't accept this exit node. Check that this router may use exit nodes in your Tailscale network, then try again.",
    other_routing = "Another tool on this router chooses the connection some devices use. An exit node here would override its choices for every device, so lookout doesn't offer one.",
  }
  return t[why] or ("Couldn't check this router (" .. tostring(why) .. "). Try again.")
end

------------------------------------------------------------------ check (root)
function M.proto(E)
  local out = E.sys.sh("ubus call network get_proto_handlers")
  local okp, t = pcall(E.sys.json.parse, out or "")
  return okp and type(t) == "table" and t.wireguard ~= nil or false
end

-- the numbers in "fwmark 0x10/0xff" (nil mask: the whole mark)
local function hexnum(s) return s and tonumber((s:gsub("^0x", "")), 16) or nil end
-- do bits 24-27 (lookout's mask) overlap? (no bit library: the nibble by arithmetic)
local function nibble(n) return math.floor(n / 16777216) % 16 end
-- bits 8-13 (0x3f00, a multi-WAN balancer's default mask)
local function wanbits(n) return math.floor(n / 256) % 64 end
-- clash: a rule that uses lookout's bits, or one before lookout's (pref below PREF) whose mask
-- touches bits 8-13, the way a multi-WAN balancer sends marked LAN packets to its WAN tables
-- before lookout's rules are reached
-- (remote access's mesh VPN, which lookout itself installs, marks its own packets 0x80000/0xff0000
-- with rules at 5210-5270 that only keep them off its tunnel: it routes no device, so it is
-- neither "another tool" nor a clash; nor are lookout's own exit rules at 5261-5268, vpn.lua EXIT_RULES)
local function mesh(pref, m, k) return pref and pref >= 5200 and pref < 5300 and m == "0x80000" and k == "0xff0000" end
function M.parse_rules(text)
  local other, clash = false, false
  for line in (text or ""):gmatch("[^\n]+") do
    local pref = tonumber(line:match("^(%d+):") or "")
    local m, k = line:match("fwmark (0x%x+)/(0x%x+)")
    if not m then m = line:match("fwmark (0x%x+)") end
    if m and not (pref and pref >= V.PREF and pref < V.PREF + 50) and not mesh(pref, m, k) and not V.exit_rule(4, line) then
      other = true
      local mv, kv = hexnum(m), hexnum(k)
      local bits = kv or mv
      if bits and nibble(bits) ~= 0 then clash = true end
      if kv and pref and pref < V.PREF and wanbits(kv) ~= 0 then clash = true end
    end
  end
  return other, clash
end

-- another policy-routing tool (other: the page's notice); clash: per-device VPN cannot work next
-- to it (a multi-WAN balancer's init script enabled, or parse_rules' clash)
function M.other(E)
  local sys = E.sys
  local other, clash = M.parse_rules(sys.sh("ip -4 rule show"))
  local multiwan = false
  for _, n in ipairs(sys.ls("/etc/rc.d") or {}) do
    for _, t in ipairs(M.POLICY_TOOLS) do if n:match("^S%d+" .. t:gsub("%-", "%%-") .. "$") then other = true end end
    for _, t in ipairs(M.MULTIWAN) do if n:match("^S%d+" .. t .. "$") then multiwan = true end end
  end
  return other, clash or multiwan, multiwan
end

-- what lookout's firewall sections hold now: the slots in our zone (their network), the devices in
-- it (tunnels set up outside lookout that were in no zone), the forwardings into other zones by
-- slot ({ [slot] = { zone, from } }), and the names of every lookout_vpn_c* section
local function zone_of(fw)
  local z, slots, devs, fwds, names = nil, {}, {}, {}, {}
  for _, s in ipairs(fw) do
    if s.type == "zone" and s.name == CF.ZONE then
      z = s
      for _, n in ipairs(list(s.o.network)) do local x = tonumber(n:match("^lkvpn([1-4])$") or ""); if x then slots[#slots + 1] = x end end
      for _, d in ipairs(list(s.o.device)) do if V.devname(d) then devs[#devs + 1] = d end end
    end
    local sl, k = (s.name or ""):match("^" .. CF.ZONE .. "_c([1-4])_(%d)$")
    if sl and s.type == "forwarding" then
      names[#names + 1] = s.name
      local w = fwds[tonumber(sl)] or { slot = tonumber(sl), zone = s.o.dest, from = {} }
      fwds[tonumber(sl)] = w
      w.from[tonumber(k)] = s.o.src
    end
  end
  for _, w in pairs(fwds) do local l = {}; for i = 1, CF.MAX_ZONES do if w.from[i] then l[#l + 1] = w.from[i] end end; w.from = l end
  return z, slots, devs, fwds, names
end

-- what the firewall needs so the home networks can go out through a tunnel set up outside lookout
-- (plan 5.3): "zone" (in no zone: its device joins lookout's zone), "forward" (in zone Z: a
-- forwarding from each home zone that doesn't reach Z yet; the second value lists them), nil (it is
-- in a home zone, or every home zone reaches its zone already). lookout never edits Z itself.
function M.outside_need(fw, dev, iface)
  local zone = require("lookout.vpn.tunnels").zone_of(fw, iface, dev)
  if not zone then return "zone", nil, nil end
  local home = CF.home_zones(fw)
  for _, h in ipairs(home) do if h == zone then return nil, nil, zone end end
  local from = {}
  for _, h in ipairs(home) do
    local have = false
    for _, f in ipairs(fw) do
      local o = f.o or {}
      if f.type == "forwarding" and o.src == h and o.dest == zone and o.enabled ~= "0" and not (f.name or ""):match("^" .. CF.ZONE) then have = true end
    end
    if not have then from[#from + 1] = h end
  end
  if #from == 0 then return nil, nil, zone end
  return "forward", from, zone
end
local function lan_fwd(fw)
  for _, s in ipairs(fw) do if s.type == "forwarding" and s.name == CF.ZONE .. "_lan" then return true end end
  return false
end

function M.check(E)
  local sys = E.sys
  local pl = C.platform(E)
  local fw = secs(E, "firewall")
  local r = { kind = "vpn", firmware = pl.firmware, pkg_manager = C.pkg_manager(pl), clock = C.clock_ok(sys), overlay_free_kb = C.overlay_free_kb(sys) }
  r.nft = sys.exists("/usr/sbin/nft") and sys.exists("/sbin/fw4")
  r.installed = sys.exists(M.WG)
  r.module = sys.exists("/sys/module/wireguard")
  r.proto = r.installed and M.proto(E) or false
  r.lan_zone = false
  for _, s in ipairs(fw) do if s.type == "zone" and s.o.name == "lan" then r.lan_zone = true end end
  r.zones = CF.home_zones(fw)
  local z, slots = zone_of(fw)
  r.zone, r.zone_slots, r.zone_lan = z ~= nil, slots, lan_fwd(fw)
  local clash
  r.other, clash, r.multiwan = M.other(E)
  -- the firewall loads added files (the boot guard is one) unless its defaults say auto_includes 0
  for _, s in ipairs(fw) do if s.type == "defaults" and s.o.auto_includes == "0" then r.guard_off = true end end
  local used, devs, exit = {}, {}, false
  for _, c in ipairs(V.conns(store(E))) do used[c.slot] = true; devs[c.dev] = true; if c.kind == "exit" then exit = true end end
  r.slots_free = 0
  for i = 1, V.MAX do if not used[i] then r.slots_free = r.slots_free + 1 end end
  -- what else a connection can use: tunnels already on the router, Tailscale's exit nodes
  local TUN = require "lookout.vpn.tunnels"
  r.tunnels = TUN.find(sys, devs)
  for _, t in ipairs(r.tunnels) do t.fw, t.from = M.outside_need(fw, t.dev, t.iface) end
  r.ts = TUN.ts(E, exit)
  r.ts.fw, r.ts.from = M.outside_need(fw, V.TS_DEV, "tailscale")
  r.ts.used = exit or nil
  -- an exit node's rules send every packet without lookout's mark to the main table, before any
  -- rule another policy-routing tool keeps: refused while one is there, so its choices still hold
  if r.other and r.ts.state == "ready" and not exit and not r.ts.why then r.ts.why = "other_routing" end
  -- the connections set up outside lookout: what the firewall needs for each now (needs_firewall)
  r.conn_fw = {}
  for _, c in ipairs(V.conns(store(E))) do
    if c.owner == "outside" then
      local d, i = c.dev, c.iface
      if c.kind == "exit" then d, i = V.TS_DEV, "tailscale" end
      local f, from, z = M.outside_need(fw, d, i)
      r.conn_fw[c.id] = { fw = f, from = from, zone = z, dev = d, kind = c.kind }
    end
  end
  local adopt
  if r.firmware == "vendor" then adopt = "vendor_firmware"
  elseif not r.nft then adopt = "needs_nftables"
  elseif clash then adopt = "marks_in_use"
  elseif not r.lan_zone then adopt = "no_lan_zone" end
  r.adopt_ok, r.adopt_why = adopt == nil, adopt
  local why
  if r.firmware == "vendor" then why = "vendor_firmware"
  elseif not r.nft then why = "needs_nftables"
  elseif clash then why = "marks_in_use"
  elseif not r.clock then why = "clock" end
  if not why and not r.installed then
    local d, e = pl:dry_run(M.PKG)
    if e == "busy" then e = "pkg_busy" end
    if d then
      r.install = d
      if r.overlay_free_kb and d.installed_bytes > 0 and r.overlay_free_kb * 1024 < d.installed_bytes + 262144 then why = "no_space" end
    else why = e end
  end
  if not why and not r.lan_zone then why = "no_lan_zone" end
  r.ok = why == nil
  r.why = why
  r.why_text = why and M.why_text(why, r) or nil
  r.can_install = r.ok and not r.installed
  r.checked_at = sys.time()
  return r
end

------------------------------------------------------------------ plan
local function kb(b) return b and b > 0 and string.format("%d KB", math.ceil(b / 1024)) or "an unknown amount" end

-- does connection slot s still need the firewall change (zone membership, the lan forwarding)?
local function zone_needed(chk, s)
  if not chk then return true end
  if not chk.zone or not chk.zone_lan then return true end
  for _, x in ipairs(chk.zone_slots or {}) do if x == s then return false end end
  return true
end

-- the firewall row of a tunnel set up outside lookout (t: { dev, fw, from, zone }; 5.3)
local function outside_fw(add, t, what, chk)
  local zones = chk and chk.zones or { "lan" }
  if t.fw == "zone" then
    local tech = "zone " .. CF.ZONE .. " (input REJECT, forward REJECT, masq, mtu_fix): device " .. tostring(t.dev) .. "; forwarding " .. table.concat(zones, ", ") .. " -> " .. CF.ZONE .. "; firewall reload"
    if chk and chk.zone then
      add("fw_zone", "Let devices use " .. what .. " through the firewall",
          "lookout's firewall change for VPN connections is already there. This adds " .. what .. " to it. The firewall reloads; open connections carry on.", "fw_zone", tech)
    else
      add("fw_zone", "Let devices use " .. what .. " through the firewall",
          "The devices you pick can go out through it, and nothing gets in from its side. The firewall reloads; open connections carry on.", "fw_zone", tech)
    end
  elseif t.fw == "forward" then
    add("fw_forward", "Let devices use " .. what .. " through the firewall",
        "Your firewall already has settings for it, which stay as they are. lookout only lets your home networks ("
        .. table.concat(t.from or {}, ", ") .. ") reach it. The firewall reloads; open connections carry on.", "fw_forward",
        "forwarding " .. table.concat(t.from or {}, ", ") .. " -> " .. tostring(t.zone) .. " (" .. CF.ZONE .. "_c<N>_<k>); firewall reload")
  end
end

function M.plan(E, o, chk)
  o = o or {}
  local verb = o.verb or "apply"
  local a, need = {}, {}
  local function add(id, text, impact, consent, tech) a[#a + 1] = { id = id, text = text, impact = impact, consent = consent, tech = tech }; if consent then need[#need + 1] = consent end end
  if verb == "adopt" then
    -- a tunnel already on the router, or a Tailscale exit node: lookout only routes devices
    -- through it, and asks before each firewall change (5.3)
    local t, what
    if o.exit then
      local ts = chk and chk.ts or {}
      local nm = o.exit
      for _, n in ipairs(ts.nodes or {}) do if n.ip == o.exit then nm = n.name end end
      t = { dev = V.TS_DEV, fw = ts.fw, from = ts.from, zone = ts.zone }
      what = "Tailscale"
      add("exit", "Send the devices you pick through " .. nm,
          "Tailscale uses it as this router's exit node for those devices only. The router and every other device keep the normal connection.", nil,
          "ip rule prefs 5261-5268 (and -6 5261-5263) before Tailscale's 5270 (table 52), also network.lookout_vpn_exit* rule sections (ubus call network reload); then tailscale set --exit-node=" .. o.exit .. " --exit-node-allow-lan-access=true")
    else
      for _, x in ipairs(chk and chk.tunnels or {}) do if x.dev == o.dev then t = x end end
      t = t or { dev = o.dev, fw = "zone" }
      what = "the tunnel"
      add("conn", "Send the devices you pick through this tunnel",
          "lookout doesn't change the tunnel itself. Nothing uses it until you pick devices; the router and every other device keep the normal connection.", nil,
          "ip rule fwmark <N>/0x0f000000 lookup 78<N>; ip route default dev " .. tostring(t.dev) .. " table 78<N>")
    end
    outside_fw(add, t, what, chk)
    return { actions = a, consents = need }
  end
  -- the firewall change a connection set up outside lookout needs again (needs_firewall)
  local ofw = verb == "firewall" and o.id and chk and type(chk.conn_fw) == "table" and chk.conn_fw[o.id] or nil
  if ofw then
    outside_fw(add, ofw, ofw.kind == "exit" and "Tailscale" or "the tunnel", chk)
    return { actions = a, consents = need }
  end
  if (verb == "apply" or verb == "reinstall") and chk and not chk.installed and chk.install then
    local d = chk.install
    local pk = {}
    for _, p in ipairs(d.packages or {}) do pk[#pk + 1] = p.name .. (p.version and (" " .. p.version) or "") end
    add("install", "Install WireGuard",
        string.format("Downloads %s and uses %s%s of storage. A firmware upgrade removes it; your settings are kept.",
          kb(d.download_bytes), d.estimated and "an estimated " or "about ", kb(d.installed_bytes)),
        "install", (require("lookout.platform").install_cmd(d.manager, M.PKG) or M.PKG) .. (#pk > 0 and (" (" .. table.concat(pk, ", ") .. ")") or ""))
  end
  if (verb == "apply" or verb == "reinstall") and chk and not chk.proto then
    add("net_restart", "Restart the router's network once",
        "Every device, this page included, loses its connection for about 10 seconds.", "net_restart", "/etc/init.d/network restart")
  end
  local s = V.slot(o.id)
  if verb == "apply" then
    if s then
      add("conn", "Save the connection's new settings", "Devices on it lose the VPN for a few seconds while it reconnects.", nil,
          "network." .. CF.iface(s) .. ", network." .. CF.peer(s) .. "; ubus call network reload")
    else
      add("conn", "Add the connection",
          "Nothing uses it until you pick devices; the router and every other device keep the normal connection."
          .. (o.conf_has_dns and " The VPN's DNS server is used only by devices you choose, and only when you turn that on." or ""), nil,
          "network.lkvpn<N> (WireGuard), persistent keepalive " .. CF.KEEPALIVE .. ", no routes in the main table; ubus call network reload")
    end
    if chk and chk.guard_off and #a > 0 then
      a[#a].tech = a[#a].tech .. "; the firewall is set not to load added files (auto_includes 0): the boot guard is off"
    end
  end
  if verb == "reinstall" then
    add("conn", "Start your VPN connections again", "Their settings were kept; nothing else changes.", nil, "ubus call network reload")
  end
  if (verb == "apply" and (not s or zone_needed(chk, s))) or verb == "firewall" then
    local zones = chk and chk.zones or { "lan" }
    local more = {}
    for _, z in ipairs(zones) do if z ~= "lan" then more[#more + 1] = z end end
    local extra = #more > 0 and (" Devices on your other home networks (" .. table.concat(more, ", ") .. ") can use it too.") or ""
    local tech = "zone " .. CF.ZONE .. " (input REJECT, forward REJECT, masq, mtu_fix); forwarding " .. table.concat(zones, ", ") .. " -> " .. CF.ZONE .. "; firewall reload"
    if chk and chk.zone then
      add("fw_zone", "Let devices use this connection through the firewall",
          "lookout's firewall change for VPN connections is already there. This adds this connection to it." .. extra .. " The firewall reloads; open connections carry on.", "fw_zone", tech)
    else
      add("fw_zone", "Let devices use the VPN through the firewall",
          "The devices you pick can go out through it, and nothing gets in from the VPN side." .. extra .. " The firewall reloads; open connections carry on.",
          "fw_zone", tech)
    end
  end
  return { actions = a, consents = need }
end

------------------------------------------------------------------ steps
local STEP = { check = "Check this router", install = "Install WireGuard", network = "Restart the network", conn = "Add the connection",
  firewall = "Change the firewall", contact = "Wait for the VPN server" }
M.STEP = STEP
local function st(id, text) return { id = id, text = text or STEP[id], status = "pending" } end
function M.steps(verb, args)
  args = args or {}
  if verb == "apply" then
    return { st("check"), st("install"), st("network"), st("conn", args.id and "Save the connection" or nil), st("firewall"), st("contact") }
  end
  if verb == "reinstall" then return { st("check"), st("install"), st("network"), st("conn", "Start the connections"), st("contact") } end
  if verb == "adopt" then
    if args.exit then return { st("check"), st("firewall", "Change the firewall"), st("conn", "Use the exit node"), st("contact", "Wait for the exit node") } end
    return { st("check"), st("firewall", "Change the firewall"), st("conn", "Start using the tunnel") }
  end
  if verb == "firewall" then return { st("check"), st("firewall", "Change the firewall") } end
  if verb == "restart" then
    if args.exit then return { st("conn", "Choose the exit node again"), st("contact", "Wait for the exit node") } end
    return { st("conn", "Restart the connection"), st("contact") }
  end
  if verb == "disable" then return { st("conn", "Turn off the connection") } end
  if verb == "enable" then
    if args.exit then return { st("conn", "Turn on the exit node"), st("contact", "Wait for the exit node") } end
    if args.outside then return { st("conn", "Turn on the connection") } end
    return { st("conn", "Turn on the connection"), st("contact") }
  end
  if verb == "remove" then
    -- (a connection set up outside lookout: only lookout's routing and firewall sections go)
    if args.outside then
      return { st("devices", "Move its devices to the normal connection"), st("firewall", "Undo the firewall change"),
               st("conn", args.exit and "Stop using the exit node" or "Stop using the tunnel") }
    end
    return { st("devices", "Move its devices to the normal connection"), st("firewall", "Undo the firewall change"), st("conn", "Remove the connection"),
             st("uninstall", "Uninstall WireGuard") }
  end
  return {}
end

------------------------------------------------------------------ helpers (root)
-- uci commands through a root-only batch file (a key never appears on a command line)
local function private_write(E, f, data)
  local sys = E.sys
  if sys.writef_private then return sys.writef_private(f, data) end
  sys.exec("umask 077; : > '" .. f .. "'")
  local h = sys.open(f, "w"); if not h then return false end
  h:write(data); h:close()
  return true
end
local function uci_batch(E, cmds)
  if #cmds == 0 then return true end
  local sys = E.sys
  sys.mkdir(E.pdir)
  local f = E.pdir .. "/vpn-" .. tostring(sys.getpid()) .. ".uci"
  if not private_write(E, f, CF.batch(cmds)) then sys.remove(f); return false end
  local r = sys.exec("uci -q batch < '" .. f .. "' >/dev/null 2>&1")
  sys.remove(f)
  return ok(r)
end
local function commit(E, conf) return ok(E.sys.exec("uci -q commit " .. conf)) end
local function net_reload(E) E.sys.exec("ubus call network reload >/dev/null 2>&1") end
local function fw_reload(E, zone)
  local r = E.sys.exec("/etc/init.d/firewall reload >/dev/null 2>&1")
  if not ok(r) then return false end
  -- fw4 makes a chain per zone; without it the firewall did not load our zone
  if zone and E.sys.exists("/usr/sbin/nft") and E.sys.exists("/sbin/fw4") then
    return ok(E.sys.exec("nft list chain inet fw4 forward_" .. CF.ZONE .. " >/dev/null 2>&1"))
  end
  return true
end

-- sections of a uci config whose name matches, as uci show gives them (for putting them back)
local LISTS = { addresses = true, allowed_ips = true, network = true, device = true, ip6prefix = true, dns = true }
local function snapshot(E, conf, match)
  local out = {}
  for _, s in ipairs(secs(E, conf)) do if s.name and match(s.name) then out[#out + 1] = s end end
  return out
end
local function q(v) return "'" .. tostring(v):gsub("'", "'\\''") .. "'" end
local function restore_cmds(conf, drop, snap)
  local c = {}
  for _, n in ipairs(drop) do c[#c + 1] = n end
  for _, s in ipairs(snap) do
    local p = conf .. "." .. s.name
    c[#c + 1] = "uci set " .. p .. "=" .. s.type
    local keys = {}
    for k in pairs(s.o) do keys[#keys + 1] = k end
    table.sort(keys)
    for _, k in ipairs(keys) do
      local v = s.o[k]
      if type(v) == "table" or LISTS[k] then for _, x in ipairs(list(v)) do c[#c + 1] = "uci add_list " .. p .. "." .. k .. "=" .. q(x) end
      else c[#c + 1] = "uci set " .. p .. "." .. k .. "=" .. q(v) end
    end
  end
  return c
end

local function wait_iface(E, dev, s)
  for _ = 1, s do
    if E.sys.exists("/sys/class/net/" .. dev .. "/ifindex") then return true end
    E.sys.sleep(1)
  end
  return E.sys.exists("/sys/class/net/" .. dev .. "/ifindex")
end
local function handshake(E, dev)
  local out = E.sys.run("wg show '" .. dev .. "' latest-handshakes 2>/dev/null")
  return V.parse_wg(out, "").handshake
end
local function wait_contact(E, dev, s)
  local t0 = E.sys.time()
  while true do
    if handshake(E, dev) > 0 then return true end
    if E.sys.time() - t0 >= s then return false end
    E.sys.sleep(2)
  end
end

local function record(E, id)
  for _, s in ipairs(S().sections(store(E), "vpn")) do if s.name == id then return s.o end end
end
local function put_record(E, id, o)
  local st = store(E)
  S().put(st, id, "vpn", o, nil, M.ORDER)
  return S().commit(st)
end
local function drop_record(E, id)
  local st = store(E)
  S().delete(st, id)
  return S().commit(st)
end
local function main_set(E, k, v)
  local st = store(E)
  S().set(st, "vpn", "vpn_main", k, v)
  return S().commit(st)
end
local function touch(E) E.sys.writef(E.run .. "/reload", "1") end

-- the private key a new connection uses: the request's, or the one vpn_keygen made
local function keyfile(E)
  local sys = E.sys
  local stt = sys.stat(M.KEYFILE)
  if not stt or sys.time() - (stt.mtime or 0) > M.KEY_MAX_AGE then return nil end
  local k = (sys.readf(M.KEYFILE) or ""):gsub("%s+$", "")
  return CF.key(k) and k or nil
end

local function consented(J, E, o, chk, a)
  local have = {}
  for _, c in ipairs(a.consents or {}) do have[c] = true end
  for _, need in ipairs(M.plan(E, o, chk).consents) do
    if not have[need] then
      J:step("check", "failed", "Confirm each change marked as needing your OK, then start again.", nil, "missing consent: " .. need)
      return false
    end
  end
  return true
end

-- install the tools (when missing) and make sure the network service knows the protocol
local function install(J, E, chk)
  local pl = C.platform(E)
  if chk.installed then J:step("install", "skipped", "Already installed")
  else
    J:step("install", "running")
    local out, busy = pl:install(M.PKG, { update = true })   -- a stale package list names versions the mirror no longer has
    if busy then
      J:step("install", "failed", require("lookout.platform").BUSY_TEXT, nil, "package manager in use")
      return false, "pkg_busy"
    end
    if not E.sys.exists(M.WG) then
      J:step("install", "failed", "Couldn't install WireGuard. Check the router's internet connection and try again.", nil, C.mask(out or ""):sub(-300))
      return false, "install"
    end
    main_set(E, "installed", "1")
    J:step("install", "ok")
  end
  if M.proto(E) then J:step("network", "skipped", "Not needed"); return true end
  J:step("network", "running", "The router's network restarts; this page reconnects by itself.")
  E.sys.exec("/etc/init.d/network restart >/dev/null 2>&1")
  for _ = 1, M.PROTO_S do
    E.sys.sleep(1)
    if M.proto(E) then J:step("network", "ok"); return true end
  end
  J:step("network", "failed", "The router's network didn't pick up WireGuard after the restart. Restart the router, then try again.", nil,
    "ubus call network get_proto_handlers: no wireguard")
  return false, "no_proto"
end

-- lookout's firewall sections rebuilt from what they hold now, changed by ch (rolled back on failure):
--   ch.add = slot (a connection lookout made: its network joins the zone), ch.dev = device (a tunnel
--   set up outside lookout in no zone joins it), ch.fwd = { slot, zone, from } (one in zone Z: its
--   forwardings), ch.drop = slot (everything of that slot: its network and its forwardings), and
--   ch.drop_dev = device
local NOSTEP = { step = function() end }
local function firewall(J, E, ch)
  local fw = secs(E, "firewall")
  local _, slots, devs, fwds, names = zone_of(fw)
  local want, seen = {}, {}
  for _, s in ipairs(slots) do if s ~= ch.drop and not seen[s] then want[#want + 1] = s; seen[s] = true end end
  if ch.add and not seen[ch.add] then want[#want + 1] = ch.add end
  local wdevs, dseen = {}, {}
  for _, d in ipairs(devs) do if d ~= ch.drop_dev and not dseen[d] then wdevs[#wdevs + 1] = d; dseen[d] = true end end
  if ch.dev and not dseen[ch.dev] then wdevs[#wdevs + 1] = ch.dev end
  local wf = {}
  for sl, w in pairs(fwds) do if sl ~= ch.drop and w.zone and #w.from > 0 then wf[#wf + 1] = w end end
  if ch.fwd and #(ch.fwd.from or {}) > 0 then wf[#wf + 1] = ch.fwd end
  table.sort(wf, function(a, b) return a.slot < b.slot end)
  local snap = snapshot(E, "firewall", function(n) return n:match("^" .. CF.ZONE) ~= nil end)
  local zone = #want > 0 or #wdevs > 0
  local cmds = (zone or #wf > 0) and CF.zone_cmds(want, CF.home_zones(fw), { devices = wdevs, forwards = wf, drop = names }) or CF.zone_remove_cmds(names)
  J:step("firewall", "running")
  local done = uci_batch(E, cmds) and commit(E, "firewall") and fw_reload(E, zone)
  if done then
    local l = {}
    for _, x in ipairs(want) do l[#l + 1] = CF.iface(x) end
    for _, d in ipairs(wdevs) do l[#l + 1] = d end
    local t = zone and ("zone " .. CF.ZONE .. ": " .. table.concat(l, ", ")) or ("removed " .. CF.ZONE)
    for _, w in ipairs(wf) do t = t .. "; " .. table.concat(w.from, ", ") .. " -> " .. w.zone end
    J:step("firewall", "ok", nil, nil, t)
    return true
  end
  -- put back what was there
  uci_batch(E, restore_cmds("firewall", CF.zone_remove_cmds(names), snap)); commit(E, "firewall"); fw_reload(E)
  J:step("firewall", "failed", "The firewall didn't accept the change, so lookout put it back as it was.", nil, "/etc/init.d/firewall reload failed")
  return false, "firewall"
end
-- does the firewall hold anything of this slot (its network, its device, its forwardings)?
local function fw_has(fw, slot, dev)
  local _, slots, devs, fwds = zone_of(fw)
  for _, s in ipairs(slots) do if s == slot then return true end end
  for _, d in ipairs(devs) do if dev and d == dev then return true end end
  return fwds[slot] ~= nil
end

------------------------------------------------------------------ the job (remote-job.lua, root)
local function fail(J, step, code, text, tech)
  if step then J:step(step, "failed", text, nil, tech) end
  return J:finish(false, code)
end

local function check_step(J, E, o, a)
  J:step("check", "running")
  local chk = M.check(E)
  E.sys.writef(E.rdir .. "/check-vpn.json", E.sys.json.stringify(chk))
  if not chk.ok then J:step("check", "failed", chk.why_text); return nil, chk.why end
  if not consented(J, E, o, chk, a) then return nil, "consent" end
  return chk
end

local function apply(J, E, a)
  local sys = E.sys
  local id = a.id
  local slot = V.slot(id)
  local old = id and record(E, id)
  if id and not (old and old.owner ~= "outside") then return fail(J, "check", "vpn_gone", "This connection is no longer on this router.") end
  local chk, why = check_step(J, E, { id = id, verb = "apply" }, a)
  if not chk then return J:finish(false, why) end
  -- the slot: the connection's own, or the first free one
  if not slot then
    local used = {}
    for _, c in ipairs(V.conns(store(E))) do used[c.slot] = true end
    for i = 1, V.MAX do if not used[i] and not slot then slot = i end end
    if not slot then return fail(J, "check", "vpn_full", "This router already has " .. V.MAX .. " VPN connections. Remove one first.") end
    id = "c" .. slot
  end
  local f = a.conf or {}
  if a.newkey then
    local k = keyfile(E)
    if not k then return fail(J, "check", "vpn_key", "The new key has expired. Make a new key, then start again.") end
    f.private_key = k
  end
  if not old and not f.private_key then return fail(J, "check", "vpn_key", "The private key is missing. Paste the configuration from your provider again.") end
  local fw = secs(E, "firewall")
  local need_zone = zone_needed(chk, slot)
  if need_zone then
    local z = CF.zone_conflict(fw, slot)
    if z then return fail(J, "check", "zone_conflict", "Your firewall already has its own settings for this connection (zone \"" .. z .. "\"), so lookout leaves it as it is. Take the connection out of that zone, then try again.", "zone " .. z .. " covers " .. CF.iface(slot)) end
  end
  J:step("check", "ok")
  local okI, whyI = install(J, E, chk)
  if not okI then return J:finish(false, whyI) end

  -- the connection: network sections, then lookout's record. Undo in reverse on a hard failure.
  local dev = CF.iface(slot)
  local undo = {}
  local function rollback()
    for i = #undo, 1, -1 do pcall(undo[i]) end
    touch(E)
  end
  local nsnap = snapshot(E, "network", function(n) return n == dev or n == CF.peer(slot) end)
  J:step("conn", "running")
  local cmds = CF.uci(slot, f)
  if not old then for i, c in ipairs(CF.remove_cmds(slot)) do table.insert(cmds, i, c) end end
  undo[#undo + 1] = function()
    uci_batch(E, old and restore_cmds("network", CF.remove_cmds(slot), nsnap) or CF.remove_cmds(slot)); commit(E, "network"); net_reload(E)
  end
  if not (uci_batch(E, cmds) and commit(E, "network")) then
    rollback()
    return fail(J, "conn", "iface", "The router couldn't save this connection. Try again.", "uci commit network failed")
  end
  net_reload(E)
  if old then sys.exec("ubus call network.interface." .. dev .. " up >/dev/null 2>&1") end
  if not wait_iface(E, dev, M.IFACE_S) then
    rollback()
    return fail(J, "conn", "iface", "The router couldn't start this connection. Check the configuration from your provider and try again.", dev .. " did not appear")
  end
  local rec = { name = a.name, owner = "lookout", iface = dev, dev = dev, kind = "wireguard", down = a.down or (old and old.down) or "block",
                dns = a.dns ~= nil and (a.dns and "1" or "0") or (old and old.dns) or "0", dns4 = f.dns4 or {}, server = f.endpoint_host,
                fw = old and old.fw or "" }
  if #rec.dns4 == 0 then rec.dns = "0" end
  undo[#undo + 1] = function() if old then put_record(E, id, old) else drop_record(E, id) end end
  local okR = put_record(E, id, rec)
  if not okR then rollback(); return fail(J, "conn", "iface", "The router couldn't save this connection. Try again.", "settings commit failed") end
  J:step("conn", "ok", nil, nil, "network." .. dev .. ", network." .. CF.peer(slot))

  if need_zone then
    local okF, whyF = firewall(J, E, { add = slot })
    if not okF then rollback(); return J:finish(false, whyF) end
    rec.fw = "zone"
    put_record(E, id, rec)
  else J:step("firewall", "skipped", "Already in place") end
  if a.newkey then sys.remove(M.KEYFILE) end
  touch(E)

  J:step("contact", "running")
  if wait_contact(E, dev, M.CONTACT_S) then
    J:step("contact", "ok", "Connected")
    return J:finish(true, nil, { id = id, contact = true })
  end
  -- saved, but no answer yet: not a failure (no device is on it, nothing breaks)
  J:step("contact", "warn", "The VPN server hasn't answered yet. Check the configuration with your provider.", nil, "wg show " .. dev .. " latest-handshakes: none")
  return J:finish(true, nil, { id = id, contact = false })
end

local function remove(J, E, a)
  local sys = E.sys
  local id, slot = a.id, V.slot(a.id)
  local rec = slot and record(E, id)
  if not rec then return fail(J, "devices", "vpn_gone", "This connection is no longer on this router.") end
  -- its devices go back to the normal connection; its rules and routes go
  J:step("devices", "running")
  local path = E.data .. "/" .. V.FILE
  local devs = V.devices(sys.loadjson(path, {}))
  local n = 0
  for mac, d in pairs(devs) do if d.via == id then devs[mac] = nil; n = n + 1 end end
  if n > 0 then sys.writef(path, sys.json.stringify({ v = 1, devices = devs })) end
  sys.exec(V.rule_off_cmd(slot))
  J:step("devices", "ok", n == 0 and "No device used it" or (n == 1 and "1 device uses the normal connection again" or (n .. " devices use the normal connection again")))
  -- the firewall first: when it refuses the change (and is put back as it was), the connection,
  -- its record and its place in the zone all stay, so nothing half-removed is left behind
  local outside = rec.owner == "outside"
  local dev = outside and V.devname(rec.dev) or nil
  if rec.kind == "exit" then dev = V.TS_DEV end
  if fw_has(secs(E, "firewall"), slot, dev) then
    local okF = firewall(J, E, { drop = slot, drop_dev = dev })
    if not okF then touch(E); return J:finish(false, "firewall") end
  else J:step("firewall", "skipped", "Nothing to change") end
  J:step("conn", "running")
  -- a tunnel set up outside lookout stays as it is (never stopped, edited or deleted); an exit node
  -- is no longer chosen in Tailscale, and lookout's rules before Tailscale's go with the last one
  if not outside then
    uci_batch(E, CF.remove_cmds(slot)); commit(E, "network"); net_reload(E)
  end
  local unset = true
  if rec.kind == "exit" then
    -- Tailscale lets go of the exit node first, then lookout's rules go (the other way round, the
    -- whole router would go through it for a moment)
    unset = M.exit_unset(E, rec.exit)
    local more = false
    for _, c in ipairs(V.conns(store(E))) do if c.kind == "exit" and c.id ~= id then more = true end end
    if not more then M.exit_rules(E, false) end
  end
  drop_record(E, id)
  -- the last connection gone: the boot guard goes with it (lookoutd rewrites it for the others)
  if #V.conns(store(E)) == 0 then M.guard_off(E) end
  touch(E)
  if not unset then J:step("conn", "warn", M.UNSET_TEXT, nil, "tailscale set --exit-node= failed")
  else J:step("conn", "ok", nil, nil, not outside and ("network." .. CF.iface(slot) .. " removed") or (rec.kind == "exit" and "tailscale set --exit-node=" or nil)) end
  if outside then return J:finish(true, nil, { id = id }) end
  local left = #V.conns(store(E))
  local main = S().sections(store(E), "vpn_main")[1]
  local mine = main and main.o.installed == "1"
  local pl = C.platform(E)
  if not a.uninstall then J:step("uninstall", "skipped", "WireGuard stays installed")
  elseif left > 0 then J:step("uninstall", "skipped", "Your other VPN connections still use WireGuard")
  elseif not mine then J:step("uninstall", "skipped", "WireGuard was installed before lookout, so it stays")
  elseif pl.manager == "none" then J:step("uninstall", "skipped", "WireGuard stays installed")
  else
    J:step("uninstall", "running")
    local out, busy = pl:remove(M.PKG)
    if busy then J:step("uninstall", "failed", require("lookout.platform").BUSY_TEXT, nil, "package manager in use")
    elseif sys.exists(M.WG) then J:step("uninstall", "failed", "Couldn't uninstall WireGuard. Try again, or remove it in System → Software.", nil, C.mask(out or ""):sub(-200))
    else main_set(E, "installed", nil); J:step("uninstall", "ok") end
  end
  return J:finish(true, nil, { id = id })
end

-- a tunnel set up outside lookout (or tailscale0): the firewall change it needs now (5.3)
local function outside_change(E, rec, slot)
  local dev = rec.kind == "exit" and V.TS_DEV or rec.dev
  local iface = rec.kind == "exit" and "tailscale" or (rec.iface ~= "" and rec.iface or nil)
  local need, from, zone = M.outside_need(secs(E, "firewall"), dev, iface)
  if need == "zone" then return { dev = dev }, "zone", nil end
  if need == "forward" then return { fwd = { slot = slot, zone = zone, from = from } }, "forward", zone end
  return nil, "", zone
end

local function fw_job(J, E, a)
  local id, slot = a.id, V.slot(a.id)
  local rec = slot and record(E, id)
  if not rec then return fail(J, "check", "vpn_gone", "This connection is no longer on this router.") end
  local outside = rec.owner == "outside"
  local chk, why = check_step(J, E, { id = id, verb = "firewall", outside = outside }, a)
  if not chk then return J:finish(false, why) end
  local ch, fwk, zone
  if outside then
    ch, fwk, zone = outside_change(E, rec, slot)
  else
    local z = CF.zone_conflict(secs(E, "firewall"), slot)
    if z then return fail(J, "check", "zone_conflict", "Your firewall already has its own settings for this connection (zone \"" .. z .. "\"), so lookout leaves it as it is. Take the connection out of that zone, then try again.", "zone " .. z .. " covers " .. CF.iface(slot)) end
    ch, fwk = { add = slot }, "zone"
  end
  J:step("check", "ok")
  if ch then
    local okF, whyF = firewall(J, E, ch)
    if not okF then touch(E); return J:finish(false, whyF) end
  else J:step("firewall", "skipped", "Nothing to change") end
  rec.fw, rec.zone = fwk, zone
  put_record(E, id, rec)
  touch(E)
  return J:finish(true, nil, { id = id })
end

------------------------------------------------------------------ Tailscale's exit node (root)
local function ts_bin(E) return require("lookout.remote.tailscale").bin(E) end
local function ts_read(E)
  local b = ts_bin(E)
  return b and V.parse_ts(E.sys.sh(b .. " status --json"), E.sys.json) or nil
end
-- lookout changes Tailscale's exit node only in a Tailscale it set up itself (remote access)
local function ts_mine(E) return C.section(E, "tailscale").owner == "lookout" end
-- (ip passed V.ip4 in the action's check; it is checked again here, right before the command line)
function M.exit_set(E, ip)
  local b = ts_bin(E)
  if not (b and ts_mine(E) and M.exit_ip(ip)) then return false end
  return ok(E.sys.exec(b .. " set --exit-node=" .. ip .. " --exit-node-allow-lan-access=true >/dev/null 2>&1"))
end
-- Tailscale no longer uses the connection's exit node (ip), and LAN access goes back to its
-- default. Left alone: a Tailscale lookout didn't set up, and another exit node Tailscale uses now
-- (set by hand). true when done or nothing to do; false when the command failed (Tailscale not
-- running: it keeps the exit node saved)
function M.exit_unset(E, ip)
  local b = ts_bin(E)
  if not b or not ts_mine(E) then return true end
  local st = ts_read(E)
  if st and st.exit and #st.exit.ips > 0 then
    local mine = false
    for _, a in ipairs(st.exit.ips) do if a == ip then mine = true end end
    if not mine then return true end
  end
  return ok(E.sys.exec(b .. " set --exit-node= --exit-node-allow-lan-access=false >/dev/null 2>&1"))
end
M.UNSET_TEXT = "Tailscale isn't running, so it still has this exit node saved. Turn Tailscale on in remote access: that clears it."
M.UNSET_CLI = "Tailscale isn't running, so it still has the exit node lookout chose saved. When you start it again, run `tailscale set --exit-node=`, or the whole router goes through that exit node."
-- lookout's exit rules on or off: the netifd sections (from boot on) and the kernel's rules now
-- (on: only the missing ones, so nothing in place is taken away)
function M.exit_rules(E, on)
  local sys = E.sys
  if uci_batch(E, CF.exit_rule_cmds(on)) and commit(E, "network") then net_reload(E) end
  if on then
    local miss = V.exit_missing(sys.sh("ip rule show 2>/dev/null"), sys.sh("ip -6 rule show 2>/dev/null"))
    if #miss > 0 then sys.exec(V.exit_cmd(miss)) end
  else sys.exec(V.exit_off_cmd()) end
end
-- an address in Tailscale's range (100.64.0.0/10)
function M.exit_ip(v)
  local a, b = (V.ip4(v) or ""):match("^(%d+)%.(%d+)%.")
  return a == "100" and tonumber(b) >= 64 and tonumber(b) <= 127 and v or nil
end
local function wait_exit(E, ip, s)
  local t0 = E.sys.time()
  while true do
    local st = ts_read(E)
    for _, x in ipairs(st and st.exit and st.exit.online and st.exit.ips or {}) do if x == ip then return true end end
    if E.sys.time() - t0 >= s then return false end
    E.sys.sleep(2)
  end
end

-- a tunnel already on the router, or a Tailscale exit node, becomes a connection (owner outside)
local function adopt(J, E, a)
  local sys = E.sys
  J:step("check", "running")
  local chk = M.check(E)
  sys.writef(E.rdir .. "/check-vpn.json", sys.json.stringify(chk))
  if not chk.adopt_ok then J:step("check", "failed", M.why_text(chk.adopt_why, chk)); return J:finish(false, chk.adopt_why) end
  local slot
  local used = {}
  for _, c in ipairs(V.conns(store(E))) do
    used[c.slot] = true
    if a.exit and c.kind == "exit" then return fail(J, "check", "exit_one", M.why_text("exit_one")) end
    if a.dev and c.dev == a.dev then return fail(J, "check", "tunnel_gone", M.why_text("tunnel_gone")) end
  end
  for i = 1, V.MAX do if not used[i] and not slot then slot = i end end
  if not slot then return fail(J, "check", "vpn_full", "This router already has " .. V.MAX .. " VPN connections. Remove one first.") end
  local id = "c" .. slot
  local rec = { name = a.name, owner = "outside", down = a.down or "block", dns4 = a.dns4 or {} }
  rec.dns = (a.dns and #rec.dns4 > 0) and "1" or "0"
  local node
  if a.exit then
    local ts = chk.ts or {}
    if ts.state ~= "ready" then local w = "ts_" .. tostring(ts.state); return fail(J, "check", w, M.why_text(w)) end
    if ts.why == "exit_in_use" or ts.why == "other_routing" then return fail(J, "check", ts.why, M.why_text(ts.why)) end
    for _, n in ipairs(ts.nodes or {}) do if n.ip == a.exit then node = n end end
    if not node then return fail(J, "check", "exit_gone", M.why_text("exit_gone")) end
    rec.iface, rec.dev, rec.kind, rec.exit, rec.server = "", V.TS_DEV, "exit", a.exit, node.name
  else
    local t
    for _, x in ipairs(chk.tunnels or {}) do if x.dev == a.dev then t = x end end
    if not t then return fail(J, "check", "tunnel_gone", M.why_text("tunnel_gone")) end
    if not t.ok then return fail(J, "check", t.why or "not_p2p", M.why_text(t.why or "not_p2p")) end
    rec.iface, rec.dev, rec.kind = t.iface or "", t.dev, t.kind
  end
  -- (what is there first: "Tailscale isn't set up" says more than a missing OK)
  if not consented(J, E, { verb = "adopt", dev = a.dev, exit = a.exit }, chk, a) then return J:finish(false, "consent") end
  J:step("check", "ok")
  -- the firewall (with consent): forwardings into the tunnel's zone, or its device in lookout's
  local ch, fwk, zone = outside_change(E, rec, slot)
  if ch then
    local okF, whyF = firewall(J, E, ch)
    if not okF then return J:finish(false, whyF) end
  else J:step("firewall", "skipped", "Not needed") end
  rec.fw, rec.zone = fwk, zone
  local function undo_fw() if ch then firewall(NOSTEP, E, { drop = slot, drop_dev = ch.dev }) end end
  J:step("conn", "running")
  if a.exit then
    -- the rules first (harmless without an exit node), so the router itself never goes there
    M.exit_rules(E, true)
    if not M.exit_set(E, a.exit) then
      undo_fw(); M.exit_rules(E, false)
      return fail(J, "conn", "exit_set", M.why_text("exit_set"), "tailscale set --exit-node=" .. a.exit .. " failed")
    end
  end
  local okR = put_record(E, id, rec)
  if not okR then
    undo_fw(); if a.exit then M.exit_unset(E, a.exit); M.exit_rules(E, false) end
    return fail(J, "conn", "iface", "The router couldn't save this connection. Try again.", "settings commit failed")
  end
  touch(E)
  J:step("conn", "ok", nil, nil, a.exit and ("tailscale set --exit-node=" .. a.exit) or rec.dev)
  if not a.exit then return J:finish(true, nil, { id = id }) end
  J:step("contact", "running")
  if wait_exit(E, a.exit, M.EXIT_S) then J:step("contact", "ok", "Connected"); return J:finish(true, nil, { id = id, contact = true }) end
  J:step("contact", "warn", "The exit node hasn't answered yet. Check that it is online in your Tailscale network.", nil, "tailscale status: exit node not online")
  return J:finish(true, nil, { id = id, contact = false })
end

local function reinstall(J, E, a)
  local chk, why = check_step(J, E, { id = a.id, verb = "reinstall" }, a)
  if not chk then return J:finish(false, why) end
  J:step("check", "ok")
  local okI, whyI = install(J, E, chk)
  if not okI then return J:finish(false, whyI) end
  J:step("conn", "running")
  net_reload(E)
  local first
  for _, c in ipairs(V.conns(store(E))) do
    if c.owner == "lookout" and c.enabled ~= false and (not a.id or c.id == a.id) then
      first = first or c
      if not wait_iface(E, c.dev, M.IFACE_S) then
        return fail(J, "conn", "iface", "The router couldn't start " .. c.name .. ". Check its configuration and try again.", c.dev .. " did not appear")
      end
    end
  end
  J:step("conn", "ok")
  touch(E)
  if not first then J:step("contact", "skipped"); return J:finish(true) end
  J:step("contact", "running")
  if wait_contact(E, first.dev, M.CONTACT_S) then J:step("contact", "ok", "Connected"); return J:finish(true, nil, { id = first.id, contact = true }) end
  J:step("contact", "warn", "The VPN server hasn't answered yet. Check the configuration with your provider.")
  return J:finish(true, nil, { id = first.id, contact = false })
end

local function disable(J, E, a)
  local c
  for _, x in ipairs(V.conns(store(E))) do if x.id == a.id then c = x end end
  local rec = c and record(E, c.id) or nil
  if not (c and rec) then return fail(J, "conn", "vpn_gone", "This connection is no longer on this router.") end
  J:step("conn", "running")
  rec.enabled = "0"
  if not put_record(E, c.id, rec) then
    return fail(J, "conn", "iface", "The router couldn't save this connection. Try again.", "settings commit failed")
  end
  touch(E)
  if c.owner == "lookout" then
    local i = c.iface or c.dev
    uci_batch(E, { "uci set network." .. i .. ".disabled='1'" })
    commit(E, "network")
    E.sys.exec("ubus call network.interface." .. i .. " down >/dev/null 2>&1")
  elseif c.kind == "exit" and ts_mine(E) then
    M.exit_unset(E, c.exit)
  end
  J:step("conn", "ok")
  return J:finish(true, nil, { id = c.id })
end

local function enable(J, E, a)
  local c
  for _, x in ipairs(V.conns(store(E))) do if x.id == a.id then c = x end end
  local rec = c and record(E, c.id) or nil
  if not (c and rec) then return fail(J, "conn", "vpn_gone", "This connection is no longer on this router.") end
  J:step("conn", "running")
  if c.kind == "exit" then
    if not ts_mine(E) then return fail(J, "conn", "ts_outside", M.why_text("ts_outside")) end
    local st = ts_read(E)
    if not st or st.backend ~= "Running" then return fail(J, "conn", "ts_off", M.why_text("ts_off")) end
    if not (c.exit and M.exit_set(E, c.exit)) then return fail(J, "conn", "exit_set", M.why_text("exit_set"), "tailscale set --exit-node failed") end
  elseif c.owner == "lookout" then
    local i = c.iface or c.dev
    uci_batch(E, { "uci -q delete network." .. i .. ".disabled" })
    commit(E, "network")
    net_reload(E)
    E.sys.exec("ubus call network.interface." .. i .. " up >/dev/null 2>&1")
    if not wait_iface(E, c.dev, M.IFACE_S) then
      return fail(J, "conn", "iface", "The router couldn't start this connection. Check its configuration and try again.", c.dev .. " did not appear")
    end
  end
  rec.enabled = nil
  if not put_record(E, c.id, rec) then
    return fail(J, "conn", "iface", "The router couldn't save this connection. Try again.", "settings commit failed")
  end
  touch(E)
  J:step("conn", "ok")
  if c.kind == "exit" then
    J:step("contact", "running")
    if wait_exit(E, c.exit, M.EXIT_S) then J:step("contact", "ok", "Connected"); return J:finish(true, nil, { id = c.id, contact = true }) end
    J:step("contact", "warn", "The exit node hasn't answered yet. Check that it is online in your Tailscale network.")
    return J:finish(true, nil, { id = c.id, contact = false })
  end
  if c.owner == "outside" then return J:finish(true, nil, { id = c.id }) end
  if c.kind ~= "wireguard" then J:step("contact", "skipped"); return J:finish(true, nil, { id = c.id }) end
  J:step("contact", "running")
  if wait_contact(E, c.dev, M.CONTACT_S) then J:step("contact", "ok", "Connected"); return J:finish(true, nil, { id = c.id, contact = true }) end
  J:step("contact", "warn", "The VPN server hasn't answered yet. Check the configuration with your provider.")
  return J:finish(true, nil, { id = c.id, contact = false })
end

local function restart(J, E, a)
  local c
  for _, x in ipairs(V.conns(store(E))) do if x.id == a.id then c = x end end
  if not c then return fail(J, "conn", "vpn_gone", "This connection is no longer on this router.") end
  if c.enabled == false then return enable(J, E, a) end
  -- an exit node: chosen again in Tailscale (a sign-in that reset Tailscale's settings drops it)
  if c.kind == "exit" then
    J:step("conn", "running")
    -- (Tailscale off, or no longer lookout's: say that, not that the exit node was refused)
    if not ts_mine(E) then return fail(J, "conn", "ts_outside", M.why_text("ts_outside")) end
    local st = ts_read(E)
    if not st or st.backend ~= "Running" then return fail(J, "conn", "ts_off", M.why_text("ts_off")) end
    if not (c.exit and M.exit_set(E, c.exit)) then return fail(J, "conn", "exit_set", M.why_text("exit_set"), "tailscale set --exit-node failed") end
    J:step("conn", "ok")
    touch(E)
    J:step("contact", "running")
    if wait_exit(E, c.exit, M.EXIT_S) then J:step("contact", "ok", "Connected"); return J:finish(true, nil, { id = c.id, contact = true }) end
    J:step("contact", "warn", "The exit node hasn't answered yet. Check that it is online in your Tailscale network.")
    return J:finish(true, nil, { id = c.id, contact = false })
  end
  -- a tunnel set up outside lookout is never stopped or started by lookout
  if c.owner == "outside" then return fail(J, "conn", "outside", "lookout doesn't restart a tunnel that was set up outside it. Start it again where it was set up.") end
  J:step("conn", "running")
  local i = c.iface or c.dev
  E.sys.exec("ubus call network.interface." .. i .. " down >/dev/null 2>&1")
  E.sys.sleep(1)
  E.sys.exec("ubus call network.interface." .. i .. " up >/dev/null 2>&1")
  if not wait_iface(E, c.dev, M.IFACE_S) then
    return fail(J, "conn", "iface", "The router couldn't start this connection. Check its configuration and try again.", c.dev .. " did not appear")
  end
  J:step("conn", "ok")
  touch(E)
  if c.kind ~= "wireguard" then J:step("contact", "skipped"); return J:finish(true, nil, { id = c.id }) end
  J:step("contact", "running")
  if wait_contact(E, c.dev, M.CONTACT_S) then J:step("contact", "ok", "Connected"); return J:finish(true, nil, { id = c.id, contact = true }) end
  J:step("contact", "warn", "The VPN server hasn't answered yet. Check the configuration with your provider.")
  return J:finish(true, nil, { id = c.id, contact = false })
end

function M.job(J, E, verb, a)
  a = a or {}
  if verb == "apply" then return apply(J, E, a) end
  if verb == "adopt" then return adopt(J, E, a) end
  if verb == "remove" then return remove(J, E, a) end
  if verb == "firewall" then return fw_job(J, E, a) end
  if verb == "reinstall" then return reinstall(J, E, a) end
  if verb == "restart" then return restart(J, E, a) end
  if verb == "enable" then return enable(J, E, a) end
  if verb == "disable" then return disable(J, E, a) end
  return J:finish(false, "verb")
end

------------------------------------------------------------------ uninstall (cli.lua)
-- the boot guard's file and table (vpn.lua, fw_nft.guard_script)
function M.guard_off(E)
  local sys = E.sys
  local had = sys.exists(V.GUARD)
  if had then sys.remove(V.GUARD) end
  if sys.exists(V.GUARD .. ".tmp") then sys.remove(V.GUARD .. ".tmp") end
  sys.exec("nft delete table inet lookout_guard >/dev/null 2>&1")
  return had
end

-- every ip rule and table of every slot, the firewall and network sections lookout made, the
-- records and the device list. Returns whether anything of the VPN's was there.
function M.clean(E)
  local sys = E.sys
  -- an exit node lookout chose in Tailscale is no longer chosen (Tailscale itself stays), before
  -- lookout's rules go
  local warn
  for _, c in ipairs(V.conns(store(E))) do
    if c.kind == "exit" and not M.exit_unset(E, c.exit) then warn = M.UNSET_CLI end
  end
  sys.exec(V.clean_cmd() .. " >/dev/null 2>&1")
  local found = M.guard_off(E)
  local fwd, netd = {}, {}
  for _, s in ipairs(secs(E, "firewall")) do if s.name and s.name:match("^" .. CF.ZONE) then fwd[#fwd + 1] = "uci -q delete firewall." .. s.name end end
  -- (the exit rules' sections: lookout_vpn_exit*)
  for _, s in ipairs(secs(E, "network")) do
    if s.name and (s.name:match("^lkvpn[1-4]$") or s.name:match("^lkvpn[1-4]_peer$") or s.name:match("^" .. CF.ZONE)) then netd[#netd + 1] = "uci -q delete network." .. s.name end
  end
  if #fwd > 0 then found = true; uci_batch(E, fwd); commit(E, "firewall"); sys.exec("/etc/init.d/firewall reload >/dev/null 2>&1") end
  if #netd > 0 then found = true; uci_batch(E, netd); commit(E, "network"); net_reload(E) end
  local st = store(E)
  if #S().sections(st, "vpn") > 0 or #S().sections(st, "vpn_main") > 0 then
    found = true
    S().drop(st, "vpn"); S().drop(st, "vpn_main")
    S().commit(st)
  end
  local p = E.data .. "/" .. V.FILE
  if sys.exists(p) then sys.remove(p) end
  if sys.exists(M.KEYFILE) then sys.remove(M.KEYFILE) end
  return found, warn
end

return M
