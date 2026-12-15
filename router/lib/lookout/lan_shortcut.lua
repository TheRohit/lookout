-- lan_shortcut: http://lookout.lan/ opens the dashboard, which keeps its own port (8080 by
-- default) and address. Only the bare name on port 80 moves, and only for `GET /` whose Host
-- header is exactly the name; every other request, and every other path, reaches the page the
-- router served before.
--
-- How: the uhttpd instance that owns port 80 (stock OpenWrt's uhttpd.main) loads JSON request
-- handlers from `list json_script` (-H; one file per list entry). lookout writes one file of its
-- own, /etc/lookout-lan-redirect.v1.json, and adds that path to the list:
--
--   {"request":[["if",["and",["eq","REQUEST_METHOD","GET"],
--     ["eq","HTTP_HOST",["lookout.lan","lookout.lan:80"]],["eq","SERVER_PORT","80"],
--     ["eq","REQUEST_URI","/"]],["redirect","http://lookout.lan:8080/",302]]]}
--
-- No proxy, no second listener, no change to `redirect_https` or the admin page. The rule is
-- appended last. Turning it off deletes only that list item and the generated file.
--
-- The file is ours by content. It must be byte for byte what json(port) writes, so a file someone
-- else put at that path, or one someone edited, is never overwritten or removed, and only our
-- exact list value is ever removed (other handlers, and their files, are left as they were). A
-- router that keeps json_script as `option` (one string) is refused rather than rewritten, and
-- pending `uci changes` are refused so a commit cannot carry someone else's edit. uhttpd exits at
-- start when a -H file cannot be loaded, so the file is written before it is listed, and the
-- result is checked: the redirect must answer 302 to the dashboard, the admin address must still
-- answer, and the dashboard must still answer. Anything else is put back.
--
-- Limits: needs a uhttpd built with -H (libubox json_script) and a uhttpd.main listening on port
-- 80; a firmware without either is refused (`lanshort_unsupported`, `lanshort_noport`). Only `GET
-- /` is redirected (not HEAD, not a path), the Host comparison is exact and lowercase, and a
-- device whose DNS answer is not this router (private DNS, a browser's own secure DNS) never
-- reaches the name. uhttpd gives a CGI program no way to see json_script support up front, so a
-- build without -H fails the check after the reload and is rolled back.
--
--   NAME, PORT, FILE                  lookout.lan, dashboard port fallback, our handler file
--   target(port) -> url               the Location this writes
--   json(port) -> text                the exact file, one line
--   port_of(text) -> port | nil       text is ours, and the port it redirects to
--   listed(sec) -> bool               the uhttpd.main `json_script` list holds our file
--   why(sec, o) -> reason | nil       o = { ip, port }: why it cannot be offered
--   status_from(secs, o) -> view      o = { ip, port, file }: supported, on, why, stale
--   status(sys, cfg) -> view          reads /etc/config/uhttpd and our file
--   set(sys, cfg, on) -> true | nil, reason
--       the opt-in itself: writes the file and the list item, reloads uhttpd and checks the
--       result, putting both back if it is not what was asked for
local M = { NAME = "lookout.lan", PORT = 8080, FILE = "/etc/lookout-lan-redirect.v1.json",
            CONFIG = "uhttpd", SECTION = "main",
            RELOAD = "/etc/init.d/uhttpd reload >/dev/null 2>&1",
            RESTART = "/etc/init.d/uhttpd restart >/dev/null 2>&1" }

local function portnum(v)
  v = tonumber(v)
  if v and v >= 1 and v <= 65535 and v == math.floor(v) then return v end
  return M.PORT
end

local function ip4(v)
  if type(v) ~= "string" then return nil end
  local a, b, c, d = v:match("^(%d+)%.(%d+)%.(%d+)%.(%d+)$")
  if not a then return nil end
  for _, o in ipairs({ a, b, c, d }) do
    local n = tonumber(o)
    if n > 255 or (#o > 1 and o:sub(1, 1) == "0") then return nil end
  end
  return v
end

function M.target(port)
  return "http://" .. M.NAME .. ":" .. tostring(portnum(port)) .. "/"
end

-- one line, in the shape json_script_run_file reads: a `request` list holding one rule whose
-- condition is exact equality, and whose action is a 302 to the dashboard.
function M.json(port)
  return '{"request":[["if",["and",["eq","REQUEST_METHOD","GET"],'
      .. '["eq","HTTP_HOST",["' .. M.NAME .. '","' .. M.NAME .. ':80"]],'
      .. '["eq","SERVER_PORT","80"],["eq","REQUEST_URI","/"]],'
      .. '["redirect","' .. M.target(port) .. '",302]]]}\n'
end

function M.port_of(text)
  if type(text) ~= "string" then return nil end
  local p = tonumber(text:match('"redirect","http://' .. M.NAME .. ':(%d+)/",302'))
  if not p or p == 80 or text ~= M.json(p) then return nil end
  return p
end

local function values(v)
  if type(v) == "table" then return v end
  if type(v) == "string" and v ~= "" then return { v } end
  return {}
end

-- the one section that owns port 80; a second `main`, or a foreign type, is not something to edit
local function main(secs)
  local found
  for _, s in ipairs(secs or {}) do
    if s.name == M.SECTION then
      if found or s.type ~= "uhttpd" then return nil end
      found = s
    end
  end
  return found
end

function M.listed(sec)
  for _, v in ipairs(values(sec and sec.o and sec.o.json_script)) do
    if v == M.FILE then return true end
  end
  return false
end

local function on80(v)
  if type(v) ~= "string" then return false end
  local p = v:match(":(%d+)$") or v:match("^(%d+)$")
  return tonumber(p) == 80
end

local function listens80(sec)
  for _, v in ipairs(values(sec and sec.o and sec.o.listen_http)) do
    if on80(v) then return true end
  end
  return false
end

local function is_on(v)
  return v == "1" or v == "true" or v == "yes" or v == "on"
end

-- why the switch cannot be offered for this router, in the words the caller shows. Pending uci
-- edits, a stopped server and a file that is not ours are checked where they are written.
function M.why(sec, o)
  o = o or {}
  if not sec or (sec.o.enabled and not is_on(sec.o.enabled)) then return "lanshort_unsupported" end
  if type(sec.o and sec.o.json_script) == "string" then return "lanshort_config" end
  if not listens80(sec) then return "lanshort_noport" end
  if is_on(sec.o and sec.o.redirect_https) then return "lanshort_https" end
  if portnum(o.port) == 80 then return "lanshort_port" end
  if not ip4(o.ip) then return "lanshort_no_ip" end
end

-- what is configured, not what is running. Pure: no sys.
function M.status_from(secs, o)
  o = o or {}
  local port = portnum(o.port)
  local own = M.port_of(o.file)
  local listed = M.listed(main(secs))
  local v = { supported = false, on = own ~= nil and listed }
  if o.file and not own then
    -- Never overwrite or delete edited content. The reserved v1 list reference can
    -- still be detached, especially if an invalid script stops the admin server.
    v.on, v.why = listed, "lanshort_taken"
    return v
  end
  if (own or listed) and not (own == port and listed) then v.stale = true end
  local why = M.why(main(secs), { ip = o.ip, port = port })
  -- A content-only repair needs a restart; never restart other admin instances for it.
  for _, s in ipairs(secs or {}) do
    if s.type == "uhttpd" and s.name ~= M.SECTION then why = "lanshort_config" end
  end
  if why then v.why = why else v.supported = true end
  return v
end

local function read_secs(sys)
  local text = sys.readf("/etc/config/uhttpd")
  if not text then return nil end
  return require("lookout.settings").parse(text)
end

local function handler_file(sys)
  local st = sys.lstat and sys.lstat(M.FILE)
  if st and (st.type ~= "reg" or st.size > 1024) then return "" end
  return sys.readf(M.FILE) or (st and "" or nil)
end

function M.status(sys, cfg)
  local port = portnum(cfg and cfg.server_port)
  local v = M.status_from(read_secs(sys), { port = port, ip = ip4(cfg and cfg.lan_ip),
                                            file = handler_file(sys) })
  if #((cfg and cfg.vendor) or {}) > 0 or type(sys.ask) ~= "function" or not sys.exists("/etc/config/uhttpd")
     or not sys.exists("/etc/init.d/uhttpd") then
    v.supported, v.why = false, "lanshort_unsupported"
  end
  return v
end

local ASK = "GET / HTTP/1.0\r\nHost: %s\r\nUser-Agent: lookout\r\nConnection: close\r\n\r\n"

-- one bounded request; never follows a redirect, so the status line is the answer
local function probe(sys, host, port, name)
  if type(sys.ask) ~= "function" then return nil end
  local raw = sys.ask(host, port, string.format(ASK, name), { wait = 1, max = 4096 })
  if type(raw) ~= "string" then return nil end
  local code = tonumber(raw:match("^HTTP/%d%.%d (%d%d%d)"))
  if not code then return nil end
  local loc = raw:match("[\n\r][Ll]ocation:%s*([^\r\n]+)")
  return code, loc and loc:gsub("%s+$", "")
end

-- procd can finish the reload before the replacement listener accepts connections.
-- Check the IP response against the admin page we saw before, not just any HTTP reply.
local function verify(sys, ip, port, on, admin, location)
  local target = M.target(port)
  for attempt = 1, 6 do
    if attempt > 1 then sys.sleep(0.25) end
    local code, loc = probe(sys, ip, 80, M.NAME)
    if code and on == (code == 302 and loc == target) then
      local acode, aloc = probe(sys, ip, 80, ip)
      if acode == admin and aloc == location and aloc ~= target then
        if not on or probe(sys, ip, port, M.NAME .. ":" .. port) == 200 then return true end
      end
    end
  end
  return false
end

local function ok(r) return r == 0 or r == true end
-- a package-wide commit would otherwise also commit someone else's pending edits
local OPT = M.CONFIG .. "." .. M.SECTION .. ".json_script"
local function clean(sys) return sys.sh("uci -q changes " .. M.CONFIG .. " && echo clean") == "clean\n" end
local function add_list() return "uci add_list " .. OPT .. "='" .. M.FILE .. "'" end
local function del_list() return "uci del_list " .. OPT .. "='" .. M.FILE .. "'" end
local function revert() return "uci -q revert " .. OPT end
local function commit() return "uci commit " .. M.CONFIG end

-- turn the redirect on or off. Only our own file and our own list value are ever written or
-- removed, and a result that is not the one asked for is put back.
function M.set(sys, cfg, on)
  on = on and true or false
  local port = portnum(cfg and cfg.server_port)
  local ip = ip4(cfg and cfg.lan_ip)
  local st = M.status(sys, cfg)
  if on and not st.supported then return nil, st.why or "lanshort_unsupported" end
  local sec = main(read_secs(sys))
  if not sec then return nil, "lanshort_unsupported" end
  if on and not ip then return nil, "lanshort_no_ip" end
  local text = handler_file(sys)
  local own = M.port_of(text)                    -- the port our file holds, nil when not ours
  local listed = M.listed(sec)
  if text and not own and (on or not listed) then return nil, "lanshort_taken" end
  if not on and not own and not listed then return true end
  if type(sec.o and sec.o.json_script) == "string" then return nil, "lanshort_config" end
  if not clean(sys) then return nil, "lanshort_pending" end
  local admin, location
  if ip then admin, location = probe(sys, ip, 80, ip) end
  if on and (not admin or admin >= 400 or location == M.target(port)) then return nil, "lanshort_stopped" end
  if on and own == port and listed then
    if not verify(sys, ip, port, true, admin, location) then return nil, "lanshort_verify" end
    return true
  end
  -- Removal must work after a LAN address change and must not start a stopped service.
  local reload = admin ~= nil or (not on and ok(sys.exec("/etc/init.d/uhttpd running >/dev/null 2>&1")))
  local function file(value)
    if value then return sys.writef(M.FILE, value) end
    return not sys.readf(M.FILE) or sys.remove(M.FILE) == true
  end
  local function change(add)
    if ok(sys.exec(add and add_list() or del_list())) and ok(sys.exec(commit())) then return true end
    if not ok(sys.exec(revert())) then return nil, "lanshort_recovery" end
    return nil, "lanshort_write"
  end

  -- Install file first, remove it last. A failed commit never needs a service reload.
  local wrote = on and own ~= port
  -- procd compares the -H argument, not the JSON contents. A change to the target alone
  -- needs a fresh process on both apply and rollback.
  local apply = wrote and listed and M.RESTART or M.RELOAD
  if wrote and not file(M.json(port)) then return nil, "lanshort_write" end
  if on ~= listed then
    local changed, why = change(on)
    if not changed then
      if wrote and not file(text) then return nil, "lanshort_recovery" end
      return nil, why
    end
  end
  local function undo(why)
    -- Never re-attach a missing or edited handler: uhttpd may not start with it.
    local restore_list = listed and own ~= nil
    if not on and own and not file(text) then return nil, "lanshort_recovery" end
    if on ~= restore_list and (not clean(sys) or not change(restore_list)) then return nil, "lanshort_recovery" end
    if wrote and not file(text) then return nil, "lanshort_recovery" end
    if reload then
      -- One more service attempt after a transient failure, never a blind UCI retry.
      for attempt = 1, 2 do
        if attempt == 2 then sys.sleep(0.25) end
        local current = main(read_secs(sys))
        if not current or M.listed(current) ~= restore_list or not clean(sys)
           or (restore_list and handler_file(sys) ~= text) then return nil, "lanshort_recovery" end
        if ok(sys.exec(apply)) and (not admin or verify(sys, ip, own or port, restore_list, admin, location)) then
          break
        end
        if attempt == 2 then return nil, "lanshort_recovery" end
      end
    end
    if listed ~= restore_list then return nil, "lanshort_recovery" end
    return nil, why
  end
  if not on and own and not file(nil) then return undo("lanshort_write") end
  if reload and not ok(sys.exec(apply)) then return undo("lanshort_restart") end
  if admin and not verify(sys, ip, on and port or own or port, on, admin, location) then
    return undo("lanshort_verify")
  end
  return true
end

return M
