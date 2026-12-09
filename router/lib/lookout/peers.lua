-- peers: the other lookouts on this network (a home with a router and access points, each
-- running lookout). This round only finds them: no device data is shared, nobody is trusted.
--
-- Hello. What a node says about itself, the same over both ways of asking:
--   { lookout = 1, id, name, model, mode = "router" | "ap", port, path }
-- Nothing else: no addresses, no devices, no settings, no version. `id` is random
-- (ident.node_id).
--   * over HTTP: GET /api/x?op=hello, no sign-in, answered only to a caller inside one of this
--     node's LAN networks that asked this node by one of its own LAN addresses (the Host
--     header; a page elsewhere that points a name at this node gets nothing). api.lua reads
--     <run>/hello.json, which this module writes;
--   * over UDP port PORT, on the LAN networks only.
--
-- Finding, on the LAN networks (never a guest network, never the internet side):
--   announce   broadcast now and then: "a lookout is at this address". It carries nothing that
--              is believed; it only makes the listeners ask.
--   ask        sent to one address, with a fresh nonce.
--   here       the answer to an ask, to the asker only: the nonce and the hello.
-- A node is listed only after it answered an ask sent to its own address with that ask's nonce,
-- so a device cannot speak for an address it does not hold by forging a sender. Every datagram
-- is exactly SIZE bytes; one received causes at most two to be sent (the answer, and an ask
-- back), and what is sent because of hosts not yet known is capped (ASK_N asks and ANSWER_N
-- answers in RATE_S seconds, counted apart so a crowd asking cannot stop this node asking),
-- so nothing here multiplies traffic toward a forged sender.
-- An access point also asks its main router directly: the same ask to the gateway's address,
-- and, while that gets no answer (a main router whose firewall drops the port), the HTTP hello
-- from a helper in the background (hello-ask.lua), less and less often when nobody answers.
--
-- What a peer sends is checked field by field (check_hello) and anything unexpected drops the
-- whole answer. A peer's link is built here from the address the answer came from, its port and
-- its path: never from text the peer chose. At most MAX_PEERS are kept, in memory; one not
-- heard for FORGET seconds is dropped.
--
-- Who is kept when there are more claimants than places (remember):
--   * an access point's main router always has a place: it is the address this box's own
--     default route points at, not a claim. It also always has a place among the asks waiting
--     for an answer (MAX_PENDING - 1 for everyone else; when those are full the oldest gives way);
--   * any other place is given up only by a node that went quiet.
-- Two addresses that answer with one id while both answer are both listed, each marked `same_id`:
-- nothing here can tell which is the real one, so the page says so instead of choosing. (One
-- that went quiet while another answers with its id is a node that got a new address: only the
-- one answering is listed.) A node that hears its own id from another address (a backup
-- restored onto two boxes) makes itself a new one, once a run, and says so in the log.
-- The clock set back (NTP fixing a clock that ran ahead) moves every time kept here back with
-- it, so nothing waits for an hour that has already passed.
-- Never in replay or one-shot mode. `option discovery '0'` in `config lookout` turns all of it
-- off: no hello is answered, nothing is sent, nothing is listened for. Any value there but a
-- plain yes ('1', 'on', 'yes', 'true', 'enabled') is off (config.lua).
--
-- Public:
--   init(L, o)                    o (tests): { udp = function() -> socket, exec = function(cmd), id, on,
--                                 ifindex = function(ifname) -> n, renew = function() -> id }
--   tick(t, topo)                 once a cycle: sockets for the LAN networks, receive, ask, announce
--                                 (topo: the net probe's topology, or a function that returns it,
--                                 called only when the networks are looked at again)
--   pump(t)                       receive and answer only (the collector's idle wait)
--   list(t) -> { { id, name, model, mode, url, last_seen, found, same_id } } | nil (off)
--   stop()                        close the sockets, remove <run>/hello.json
--   state                         { peers, pending, socks, ... }
-- Plain functions (pinned by tests):
--   check_hello(v) -> node | nil, why          parse_hello(text) -> node | nil, why
--   make_hello(o) -> the hello table           encode(kind, nonce, body) / decode(datagram)
--   lan_segments(topo, cfg) -> { { ifname, ip, bits } }      url(ip, port, path)
--   remember(t, ip, node, found, via) -> bool  forget(t)
--   answer(file, addr, age, host) -> hello | nil   what api.lua serves for op=hello
--   parse_asked(text) -> port, node            the helper's output
--   host_in(ip, net_ip, bits)                  a host's address of that network (not its broadcast address)
local sys = require "lookout.sys"
local json = sys.json

local M = {}
M.PORT = 28561            -- UDP, the same on every node
M.MAGIC = "lookout1"
M.SIZE = 512              -- every datagram, exactly
M.MAX_HELLO = 1024        -- the longest hello text read (HTTP)
M.MAX_PEERS = 16
M.MAX_PENDING = 16        -- asks waiting for their answer
M.MAX_SEGMENTS = 4
M.NONCE_S = 60            -- an answer later than this is not taken
M.QUIET = 600             -- not heard for this long: no longer "here" (still listed, with the time)
M.FORGET = 86400          -- not heard for a day: dropped
M.REVERIFY = 100          -- a known peer is asked again when it is heard after this long
M.ASK_GAP = 30            -- between two asks to one address
M.ANNOUNCE = 120          -- between announcements while other lookouts are known
M.BACKOFF = { 5, 30, 60, 120, 300, 600 }; M.SLOWEST = 900   -- ... and while none is: slower each time
M.ASK_N, M.ANSWER_N, M.RATE_S = 8, 8, 10                   -- asks and answers sent because of hosts not yet known, per window
M.REOPEN = 5              -- a send failed (the interface went away): the sockets are opened again, at most this often
M.READS = 24              -- datagrams read from one socket in one go
M.HTTP_WAIT = { 20, 120, 600 }; M.HTTP_SLOWEST = 3600       -- the background HTTP ask, while it fails
M.HTTP_AGAIN = 300        -- ... and while it is the way the main router answers
M.HELLO_AGE = 300         -- api.lua: a hello file older than this is a stopped collector's

local cfg, RUN, BASE, on
local udp_new, exec, own_id, ifindex, renew, LL
local st
local function reset()
  st = { peers = {}, pending = {}, socks = {}, segs = {}, own = {}, sent = { ask = {}, answer = {} }, replied = {},
         next_announce = nil, tries = 0, segs_at = -1e9, hello_at = -1e9, hello_txt = nil, own_txt = nil,
         last_t = nil, renewed = false, broken = false, reopened_at = -1e9,
         http = { next = nil, fails = 0, running = nil } }
  M.state = st
end
reset()

------------------------------------------------------------------ addresses
local function ip4n(ip)
  if type(ip) ~= "string" then return nil end
  if #ip > 15 then return nil end
  local n = 0
  local a, b, c, d = ip:match("^(%d%d?%d?)%.(%d%d?%d?)%.(%d%d?%d?)%.(%d%d?%d?)$")
  if not a then return nil end
  -- "010" is 8 to some readers and 10 to others: one spelling an address
  for _, o in ipairs({ a, b, c, d }) do
    local v = tonumber(o)
    if v > 255 or (#o > 1 and o:sub(1, 1) == "0") then return nil end
    n = n * 256 + v
  end
  return n
end
local function n4ip(n)
  local d = n % 256; n = (n - d) / 256
  local c = n % 256; n = (n - c) / 256
  local b = n % 256; n = (n - b) / 256
  return n .. "." .. b .. "." .. c .. "." .. d
end
-- home networks only: 10/8, 172.16/12, 192.168/16
local function private(ip)
  local n = ip4n(ip); if not n then return false end
  local a, b = math.floor(n / 16777216), math.floor(n / 65536) % 256
  return a == 10 or (a == 172 and b >= 16 and b < 32) or (a == 192 and b == 168)
end
local function same_net(ip, net_ip, bits)
  local a, l = ip4n(ip), ip4n(net_ip)
  if not a or not l or type(bits) ~= "number" then return false end
  local size = 2 ^ (32 - bits)
  return math.floor(a / size) == math.floor(l / size)
end
local function broadcast_of(ip, bits)
  local n = ip4n(ip); local size = 2 ^ (32 - bits)
  return n4ip(math.floor(n / size) * size + size - 1)
end
-- a host's address in the network of net_ip/bits: inside it, and neither the network's own
-- address nor its broadcast address (an answer "to" that one would go to every host)
local function host_in(ip, net_ip, bits)
  if not same_net(ip, net_ip, bits) then return false end
  local n, size = ip4n(ip), 2 ^ (32 - bits)
  local off = n % size
  return off ~= 0 and off ~= size - 1
end
M.private, M.same_net, M.broadcast_of, M.host_in = private, same_net, broadcast_of, host_in

-- The networks this node announces on and listens on: its LAN ones, where it has a private
-- address. A guest network, a tunnel, a network under another firewall zone and the internet
-- side are never in the list. An access point's way to its main router counts as its LAN
-- whatever the zone is called, unless that is a guest network or a tunnel.
-- topo: the net probe's topology (stock OpenWrt); without one (firmware whose interfaces a
-- profile names) the one LAN the settings know.
function M.lan_segments(topo, c)
  local out, seen = {}, {}
  local function add(ifname, ip, bits)
    bits = tonumber(bits)
    if type(ifname) ~= "string" or not ifname:match("^[%w%._%-]+$") or #ifname > 15 or seen[ifname] then return end
    if not private(ip) or not bits or bits < 8 or bits > 30 or bits ~= math.floor(bits) then return end
    if #out >= M.MAX_SEGMENTS then return end
    seen[ifname] = true
    out[#out + 1] = { ifname = ifname, ip = ip, bits = bits }
  end
  local segs = type(topo) == "table" and type(topo.segments) == "table" and topo.segments or nil
  if segs then
    local ap = c.topology == "ap"
    local gw = ap and ((type(topo.uplink) == "table" and topo.uplink.gateway) or c.gateway) or nil
    for _, g in ipairs(segs) do
      if type(g) == "table" and g.ip4 then
        local bits = tonumber(g.mask4) or tonumber(tostring(g.cidr4 or ""):match("/(%d+)$"))
        local lan = g.role == "lan"
        if not lan and ap and gw and g.role ~= "guest" and g.role ~= "vpn" and bits and same_net(gw, g.ip4, bits) then lan = true end
        if lan then add(g.ifname, g.ip4, bits) end
      end
    end
  elseif c.lan and c.lan_ip then
    add(c.lan, c.lan_ip, tonumber(c.lan_mask) or 24)
  end
  return out
end

------------------------------------------------------------------ hello
local function utf8_ok(s)
  local i, n = 1, #s
  while i <= n do
    local c = s:byte(i)
    local need
    if c < 0x80 then need = 0
    elseif c >= 0xC2 and c <= 0xDF then need = 1
    elseif c >= 0xE0 and c <= 0xEF then need = 2
    elseif c >= 0xF0 and c <= 0xF4 then need = 3
    else return false end
    for k = 1, need do local b = s:byte(i + k); if not b or b < 0x80 or b > 0xBF then return false end end
    i = i + need + 1
  end
  return true
end
-- spaces off both ends, a byte at a time (a pattern like " +$" walks every run of spaces in
-- the text again and again: seconds of work for one crafted datagram)
local function trim(s)
  local a, b = 1, #s
  while a <= b and s:byte(a) == 32 do a = a + 1 end
  while b >= a and s:byte(b) == 32 do b = b - 1 end
  return s:sub(a, b)
end
M.trim = trim
-- text a person will read: no control characters, nothing that opens markup or a string, no
-- characters that cannot be seen or that reorder the line (U+00AD, U+061C, U+200B..F,
-- U+2028..E, U+2060..F, U+FEFF: a name could look like another node's and not be it), no
-- space at either end, valid UTF-8, at most `max` bytes. model.js refuses the same ones.
local HIDDEN = { "\194[\128-\159\173]", "\216\156", "\226\128[\139-\143\168-\174]", "\226\129[\160-\175]", "\239\187\191" }
local function text_ok(s, max)
  if type(s) ~= "string" or #s == 0 or #s > max then return false end
  if s:find("[%z\1-\31\127<>\"`\\]") then return false end
  if s:byte(1) == 32 or s:byte(#s) == 32 then return false end
  for _, p in ipairs(HIDDEN) do if s:find(p) then return false end end
  return utf8_ok(s)
end
M.text_ok = text_ok
local function clean_text(s, max)
  s = tostring(s or ""):gsub("[%z\1-\31\127<>\"`\\]", "")
  for _, p in ipairs(HIDDEN) do s = s:gsub(p, "") end
  s = trim(s)
  while #s > max or (#s > 0 and not utf8_ok(s)) do s = s:sub(1, #s - 1) end
  s = trim(s)
  return text_ok(s, max) and s or nil
end
local function path_ok(p)
  return type(p) == "string" and #p >= 1 and #p <= 64 and p:match("^/[%w%-%._~/]*$") ~= nil
     and not p:find("//", 1, true) and not p:find("..", 1, true)
end

-- A hello as it was parsed from JSON: every field the right type, the right size and the right
-- alphabet, or the whole thing is refused. Unknown fields are ignored and never passed on.
function M.check_hello(v)
  if type(v) ~= "table" or v.lookout ~= 1 then return nil, "not_hello" end
  if type(v.id) ~= "string" or #v.id < 16 or #v.id > 32 or not v.id:match("^%x+$") then return nil, "id" end
  if not text_ok(v.name, 64) then return nil, "name" end
  if v.model ~= nil and not text_ok(v.model, 64) then return nil, "model" end
  if v.mode ~= "router" and v.mode ~= "ap" then return nil, "mode" end
  if type(v.port) ~= "number" or v.port < 1 or v.port > 65535 or v.port ~= math.floor(v.port) then return nil, "port" end
  local path = v.path
  if path == nil then path = "/" elseif not path_ok(path) then return nil, "path" end
  return { id = v.id:lower(), name = v.name, model = v.model, mode = v.mode, port = v.port, path = path }
end
function M.parse_hello(text)
  if type(text) ~= "string" or #text == 0 or #text > M.MAX_HELLO then return nil, "size" end
  local ok, v = pcall(json.parse, text)
  if not ok or type(v) ~= "table" then return nil, "json" end
  return M.check_hello(v)
end

-- this node's own hello. o = { id, name, model, mode, port, path }
function M.make_hello(o)
  local name = clean_text(o.name, 48) or clean_text(o.model, 48) or "lookout"
  local port = tonumber(o.port) or 8080
  if port < 1 or port > 65535 or port ~= math.floor(port) then port = 8080 end
  return { lookout = 1, id = o.id, name = name, model = clean_text(o.model, 48),
           mode = o.mode == "ap" and "ap" or "router", port = port, path = path_ok(o.path) and o.path or "/" }
end

-- the link to a peer's dashboard: its address as this node saw it (a home network's, written
-- out again from the number, never copied), the port and path it gave
function M.url(ip, port, path)
  local n = ip4n(ip)
  if not n or not private(ip) or type(port) ~= "number" or port < 1 or port > 65535 or port ~= math.floor(port) or not path_ok(path) then return nil end
  return "http://" .. n4ip(n) .. ":" .. string.format("%d", port) .. path
end

------------------------------------------------------------------ the wire
-- "lookout1 <announce|ask|here> <nonce>\n<hello JSON, in `here` only>", padded with spaces
local KIND = { announce = true, ask = true, here = true }
function M.encode(kind, nonce, body)
  if not KIND[kind] then return nil end
  local s = M.MAGIC .. " " .. kind .. " " .. (nonce or "-") .. "\n" .. (body or "")
  if #s > M.SIZE then return nil end
  return s .. string.rep(" ", M.SIZE - #s)
end
function M.decode(d)
  if type(d) ~= "string" or #d ~= M.SIZE then return nil end
  -- the first line is short and looked at alone; the rest is cut out, never matched
  if d:sub(1, #M.MAGIC + 1) ~= M.MAGIC .. " " then return nil end
  local nl = d:find("\n", 1, true)
  if not nl or nl > 40 then return nil end
  local kind, nonce = d:sub(#M.MAGIC + 2, nl - 1):match("^(%l+) ([%x%-]+)$")
  if not kind or not KIND[kind] then return nil end
  if kind == "announce" then
    if nonce ~= "-" then return nil end
  elseif #nonce ~= 16 or nonce:find("-", 1, true) then return nil end
  local e = #d
  while e > nl and d:byte(e) == 32 do e = e - 1 end
  local rest = d:sub(nl + 1, e)
  if kind ~= "here" and rest ~= "" then return nil end
  return { kind = kind, nonce = nonce, body = rest }
end

local function nonce()
  local r = (sys.readf("/proc/sys/kernel/random/uuid") or ""):gsub("[^%x]", "")
  if #r >= 16 then return r:sub(1, 16):lower() end
  return string.format("%08x%08x", math.random(0, 2147483647), math.floor(sys.now() * 1e6) % 4294967296)
end

------------------------------------------------------------------ the peers kept
local function count(t) local n = 0; for _ in pairs(t) do n = n + 1 end; return n end

-- A node that answered from `ip`. One entry an address; when the list is full, the entry not
-- heard for the longest gives way, but only once it is quiet: a crowd of new claimants cannot
-- push out nodes that are still answering. The main router is never the one to give way, and
-- always gets a place (the one not heard for the longest makes room, quiet or not).
function M.remember(t, ip, node, found, via)
  if not ip4n(ip) or type(node) ~= "table" then return false end
  local url = M.url(ip, node.port, node.path)
  if not url then return false end
  local gw = found == "gateway"
  local p = st.peers[ip]
  if not p then
    if count(st.peers) >= M.MAX_PEERS then
      local old
      for k, e in pairs(st.peers) do
        if e.found ~= "gateway" and (gw or t - e.seen > M.QUIET) and (not old or e.seen < st.peers[old].seen) then old = k end
      end
      if not old then return false end
      st.peers[old] = nil
    end
    p = { ip = ip, first = t }
    st.peers[ip] = p
  end
  p.id, p.name, p.model, p.mode, p.url = node.id, node.name, node.model, node.mode, url
  p.seen, p.found, p.via = t, gw and "gateway" or "lan", via == "http" and "http" or "udp"
  return true
end

function M.forget(t)
  for ip, p in pairs(st.peers) do if t - p.seen > M.FORGET then st.peers[ip] = nil end end
end

-- The list for the state document. Two addresses giving one id are never made one entry while
-- both answer: a device repeating another node's id would then stand in for it. Both are
-- listed, each with same_id, and the page shows each one's address. Only a quiet entry gives
-- way to one that answers with its id (the node got a new address), and among quiet ones only
-- the last heard is kept. The main router's entry is always listed, and first.
function M.list(t)
  if not on then return nil end
  local byid = {}
  for _, p in pairs(st.peers) do
    local g = byid[p.id] or {}; byid[p.id] = g
    g[#g + 1] = p
  end
  local out = {}
  for _, g in pairs(byid) do
    local live, keep, last = false, {}, nil
    for _, p in ipairs(g) do if t - p.seen <= M.QUIET then live = true end end
    for _, p in ipairs(g) do
      if t - p.seen <= M.QUIET or p.found == "gateway" then keep[#keep + 1] = p
      elseif not live and (not last or p.seen > last.seen) then last = p end
    end
    if last and #keep == 0 then keep[#keep + 1] = last end
    for _, p in ipairs(keep) do
      out[#out + 1] = { id = p.id, name = p.name, model = p.model, mode = p.mode, url = p.url,
                        last_seen = math.floor(p.seen), found = p.found, same_id = #keep > 1 or nil }
    end
  end
  table.sort(out, function(a, b)
    if (a.found == "gateway") ~= (b.found == "gateway") then return a.found == "gateway" end
    local aq, bq = t - a.last_seen > M.QUIET, t - b.last_seen > M.QUIET
    if aq ~= bq then return bq end
    if a.name ~= b.name then return a.name < b.name end
    return a.url < b.url
  end)
  return out
end

------------------------------------------------------------------ hello over HTTP (api.lua)
-- file: <run>/hello.json as parsed ({ hello, nets = { { ip, bits } } }); addr: the caller's
-- address; age: seconds since the collector wrote the file (below 0: written "later" than now,
-- by a clock since set back, so nothing says the collector still runs); host: the Host header.
-- The hello only for a caller inside one of this node's LAN networks that asked for it by this
-- node's own address there (a page elsewhere that points a name of its own at this node, to
-- read the answer as its own, gets nothing). The fields are copied one by one, so nothing else
-- that might be in the file can leave.
function M.answer(file, addr, age, host)
  if type(file) ~= "table" or type(file.hello) ~= "table" or type(file.nets) ~= "table" then return nil end
  if type(age) ~= "number" or age < 0 or age > M.HELLO_AGE then return nil end
  if type(addr) ~= "string" or type(host) ~= "string" or #host > 21 then return nil end
  addr = addr:gsub("^::ffff:", "")
  if not private(addr) then return nil end
  local hip = host:match("^([%d%.]+)$") or host:match("^([%d%.]+):%d%d?%d?%d?%d?$")
  local hn = ip4n(hip)
  if not hn then return nil end
  local inside, own = false, false
  for _, n in ipairs(file.nets) do
    if type(n) == "table" then
      if same_net(addr, n[1], tonumber(n[2])) then inside = true end
      if ip4n(n[1]) == hn then own = true end
    end
  end
  if not inside or not own then return nil end
  local h = M.check_hello(file.hello)
  if not h then return nil end
  return { lookout = 1, id = h.id, name = h.name, model = h.model, mode = h.mode, port = h.port, path = h.path }
end

-- hello-ask.lua prints the port that answered on the first line, then the body it was sent
function M.parse_asked(text)
  if type(text) ~= "string" or #text > M.MAX_HELLO + 16 then return nil end
  local port, body = text:match("^(%d%d?%d?%d?%d?)\n(.*)$")
  port = tonumber(port)
  if not port or port < 1 or port > 65535 then return nil end
  local node = M.parse_hello(body)
  if not node then return nil end
  return port, node
end

------------------------------------------------------------------ sockets
local function close_all()
  for _, s in ipairs(st.socks) do pcall(s.sock.close, s.sock) end
  st.socks = {}
end

local function opt(s, name, v) local ok, r = pcall(s.setopt, s, "socket", name, v); return ok and r == true end

-- one socket a LAN network, tied to its interface, so nothing that arrives elsewhere (a guest
-- network, the internet side) reaches it. Where the socket cannot be tied to an interface it is
-- bound to this node's address there (asks and answers), with a second one on the network's
-- broadcast address to hear announcements.
local function open_segment(g)
  local made = {}
  local function sock(addr, tied)
    local s = udp_new()
    if not s then return nil end
    pcall(s.setblocking, s, false)
    opt(s, "reuseaddr", 1); opt(s, "broadcast", 1)
    if tied and not opt(s, "bindtodevice", g.ifname) then pcall(s.close, s); return nil end
    if not s:bind(addr, M.PORT) then pcall(s.close, s); return nil end
    made[#made + 1] = { sock = s, seg = g, send = addr ~= g.bcast, tied = tied or nil }
    return s
  end
  g.bcast = broadcast_of(g.ip, g.bits)
  if not sock("0.0.0.0", true) then
    if sock(g.ip, false) then sock(g.bcast, false) end
  end
  return made
end

-- one network is the same one only while its interface is: a bridge removed and made again
-- under the same name (a network restart) is a new interface, and a socket tied to the old one
-- hears nothing more
local function same_segments(a, b)
  if #a ~= #b then return false end
  for i = 1, #a do
    if a[i].ifname ~= b[i].ifname or a[i].ip ~= b[i].ip or a[i].bits ~= b[i].bits or a[i].ifindex ~= b[i].ifindex then return false end
  end
  return true
end
local function ifindex_of(ifname)
  return tonumber((sys.readf("/sys/class/net/" .. ifname .. "/ifindex") or ""):match("^(%d+)"))
end

-- the socket to send to `ip` from: the one of the LAN network `ip` is in
local function sender_for(ip)
  for _, s in ipairs(st.socks) do
    if s.send and host_in(ip, s.seg.ip, s.seg.bits) then return s end
  end
  return nil
end

-- a send that fails (the interface it was tied to went away) has the sockets opened again
local function send(s, data, ip)
  if not s or not data then return false end
  local ok, n = pcall(s.sock.sendto, s.sock, data, ip, M.PORT)
  if ok and n ~= nil and n ~= false then return true end
  st.broken = true
  return false
end

------------------------------------------------------------------ this node's hello
local function own_hello()
  local board = LL and LL.board or {}
  return M.make_hello({ id = own_id, name = board.hostname, model = board.model,
                        mode = cfg.topology == "ap" and "ap" or "router", port = cfg.server_port, path = "/" })
end
-- the JSON of the hello, short enough for one datagram whatever the names are
local function own_hello_json()
  local h = own_hello()
  local txt = json.stringify(h)
  local room = M.SIZE - #M.MAGIC - 32
  if #txt > room then h.model = nil; txt = json.stringify(h) end
  if #txt > room then h.name = "lookout"; txt = json.stringify(h) end
  return txt, h
end

-- <run>/hello.json for api.lua: written when it changes and every minute (its age tells the
-- API that the collector is running)
local function write_hello(t)
  local _, h = own_hello_json()
  local nets = {}
  for _, g in ipairs(st.segs) do nets[#nets + 1] = { g.ip, g.bits } end
  local txt = json.stringify({ hello = h, nets = nets })
  if txt ~= st.hello_txt or t - st.hello_at >= 60 then
    st.hello_txt, st.hello_at = txt, t
    if #nets > 0 then sys.writef(RUN .. "/hello.json", txt) else sys.remove(RUN .. "/hello.json") end
  end
end

------------------------------------------------------------------ asking and answering
-- may one more datagram of this kind ("ask" | "answer") be sent because of something another
-- host sent? Each kind has its own budget, so a crowd asking (answers) cannot stop this node
-- asking the hosts that announce themselves, nor the other way round.
local function allowed(t, kind)
  local keep, cap = {}, kind == "ask" and M.ASK_N or M.ANSWER_N
  for _, at in ipairs(st.sent[kind]) do if t - at < M.RATE_S then keep[#keep + 1] = at end end
  st.sent[kind] = keep
  if #keep >= cap then return false end
  keep[#keep + 1] = t
  return true
end

-- an access point's main router, when it is a host of one of the LAN networks (so never one
-- reached through a guest network or from outside)
local function gateway()
  if cfg.topology ~= "ap" then return nil end
  local gw = st.gateway or cfg.gateway
  if not private(gw) or st.own[gw] then return nil end
  for _, g in ipairs(st.segs) do if host_in(gw, g.ip, g.bits) then return gw end end
  return nil
end

-- ask `ip` who it is. forced: this node's own schedule (a known peer, the main router), which
-- is bounded by itself; otherwise the ask was caused by a datagram and is rate-limited.
-- The asks waiting for an answer: MAX_PENDING - 1 places for everyone, the last one kept for
-- the main router; when they are full the oldest gives way (addresses that announce and never
-- answer cannot keep a node that does answer from being asked).
local function ask(t, ip, forced)
  local s = sender_for(ip)
  if not s or st.own[ip] then return false end
  local pend = st.pending[ip]
  if pend and t - pend.t < M.ASK_GAP then return false end
  if not forced and not allowed(t, "ask") then return false end
  local gw = gateway()
  if not pend and ip ~= gw then
    local n, old = 0, nil
    for k, p in pairs(st.pending) do
      if k ~= gw then n = n + 1; if not old or p.t < st.pending[old].t then old = k end end
    end
    if n >= M.MAX_PENDING - 1 then st.pending[old] = nil end
  end
  local n = nonce()
  st.pending[ip] = { nonce = n, t = t }
  return send(s, M.encode("ask", n), ip)
end

-- a node that answered with this node's own id: a copy of its settings (a backup restored onto
-- a second box) or a device repeating it. Not listed; this node makes itself a new id, once a
-- run (a device repeating every id it hears cannot make it change again and again).
local function own_claimed(t, ip, node)
  if node.id ~= own_id then return false end
  if not st.renewed then
    st.renewed = true
    local ok, id = pcall(renew)
    if ok and type(id) == "string" and id:match("^%x+$") and #id >= 16 and #id <= 32 and id:lower() ~= own_id then
      io.stderr:write("lookout: peers: " .. ip .. " gives this node's id " .. own_id .. "; this node now uses " .. id:lower() .. "\n")
      own_id = id:lower()
      st.hello_at = -1e9
    end
  end
  return true
end

-- one datagram that arrived on socket s from ip
local function handle(t, s, d, ip)
  if not ip4n(ip) or st.own[ip] or not host_in(ip, s.seg.ip, s.seg.bits) then return end
  local m = M.decode(d)
  if not m then return end
  local known = st.peers[ip]
  if m.kind == "here" then
    local pend = st.pending[ip]
    if not pend or pend.nonce ~= m.nonce or t - pend.t > M.NONCE_S then return end
    st.pending[ip] = nil
    local node = M.parse_hello(m.body)
    if node and not own_claimed(t, ip, node) then M.remember(t, ip, node, ip == gateway() and "gateway" or "lan", "udp") end
    return
  end
  if m.kind == "ask" then
    -- answer, at most once every few seconds to one address (a peer that is known and still
    -- answering does not use up what is allowed for strangers)
    local last = st.replied[ip]
    if (not last or t - last >= 5) and ((known and t - known.seen <= M.QUIET) or allowed(t, "answer")) then
      st.replied[ip] = t
      send(sender_for(ip), M.encode("here", m.nonce, (own_hello_json())), ip)
    end
  end
  -- an announcement or an ask says a lookout may be at that address: ask it, unless it
  -- answered a moment ago
  if not known or t - known.seen >= M.REVERIFY then ask(t, ip, false) end
end

local function receive(t)
  for _, s in ipairs(st.socks) do
    for _ = 1, M.READS do
      local ok, d, ip = pcall(s.sock.recvfrom, s.sock, M.SIZE * 2)
      if not ok or not d then break end
      handle(t, s, d, ip)
    end
  end
  for ip, p in pairs(st.pending) do if t - p.t > M.NONCE_S then st.pending[ip] = nil end end
  for ip, at in pairs(st.replied) do if t - at > 60 then st.replied[ip] = nil end end
end

------------------------------------------------------------------ the main router, over HTTP
local function http_ports()
  local own = tonumber(cfg.server_port) or 8080
  local l = { own }
  if own ~= 8080 then l[2] = 8080 end
  return l
end
-- the command line holds only this node's own values: its paths, the gateway address from its
-- route table (checked to be an IPv4 address), port numbers
function M.ask_cmd(gw, ports, base, out)
  if not ip4n(gw) or type(out) ~= "string" or out:find("[^%w%._/%-]") or type(base) ~= "string" or base:find("[^%w%._/%-]") then return nil end
  local p = {}
  for _, n in ipairs(ports or {}) do
    n = tonumber(n)
    if not n or n < 1 or n > 65535 or n ~= math.floor(n) or #p >= 2 then return nil end
    p[#p + 1] = string.format("%d", n)
  end
  if #p == 0 then return nil end
  return "(lua " .. base .. "/hello-ask.lua " .. gw .. " " .. table.concat(p, " ") .. " > " .. out .. ".tmp 2>/dev/null; mv " ..
         out .. ".tmp " .. out .. ") </dev/null >/dev/null 2>&1 &"
end

local function http_tick(t)
  local h, gw = st.http, gateway()
  local out = RUN .. "/hello.asked"
  if h.running then
    local stt = sys.stat(out)
    if stt then
      local port, node
      if (stt.size or 0) <= M.MAX_HELLO + 16 then port, node = M.parse_asked(sys.readf(out)) end
      sys.remove(out)
      -- the answer is the main router's only while it is still the main router
      if node and h.gw == gw and not own_claimed(t, h.gw, node) then
        node.port = port
        M.remember(t, h.gw, node, "gateway", "http")
        h.fails, h.next = 0, t + M.HTTP_AGAIN
      else
        h.fails = h.fails + 1
        h.next = t + (M.HTTP_WAIT[h.fails + 1] or M.HTTP_SLOWEST)
      end
      h.running = nil
    elseif t - h.running > 30 then
      sys.remove(out .. ".tmp"); h.running = nil
      h.fails = h.fails + 1
      h.next = t + (M.HTTP_WAIT[h.fails + 1] or M.HTTP_SLOWEST)
    end
    return
  end
  if not gw then return end
  h.next = h.next or (t + M.HTTP_WAIT[1])
  if t < h.next then return end
  -- the main router answers on the LAN already: nothing to ask over HTTP
  local p = st.peers[gw]
  if p and p.via == "udp" and t - p.seen < M.HTTP_AGAIN then h.next = t + M.HTTP_AGAIN; return end
  local cmd = M.ask_cmd(gw, http_ports(), BASE, out)
  if not cmd then h.next = t + M.HTTP_SLOWEST; return end
  sys.remove(out)
  h.running, h.gw = t, gw
  exec(cmd)
end

------------------------------------------------------------------ the schedule
local function refresh_segments(t, topo)
  local broken = st.broken and t - st.reopened_at >= M.REOPEN
  if t - st.segs_at < 30 and not broken then return end
  st.segs_at = t
  if type(topo) == "function" then local ok, v = pcall(topo); topo = ok and v or nil end
  local segs = M.lan_segments(topo, cfg)
  for _, g in ipairs(segs) do local ok, n = pcall(ifindex, g.ifname); g.ifindex = ok and tonumber(n) or nil end
  if type(topo) == "table" and type(topo.uplink) == "table" and topo.uplink.gateway then st.gateway = topo.uplink.gateway end
  local same = same_segments(segs, st.segs)
  if not broken and same and #st.socks > 0 then return end
  if broken then st.broken, st.reopened_at = false, t end
  close_all()
  st.segs = segs
  local own = {}
  if cfg.lan_ip then own[cfg.lan_ip] = true end
  for _, g in ipairs(type(topo) == "table" and type(topo.segments) == "table" and topo.segments or {}) do if type(g) == "table" and g.ip4 then own[g.ip4] = true end end
  for _, g in ipairs(segs) do
    own[g.ip] = true
    for _, s in ipairs(open_segment(g)) do st.socks[#st.socks + 1] = s end
  end
  st.own = own
  -- a new network: say so soon (sockets only opened again keep the schedule they had)
  if not same then st.next_announce, st.tries = t + M.BACKOFF[1], 0 end
end

local function announce(t)
  st.next_announce = st.next_announce or (t + M.BACKOFF[1])
  if t < st.next_announce then return end
  local data = M.encode("announce")
  for _, s in ipairs(st.socks) do if s.send then send(s, data, s.seg.bcast) end end
  -- the peers known, each asked again in its own time (a quiet one less often), and an access
  -- point's main router every time
  local gw = gateway()
  if gw then ask(t, gw, true) end
  local live = 0
  for ip, p in pairs(st.peers) do
    local age = t - p.seen
    if age <= M.QUIET then live = live + 1 end
    if ip ~= gw and age >= M.REVERIFY and (age <= M.QUIET or t - (p.asked or 0) >= M.QUIET) then p.asked = t; ask(t, ip, true) end
  end
  if live > 0 then st.tries = 0; st.next_announce = t + M.ANNOUNCE
  else st.tries = st.tries + 1; st.next_announce = t + (M.BACKOFF[st.tries + 1] or M.SLOWEST) end
end

-- The clock was set back (NTP fixing a clock that ran ahead; a box with no clock of its own
-- before it reaches the internet): every time kept moves back by as much, so the waits and the
-- ages stay what they were, and the hello file is written again now (an older clock dated it
-- in the "future", which api.lua does not take). A clock that moves on a lot is time passing.
local function clock(t)
  local last = st.last_t
  st.last_t = t
  if not last or t >= last then return end
  local d = t - last
  for _, p in pairs(st.peers) do p.seen = p.seen + d; p.first = p.first + d; if p.asked then p.asked = p.asked + d end end
  for _, p in pairs(st.pending) do p.t = p.t + d end
  for ip, at in pairs(st.replied) do st.replied[ip] = at + d end
  for _, l in pairs(st.sent) do for i = 1, #l do l[i] = l[i] + d end end
  if st.next_announce then st.next_announce = st.next_announce + d end
  local h = st.http
  if h.next then h.next = h.next + d end
  if h.running then h.running = h.running + d end
  st.segs_at, st.hello_at, st.reopened_at = -1e9, -1e9, -1e9
end
M.clock = clock

function M.pump(t)
  if not on then return end
  clock(t)
  if #st.socks == 0 then return end
  receive(t)
end

function M.tick(t, topo)
  if not on then return end
  clock(t)
  refresh_segments(t, topo)
  receive(t)
  announce(t)
  http_tick(t)
  M.forget(t)
  write_hello(t)
end

function M.stop()
  close_all()
  if RUN and on then sys.remove(RUN .. "/hello.json") end
end

function M.init(L, o)
  o = o or {}
  cfg = L.cfg; RUN = cfg.run_dir; BASE = cfg.base; LL = L
  reset()
  on = cfg.discovery ~= "0" and not sys.replay and not cfg.oneshot
  if o.on ~= nil then on = o.on end
  udp_new = o.udp or sys.udp
  exec = o.exec or sys.exec
  ifindex = o.ifindex or ifindex_of
  renew = o.renew or function() return require("lookout.ident").node_id(cfg, true) end
  if not on then
    -- switched off: a hello file from an earlier run must not go on answering
    if RUN and not sys.replay and not cfg.oneshot then sys.remove(RUN .. "/hello.json") end
    return
  end
  own_id = o.id or require("lookout.ident").node_id(cfg)
  sys.remove(RUN .. "/hello.asked")
end
return M
