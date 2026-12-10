-- tests/unit/ap_listen_test.lua: a stock access point's web server, as far as router/ap-listen.lua
-- sees it: `POST /ubus` (session login, system info) and `GET /ubus/subscribe/hostapd.<if>` held
-- open as an event stream, chunked as uhttpd does on HTTP/1.1, refusals as HTTP 200 + JSON.
--   lua fake-ap-http.lua <config.json>
-- config = { port, log, password, uptime?, sub? = "ok" | "denied" (always -13) | "denied_once" (the
--   first -13 ends that session) | "missing" (code 4), missing_if? = { [ifname] = true } (code 4 for
--   those only), renew? = "ok" | "expired_once",
--   events? = { { at = s after the stream opened, ifname?, type, data } }, close_s? (end each
--   stream this long after it opened: "0\r\n\r\n", as when hostapd's object goes), idle_s? (end a
--   stream nothing was sent on for this long, as uhttpd's network timeout does), abrupt? (those ends
--   without the last empty chunk: the connection just closes, as uhttpd does), raw? = text sent
--   as the stream's body right away, ctl? = a file read every loop: { emit = { { ifname?, type,
--   data } }, set = { ...config fields } } (applied, then removed) }
-- It writes one line per request to `log`: "login ok|bad", "renew ok|expired", "sub <if> <answer>",
-- "end <if>", "idle <if>" (an idle end), "close <if>" (the client went away).
local nixio = require "nixio"
local json = require "luci.jsonc"
local cfg = json.parse(io.open(arg[1]):read("*a"))
pcall(nixio.signal, nixio.const.SIGPIPE, "ign")

local function log(s) local f = io.open(cfg.log, "a"); f:write(s, "\n"); f:close() end
local function now() return nixio.gettimeofday() end
local srv = nixio.bind("127.0.0.1", cfg.port, "inet", "stream")
srv:listen(16); srv:setblocking(false)
local sessions, n = {}, 0
local function sid() n = n + 1; local s = string.format("%024x%08x", os.time() % 16777216, n); sessions[s] = true; return s end
local conns, streams = {}, {}
local denied_once_done = false

local function chunk(s) return string.format("%X\r\n%s\r\n", #s, s) end
local function head(ctype) return "HTTP/1.1 200 OK\r\nConnection: Keep-Alive\r\nTransfer-Encoding: chunked\r\nKeep-Alive: timeout=20\r\nContent-Type: " .. ctype .. "\r\n\r\n" end
local function send(c, d) if c.sock then c.last = now(); pcall(c.sock.send, c.sock, d) end end
local function finish(c, d)
  send(c, d)
  c.sock:close(); c.sock = nil
end
local function rpc(r) return json.stringify({ jsonrpc = "2.0", id = 1, result = r }) end
local function http10(body) return "HTTP/1.0 200 OK\r\nContent-Type: application/json\r\nContent-Length: " .. #body .. "\r\n\r\n" .. body end
local function event_text(e) return "event: " .. e.type .. "\ndata: " .. (type(e.data) == "string" and e.data or json.stringify(e.data)) .. "\n\n" end

local function handle(c, req, body)
  local method, path = req:match("^(%u+) (%S+) HTTP/1%.[01]")
  if method == "POST" and path == "/ubus" then
    local v = json.parse(body or "") or {}
    local p = v.params or {}
    if p[2] == "session" and p[3] == "login" then
      if p[4] and p[4].password == cfg.password then log("login ok"); return finish(c, http10(rpc({ 0, { ubus_rpc_session = sid(), timeout = 900 } }))) end
      log("login bad"); return finish(c, http10(rpc({ 6 })))
    end
    if p[2] == "system" and p[3] == "info" then
      if not sessions[p[1]] then log("renew expired"); return finish(c, http10(json.stringify({ jsonrpc = "2.0", id = 1, error = { code = -32002, message = "Access denied" } }))) end
      if cfg.renew == "expired_once" then cfg.renew = "ok"; sessions[p[1]] = nil; log("renew expired"); return finish(c, http10(json.stringify({ jsonrpc = "2.0", id = 1, error = { code = -32002, message = "Access denied" } }))) end
      log("renew ok")
      return finish(c, http10(rpc({ 0, { uptime = cfg.uptime or 1000, load = { 0, 0, 0 } } })))
    end
    return finish(c, http10(rpc({ 3 })))
  end
  local ifn = method == "GET" and path:match("^/ubus/subscribe/hostapd%.(.+)$")
  if ifn then
    local s = req:match("\r\n[Aa]uthorization: Bearer (%x+)\r\n")
    local mode = cfg.sub or "ok"
    if mode == "denied_once" and not denied_once_done then denied_once_done = true; sessions[s or ""] = nil; mode = "denied" end
    if not sessions[s or ""] then mode = "denied" end
    if mode == "ok" and type(cfg.missing_if) == "table" and cfg.missing_if[ifn] then mode = "missing" end
    if mode == "denied" then log("sub " .. ifn .. " denied"); return finish(c, head("application/json") .. chunk('{"code":-13,"message":"Permission denied"}') .. "0\r\n\r\n") end
    if mode == "missing" then log("sub " .. ifn .. " missing"); return finish(c, head("application/json") .. chunk('{"code":4,"message":"Not found"}') .. "0\r\n\r\n") end
    log("sub " .. ifn .. " ok")
    send(c, head("text/event-stream"))
    c.ifn, c.opened, c.sent = ifn, now(), {}
    streams[#streams + 1] = c
    if cfg.raw then send(c, chunk(cfg.raw)) end
    return
  end
  finish(c, "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n")
end

while true do
  local fds = { { fd = srv, events = nixio.poll_flags("in") } }
  for _, c in ipairs(conns) do if c.sock then fds[#fds + 1] = { fd = c.sock, events = nixio.poll_flags("in"), c = c } end end
  nixio.poll(fds, 50)
  local a = srv:accept()
  while a do a:setblocking(false); conns[#conns + 1] = { sock = a, buf = "" }; a = srv:accept() end
  for _, c in ipairs(conns) do
    if c.sock then
      local d, code = c.sock:recv(65536)
      if d and d ~= "" then
        c.buf = c.buf .. d
        if not c.handled then
          local cut = c.buf:find("\r\n\r\n", 1, true)
          if cut then
            local req = c.buf:sub(1, cut + 1)
            local len = tonumber(req:lower():match("\r\ncontent%-length:%s*(%d+)")) or 0
            local body = c.buf:sub(cut + 4)
            if #body >= len then c.handled = true; handle(c, req, body:sub(1, len)) end
          end
        end
      elseif d == "" or (d == nil and code ~= nixio.const.EAGAIN) then
        if c.ifn then log("close " .. c.ifn) end
        c.sock:close(); c.sock = nil
      end
    end
  end
  -- the control file: events now, or other behaviour from here on
  if cfg.ctl then
    local f = io.open(cfg.ctl)
    if f then
      local v = json.parse(f:read("*a") or ""); f:close(); os.remove(cfg.ctl)
      if type(v) == "table" then
        for k, x in pairs(v.set or {}) do cfg[k] = x end
        for _, e in ipairs(v.emit or {}) do
          for _, c in ipairs(streams) do if c.sock and (not e.ifname or e.ifname == c.ifn) then send(c, chunk(event_text(e))) end end
        end
      end
    end
  end
  local t = now()
  for _, c in ipairs(streams) do
    if c.sock then
      for i, e in ipairs(cfg.events or {}) do
        if not c.sent[i] and t - c.opened >= (e.at or 0) and (not e.ifname or e.ifname == c.ifn) then c.sent[i] = true; send(c, chunk(event_text(e))) end
      end
      local last = cfg.abrupt and "" or "0\r\n\r\n"
      if c.sock and cfg.close_s and t - c.opened >= cfg.close_s then log("end " .. c.ifn); finish(c, last)
      elseif c.sock and cfg.idle_s and t - math.max(c.opened, c.last or 0) >= cfg.idle_s then log("idle " .. c.ifn); finish(c, last) end
    end
  end
  local keep = {}
  for _, c in ipairs(conns) do if c.sock then keep[#keep + 1] = c end end
  conns = keep
  keep = {}
  for _, c in ipairs(streams) do if c.sock then keep[#keep + 1] = c end end
  streams = keep
end
