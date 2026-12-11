-- probes/fw_nft: device blocking with nftables on fw4 routers, and flow offload detection.
-- Blocking lives in lookout's own `table inet lookout` (set `blocked` of ether_addr, a forward
-- chain at priority filter - 10, i.e. before fw4's forward chain). fw4 reloads only replace
-- `table inet fw4`, so the block survives them; the table is rebuilt atomically with `nft -f`.
-- Running before fw4 matters with flow offload: a dropped packet never reaches fw4's
-- `flow add @ft`, so a blocked device's new flows are not offloaded. Flows offloaded before the
-- block bypass the forward hook until they end; block(mac, ips) deletes them (flush: through
-- /proc/net/nf_conntrack on OpenWrt kernels, else `conntrack -D` when the tool is installed;
-- status().flush says which). Plan section 4 "firewall", 8.1, 10.
--
--   detect(ctx) -> score, reason   80 nft + fw4, 60 nft without fw4, 0 no nft
--   new(ctx) -> fw_p
--     fw_p:sync(macs) -> true | nil, reason       macs: list, or set mac -> true; rebuilds the table
--                                                  (with the VPN part last given to vpn_sync)
--     fw_p:vpn_sync(spec[, macs]) -> true | nil, reason   the VPN part (vpn.lua spec, nil = none)
--                                                  with the blocks (macs, default: the set now); rebuilds the table.
--                                                  Loaded: written to <run>/SPEC for other processes' rebuilds.
--                                                  Refused: the last loaded part stays (and with no table, the
--                                                  table is built with it, blocks included)
--     fw_p:vpn_loaded() -> bool                    the VPN part is in lookout's table (chain vpn_mark)
--     fw_p:block(mac, ips) fw_p:unblock(mac) -> true | nil, reason   ips optional (flush)
--     fw_p:flush(ips) -> "proc" | "conntrack" | nil   delete every connection-table entry with one of
--                                                  these addresses on either side (each must pass addr())
--     fw_p:flush_mode() -> "proc" | "conntrack" | nil  how flush would do it (no command run)
--     fw_p:tables() -> { fw4, table, guard }       one `nft list tables`
--     fw_p:guard_sync(text) -> true | nil, reason  the per-device VPN's boot guard (vpn.lua, plan 7a):
--                                                  text: check it, put it in place as GUARD, load it;
--                                                  nil: remove the file and its table
--     fw_p:list() -> { mac, ... }                  elements of the set (sorted), {} when no table
--     fw_p:offload() -> { software, hardware, wed, flowtable, devices = {}, uci_software, uci_hardware }
--        booleans, nil = unknown. software: an fw4 flowtable exists; hardware: it has `flags offload`;
--        wed: MediaTek WED module parameter (mt7915e / mt7996e wed_enable)
--     fw_p:status() -> { fw4, table, guard, count, flush = "proc" | "conntrack" | nil }
--   pure (tests): script(macs, vpn) guard_script(hold) addr(s) parse_set(text) parse_tables(text)
--                 parse_flowtables(text) offload_from(fw_secs, flowtables, wed_texts)
local sys = require "lookout.sys"
local U = require "lookout.probes.putil"

local M = { DOMAIN = "fw", SRC = "nft", TABLE = "lookout", SET = "blocked", NFT = "/usr/sbin/nft",
            CONNTRACK = "/usr/sbin/conntrack", CT_PROC = "/proc/net/nf_conntrack",
            GUARD_TABLE = "lookout_guard", SPEC = "vpn-spec.json", GUARD = "/usr/share/nftables.d/ruleset-post/40-lookout-vpn.nft",
            WED = { "/sys/module/mt7915e/parameters/wed_enable", "/sys/module/mt7996e/parameters/wed_enable" } }

local function maclist(macs)
  local l, seen = {}, {}
  if type(macs) ~= "table" then return l end
  local function add(m) m = U.mac(m); if m and not seen[m] then seen[m] = true; l[#l + 1] = m end end
  for k, v in pairs(macs) do
    if type(k) == "number" then add(v) elseif v then add(k) end
  end
  table.sort(l)
  return l
end
M.maclist = maclist

-- the whole table as one nft -f transaction ("table" + "delete table" makes the delete safe when absent)
-- vpn (vpn.lua spec, nil = no device uses a VPN: the script is exactly the blocking one):
--   { lans = { ifname, ... }, conns = { { slot = 1..4, dev = ifname, macs = {...}, dns = {...}, dns4 = ip? } } }
-- Per connection: set vpn_N (devices sent through it now), set vpn_N_dns (of those, DNS through it);
-- the mark (bits 24-27 = N) set in prerouting picks routing table 780+N (vpn.lua's ip rules); the
-- guard in forward lets a member leave only through the tunnel or to a home network (a dead tunnel,
-- a missing route or IPv6 all end there); NAT and the MSS clamp for the tunnel; DNS redirected.
M.VPN_MASK = 0x0f000000
local function hex(n)   -- (no %x: the router's Lua refuses numbers above 2^31 there)
  local d = {}
  for i = 8, 1, -1 do local r = n % 16; d[i] = ("0123456789abcdef"):sub(r + 1, r + 1); n = (n - r) / 16 end
  return "0x" .. table.concat(d)
end
local function q(n) return '"' .. n .. '"' end
local function set_lines(s, name, l)
  s[#s + 1] = "\tset " .. name .. " {"
  s[#s + 1] = "\t\ttype ether_addr"
  if #l > 0 then s[#s + 1] = "\t\telements = { " .. table.concat(l, ", ") .. " }" end
  s[#s + 1] = "\t}"
end
local function vpn_conns(vpn)
  local out = {}
  for _, c in ipairs(type(vpn) == "table" and vpn.conns or {}) do
    local slot = tonumber(c.slot)
    if slot and slot >= 1 and slot <= 4 and slot == math.floor(slot) and type(c.dev) == "string" and c.dev:match("^[%w_.%-]+$") and #c.dev <= 15 then
      local dns4 = type(c.dns4) == "string" and c.dns4:match("^%d+%.%d+%.%d+%.%d+$") and c.dns4 or nil
      out[#out + 1] = { slot = slot, dev = c.dev, macs = maclist(c.macs), dns = dns4 and maclist(c.dns) or {}, dns4 = dns4,
                        mark = hex(slot * 0x01000000) }
    end
  end
  table.sort(out, function(a, b) return a.slot < b.slot end)
  return out
end
function M.script(macs, vpn)
  local l = maclist(macs)
  local conns = vpn_conns(vpn)
  local s = { "table inet " .. M.TABLE, "delete table inet " .. M.TABLE, "table inet " .. M.TABLE .. " {",
              "\tset " .. M.SET .. " {", "\t\ttype ether_addr" }
  if #l > 0 then s[#s + 1] = "\t\telements = { " .. table.concat(l, ", ") .. " }" end
  s[#s + 1] = "\t}"
  for _, c in ipairs(conns) do
    set_lines(s, "vpn_" .. c.slot, c.macs)
    if c.dns4 then set_lines(s, "vpn_" .. c.slot .. "_dns", c.dns) end
  end
  s[#s + 1] = "\tchain forward {"
  s[#s + 1] = "\t\ttype filter hook forward priority filter - 10; policy accept;"
  s[#s + 1] = "\t\tether saddr @" .. M.SET .. " counter drop comment \"lookout device block\""
  if #conns > 0 then
    local lans = {}
    for _, n in ipairs(type(vpn.lans) == "table" and vpn.lans or {}) do
      if type(n) == "string" and n:match("^[%w_.%-]+$") and #n <= 15 then lans[#lans + 1] = q(n) end
    end
    for _, c in ipairs(conns) do
      local ok, home = { q(c.dev) }, {}
      for _, n in ipairs(lans) do if n ~= q(c.dev) then ok[#ok + 1] = n; home[#home + 1] = n end end
      -- IPv6 never goes into the tunnel either (a provider's address with an IPv6 subnet would
      -- otherwise let it in, unmasqueraded): only to a home network
      s[#s + 1] = "\t\tether saddr @vpn_" .. c.slot .. " meta nfproto ipv6 " .. (#home > 0 and ("oifname != { " .. table.concat(home, ", ") .. " } ") or "")
        .. "counter reject with icmpx admin-prohibited comment \"lookout vpn guard (ipv6)\""
      s[#s + 1] = "\t\tether saddr @vpn_" .. c.slot .. " oifname != { " .. table.concat(ok, ", ") .. " } counter reject with icmpx admin-prohibited comment \"lookout vpn guard\""
      s[#s + 1] = "\t\tmeta mark & " .. hex(M.VPN_MASK) .. " == " .. c.mark .. " oifname " .. q(c.dev) .. " tcp flags syn / syn,rst tcp option maxseg size set rt mtu"
      s[#s + 1] = "\t\tiifname " .. q(c.dev) .. " tcp flags syn / syn,rst tcp option maxseg size set rt mtu"
    end
  end
  s[#s + 1] = "\t}"
  if #conns > 0 then
    local keep = hex(0xffffffff - M.VPN_MASK)
    s[#s + 1] = "\tchain vpn_mark {"
    s[#s + 1] = "\t\ttype filter hook prerouting priority mangle; policy accept;"
    for _, c in ipairs(conns) do s[#s + 1] = "\t\tether saddr @vpn_" .. c.slot .. " meta mark set meta mark & " .. keep .. " | " .. c.mark end
    s[#s + 1] = "\t}"
    s[#s + 1] = "\tchain vpn_nat {"
    s[#s + 1] = "\t\ttype nat hook postrouting priority srcnat - 10; policy accept;"
    for _, c in ipairs(conns) do s[#s + 1] = "\t\tmeta mark & " .. hex(M.VPN_MASK) .. " == " .. c.mark .. " oifname " .. q(c.dev) .. " masquerade" end
    s[#s + 1] = "\t}"
    local dns = {}
    for _, c in ipairs(conns) do if c.dns4 then dns[#dns + 1] = c end end
    if #dns > 0 then
      s[#s + 1] = "\tchain vpn_dns {"
      s[#s + 1] = "\t\ttype nat hook prerouting priority dstnat - 10; policy accept;"
      for _, c in ipairs(dns) do
        s[#s + 1] = "\t\tether saddr @vpn_" .. c.slot .. "_dns meta nfproto ipv4 meta l4proto { tcp, udp } th dport 53 dnat ip to " .. c.dns4
      end
      s[#s + 1] = "\t}"
      s[#s + 1] = "\tchain vpn_dns6 {"
      s[#s + 1] = "\t\ttype filter hook input priority filter - 10; policy accept;"
      for _, c in ipairs(dns) do
        s[#s + 1] = "\t\tmeta nfproto ipv6 ether saddr @vpn_" .. c.slot .. "_dns meta l4proto { tcp, udp } th dport 53 counter reject"
      end
      s[#s + 1] = "\t}"
    end
  end
  s[#s + 1] = "}"
  return table.concat(s, "\n") .. "\n"
end

-- the per-device VPN's boot guard (vpn.lua hold(), plan round 7a), nil = none: its own table
-- `inet lookout_guard`, in a file the system firewall includes by itself at every start and
-- reload (GUARD), so the devices set to "no internet when the VPN stops" stay off the normal
-- connection from boot until lookoutd starts, after a firewall stop/start and when lookout's
-- table is deleted. Settings only (MACs, device names); the same names as script() pass.
--   hold = { lans = { ifname, ... }, conns = { { slot = 1..4, dev = ifname, macs = {...} } } }
function M.guard_script(hold)
  if type(hold) ~= "table" then return nil end
  local conns = {}
  for _, c in ipairs(vpn_conns(hold)) do if #c.macs > 0 then conns[#conns + 1] = c end end
  if #conns == 0 then return nil end
  local lans = {}
  for _, n in ipairs(type(hold.lans) == "table" and hold.lans or {}) do
    if type(n) == "string" and n:match("^[%w_.%-]+$") and #n <= 15 then lans[#lans + 1] = q(n) end
  end
  local t = M.GUARD_TABLE
  local s = { "table inet " .. t, "delete table inet " .. t, "table inet " .. t .. " {" }
  for _, c in ipairs(conns) do set_lines(s, "hold_" .. c.slot, c.macs) end
  s[#s + 1] = "\tchain forward {"
  s[#s + 1] = "\t\ttype filter hook forward priority filter - 11; policy accept;"
  for _, c in ipairs(conns) do
    local ok = { q(c.dev) }
    for _, n in ipairs(lans) do if n ~= q(c.dev) then ok[#ok + 1] = n end end
    s[#s + 1] = "\t\tether saddr @hold_" .. c.slot .. " oifname != { " .. table.concat(ok, ", ") .. " } counter reject with icmpx admin-prohibited comment \"lookout vpn guard (boot)\""
  end
  s[#s + 1] = "\t}"
  s[#s + 1] = "}"
  return table.concat(s, "\n") .. "\n"
end

-- one address as the connection table's /proc file takes it: a full IPv4 or IPv6 literal, lower
-- case, else nil. Strict on purpose: OpenWrt's kernel reads a write to /proc/net/nf_conntrack as
-- an IPv6 address when it has a ':', IPv4 when it has a '.', and anything else as "delete every
-- connection on the router". No zone ids, no embedded IPv4, no prefix, no unspecified address.
local function hexgroups(t)   -- "a:b:c" -> 3, "" -> 0, nil when a group is empty or longer than 4
  if t == "" then return 0 end
  local n = 0
  for g in (t .. ":"):gmatch("([^:]*):") do
    if #g < 1 or #g > 4 then return nil end
    n = n + 1
  end
  return n
end
function M.addr(s)
  if type(s) ~= "string" or #s < 2 or #s > 39 then return nil end
  if s:find(":", 1, true) then
    if not s:match("^[%x:]+$") or s:find(":::", 1, true) then return nil end
    local a, b = s:find("::", 1, true)
    if a then
      if s:find("::", b + 1, true) then return nil end
      local h, t = hexgroups(s:sub(1, a - 1)), hexgroups(s:sub(b + 1))
      if not h or not t or h + t > 7 then return nil end
    elseif hexgroups(s) ~= 8 then return nil end
    s = s:lower()
    if s:match("^[0:]+$") then return nil end
    return s
  end
  local p = { s:match("^(%d%d?%d?)%.(%d%d?%d?)%.(%d%d?%d?)%.(%d%d?%d?)$") }
  if #p ~= 4 then return nil end
  for _, x in ipairs(p) do if tonumber(x) > 255 or (#x > 1 and x:sub(1, 1) == "0") then return nil end end
  if s == "0.0.0.0" then return nil end
  return s
end

-- `nft list tables` -> { ["inet fw4"] = true, ... }
function M.parse_tables(text)
  local t = {}
  for f, n in (text or ""):gmatch("table%s+(%S+)%s+(%S+)") do t[f .. " " .. n] = true end
  return t
end

-- `nft list set inet lookout blocked` -> sorted MACs
function M.parse_set(text)
  local body = (text or ""):match("elements%s*=%s*{(.-)}")
  local l = {}
  for m in (body or ""):gmatch("%x%x:%x%x:%x%x:%x%x:%x%x:%x%x") do l[#l + 1] = m:lower() end
  table.sort(l)
  return l
end

-- `nft list flowtables` (or `nft list ruleset`, or `fw4 print`) -> { { name, family, table, devices, hw, counter } }
function M.parse_flowtables(text)
  local out = {}
  local fam, tbl
  local cur
  for line in (text or ""):gmatch("[^\n]+") do
    local f, t = line:match("^%s*table%s+(%S+)%s+(%S+)%s*{")
    if f then fam, tbl = f, t end
    local name = line:match("^%s*flowtable%s+(%S+)%s*{")
    if name then cur = { name = name, family = fam, table = tbl, devices = {}, hw = false, counter = false }; out[#out + 1] = cur
    elseif cur then
      if line:match("^%s*}") then cur = nil
      else
        local devs = line:match("devices%s*=%s*{(.-)}")
        if devs then for d in devs:gmatch("[^%s,\"]+") do cur.devices[#cur.devices + 1] = d end end
        local fl = line:match("^%s*flags%s+([^;]+)")
        if fl and fl:find("offload", 1, true) then cur.hw = true end
        if line:match("^%s*counter%s*;?%s*$") then cur.counter = true end
      end
    end
  end
  return out
end

-- fw: parsed `uci show firewall`; fts: parse_flowtables(); wed: texts of the WED parameters (nil = absent)
function M.offload_from(fw, fts, wed)
  local d = U.find(fw, "defaults")
  local o = d and d.o or {}
  local r = { uci_software = o.flow_offloading == "1", uci_hardware = o.flow_offloading_hw == "1", devices = {} }
  local ft
  for _, f in ipairs(fts or {}) do if f.table == "fw4" or not ft then ft = f end end
  if fts then
    r.software = ft ~= nil
    r.hardware = ft ~= nil and ft.hw or false
    if ft then r.flowtable = ft.name; r.devices = ft.devices end
  else
    r.software, r.hardware = r.uci_software, r.uci_hardware and r.uci_software
  end
  for _, t in ipairs(wed or {}) do
    if t then
      local v = t:match("^%s*(%S)")
      if v == "Y" or v == "1" then r.wed = true elseif r.wed == nil and (v == "N" or v == "0") then r.wed = false end
    end
  end
  return r
end

function M.detect()
  if not sys.exists(M.NFT) then return 0, "nft is not installed" end
  local t = sys.sh("nft list tables")
  if t:find("table inet fw4", 1, true) then return 80, "nftables with fw4" end
  return 60, "nftables without fw4"
end

function M.new(ctx)
  local run = (ctx and ctx.cfg and ctx.cfg.run_dir) or "/tmp/lookout"
  local o = {}
  local function nft(args)
    local out = sys.run("nft " .. args .. " 2>&1")
    if out ~= "" then return nil, (out:gsub("%s+$", "")) end
    return true
  end
  -- the VPN part a rebuild carries: the last one given to vpn_sync in this process (lookoutd), or,
  -- in a probe that never had one (a block in the API's own root process), the one lookoutd last
  -- loaded (SPEC in the run dir), so a block's fallback never drops the VPN sets and chains
  local spec_file = run .. "/" .. M.SPEC
  local function vpn_part()
    if o.vpn_own then return o.vpn end
    local v = sys.loadjson(spec_file, nil)
    return type(v) == "table" and type(v.conns) == "table" and v or nil
  end
  function o:sync(macs)
    local p = run .. "/fw-block.nft"
    if not sys.writef(p, M.script(macs, vpn_part())) then return nil, "cannot write " .. p end
    return nft("-f " .. p)
  end
  -- the VPN part changed (vpn.lua): kept, so every later rebuild (a block's fallback) has it too
  -- (macs: the blocked devices, default: what the table holds now). Refused by nft (the load is
  -- atomic, the table in place stays): the part last loaded is kept, and with no table at all the
  -- table is built with it, so the owner's blocks hold; the caller learns the error and retries.
  function o:vpn_sync(spec, macs)
    local prev, had = vpn_part(), o.vpn_own
    o.vpn, o.vpn_own = spec, true
    macs = macs or self:list()
    local ok, err = self:sync(macs)
    if ok then
      if spec then sys.writef(spec_file, sys.json.stringify(spec)) elseif sys.exists(spec_file) then sys.remove(spec_file) end
      return true
    end
    o.vpn, o.vpn_own = prev, had
    if not self:tables().table then self:sync(macs) end
    return nil, err
  end
  -- the VPN part is in the table (its prerouting chain; it exists whenever the part does)
  function o:vpn_loaded()
    return sys.sh("nft list chain inet " .. M.TABLE .. " vpn_mark"):find("vpn_mark", 1, true) ~= nil
  end
  function o:block(mac, ips)
    mac = U.mac(mac); if not mac then return nil, "bad mac" end
    local ok, err = nft("add element inet " .. M.TABLE .. " " .. M.SET .. " { " .. mac .. " }")
    if not ok then
      -- no table yet (fw reload by hand, first start): rebuild with this MAC
      local cur = self:list(); cur[#cur + 1] = mac
      ok, err = self:sync(cur)
    end
    if ok and type(ips) == "table" then self:flush(ips) end
    return ok, err
  end
  -- connection-table delete. On OpenWrt one address written to /proc/net/nf_conntrack deletes every
  -- entry with it on either side (kernel patch 600-netfilter_conntrack_flush, no package needed):
  -- one open and one unbuffered write per address, each checked by addr() again right before it.
  -- A kernel without the patch refuses the write; then (and when the file is missing) the
  -- conntrack tool, when installed. Flows the flow offload took over end with their entry.
  local function proc_write(a)
    if M.addr(a) ~= a then return false end
    local f = sys.open(M.CT_PROC, "w")
    if not f then return false end
    f:setvbuf("no")
    local okw = f:write(a .. "\n")
    local okc = f:close()
    return okw ~= nil and okc ~= nil and okc ~= false
  end
  function o:flush_mode()
    if not o.proc_bad and sys.exists(M.CT_PROC) then return "proc" end
    if sys.exists(M.CONNTRACK) then return "conntrack" end
    return nil
  end
  function o:flush(ips)
    local l, seen = {}, {}
    for _, ip in ipairs(type(ips) == "table" and ips or {}) do
      local a = M.addr(ip)
      if a and not seen[a] then seen[a] = true; l[#l + 1] = a end
    end
    if #l == 0 then return nil end
    if not o.proc_bad and sys.exists(M.CT_PROC) then
      local all = true
      for _, a in ipairs(l) do if not proc_write(a) then all = false; break end end
      if all then return "proc" end
      o.proc_bad = true   -- (this kernel takes no writes there: the tool from now on)
    end
    if not sys.exists(M.CONNTRACK) then return nil end
    for _, a in ipairs(l) do
      local f = a:find(":", 1, true) and " -f ipv6" or ""
      sys.exec("conntrack -D" .. f .. " -s " .. a .. " >/dev/null 2>&1; conntrack -D" .. f .. " -d " .. a .. " >/dev/null 2>&1")
    end
    return "conntrack"
  end
  function o:tables()
    local t = M.parse_tables(sys.sh("nft list tables"))
    return { fw4 = t["inet fw4"] == true, table = t["inet " .. M.TABLE] == true, guard = t["inet " .. M.GUARD_TABLE] == true }
  end
  -- the boot guard (guard_script). A broken file there would stop the whole system firewall from
  -- loading, so the text goes to GUARD.tmp (not *.nft: the firewall does not include it), is read
  -- back, must pass `nft -c -f`, and only then is renamed over GUARD and loaded. On any failure
  -- the file in place stays as it was.
  function o:guard_sync(text)
    local G = M.GUARD
    if text == nil then
      if sys.exists(G) then sys.remove(G) end
      nft("delete table inet " .. M.GUARD_TABLE)   -- (an error when it is not there: fine)
      return true
    end
    if type(text) ~= "string" or not text:match("^table inet " .. M.GUARD_TABLE .. "\n") then return nil, "not a guard script" end
    sys.mkdir((G:match("^(.*)/[^/]+$")))
    local tmp = G .. ".tmp"
    local f = sys.open(tmp, "w")
    if not f then return nil, "cannot write " .. tmp end
    local okw = f:write(text)
    local okc = f:close()
    if not okw or not okc or sys.readf(tmp) ~= text then sys.remove(tmp); return nil, "cannot write " .. tmp end
    local ok, err = nft("-c -f " .. tmp)
    if not ok then sys.remove(tmp); return nil, "nft refused the boot guard: " .. tostring(err) end
    if not sys.rename(tmp, G) then sys.remove(tmp); return nil, "cannot rename " .. tmp end
    return nft("-f " .. G)
  end
  function o:unblock(mac)
    mac = U.mac(mac); if not mac then return nil, "bad mac" end
    local ok, err = nft("delete element inet " .. M.TABLE .. " " .. M.SET .. " { " .. mac .. " }")
    if not ok and not err:find("No such file", 1, true) then return nil, err end
    return true
  end
  function o:list() return M.parse_set(sys.sh("nft list set inet " .. M.TABLE .. " " .. M.SET)) end
  function o:offload()
    local fw = U.uci(sys.uci_show("firewall"))
    local txt = sys.sh("nft list flowtables")
    local wed = {}
    for i, p in ipairs(M.WED) do wed[i] = sys.readf(p) or false end
    return M.offload_from(fw, txt ~= "" and M.parse_flowtables(txt) or nil, wed)
  end
  function o:status()
    local t = self:tables()
    return { fw4 = t.fw4, table = t.table, guard = t.guard, count = #self:list(), flush = self:flush_mode() }
  end
  return o
end

return M
