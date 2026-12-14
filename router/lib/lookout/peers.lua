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
-- back), and what is sent because of hosts not yet known is capped, so nothing here multiplies
-- traffic toward a forged sender:
--   * answers: a known peer that still answers is answered every time (an answer is no larger
--     than the ask, so a forged ask "from" it costs it nothing, and a gate there let a device
--     that forges asks from it use up its answers until it went quiet); anyone else at most
--     once every 5 s an address and ANSWER_N in RATE_S seconds;
--   * asks: an address that announced or asked waits among WAITING others, ASK_N in RATE_S
--     seconds, ASK_KNOWN of them kept for addresses this node already knows (the peers it
--     keeps, the boxes the owner confirmed; never its neighbour table or DHCP leases, which a
--     device fills by answering the ARP this node's own ask to a made-up address sends). The
--     others come in this order: addresses not asked yet before ones asked that gave no valid
--     hello (DUDS of those remembered, least recently heard forgotten first), which are asked
--     again only when no fresh address waits; among the fresh, every other ask goes to the one
--     first heard most recently (a device that announces from a set of made-up addresses
--     runs out of new ones; a real box that starts later is new) and the rest are picked at
--     random (a device with more new addresses than DUDS cannot make itself always first). A
--     full waiting list drops an address asked before, else a fresh one at random, never the
--     newest. Answers and asks are counted apart, so a crowd asking cannot stop this node asking.
-- An ask to a known peer (or the main router) that gets no answer is sent again after RETRY_S
-- seconds, RETRIES times, rather than at the next round.
-- An access point also asks its main router directly: the same ask to the gateway's address,
-- and, while that gets no answer (a main router whose firewall drops the port), the HTTP hello
-- from a helper in the background (hello-ask.lua), less and less often when nobody answers.
-- The random choices use math.random, seeded once at init from /dev/urandom.
--
-- What a peer sends is checked field by field (check_hello) and anything unexpected drops the
-- whole answer. A peer's link is built here from the address the answer came from, its port and
-- its path: never from text the peer chose. At most MAX_PEERS are kept, in memory; one not
-- heard for FORGET seconds is dropped.
--
-- Confirmed. The owner confirms a box once in Settings (actions.lua peer_confirm, which takes it
-- from <run>/peers.found.json: only an entry listed, or turned away, at that moment, with the
-- port and path the page's row showed); what is kept is its id, the address it answered from,
-- its port and its path, and when it was last heard, in <data>/peers.json, so it holds across
-- restarts and for every browser. This module is the file's one writer: the action leaves a
-- request in <run> that reload() applies (M.request). An entry is confirmed only while that id
-- answers from that address with that port and path: the same id from another address is not
-- (the page offers "use this address instead", which is taken only with the old address
-- named), and one that answers there with another port or path is no longer confirmed at all
-- (the entry is removed). A box this run has itself gone CONF_KEEP without hearing, counted in
-- its own running time, is removed too; missing() lists the confirmed boxes not in the list, so
-- the owner can remove one that is gone for good. The page puts only confirmed boxes in its
-- header menu. Pinning without keys has a limit: a device that takes a confirmed box's address
-- while that box is off, and repeats its id, port and path, is that box as far as this can tell.
-- Who is kept when there are more claimants than places (remember):
--   * an access point's main router always has a place: it is the address this box's own
--     default route points at, not a claim;
--   * a confirmed box gets a place from an entry that is not confirmed, quiet or not, then from
--     a confirmed one that went quiet;
--   * any other newcomer only from an entry that is not confirmed and went quiet.
-- Newcomers turned away are counted (more(t)), and the latest UNLISTED of them listed (unlisted(t))
-- so the page can say the list is full and the owner can confirm a real one into it; when TURNED
-- are counted already, a newcomer takes the place of the one turned away longest ago.
-- Asks waiting for their answer: one to a kept peer or the main router never gives way to
-- another (announce asks every kept peer at once); asks to anyone else have PENDING_OTHER
-- places, as many as the budget can send in NONCE_S, and when those are full the oldest of
-- them gives way.
-- Two or more addresses that answer with one id are all listed, each marked `same_id`, until
-- the others are forgotten: nothing here can tell which is the real one, and one that went
-- quiet never gives its place in the list to another address quietly. A node that hears its
-- own id from another address (a backup restored onto two boxes) makes itself a new one, once
-- a run, and says so in the log.
-- The clock set back (NTP fixing a clock that ran ahead) moves every time kept here back with
-- it, so nothing waits for an hour that has already passed; one stepped forward adds a minute
-- to the running time, not the weeks it jumped.
-- Never in replay or one-shot mode. `option discovery '0'` in `config lookout` turns all of it
-- off: no hello is answered, nothing is sent, nothing is listened for. Any value there but a
-- plain yes ('1', 'on', 'yes', 'true', 'enabled') is off (config.lua).
--
-- Public:
--   init(L, o)                    o (tests): { udp = function() -> socket, exec = function(cmd), id, on,
--                                 ifindex = function(ifname) -> n, renew = function() -> id,
--                                 log = function(line), seed = n (math.randomseed; default /dev/urandom) }
--   tick(t, topo)                 once a cycle: sockets for the LAN networks, receive, ask, announce
--                                 (topo: the net probe's topology, or a function that returns it,
--                                 called only when the networks are looked at again)
--   pump(t)                       receive and answer only (the collector's idle wait)
--   list(t) -> { { id, name, model, mode, url, last_seen, found, same_id, confirmed, confirmed_addr } } | nil (off)
--   more(t) -> n                  boxes that answered in the last QUIET seconds but found no place
--   unlisted(t) -> { { id, name, model, mode, url, last_seen, confirmed_addr } }   the latest UNLISTED of them
--   missing() -> { { id, name, mode, url, last_seen } }   confirmed boxes not in the list
--   reload()                      read the confirmed boxes again and apply the owner's requests
--                                 (<data>/peers.json; lookoutd, on <run>/reload)
--   request(run, r) -> true | nil, "busy"   actions.lua: ask for a change (see Confirmed)
--   save()                        write them (lookoutd, when the data dir's stick went away)
--   stop()                        close the sockets, remove <run>/hello.json
--   state                         { peers, pending, waiting, socks, conf, ... }
-- Plain functions (pinned by tests):
--   check_hello(v) -> node | nil, why          parse_hello(text) -> node | nil, why
--   make_hello(o) -> the hello table           encode(kind, nonce, body) / decode(datagram)
--   lan_segments(topo, cfg) -> { { ifname, ip, bits } }      url(ip, port, path)
--   remember(t, ip, node, found, via) -> bool  forget(t)   flush_conf(t)   apply_requests(t)
--   answer(file, addr, age, host) -> hello | nil   what api.lua serves for op=hello
--   parse_asked(text) -> port, node            the helper's output
--   host_in(ip, net_ip, bits)                  a host's address of that network (not its broadcast address)
--   text_ok(s, max)                            a name a person can read and tell apart
--   read_confirmed(path, nets) -> { id = { addr, port, path, seen } }   write_confirmed(path, map)   <data>/peers.json
--   found(file, age, id, addr) -> { port, path } | nil   actions.lua: is that id at that address listed now
--   seed(o) -> n                               math.randomseed from /dev/urandom (o.seed in tests)
local sys = require "lookout.sys"
local json = sys.json

local M = {}
M.PORT = 28561            -- UDP, the same on every node
M.MAGIC = "lookout1"
M.SIZE = 512              -- every datagram, exactly
M.MAX_HELLO = 1024        -- the longest hello text read (HTTP)
M.MAX_PEERS = 16
M.MAX_SEGMENTS = 4
M.NONCE_S = 60            -- an answer later than this is not taken
M.QUIET = 600             -- not heard for this long: no longer "here" (still listed, with the time)
M.FORGET = 86400          -- not heard for a day: dropped
M.REVERIFY = 100          -- a known peer is asked again when it is heard after this long
M.ASK_GAP = 30            -- between two asks to one address
M.ANNOUNCE = 120          -- between announcements while other lookouts are known
M.BACKOFF = { 5, 30, 60, 120, 300, 600 }; M.SLOWEST = 900   -- ... and while none is: slower each time
M.ASK_N, M.ANSWER_N, M.RATE_S = 8, 8, 10                   -- asks and answers sent because of hosts not yet known, per window
M.ASK_KNOWN = 4           -- of ASK_N, kept for addresses this node already knows (the peers it keeps, the boxes confirmed)
M.WAITING, M.WAIT_S = 32, 60                               -- addresses waiting to be asked, and for how long at most
M.DUDS = 512              -- addresses heard (and asked with no valid hello) remembered, least recently heard forgotten first
M.PENDING_OTHER = M.ASK_N * M.NONCE_S / M.RATE_S           -- asks waiting for an answer from anyone but a kept peer or the main router
M.MAX_PENDING = M.MAX_PEERS + 1 + M.PENDING_OTHER          -- asks waiting for their answer, in all
M.RETRY_S, M.RETRIES = 5, 3                                -- an ask to a known peer that got no answer: sent again
M.MAX_CONFIRMED = 32      -- boxes the owner confirmed (<data>/peers.json)
M.CONF_KEEP = 30 * 86400  -- a confirmed box not heard for this long (this run's own running time) is removed from it
M.CONF_SEEN = 86400       -- how often a confirmed box's "last heard" is written there (it is on flash)
M.SANE_T = 1700000000     -- a time before this is a clock not set yet (a box with no clock of its own)
M.TURNED = 64             -- newcomers turned away from a full list, counted for more(t)
M.UNLISTED = 8            -- ... the latest of them listed for the page (unlisted(t))
M.MARKS_RUN = 2           -- combining marks in a row a name may have
M.REOPEN = 5              -- a send failed (the interface went away): the sockets are opened again, at most this often
M.READS = 24              -- datagrams read from one socket in one go
M.HTTP_WAIT = { 20, 120, 600 }; M.HTTP_SLOWEST = 3600       -- the background HTTP ask, while it fails
M.HTTP_AGAIN = 300        -- ... and while it is the way the main router answers
M.HELLO_AGE = 300         -- api.lua: a hello file older than this is a stopped collector's

local cfg, RUN, BASE, on
local udp_new, exec, own_id, ifindex, renew, LL, log
local st
local function reset()
  st = { peers = {}, pending = {}, waiting = {}, socks = {}, segs = {}, own = {}, sent = { ask = {}, known = {}, answer = {} }, replied = {},
         conf = {}, turned = {}, untied = {}, heard = {}, nheard = 0, flip = false,
         dirty = false, stamp = false, run = 0, watch = {}, found_txt = nil, found_at = -1e9,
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
-- the code points of UTF-8 text in its one shortest spelling (no overlong forms, no
-- surrogates, nothing above U+10FFFF), or nil
local function codepoints(s)
  local out, i, n = {}, 1, #s
  while i <= n do
    local c = s:byte(i)
    local need, cp, lo, hi = 0, c, 0x80, 0xBF
    if c < 0x80 then need = 0
    elseif c >= 0xC2 and c <= 0xDF then need, cp = 1, c - 0xC0
    elseif c >= 0xE0 and c <= 0xEF then need, cp = 2, c - 0xE0; if c == 0xE0 then lo = 0xA0 elseif c == 0xED then hi = 0x9F end
    elseif c >= 0xF0 and c <= 0xF4 then need, cp = 3, c - 0xF0; if c == 0xF0 then lo = 0x90 elseif c == 0xF4 then hi = 0x8F end
    else return nil end
    for k = 1, need do
      local b = s:byte(i + k)
      if not b or b < (k == 1 and lo or 0x80) or b > (k == 1 and hi or 0xBF) then return nil end
      cp = cp * 64 + (b - 0x80)
    end
    out[#out + 1] = cp
    i = i + need + 1
  end
  return out
end
local function utf8_ok(s) return codepoints(s) ~= nil end
-- spaces off both ends, a byte at a time (a pattern like " +$" walks every run of spaces in
-- the text again and again: seconds of work for one crafted datagram)
local function trim(s)
  local a, b = 1, #s
  while a <= b and s:byte(a) == 32 do a = a + 1 end
  while b >= a and s:byte(b) == 32 do b = b - 1 end
  return s:sub(a, b)
end
M.trim = trim
-- Text a person will read, and must be able to tell from another node's (model.js has the
-- same tables and the same rules): valid UTF-8, at most `max` bytes, no space at either end,
-- no control characters, nothing that opens markup or a string, and none of these code points
-- (pairs: first, last):
--   HIDDEN  characters that cannot be seen or that reorder the line;
--   BLANK   characters drawn as a space, or as nothing (a name of them looks empty);
-- no more than MARKS_RUN combining marks (MARK) in a row (stacked marks smear a name over its
-- neighbours), and at least one letter or digit: an ASCII one, or a code point from U+00C0 up
-- that is none of the above and not punctuation or a symbol (SYMBOL).
local HIDDEN = { 0x00, 0x1F, 0x7F, 0x9F, 0xAD, 0xAD, 0x061C, 0x061C, 0x180E, 0x180E, 0x200B, 0x200F, 0x2028, 0x202E,
                 0x2060, 0x206F, 0xFEFF, 0xFEFF }
local BLANK = { 0xA0, 0xA0, 0x115F, 0x1160, 0x2000, 0x200A, 0x202F, 0x202F, 0x205F, 0x205F, 0x2800, 0x2800,
                0x3000, 0x3000, 0x3164, 0x3164, 0xFFA0, 0xFFA0, 0xE0000, 0xE007F }
local MARK = { 0x0300, 0x036F, 0x0483, 0x0489, 0x0591, 0x05BD, 0x0610, 0x061A, 0x064B, 0x065F, 0x0E31, 0x0E31,
               0x0E34, 0x0E3A, 0x0E47, 0x0E4E, 0x1AB0, 0x1AFF, 0x1DC0, 0x1DFF, 0x20D0, 0x20FF, 0xFE20, 0xFE2F }
local SYMBOL = { 0x80, 0xBF, 0xD7, 0xD7, 0xF7, 0xF7, 0x2000, 0x2BFF, 0x2E00, 0x2E7F, 0x3000, 0x303F, 0xE000, 0xF8FF,
                 0xFE00, 0xFE1F, 0xFE30, 0xFE6F, 0xFFF0, 0xFFFF, 0x1F000, 0x1FAFF }
local function within(cp, r)
  for i = 1, #r, 2 do if cp >= r[i] and cp <= r[i + 1] then return true end end
  return false
end
local function text_ok(s, max)
  if type(s) ~= "string" or #s == 0 or #s > max then return false end
  if s:find("[%z\1-\31\127<>\"`\\]") then return false end
  if s:byte(1) == 32 or s:byte(#s) == 32 then return false end
  local cps = codepoints(s)
  if not cps then return false end
  local seen, run = false, 0
  for _, cp in ipairs(cps) do
    if within(cp, HIDDEN) or within(cp, BLANK) then return false end
    local mark = within(cp, MARK)
    run = mark and run + 1 or 0
    if run > M.MARKS_RUN then return false end
    if not seen then
      seen = (cp >= 48 and cp <= 57) or (cp >= 65 and cp <= 90) or (cp >= 97 and cp <= 122)
          or (cp >= 0xC0 and not mark and not within(cp, SYMBOL))
    end
  end
  return seen
end
M.text_ok = text_ok
-- this node's own name: the characters text_ok refuses taken out (a space-like one becomes a
-- space), trimmed and cut to `max`; nil when nothing readable is left
local function clean_text(s, max)
  s = tostring(s or ""):gsub("[%z\1-\31\127<>\"`\\]", "")
  local cps = codepoints(s)
  if not cps then
    -- broken UTF-8: the ASCII part only
    s = s:gsub("[\128-\255]", "")
  else
    local out, run = {}, 0
    for _, cp in ipairs(cps) do
      local mark = within(cp, MARK)
      run = mark and run + 1 or 0
      if within(cp, BLANK) then out[#out + 1] = " "
      elseif not within(cp, HIDDEN) and run <= M.MARKS_RUN then
        if cp < 0x80 then out[#out + 1] = string.char(cp)
        elseif cp < 0x800 then out[#out + 1] = string.char(0xC0 + math.floor(cp / 64), 0x80 + cp % 64)
        elseif cp < 0x10000 then out[#out + 1] = string.char(0xE0 + math.floor(cp / 4096), 0x80 + math.floor(cp / 64) % 64, 0x80 + cp % 64)
        else out[#out + 1] = string.char(0xF0 + math.floor(cp / 262144), 0x80 + math.floor(cp / 4096) % 64, 0x80 + math.floor(cp / 64) % 64, 0x80 + cp % 64) end
      end
    end
    s = table.concat(out)
  end
  s = trim(s)
  while #s > max or (#s > 0 and not utf8_ok(s)) do s = s:sub(1, #s - 1) end
  s = trim(s)
  return text_ok(s, max) and s or nil
end
M.clean_text = clean_text   -- also used for local service announcements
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

-- the boxes the owner confirmed: { id = { addr, port, path, seen, name?, mode? } }, checked entry
-- by entry (only this module writes the file, but it is read as if anyone could have). name and
-- mode are what the box said when it was confirmed or last stamped, for the page's row once it
-- is no longer found; a name that fails text_ok is left out. nets ({ { ip, bits } }, this node's
-- LAN networks, when known): an address that is one of their network or broadcast addresses is
-- not a box's.
local function id_ok(id) return type(id) == "string" and #id >= 16 and #id <= 32 and id:match("^%x+$") ~= nil end
local function port_ok(p) return type(p) == "number" and p >= 1 and p <= 65535 and p == math.floor(p) end
function M.read_confirmed(path, nets)
  local v = type(path) == "string" and sys.loadjson(path, nil) or nil
  local out, n = {}, 0
  if type(v) == "table" and type(v.confirmed) == "table" then
    for id, e in pairs(v.confirmed) do
      local ok = n < M.MAX_CONFIRMED and id_ok(id) and type(e) == "table" and private(e.addr) and port_ok(e.port) and path_ok(e.path)
                 and type(e.seen) == "number" and e.seen == e.seen and e.seen >= 0 and e.seen < 1e12
      for _, g in ipairs(ok and type(nets) == "table" and nets or {}) do
        local bits = type(g) == "table" and tonumber(g[2])
        if bits and same_net(e.addr, g[1], bits) and not host_in(e.addr, g[1], bits) then ok = false end
      end
      if ok then
        out[id:lower()] = { addr = e.addr, port = e.port, path = e.path, seen = math.floor(e.seen),
                            name = text_ok(e.name, 64) and e.name or nil, mode = (e.mode == "router" or e.mode == "ap") and e.mode or nil }
        n = n + 1
      end
    end
  end
  return out
end
function M.write_confirmed(path, map)
  local c = {}
  for id, e in pairs(map or {}) do c[id] = { addr = e.addr, port = e.port, path = e.path, seen = e.seen, name = e.name, mode = e.mode } end
  return sys.writef(path, json.stringify({ confirmed = c }))
end
local function conf_path() return cfg and cfg.data_dir and (cfg.data_dir .. "/peers.json") or nil end
local function nets() local l = {}; for _, g in ipairs(st.segs) do l[#l + 1] = { g.ip, g.bits } end; return l end
-- write what is in memory (also lookoutd's, when the USB stick that held the data dir went away: its RAM stand-in)
function M.save() if on and conf_path() and next(st.conf) then M.write_confirmed(conf_path(), st.conf) end end
-- confirmed: this id at this address (and, given, this port and path)
local function confirmed(id, ip, port, path)
  local c = id ~= nil and st.conf[id]
  return (c and c.addr == ip and (port == nil or (c.port == port and c.path == path))) and true or false
end
M.confirmed = function(id, ip, port, path) return confirmed(id, ip, port, path) end
local function conf_addr(ip) for _, c in pairs(st.conf) do if c.addr == ip then return true end end; return false end
-- the peer kept at a confirmed box's address that is that box (its id, port and path), or nil
local function conf_peer(id, c) local p = st.peers[c.addr]; return p and p.id == id and p.port == c.port and p.path == c.path and p or nil end

-- <data>/peers.json has one writer, this module (the action asks for changes, below): what
-- changed in memory is written once, at the end of the tick. A confirmed box heard with a
-- "last heard" a day old (or stamped by a clock not set yet) makes every confirmed box that
-- answers now be stamped in the same write, so a home of several boxes costs one write a day.
local function flush_conf(t)
  t = t or st.last_t or 0
  if st.stamp then
    for id, c in pairs(st.conf) do
      local p = conf_peer(id, c)
      if p and t - p.seen <= M.QUIET and p.seen >= M.SANE_T then
        c.seen, c.name, c.mode = math.floor(p.seen), p.name, p.mode
        st.dirty = true
      end
    end
    st.stamp = false
  end
  if not st.dirty then return end
  st.dirty = false
  local path = conf_path()
  if path then M.write_confirmed(path, st.conf) end
end
M.flush_conf = flush_conf

-- The owner's changes. The action (actions.lua peer_confirm, in the API or in the collector)
-- checks the request against <run>/peers.found.json and drops it in <run> as
-- peers.req.<time>-<random>.json; only this module applies it (reload(), which lookoutd runs on
-- <run>/reload, which the action touches), checked again against what is kept now:
--   on   { id, addr, port, path, replace? }: that id at that address with that port and path is
--        listed or was turned away in the last QUIET seconds ("gone" otherwise); an id confirmed
--        at another address moves only when replace names it ("moved"); at most MAX_CONFIRMED
--        ("full"). Stamped with the time it was confirmed.
--   off  { id, addr }: removed while it is confirmed at that address.
-- At most REQUESTS wait (request() says "busy" beyond that); a file that does not parse is removed.
M.REQUESTS = 16
local REQ = "^peers%.req%.[%w%-]+%.json$"
function M.request(run, r)
  local n = 0
  for _, f in ipairs(sys.ls(run)) do if f:match(REQ) then n = n + 1 end end
  if n >= M.REQUESTS then return nil, "busy" end
  local name = string.format("peers.req.%015.0f-%s.json", sys.now() * 1000, nonce():sub(1, 8))
  if not sys.writef(run .. "/" .. name, json.stringify(r)) then return nil, "write" end
  return true
end
local function apply(t, r)
  if type(r) ~= "table" or not id_ok(r.id) or not private(r.addr) or type(r.on) ~= "boolean" then return "bad" end
  local id = r.id:lower()
  if not r.on then
    local c = st.conf[id]
    if c and c.addr == r.addr then st.conf[id] = nil; st.watch[id] = nil; st.dirty = true end
    return "ok"
  end
  if not port_ok(r.port) or not path_ok(r.path) then return "bad" end
  local p, e = st.peers[r.addr], st.turned[r.addr]
  local at = (p and p.id == id and p.port == r.port and p.path == r.path and p)
          or (not p and e and t - e.t <= M.QUIET and e.id == id and e.port == r.port and e.path == r.path and e) or nil
  if not at then return "gone" end
  local old = st.conf[id]
  if old and old.addr ~= r.addr and r.replace ~= old.addr then return "moved" end
  if not old and count(st.conf) >= M.MAX_CONFIRMED then return "full" end
  st.conf[id] = { addr = r.addr, port = r.port, path = r.path, seen = t >= M.SANE_T and math.floor(t) or 0, name = at.name, mode = at.mode }
  st.watch[id], st.dirty = st.run, true
  return "ok"
end
function M.apply_requests(t)
  if not RUN then return end
  t = t or st.last_t or sys.time()
  for _, f in ipairs(sys.ls(RUN)) do
    if f:match(REQ) then
      local path = RUN .. "/" .. f
      local stt = sys.stat(path)
      local r = stt and (stt.size or 0) <= 1024 and sys.loadjson(path, nil) or nil
      sys.remove(path)
      local why = apply(t, r)
      if why ~= "ok" then log("lookout: peers: a change the owner asked for was not made (" .. why .. ")") end
    end
  end
  flush_conf(t)
end
-- read <data>/peers.json (at start, and when lookoutd sees <run>/reload), then apply what the
-- owner asked for. What is in memory is written first, so nothing waiting is lost.
function M.reload()
  if not cfg then return end
  flush_conf()
  st.conf = M.read_confirmed(conf_path(), nets())
  for id in pairs(st.watch) do if not st.conf[id] then st.watch[id] = nil end end
  for id in pairs(st.conf) do st.watch[id] = st.watch[id] or st.run end
  if on then M.apply_requests() end
end

-- A node that answered from `ip`. One entry an address. When the list is full a newcomer
-- takes the place of another only as the module header says (who gives way first: one not
-- confirmed that went quiet, then, for a confirmed box or the main router, one not confirmed
-- that still answers, then a confirmed one that went quiet; the one not heard for the longest
-- among equals). The main router is never the one to give way, and always gets a place. A
-- newcomer turned away is counted (more).
local function victim(t, gw, conf)
  local best, rank
  for k, e in pairs(st.peers) do
    if e.found ~= "gateway" then
      local c, quiet = confirmed(e.id, k, e.port, e.path), t - e.seen > M.QUIET
      local r
      if not c and quiet then r = 1
      elseif not c and (gw or conf) then r = 2
      elseif c and quiet and (gw or conf) then r = 3
      elseif gw then r = 4 end
      if r and (not rank or r < rank or (r == rank and e.seen < st.peers[best].seen)) then best, rank = k, r end
    end
  end
  return best
end
function M.remember(t, ip, node, found, via)
  if not ip4n(ip) or type(node) ~= "table" then return false end
  local url = M.url(ip, node.port, node.path)
  if not url then return false end
  local gw = found == "gateway"
  -- confirmed at this address, but answering now with another port or path: no longer
  -- confirmed (its link would be another page); heard as it was confirmed: this run heard it
  -- (CONF_KEEP counts from here), and its "last heard" is written when that is a day old
  local c = st.conf[node.id]
  if c and c.addr == ip then
    if c.port ~= node.port or c.path ~= node.path then
      st.conf[node.id] = nil; st.watch[node.id] = nil; st.dirty = true
    else
      st.watch[node.id] = st.run
      if t >= M.SANE_T and (c.seen < M.SANE_T or t - c.seen >= M.CONF_SEEN) then st.stamp = true end
    end
  end
  local p = st.peers[ip]
  if not p then
    if count(st.peers) >= M.MAX_PEERS then
      local old = victim(t, gw, confirmed(node.id, ip, node.port, node.path))
      if not old then
        -- counted for more(); a full table gives the place of the one turned away longest ago
        -- (a crowd that answers keeps no real newcomer out of it for long)
        if not st.turned[ip] and count(st.turned) >= M.TURNED then
          local oldest
          for k, e in pairs(st.turned) do if not oldest or e.t < st.turned[oldest].t then oldest = k end end
          st.turned[oldest] = nil
        end
        st.turned[ip] = { t = t, id = node.id, name = node.name, model = node.model, mode = node.mode, port = node.port, path = node.path, url = url }
        return false
      end
      st.peers[old] = nil
    end
    p = { ip = ip, first = t }
    st.peers[ip] = p
  end
  st.turned[ip] = nil
  p.id, p.name, p.model, p.mode, p.url, p.port, p.path = node.id, node.name, node.model, node.mode, url, node.port, node.path
  p.seen, p.found, p.via = t, gw and "gateway" or "lan", via == "http" and "http" or "udp"
  return true
end

function M.forget(t)
  for ip, p in pairs(st.peers) do if t - p.seen > M.FORGET then st.peers[ip] = nil end end
  for ip, e in pairs(st.turned) do if t - e.t > M.QUIET then st.turned[ip] = nil end end
  -- a confirmed box this run has itself gone CONF_KEEP without hearing, counted in its own
  -- running time (st.run, clock()): never from the clock alone, which a box with no clock of its
  -- own wakes with weeks behind and NTP then steps forward, and never from time before this run
  for id in pairs(st.conf) do
    local w = st.watch[id]
    if not w then st.watch[id] = st.run
    elseif st.run - w >= M.CONF_KEEP then st.conf[id] = nil; st.watch[id] = nil; st.dirty = true end
  end
end

-- how many boxes answered in the last QUIET seconds and found no place in a full list
function M.more(t)
  if not on then return nil end
  local n = 0
  for ip, e in pairs(st.turned) do if t - e.t <= M.QUIET and not st.peers[ip] then n = n + 1 end end
  return n
end
-- the id this entry gives is confirmed at another address: that address
local function elsewhere(id, ip) local c = st.conf[id]; return c and c.addr ~= ip and c.addr or nil end
-- the latest UNLISTED of them, the most recent first: the page lists them, so the owner can
-- confirm a real box that found no place (a confirmed box takes the place of one that is not)
function M.unlisted(t)
  if not on then return nil end
  local l = {}
  for ip, e in pairs(st.turned) do
    if t - e.t <= M.QUIET and not st.peers[ip] then
      l[#l + 1] = { id = e.id, name = e.name, model = e.model, mode = e.mode, url = e.url, last_seen = math.floor(e.t),
                    confirmed_addr = elsewhere(e.id, ip) }
    end
  end
  table.sort(l, function(a, b) if a.last_seen ~= b.last_seen then return a.last_seen > b.last_seen end; return a.url < b.url end)
  for i = #l, M.UNLISTED + 1, -1 do l[i] = nil end
  return l
end

-- the confirmed boxes that are not in the list (not heard for QUIET seconds of this run's own
-- running time, and not kept: forgotten after a day, or not heard since this collector started),
-- by name: the page shows them muted with "Remove", so one that is gone for good does
-- not fill MAX_CONFIRMED for CONF_KEEP. { id, name?, mode?, url, last_seen? } (last_seen: when
-- it was last stamped heard, by a clock that was set)
function M.missing()
  if not on then return nil end
  local l = {}
  for id, c in pairs(st.conf) do
    local p = st.peers[c.addr]
    if not (p and p.id == id) and st.run - (st.watch[id] or st.run) >= M.QUIET then
      l[#l + 1] = { id = id, name = c.name, mode = c.mode, url = M.url(c.addr, c.port, c.path), last_seen = c.seen >= M.SANE_T and c.seen or nil }
    end
  end
  -- by name, the ones without one last
  table.sort(l, function(a, b) local x, y = a.name or "\255", b.name or "\255"; if x ~= y then return x < y end; return a.url < b.url end)
  return l
end

-- The list for the state document. Two or more addresses giving one id are never made one
-- entry: a device repeating another node's id would then stand in for it, and one that went
-- quiet would hand its place to whoever answers with its id next. All are listed, each with
-- same_id, until the others are forgotten, and the page shows each one's address. confirmed:
-- the owner confirmed this id at this address, port and path; confirmed_addr: this id is
-- confirmed at another address (that one). The main router's entry is first.
function M.list(t)
  if not on then return nil end
  local byid = {}
  for _, p in pairs(st.peers) do byid[p.id] = (byid[p.id] or 0) + 1 end
  local out = {}
  for ip, p in pairs(st.peers) do
    out[#out + 1] = { id = p.id, name = p.name, model = p.model, mode = p.mode, url = p.url,
                      last_seen = math.floor(p.seen), found = p.found, same_id = byid[p.id] > 1 or nil,
                      confirmed = confirmed(p.id, ip, p.port, p.path) or nil, confirmed_addr = elsewhere(p.id, ip) }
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

-- <run>/peers.found.json: every id at an address that is listed or was turned away in the last
-- QUIET seconds, with its port and path, written when it changes and every minute. actions.lua
-- confirms only one of these (found()), and takes its port and path from here.
local function write_found(t)
  local l = {}
  for ip, p in pairs(st.peers) do l[#l + 1] = { id = p.id, addr = ip, port = p.port, path = p.path } end
  for ip, e in pairs(st.turned) do if t - e.t <= M.QUIET and not st.peers[ip] then l[#l + 1] = { id = e.id, addr = ip, port = e.port, path = e.path } end end
  table.sort(l, function(a, b) if a.addr ~= b.addr then return a.addr < b.addr end; return a.id < b.id end)
  local txt = json.stringify({ found = l })
  if txt ~= st.found_txt or t - st.found_at >= 60 then
    st.found_txt, st.found_at = txt, t
    sys.writef(RUN .. "/peers.found.json", txt)
  end
end
-- file: <run>/peers.found.json as parsed; age: seconds since it was written (a stopped collector's
-- is older than HELLO_AGE). { port, path } when that id is there at that address, else nil.
function M.found(file, age, id, addr)
  if type(file) ~= "table" or type(file.found) ~= "table" or type(age) ~= "number" or age < 0 or age > M.HELLO_AGE then return nil end
  for _, e in ipairs(file.found) do
    if type(e) == "table" and e.id == id and e.addr == addr and port_ok(e.port) and path_ok(e.path) then return { port = e.port, path = e.path } end
  end
  return nil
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
-- broadcast address to hear announcements; the log says so, once a run for each interface.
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
    if not st.untied[g.ifname] then
      st.untied[g.ifname] = true
      log("lookout: peers: can't tie a socket to " .. g.ifname .. "; listening on " .. g.ip .. " and " .. g.bcast .. " instead")
    end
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
-- may one more datagram of this kind be sent because of something another host sent?
-- "answer": ANSWER_N a window; "ask": the asks anyone may use, ASK_N - ASK_KNOWN; "known": the
-- ASK_KNOWN kept for addresses this node already knows. Answers and asks are counted apart, so
-- a crowd asking (answers) cannot stop this node asking the hosts that announce themselves, nor
-- the other way round.
local function allowed(t, kind)
  local keep = {}
  local cap = kind == "answer" and M.ANSWER_N or kind == "known" and M.ASK_KNOWN or (M.ASK_N - M.ASK_KNOWN)
  for _, at in ipairs(st.sent[kind]) do if t - at < M.RATE_S then keep[#keep + 1] = at end end
  st.sent[kind] = keep
  if #keep >= cap then return false end
  keep[#keep + 1] = t
  return true
end

-- an address this node knew before it heard from it now: a peer it keeps, a box the owner
-- confirmed. Not its neighbour table or DHCP leases: this node's own ask to a made-up address
-- sends an ARP request, and a device that answers it puts that address in the table.
local function known_src(ip) return st.peers[ip] ~= nil or conf_addr(ip) end

-- Addresses heard (announced or asked) and not kept: when each was first heard, last heard,
-- and whether it was asked and gave no valid hello since (a dud). At most DUDS, the least
-- recently heard forgotten first (pruned to DUDS once there are twice as many: one sort now and
-- then, not a scan for every datagram).
local function heard(t, ip)
  local h = st.heard[ip]
  if h then h.last = t; return h end
  h = { first = t, last = t }
  st.heard[ip], st.nheard = h, st.nheard + 1
  if st.nheard > 2 * M.DUDS then
    local l = {}
    for k, v in pairs(st.heard) do l[#l + 1] = { k, v.last } end
    table.sort(l, function(a, b) return a[2] > b[2] end)
    for i = M.DUDS + 1, #l do st.heard[l[i][1]] = nil end
    st.nheard = M.DUDS
  end
  return h
end
local function dud(ip) local h = st.heard[ip]; return h ~= nil and h.dud == true end
local function answered(ip) if st.heard[ip] then st.heard[ip] = nil; st.nheard = st.nheard - 1 end end

-- an access point's main router, when it is a host of one of the LAN networks (so never one
-- reached through a guest network or from outside)
local function gateway()
  if cfg.topology ~= "ap" then return nil end
  local gw = st.gateway or cfg.gateway
  if not private(gw) or st.own[gw] then return nil end
  for _, g in ipairs(st.segs) do if host_in(gw, g.ip, g.bits) then return gw end end
  return nil
end

-- ask `ip` who it is, now. The callers bound how often: this node's own schedule (a known
-- peer, the main router) bounds itself; addresses that announced or asked are picked from the
-- ones waiting (ask_waiting), within the budget.
-- The asks waiting for an answer: one to a kept peer or the main router never gives way (the
-- round in announce asks every kept peer at once, and a nonce dropped there would show a box
-- that answers as not answering); asks to anyone else have PENDING_OTHER places, as many as
-- the budget can send while a nonce holds, and when they are full the oldest of them gives way.
local function ask(t, ip)
  local s = sender_for(ip)
  if not s or st.own[ip] then return false end
  local pend = st.pending[ip]
  if pend and t - pend.t < M.ASK_GAP then return false end
  local gw = gateway()
  if not pend and ip ~= gw and not st.peers[ip] then
    local n, old = 0, nil
    for k, p in pairs(st.pending) do
      if k ~= gw and not st.peers[k] then n = n + 1; if not old or p.t < st.pending[old].t then old = k end end
    end
    if n >= M.PENDING_OTHER then st.pending[old] = nil end
  end
  local n = nonce()
  st.pending[ip] = { nonce = n, t = t, sent = t, tries = 0 }
  return send(s, M.encode("ask", n), ip)
end

-- An address that announced itself or asked: it waits to be asked, among at most WAITING, for
-- at most WAIT_S seconds; heard again while it waits, it keeps its place and its time starts
-- again. When they are full a newcomer takes the place of one picked at random: one asked
-- before that gave no valid hello if there is one, else one not asked yet; never an address
-- this node knows, nor the one first heard most recently. A newcomer asked before finds no
-- place among addresses not asked yet, unless it was first heard more recently than all of them.
local function newer(a, b) local x, y = st.heard[a], st.heard[b]; return x ~= nil and (y == nil or x.first > y.first) end
local function wait_ask(t, ip)
  if st.own[ip] or not sender_for(ip) then return end
  local pend = st.pending[ip]
  if pend and t - pend.t < M.ASK_GAP then return end
  if not st.peers[ip] then heard(t, ip) end
  if not st.waiting[ip] then
    local n, duds, fresh, newest = 0, {}, {}, nil
    for k in pairs(st.waiting) do
      n = n + 1
      if not known_src(k) then
        if dud(k) then duds[#duds + 1] = k else fresh[#fresh + 1] = k end
        if not newest or newer(k, newest) then newest = k end
      end
    end
    if n >= M.WAITING then
      local function out(l) for i = #l, 1, -1 do if l[i] == newest then table.remove(l, i) end end; return l end
      out(duds); out(fresh)
      if #duds > 0 then st.waiting[duds[math.random(#duds)]] = nil
      elseif #fresh == 0 or (dud(ip) and not known_src(ip) and not (newest and newer(ip, newest))) then return
      else st.waiting[fresh[math.random(#fresh)]] = nil end
    end
  end
  st.waiting[ip] = t
end
-- Ask the addresses waiting, as many as the budget allows: an address this node knows first,
-- from what is kept for those, then from what anyone may use. Then the others, every other ask
-- the one first heard most recently (a device announcing from a set of made-up addresses runs
-- out of new ones, and a real box that starts later is new to this node, even when its first
-- answer was lost), the rest picked at random among the ones not asked yet and, only when none
-- of those waits, among the ones asked before that gave no valid hello. An address asked here
-- is such a one until a valid hello comes from it.
local function ask_waiting(t)
  local known, others = {}, {}
  for ip, at in pairs(st.waiting) do
    local pend = st.pending[ip]
    if t - at > M.WAIT_S or t < at or (pend and t - pend.t < M.ASK_GAP) then st.waiting[ip] = nil
    elseif known_src(ip) then known[#known + 1] = ip
    else others[#others + 1] = ip end
  end
  if #known + #others == 0 then return end
  local function go(ip)
    st.waiting[ip] = nil
    local h = not st.peers[ip] and st.heard[ip]
    if h then h.dud = true end
    ask(t, ip)
  end
  for i = #known, 2, -1 do local j = math.random(i); known[i], known[j] = known[j], known[i] end
  for _, ip in ipairs(known) do
    if allowed(t, "known") or allowed(t, "ask") then go(ip) end
  end
  while #others > 0 do
    local pick
    if st.flip then
      pick = 1
      for k = 2, #others do if newer(others[k], others[pick]) then pick = k end end
    else
      local fresh = {}
      for k, ip in ipairs(others) do if not dud(ip) then fresh[#fresh + 1] = k end end
      pick = #fresh > 0 and fresh[math.random(#fresh)] or math.random(#others)
    end
    if not allowed(t, "ask") then return end
    st.flip = not st.flip
    go(table.remove(others, pick))
  end
end
-- an ask to a known peer or the main router that got no answer yet: the same ask again, after
-- RETRY_S, RETRIES times while its nonce holds (one datagram lost, or crowded out, is not
-- a round of 120 s without it)
local function retry(t)
  local gw = gateway()
  for ip, p in pairs(st.pending) do
    if (st.peers[ip] or ip == gw) and p.tries < M.RETRIES and t - p.sent >= M.RETRY_S and t - p.t + M.RETRY_S <= M.NONCE_S then
      p.tries, p.sent = p.tries + 1, t
      send(sender_for(ip), M.encode("ask", p.nonce), ip)
    end
  end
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
      log("lookout: peers: " .. ip .. " gives this node's id " .. own_id .. "; this node now uses " .. id:lower())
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
    if node then answered(ip) end
    if node and not own_claimed(t, ip, node) then M.remember(t, ip, node, ip == gateway() and "gateway" or "lan", "udp") end
    return
  end
  if m.kind == "ask" then
    -- a known peer that still answers: every time (one answer for one ask, no larger); anyone
    -- else at most once every 5 s an address, within ANSWER_N
    local last = st.replied[ip]
    if (known and t - known.seen <= M.QUIET) or ((not last or t - last >= 5) and allowed(t, "answer")) then
      st.replied[ip] = t
      send(sender_for(ip), M.encode("here", m.nonce, (own_hello_json())), ip)
    end
  end
  -- an announcement or an ask says a lookout may be at that address: it waits to be asked,
  -- unless it answered a moment ago
  if not known or t - known.seen >= M.REVERIFY then wait_ask(t, ip) end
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
  ask_waiting(t)
  retry(t)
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
  if gw then ask(t, gw) end
  local live = 0
  for ip, p in pairs(st.peers) do
    local age = t - p.seen
    if age <= M.QUIET then live = live + 1 end
    if ip ~= gw and age >= M.REVERIFY and (age <= M.QUIET or t - (p.asked or 0) >= M.QUIET) then p.asked = t; ask(t, ip) end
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
  if not last then return end
  -- running time (CONF_KEEP is counted in it): at most a minute a step, so a clock stepped
  -- forward adds a minute, not the weeks it jumped
  if t >= last then st.run = st.run + math.min(t - last, 60); return end
  local d = t - last
  for _, p in pairs(st.peers) do p.seen = p.seen + d; p.first = p.first + d; if p.asked then p.asked = p.asked + d end end
  for _, p in pairs(st.pending) do p.t = p.t + d; p.sent = p.sent + d end
  for ip, at in pairs(st.replied) do st.replied[ip] = at + d end
  for ip, at in pairs(st.waiting) do st.waiting[ip] = at + d end
  for _, e in pairs(st.turned) do e.t = e.t + d end
  for _, h in pairs(st.heard) do h.first = h.first + d; h.last = h.last + d end
  for _, l in pairs(st.sent) do for i = 1, #l do l[i] = l[i] + d end end
  if st.next_announce then st.next_announce = st.next_announce + d end
  local h = st.http
  if h.next then h.next = h.next + d end
  if h.running then h.running = h.running + d end
  st.segs_at, st.hello_at, st.reopened_at, st.found_at = -1e9, -1e9, -1e9, -1e9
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
  flush_conf(t)
  write_hello(t)
  write_found(t)
end

function M.stop()
  close_all()
  if RUN and on then sys.remove(RUN .. "/hello.json"); sys.remove(RUN .. "/peers.found.json") end
end

-- math.random (the waiting list's choices) seeded once a run: from /dev/urandom, else from the
-- time, the CPU clock and a table's address (each run of the collector differs); o.seed in tests
function M.seed(o)
  local n = o and tonumber(o.seed)
  if not n then
    local f = io.open("/dev/urandom", "rb")
    local b = f and f:read(4); if f then f:close() end
    if b and #b == 4 then n = ((b:byte(1) * 256 + b:byte(2)) * 256 + b:byte(3)) * 256 + b:byte(4)
    else n = os.time() + math.floor(os.clock() * 1e6) + (tonumber(tostring({}):match("0x(%x+)") or "0", 16) or 0) end
  end
  n = math.floor(n) % 2147483647
  math.randomseed(n)
  return n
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
  log = o.log or function(line) io.stderr:write(line, "\n") end
  if not on then
    -- switched off: a hello file from an earlier run must not go on answering
    if RUN and not sys.replay and not cfg.oneshot then
      sys.remove(RUN .. "/hello.json"); sys.remove(RUN .. "/peers.found.json")
      for _, f in ipairs(sys.ls(RUN)) do if f:match(REQ) then sys.remove(RUN .. "/" .. f) end end
    end
    return
  end
  st.seed = M.seed(o)
  own_id = o.id or require("lookout.ident").node_id(cfg)
  sys.remove(RUN .. "/hello.asked")
  M.reload()
end
return M
