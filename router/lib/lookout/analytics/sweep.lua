-- analytics/sweep: an access point asks who is on the LAN.
-- A router hands out the addresses, so it knows each device's address and name. An access point
-- only learns the address of a device that talks to it, and most never do: they would show by
-- MAC alone. So while a device here has no address, this pings every address of the LAN once.
-- The answers do not matter: asking fills the kernel's neighbour table, which the hosts probe
-- reads on the next cycle. Then it asks the main router's DNS (and the DNS servers the uplink
-- was given) for the names of the addresses found; where none answers reverse lookups the
-- names stay empty.
-- Both run in the background: nothing here waits on the network.
--
-- Three things learnt on a test LAN, and why the code is the way it is:
--   * Every sweep asks every address, the known ones too. The unanswered questions fill the
--     neighbour table past the point where the kernel starts dropping entries nobody used for
--     a minute, and an access point never uses any: skipping the known ones emptied them.
--   * Addresses found are remembered here (mac -> ip) for as long as the device is still seen,
--     so what is shown does not depend on how long the kernel keeps an entry.
--   * Each device has its own schedule: first asked about 10 s after it shows up (a phone is
--     still getting its address before that), again a minute later, then after 10 minutes, an
--     hour, and every 6 hours. A device that can never be found here (IPv6 only, another
--     subnet, a switch's own MAC) costs that and no more. The schedule outlives the device's
--     visits: a sensor that wakes for seconds every few minutes does not start it over.
--   * The kernel keeps an entry it never uses for as long as the table is small, so a device
--     that changed its address would show the old one for good. Every half hour the addresses
--     known are pinged (those only); one that no longer answers there is looked for again.
-- Only on an access point, never in replay or one-shot mode. `option find_addresses '0'` in
-- `config lookout` turns it off.
-- Public:
--   init(L)
--   fill(t, mac2ip, ip2mac, present)   adds the remembered addresses of devices still present
--   missing(o) -> { mac -> true }      devices on this box's own network with no address
--   tick(t, missing, ip2mac, servers, known, own_ip) -> true when new names arrived
--     (missing[mac] is true, or "maybe" for a device that may be on a network this box cannot
--      reach: asked about twice, then once a day)
--   names(ip2mac)                      ip -> name, for addresses still held by the same device
--   state                              { last, conf, miss, ipof, names, asked, pending, round }
-- Plain functions (pinned by tests):
--   targets(ip, mask, extra)       -> { ip }   the addresses to ask
--   ping_cmd(list)                 -> shell command, or nil
--   names_cmd(list, servers, out)  -> shell command, or nil
--   parse_names(text)              -> ip -> name
local sys = require "lookout.sys"

local M = {}
M.WAIT = { 10, 60, 600, 3600 }; M.SLOWEST = 21600   -- seconds before a device's 1st, 2nd ... sweep; then every 6 hours
M.GAP = 60                                         -- at least this long between two sweeps
M.REFRESH = 3600                                   -- a remembered address the kernel dropped is looked for again after an hour
M.CONFIRM, M.CONFIRM_MAX = 1800, 256               -- the known addresses are pinged this often, at most this many
M.MAYBE = 86400                                    -- a device that may be out of reach: after two sweeps, once a day
M.KEEP = 86400                                     -- a device's schedule is kept this long after it was last seen
M.BATCH, M.LOOKUPS, M.MAX_BITS = 32, 12, 22        -- pings at once, names per round, the largest LAN swept whole (/22)
M.REASK, M.REASK_NONE = 86400, 21600               -- a name is asked again after a day; a missing one after 6 hours

local cfg, RUN, on
local st = { start = nil, last = -1e9, miss = {}, ipof = {}, names = {}, asked = {}, pending = nil, pending_t = 0, round = 0 }
M.state = st

local function ip4n(ip)
  local a, b, c, d = tostring(ip or ""):match("^(%d+)%.(%d+)%.(%d+)%.(%d+)$")
  a, b, c, d = tonumber(a), tonumber(b), tonumber(c), tonumber(d)
  if not a or a > 255 or b > 255 or c > 255 or d > 255 then return nil end
  return ((a * 256 + b) * 256 + c) * 256 + d
end
local function n4ip(n)
  local d = n % 256; n = (n - d) / 256
  local c = n % 256; n = (n - c) / 256
  local b = n % 256; n = (n - b) / 256
  return n .. "." .. b .. "." .. c .. "." .. d
end
local function bits_of(mask)
  local m = tonumber(mask)
  if m then return (m >= 0 and m <= 32 and m == math.floor(m)) and m or nil end
  local n = ip4n(mask); if not n then return nil end
  local p = 0
  for b = 31, 0, -1 do if n >= 2 ^ b then n = n - 2 ^ b; p = p + 1 else break end end
  return n == 0 and p or nil
end

-- The host addresses of the LAN, without this box's own. A LAN larger than /22 is not swept
-- whole: only the 254 addresses around this box and around `extra` (the main router), where
-- home devices are.
function M.targets(ip, mask, extra)
  local a = ip4n(ip); if not a then return {} end
  local bits = bits_of(mask) or 24
  if bits > 30 then return {} end
  local blocks = {}
  if bits >= M.MAX_BITS then
    local size = 2 ^ (32 - bits)
    blocks[1] = { math.floor(a / size) * size, size }
  else
    local size, whole = 256, 2 ^ (32 - bits)
    blocks[1] = { math.floor(a / size) * size, size }
    local e = ip4n(extra)
    if e and math.floor(e / whole) == math.floor(a / whole) and math.floor(e / size) ~= math.floor(a / size) then
      blocks[2] = { math.floor(e / size) * size, size }
    end
  end
  local out = {}
  for _, b in ipairs(blocks) do
    for n = b[1] + 1, b[1] + b[2] - 2 do
      if n ~= a then out[#out + 1] = n4ip(n) end
    end
  end
  return out
end

local function all_ips(list)
  if type(list) ~= "table" or #list == 0 then return false end
  for _, ip in ipairs(list) do if not ip4n(ip) then return false end end
  return true
end

-- one ping each, M.BATCH at a time, in the background; a second for the answer
function M.ping_cmd(list)
  if not all_ips(list) then return nil end
  return "(n=0; for i in " .. table.concat(list, " ") .. "; do ping -c 1 -W 1 $i >/dev/null 2>&1 & n=$((n+1)); " ..
         "[ $((n % " .. M.BATCH .. ")) -eq 0 ] && wait; done; wait) </dev/null >/dev/null 2>&1 &"
end

-- reverse lookups, one address after the other, each server in turn until one knows the name
-- (a server that is not there costs seconds each time), in the background; the answers land in
-- `out` when all are done
function M.names_cmd(list, servers, out)
  if type(servers) == "string" then servers = { servers } end
  if not all_ips(list) or not all_ips(servers) or type(out) ~= "string" or out:find("[^%w%._/%-]") then return nil end
  return "(for i in " .. table.concat(list, " ") .. "; do echo \"## $i\"; for s in " .. table.concat(servers, " ") ..
         "; do nslookup $i $s 2>/dev/null && break; done; done > " .. out .. ".tmp; " ..
         "mv " .. out .. ".tmp " .. out .. ") </dev/null >/dev/null 2>&1 &"
end

-- a host name as a lease would give it: the first label, no trailing dot; nil for anything that
-- is not a device's name (junk, or a provider's made-up name that is the address spelled out:
-- "10-0-0-5", "ip-10-0-0-5", "host-5-0-0-10")
local function clean(n, ip)
  n = tostring(n or ""):gsub("%.$", ""):match("^([^%.]+)")
  if not n or #n > 63 or n:find("[^%w%-_]") or not n:find("%a") then return nil end
  if n:lower() == "localhost" then return nil end
  local a, b, c, d = tostring(ip or ""):match("^(%d+)%.(%d+)%.(%d+)%.(%d+)$")
  if a then
    local sep = "[%-_]"
    if n:find(a .. sep .. b .. sep .. c .. sep .. d) or n:find(d .. sep .. c .. sep .. b .. sep .. a) then return nil end
  end
  return n
end

-- the output of names_cmd: "## <ip>" then what nslookup printed. Both busybox formats:
--   5.0.0.10.in-addr.arpa  name = phone.lan             (current)
--   Address 1: 10.0.0.5 phone.lan                       (older)
function M.parse_names(text)
  local out, cur = {}, nil
  for line in tostring(text or ""):gmatch("[^\r\n]+") do
    local ip = line:match("^## (%d+%.%d+%.%d+%.%d+)%s*$")
    if ip then cur = ip
    elseif cur and not out[cur] then
      local n = line:match("%sname%s*=%s*(%S+)")
      if not n then
        local a, nm = line:match("^Address%s*%d*:%s*(%d+%.%d+%.%d+%.%d+)%s+(%S+)")
        if a == cur then n = nm end
      end
      out[cur] = clean(n, cur)
    end
  end
  return out
end

function M.init(L)
  cfg = L.cfg; RUN = cfg.run_dir
  on = cfg.topology == "ap" and not sys.replay and not cfg.oneshot and cfg.find_addresses ~= "0" and cfg.lan_ip ~= nil
end

-- Addresses found earlier, for the devices still seen (present: mac -> anything): the kernel
-- forgets an entry nobody uses, the device is still there. mac2ip and ip2mac (this cycle's
-- neighbour table) are added to in place. An address another device holds now is not its
-- old owner's any more; a device gone for a day is forgotten.
function M.fill(t, mac2ip, ip2mac, present)
  if not on then return end
  for mac, ip in pairs(mac2ip) do
    local e = st.ipof[mac]
    if e and e.ip == ip then e.t = t; e.gone = nil else st.ipof[mac] = { ip = ip, t = t } end
  end
  local add = {}
  for mac, e in pairs(st.ipof) do
    if not mac2ip[mac] then
      if ip2mac[e.ip] then st.ipof[mac] = nil
      elseif present and present[mac] then add[mac] = e.ip; e.gone = nil
      else
        e.gone = e.gone or t
        if t - e.gone > 86400 then st.ipof[mac] = nil end
      end
    end
  end
  for mac, ip in pairs(add) do if not ip2mac[ip] then mac2ip[mac] = ip; ip2mac[ip] = mac end end
end

-- The devices worth asking about: seen here, on the network this box has its address on, with
-- no address (or one only remembered, and not confirmed for an hour). o:
--   stations (mac -> { ifname }), ports (mac -> port), meta (hosts_fdb: vlan, bridge per mac),
--   rad (the wifi probe's radios, for each interface's network), segments (the net probe's),
--   lan (cfg.lan), mac2ip (this cycle's neighbour table, before fill), t
-- A device on another VLAN or another bridge cannot be found from here: this box has no
-- address there to ask from.
function M.missing(o)
  local out = {}
  local own
  for _, g in ipairs(o.segments or {}) do if g.ifname == o.lan then own = g; break end end
  local several = #(o.segments or {}) > 1
  local segof = {}
  for _, r in ipairs(o.rad or {}) do for _, b in ipairs(r.bss or {}) do if b.ifname then segof[b.ifname] = b.segment end end end
  local known = o.mac2ip or {}
  local t = o.t or 0
  local function wanted(mac)
    if known[mac] then return false end
    local e = st.ipof[mac]
    if not e or t - e.t >= M.REFRESH then return true end
    -- remembered, but it did not answer there when the known addresses were last pinged
    return st.conf ~= nil and t - st.conf >= 30 and e.t < st.conf + 15
  end
  for mac, s in pairs(o.stations or {}) do
    local seg = type(s) == "table" and s.ifname and segof[s.ifname] or nil
    if wanted(mac) and not (several and own and seg and seg ~= own.id) then out[mac] = true end
  end
  local meta = o.meta or {}
  local own_br = own and (own.bridge and own.ifname or own.bridge_dev) or nil
  -- how many networks share the bridge this box's address is on
  local shared = 0
  for _, g in ipairs(o.segments or {}) do if own_br and (g.bridge and g.ifname or g.bridge_dev) == own_br then shared = shared + 1 end end
  local sta = o.stations or {}
  for mac in pairs(o.ports or {}) do
    -- a Wi-Fi station is in the bridge's table too: its Wi-Fi name said which network it is on
    if not sta[mac] then
      local v, br = meta.vlan and meta.vlan[mac], meta.bridge and meta.bridge[mac]
      local other = (own_br and br and br ~= own_br) or (own and own.vlan and v and v ~= own.vlan)
      -- several networks on the bridge and a table that gives no VLAN (busybox brctl): it may
      -- be on any of them
      if wanted(mac) and not other then out[mac] = (shared > 1 and not v) and "maybe" or true end
    end
  end
  return out
end

-- the answers of the last round of lookups; true when a name is new
local function collect(t, ip2mac)
  if not st.pending then return false end
  local new = false
  if sys.stat(st.pending_f) then
    local got = M.parse_names(sys.readf(st.pending_f))
    for ip, mac in pairs(st.pending) do
      if got[ip] and ip2mac[ip] == mac then
        local have = st.names[ip]
        if not have or have.n ~= got[ip] or have.mac ~= mac then new = true end
        st.names[ip] = { n = got[ip], mac = mac }
      end
    end
    sys.remove(st.pending_f); st.pending = nil
  elseif t - st.pending_t > 300 then
    -- it hung or was killed: ask again later (the next round writes another file, so a late
    -- answer of this one cannot be taken for it)
    sys.remove(st.pending_f .. ".tmp"); st.pending = nil
  end
  return new
end

local function ask_names(t, ip2mac, servers, known)
  if st.pending or not all_ips(servers) then return end
  local list, pend = {}, {}
  for ip, mac in pairs(ip2mac) do
    local have = st.names[ip]
    if have and have.mac ~= mac then st.names[ip] = nil; st.asked[ip] = nil; have = nil end   -- the address moved to another device
    local again = have and M.REASK or M.REASK_NONE
    if ip ~= cfg.lan_ip and not (known and known[ip]) and (not st.asked[ip] or t - st.asked[ip] >= again) then list[#list + 1] = ip end
  end
  if #list == 0 then return end
  table.sort(list)
  while #list > M.LOOKUPS do table.remove(list) end
  st.round = st.round % 9 + 1
  local out = RUN .. "/sweep.names." .. st.round
  local cmd = M.names_cmd(list, servers, out)
  if not cmd then return end
  for _, ip in ipairs(list) do st.asked[ip] = t; pend[ip] = ip2mac[ip] end
  for ip in pairs(st.asked) do if not ip2mac[ip] and t - st.asked[ip] > M.REASK then st.asked[ip] = nil end end
  sys.remove(out)
  st.pending, st.pending_t, st.pending_f = pend, t, out
  sys.exec(cmd)
end

-- missing: from M.missing; ip2mac: the neighbour table (after fill); servers: who to ask for
-- names, the main router first (a list of addresses, or one); known: ip -> name from elsewhere
-- (leases), not asked again; own_ip: this box's address as the net probe sees it now.
-- Returns true when names arrived that were not known before.
function M.tick(t, missing, ip2mac, servers, known, own_ip)
  if not on then return false end
  st.start = st.start or t
  if t - st.start < 15 then return false end   -- let the first cycles read what is already known
  -- the address this was started with is no longer this box's (the LAN was renumbered): the
  -- sweep would leave the LAN through the main router. lookoutd starts over with the new one.
  if own_ip and own_ip ~= cfg.lan_ip then return false end
  ip2mac = ip2mac or {}; missing = missing or {}
  if type(servers) == "string" then servers = { servers } end
  local new = collect(t, ip2mac)
  -- each device's own schedule: how often it was swept for, and when last
  local due = false
  for mac, how in pairs(missing) do
    local m = st.miss[mac]
    if not m then m = { since = t, n = 0, t = t }; st.miss[mac] = m end
    m.gone = nil
    local wait = M.WAIT[m.n + 1] or M.SLOWEST
    if how == "maybe" and m.n >= 2 then wait = M.MAYBE end
    if t - (m.n == 0 and m.since or m.t) >= wait then due = true end
    -- two sweeps (and time for the second's answers) did not find it at the address remembered: it has another now
    if m.n >= 2 and t - m.t >= 20 then st.ipof[mac] = nil end
  end
  -- A device no longer missing was found (it has an address): its schedule is over. One that is
  -- just not seen now keeps it, or every visit of a device that is never found (a sensor awake
  -- for seconds, a phone on another network) would start with two sweeps again.
  local have = {}
  for _, mac in pairs(ip2mac) do have[mac] = true end
  for mac, m in pairs(st.miss) do
    if not missing[mac] then
      if have[mac] then st.miss[mac] = nil
      else
        m.gone = m.gone or t
        if t - m.gone > M.KEEP then st.miss[mac] = nil end
      end
    end
  end
  if due and t - st.last >= M.GAP then
    local cmd = M.ping_cmd(M.targets(cfg.lan_ip, cfg.lan_mask, servers and servers[1]))
    if cmd then
      -- this sweep was for all of them (but one that showed up seconds ago is asked again soon)
      for mac in pairs(missing) do
        local m = st.miss[mac]
        if t - m.since >= M.WAIT[1] then m.n = m.n + 1; m.t = t end
      end
      st.last = t
      sys.exec(cmd)
      return new
    end
  end
  -- the addresses known, pinged where they are: one that moved stops answering there and is
  -- looked for again (missing()); one the kernel dropped is back in its table
  st.conf_due = st.conf_due or t + M.CONFIRM
  if t >= st.conf_due and t - st.last >= M.GAP then
    st.conf_due = t + M.CONFIRM
    local list = {}
    for ip in pairs(ip2mac) do if ip ~= cfg.lan_ip and ip4n(ip) then list[#list + 1] = ip end end
    table.sort(list)
    while #list > M.CONFIRM_MAX do table.remove(list) end
    local cmd = M.ping_cmd(list)
    if cmd then
      st.conf, st.last = t, t
      sys.exec(cmd)
      return new
    end
  end
  if t - st.last >= 20 then ask_names(t, ip2mac, servers, known) end   -- after the pings had time to land
  return new
end

function M.names(ip2mac)
  local o = {}
  for ip, e in pairs(st.names) do if not ip2mac or ip2mac[ip] == e.mac then o[ip] = e.n end end
  return o
end

return M
