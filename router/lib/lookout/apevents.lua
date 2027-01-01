-- apevents: the live join/leave feed of a stock OpenWrt access point, the pure parts (no sockets,
-- no files). router/ap-listen.lua holds the connections and writes what is kept; aplive.lua (the
-- collector's side) reads it. Everything here is checked against the real stream: with ":subscribe"
-- on hostapd.* in the read-only ACL (aps.lua M.ACL), `GET /ubus/subscribe/hostapd.<ifname>` with
-- `Authorization: Bearer <session>` answers a stream of
--   event: <type>\n  data: <json>\n  \n
-- one per hostapd notification, live (an Archer C6 v2 on 25.12.6 matched its own log to the second).
-- uhttpd chunks it on HTTP/1.1 (`Transfer-Encoding: chunked`, a chunk per event) and sends it as is
-- on HTTP/1.0. Refusals come as HTTP 200 with a JSON body, not as 403:
--   {"code":-13,"message":"Permission denied"}   no ":subscribe" in the ACL, or a session that is gone
--   {"code":4,"message":"Not found"}             no such hostapd object (that interface is down)
-- and a hostapd object that goes away (Wi-Fi turned off) ends the chunked stream ("0\r\n\r\n").
--
-- Types seen: probe (~40 a minute from phones passing by, members or not), auth, assoc,
-- sta-authorized (with auth-alg), disassoc (also sent when hostapd frees a station, so a leave can
-- come as two or three lines), deauth (sent by the device), inactive-deauth (the access point
-- stopped hearing it). Probes and every unknown type are dropped while the stream is read: their
-- data lines are not even kept (parser keep()), never parsed, never written.
--
-- Mapping (kind, reason):
--   sta-authorized                  join     the device is on (the only join: an assoc can still fail
--                                            on a wrong password)
--   auth, assoc, reassoc            try      a join on its way (kept, not used yet)
--   deauth, sta-deauth              leave    left: the device ended it (turned off, Wi-Fi off, moved on)
--   inactive-deauth                 leave    out_of_range: the access point stopped hearing it (hostapd
--                                            also sends it a second after a device's own disassoc,
--                                            when it frees the station: aplive.lua keeps that leave's reason)
--   disassoc, sta-disassoc,         leave    no reason (hostapd sends disassoc for any station it frees)
--   sta-deauthorized
-- "kicked" is not told by any type stock hostapd sends (del_client frees the station: disassoc).
--
-- Public:
--   parser(o) -> p        o = { keep = function(type) -> bool, max_line, max_event, max_head, max_err }
--     p:feed(bytes) -> { { type, data } }   events whose type keep() takes, in order
--     p.state   "head" | "stream" | "json" | "end" | "bad"
--     p.status, p.ctype, p.chunked           from the head; p.why when bad
--     p.err      the decoded JSON body of a refusal (state json, once complete) | nil
--     p.skipped  lines dropped as too long;  p.events counted events seen (kept or not)
--   answer(p) -> "stream" | "denied" | "missing" | "unsupported" | "https_only" | "invalid" | nil (not known yet)
--   map(type, data_text, ifname) -> { k, m, r?, e } | nil      join/leave/try with the device's MAC
--   KEEP[type] = true      the types a listener keeps (keep())
--   limiter(n, per) -> l   l:take(now) -> bool   at most n events in any `per` seconds window (drops beyond)
--   encode(doc) / decode(text) -> doc         the spool file (<run>/ap/<id>.live)
--   accept(cur, ev, o) -> bool               replay protection for the consumer (below)
--   request(host, port, path, sid) -> text   the subscribe request
local U = require "lookout.probes.putil"
local json = require("lookout.sys").json

local M = {}
M.MAX_LINE = 4096       -- one line (a probe with its capability blobs is ~1 KB); longer: dropped with its event
M.MAX_EVENT = 2048      -- one kept event's data (a sta-authorized is ~120 bytes)
M.MAX_HEAD = 4096       -- the HTTP head
M.MAX_ERR = 1024        -- a refusal's JSON body
M.MAX_CHUNK_LINE = 64   -- a chunk-size line
M.SPOOL = 128           -- events kept in an access point's spool
M.MAX_SPOOL = 64 * 1024 -- the spool file read at most

local function ifname_ok(s) return type(s) == "string" and #s >= 1 and #s <= 15 and s:match("^[%w][%w%._%-]*$") ~= nil end
M.ifname_ok = ifname_ok

------------------------------------------------------------------ the stream parser
-- HTTP head -> body; the body is chunked or not; a stream body is lines; lines are events.
-- Every buffer has a cap: a line past max_line is dropped to its end (and its event with it), a
-- kept event's data past max_event drops that event, a head past max_head ends the parse (bad).
local P = {}
P.__index = P

function M.parser(o)
  o = o or {}
  return setmetatable({ keep = o.keep or function(t) return M.KEEP[t] == true end,
    max_line = o.max_line or M.MAX_LINE, max_event = o.max_event or M.MAX_EVENT, max_head = o.max_head or M.MAX_HEAD,
    max_err = o.max_err or M.MAX_ERR, state = "head", head = "", line = "", over = false,
    ck = "size", ckbuf = "", ckleft = 0, ev = nil, evlen = 0, drop = false, body = "", skipped = 0, events = 0 }, P)
end

-- one line of the stream (without its end)
function P:on_line(l, out)
  if l == "" then
    -- the end of an event
    if self.ev and not self.drop then out[#out + 1] = { type = self.ev, data = table.concat(self.data or {}, "\n") } end
    if self.ev then self.events = self.events + 1 end
    self.ev, self.data, self.evlen, self.drop = nil, nil, 0, false
    return
  end
  if l:sub(1, 1) == ":" then return end                        -- a comment
  local f, v = l:match("^([%a]+):? ?(.*)$")
  if f == "event" then
    if self.ev then self.events = self.events + 1 end          -- (a second event line without a blank one: a new event)
    self.ev, self.data, self.evlen = v, nil, 0
    self.drop = not (#v <= 64 and self.keep(v))
  elseif f == "data" then
    if not self.ev then self.ev, self.drop = "message", not self.keep("message") end
    if self.drop then return end                               -- (a probe's data: not even kept)
    self.evlen = self.evlen + #v + 1
    if self.evlen > self.max_event then self.drop, self.data = true, nil; return end
    self.data = self.data or {}
    self.data[#self.data + 1] = v
  end                                                          -- (id:, retry:, anything else: ignored)
end

-- body bytes of an event stream -> lines (capped)
function P:lines(b, out)
  local at = 1
  while at <= #b do
    local nl = b:find("\n", at, true)
    local piece = b:sub(at, nl and nl - 1 or #b)
    if self.over then
      -- (the rest of a line that was too long: thrown away up to its end)
      if nl then self.over = false; self.line = ""; self.drop = self.ev ~= nil or self.drop end
    elseif #self.line + #piece > self.max_line then
      self.skipped = self.skipped + 1
      self.line, self.over = "", nl == nil
      if self.ev then self.drop, self.data = true, nil end     -- its event goes with it
    elseif nl then
      local l = self.line .. piece
      self.line = ""
      if l:sub(-1) == "\r" then l = l:sub(1, -2) end
      self:on_line(l, out)
    elseif self.drop and self.ev and (self.line .. piece):sub(1, 5) == "data:" then
      -- (the rest of a dropped event's data line, a probe's: thrown away as it comes, never gathered)
      self.line, self.over = "", true
    else
      self.line = self.line .. piece
    end
    if not nl then break end
    at = nl + 1
  end
end

-- decoded body bytes
function P:body_bytes(b, out)
  if self.state == "stream" then return self:lines(b, out) end
  if self.state == "json" then
    if #self.body + #b > self.max_err then self.state, self.why = "bad", "answer too long"; return end
    self.body = self.body .. b
    local v = self.body:match("^%s*{") and json.parse(self.body)
    if type(v) == "table" then self.err = v end
  end
end

-- chunked transfer coding, as uhttpd sends it on HTTP/1.1: <hex>\r\n<bytes>\r\n ... 0\r\n\r\n
function P:dechunk(b, out)
  local at = 1
  while at <= #b and self.state ~= "bad" and self.state ~= "end" do
    if self.ck == "size" then
      local nl = b:find("\n", at, true)
      local piece = b:sub(at, nl and nl - 1 or #b)
      if #self.ckbuf + #piece > M.MAX_CHUNK_LINE then self.state, self.why = "bad", "chunk size line too long"; return end
      self.ckbuf = self.ckbuf .. piece
      if not nl then return end
      at = nl + 1
      local hex = self.ckbuf:match("^(%x+)[^\r]*\r?$")
      self.ckbuf = ""
      if not hex or #hex > 8 then self.state, self.why = "bad", "chunk size not understood"; return end
      local n = tonumber(hex, 16)
      if n == 0 then self.state = "end"; return end
      self.ckleft, self.ck = n, "data"
    elseif self.ck == "data" then
      local take = math.min(self.ckleft, #b - at + 1)
      self:body_bytes(b:sub(at, at + take - 1), out)
      self.ckleft = self.ckleft - take
      at = at + take
      if self.ckleft == 0 then self.ck = "crlf"; self.ckbuf = "" end
    else
      -- the \r\n after a chunk's bytes
      local c = b:sub(at, at)
      at = at + 1
      if c == "\n" then self.ck = "size"
      elseif c ~= "\r" then self.state, self.why = "bad", "chunk not closed"; return end
    end
  end
end

function P:feed(b)
  local out = {}
  if type(b) ~= "string" or b == "" or self.state == "bad" or self.state == "end" then return out end
  if self.state == "head" then
    local h = self.head .. b
    local cut, len = h:find("\r\n\r\n", 1, true), 4
    if not cut then cut, len = h:find("\n\n", 1, true), 2 end
    if not cut then
      if #h > self.max_head then self.state, self.why = "bad", "head too long" end
      self.head = h
      return out
    end
    if cut > self.max_head then self.state, self.why = "bad", "head too long"; return out end
    local head = h:sub(1, cut - 1)
    b = h:sub(cut + len)
    self.head = nil
    self.status = tonumber((head:match("^HTTP/1%.[01] (%d%d%d)")))
    if not self.status then self.state, self.why = "bad", "not an HTTP answer"; return out end
    local low = head:lower()
    self.ctype = low:match("\ncontent%-type:%s*([^;\r\n]*)")
    self.chunked = low:find("\ntransfer%-encoding:%s*chunked") ~= nil
    if self.status ~= 200 then self.state = "end"; return out end
    if self.ctype == "text/event-stream" then self.state = "stream"
    elseif self.ctype == "application/json" then self.state = "json"
    else self.state, self.why = "bad", "not an event stream" ; return out end
  end
  if self.chunked then self:dechunk(b, out) else self:body_bytes(b, out) end
  return out
end

-- what the answer says so far
function M.answer(p)
  if p.state == "bad" then return "invalid", p.why end
  local s = p.status
  if not s then return nil end
  if s == 401 or s == 403 then return "denied", "HTTP " .. s end
  if s == 404 then return "unsupported", "no ubus web plugin" end
  if s >= 300 and s < 400 then return "https_only", "answers over HTTPS only" end
  if s ~= 200 then return "invalid", "HTTP " .. s end
  if p.state == "stream" then return "stream" end
  if p.state == "json" or p.state == "end" then
    local e = p.err
    if not e then return p.state == "end" and "invalid" or nil, "empty answer" end
    if e.code == -13 then return "denied", "permission denied" end
    if e.code == 4 or e.code == -32000 then return "missing", "no such interface" end
    return "invalid", "refused (" .. tostring(e.code) .. ")"
  end
  return nil
end

------------------------------------------------------------------ what is kept
M.KEEP = { ["sta-authorized"] = true, auth = true, assoc = true, reassoc = true,
           deauth = true, ["sta-deauth"] = true, ["inactive-deauth"] = true,
           disassoc = true, ["sta-disassoc"] = true, ["sta-deauthorized"] = true }
local KIND = { ["sta-authorized"] = { "join" }, auth = { "try" }, assoc = { "try" }, reassoc = { "try" },
               deauth = { "leave", "left" }, ["sta-deauth"] = { "leave", "left" },
               ["inactive-deauth"] = { "leave", "out_of_range" },
               disassoc = { "leave" }, ["sta-disassoc"] = { "leave" }, ["sta-deauthorized"] = { "leave" } }
M.REASONS = { left = true, out_of_range = true }

-- one kept event -> { k, m, r?, e } | nil. ifname: the interface the stream is for; an event that
-- names another one is dropped (an object only speaks for itself)
function M.map(typ, data, ifname)
  local k = KIND[typ]
  if not k or type(data) ~= "string" or #data > M.MAX_EVENT or not data:match("^%s*{") then return nil end
  -- (a handful of fields: a body full of tables is refused before it is parsed)
  if #data:gsub("[^%[{]+", "") > 8 then return nil end
  local ok, v = pcall(json.parse, data)
  if not ok or type(v) ~= "table" then return nil end
  local m = U.mac(v.address)
  if not m then return nil end
  if v.ifname ~= nil and v.ifname ~= ifname then return nil end
  return { k = k[1], m = m, r = k[2], e = typ }
end

------------------------------------------------------------------ at most n in any window of `per` seconds
local L = {}
L.__index = L
function M.limiter(n, per) return setmetatable({ n = n, per = per or 1, t = {}, dropped = 0 }, L) end
function L:take(now)
  local t = self.t
  while t[1] and t[1] <= now - self.per do table.remove(t, 1) end
  if #t >= self.n then self.dropped = self.dropped + 1; return false end
  t[#t + 1] = now
  return true
end

------------------------------------------------------------------ the subscribe request
function M.request(host, port, path, sid)
  return "GET /ubus/subscribe/" .. path .. " HTTP/1.1\r\nHost: " .. host .. ":" .. port .. "\r\nUser-Agent: lookout\r\n"
      .. "Accept: text/event-stream\r\nAuthorization: Bearer " .. sid .. "\r\n\r\n"
end

------------------------------------------------------------------ the spool (one file per access point, RAM)
-- { v = 1, id, boot, pid, up, t, state, why?, ifaces = { [ifname] = state }, seq, dropped,
--   events = { { s = seq, u = router uptime at receipt, t = wall, k, m, i = ifname, r?, e } } }
-- boot: the listener's own start (a new listener starts its seq again); up: when it was written
-- (the heartbeat). state: on | connecting | off | needs_permission
M.STATES = { on = true, connecting = true, off = true, needs_permission = true }
local IF_STATES = { on = true, connecting = true, off = true, needs_permission = true, missing = true }
local K = { join = true, leave = true, try = true }

function M.encode(doc) return json.stringify(doc) end

local function num(v, lo, hi) return type(v) == "number" and v == v and v >= lo and v <= hi and v or nil end
-- every field checked: the file is ours, but a reader never trusts a file more than it must
function M.decode(text, id)
  if type(text) ~= "string" or #text > M.MAX_SPOOL then return nil end
  local ok, d = pcall(json.parse, text)
  if not ok or type(d) ~= "table" or d.v ~= 1 or (id and d.id ~= id) then return nil end
  local out = { v = 1, id = d.id, boot = num(d.boot, 0, 2 ^ 53), pid = num(d.pid, 1, 2 ^ 31), up = num(d.up, 0, 2 ^ 53),
                t = num(d.t, 0, 2 ^ 53), state = M.STATES[d.state] and d.state or "off", why = type(d.why) == "string" and d.why:sub(1, 120) or nil,
                seq = num(d.seq, 0, 2 ^ 53) or 0, dropped = num(d.dropped, 0, 2 ^ 53) or 0, ifaces = {}, events = {} }
  if not out.boot or not out.up then return nil end
  local n = 0
  for k, v in pairs(type(d.ifaces) == "table" and d.ifaces or {}) do
    if ifname_ok(k) and IF_STATES[v] and n < 16 then out.ifaces[k] = v; n = n + 1 end
  end
  for _, e in ipairs(type(d.events) == "table" and d.events or {}) do
    if #out.events >= M.SPOOL then break end
    if type(e) == "table" and num(e.s, 1, 2 ^ 53) and num(e.u, 0, 2 ^ 53) and K[e.k] and U.mac(e.m) == e.m and ifname_ok(e.i) then
      out.events[#out.events + 1] = { s = e.s, u = e.u, t = num(e.t, 0, 2 ^ 53), k = e.k, m = e.m, i = e.i,
                                      r = M.REASONS[e.r] and e.r or nil, e = type(e.e) == "string" and e.e:sub(1, 32) or nil }
    end
  end
  table.sort(out.events, function(a, b) return a.s < b.s end)
  return out
end

-- replay protection. cur = what the consumer took last from this access point: { boot, seq, u }
-- (nil: nothing yet), ev = one spooled event, o = { now (router uptime), since (the consumer's own
-- start, router uptime), max_age }. An event is new only when
--   * it is later in the same listener's sequence (boot and seq), or, from a listener that started
--     again, later on the router's clock than the last one taken (a listener's seq starts again);
--   * it happened after this consumer started (a restarted collector does not take the file it
--     finds as news) and no more than max_age ago (a stream that stalled and caught up).
-- The stream itself sends no backlog (a subscription only sees what happens after it), so a
-- reconnect at the access point's end never repeats one; a router reboot empties /tmp.
function M.accept(cur, ev, o)
  o = o or {}
  if o.since and ev.u < o.since then return false end
  if o.now and o.max_age and o.now - ev.u > o.max_age then return false end
  if not cur then return true end
  if cur.boot == o.boot then return ev.s > (cur.seq or 0) end
  return ev.u > (cur.u or -1)
end

return M
