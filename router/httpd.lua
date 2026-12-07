#!/usr/bin/lua
-- lookout web handler for firmware without uhttpd. busybox tcpsvd runs one copy per
-- connection with the socket on stdin/stdout:  tcpsvd <lan ip> 8080 lua httpd.lua
-- Serves www/ as static files and /api/x, /api/setup/* through api.lua (in-process).
-- Some vendor firmware ships a patched mini_httpd (vendor routes, referer checks, forced
-- CSP), so lookout doesn't use it. A standalone helper: it talks to the socket with nixio
-- directly (the sys.lua rule covers lookoutd.lua, api.lua and lib/lookout/).
local nixio = require "nixio"
local fs = require "nixio.fs"
local BASE = os.getenv("LOOKOUT_BASE") or (debug.getinfo(1, "S").source:match("^@(.*)/httpd%.lua$")) or "."
local WWW = BASE .. "/www"

local function send(code, hdrs, body)
  local h = { "HTTP/1.0 " .. code, "Content-Length: " .. #body, "Connection: close",
              "X-Content-Type-Options: nosniff", "X-Frame-Options: DENY", "Referrer-Policy: no-referrer" }
  for k, v in pairs(hdrs) do h[#h + 1] = k .. ": " .. v end
  io.write(table.concat(h, "\r\n"), "\r\n\r\n", body); io.flush()
end

-- drop idle connections: wait at most 10 s for the request to arrive
local ok = nixio.poll({ { fd = nixio.stdin, events = nixio.poll_flags("in") } }, 10000)
if not ok or ok == 0 then return end

local line = io.read("*l")
if not line then return end
local method, target = line:match("^(%u+) (%S+) HTTP/%d%.%d\r?$")
if not method then return send("400 Bad Request", { ["Content-Type"] = "text/plain" }, "bad request") end
local hdr, n = {}, 0
while true do
  local l = io.read("*l")
  if not l or l == "\r" or l == "" then break end
  n = n + 1; if n > 60 then return send("431 Request Header Fields Too Large", {}, "") end
  local k, v = l:match("^([^:]+):%s*(.-)\r?$")
  if k then hdr[k:lower()] = v end
end
local path, query = target:match("^([^?]*)%??(.*)$")

-- client IPv4 address: this busybox tcpsvd sets no env, so find our socket's inode in /proc/net/tcp
local function peer()
  local l = fs.readlink("/proc/self/fd/0") or ""; local ino = l:match("^socket:%[(%d+)%]"); if not ino then return nil end
  local f = io.open("/proc/net/tcp"); if not f then return nil end
  for line in f:lines() do
    local rem, i = line:match("^%s*%d+:%s+%x+:%x+%s+(%x+):%x+%s+%x+%s+%S+%s+%S+%s+%S+%s+%S+%s+%S+%s+(%d+)")
    if i == ino and rem then f:close()
      local a, b, c, d = rem:match("(%x%x)(%x%x)(%x%x)(%x%x)")  -- little-endian
      return tonumber(d, 16) .. "." .. tonumber(c, 16) .. "." .. tonumber(b, 16) .. "." .. tonumber(a, 16)
    end
  end
  f:close()
end

-- API
-- /api/x, the setup wizard's /api/setup/<name> and guided remote access's /api/remote/<name> (as
-- uhttpd runs www/api/setup and www/api/remote: SCRIPT_NAME and PATH_INFO)
local setup_call = path:match("^/api/setup(/[%w_]+)/?$")
local rname = path:match("^/api/remote/([%w_]+)$")
if path == "/api/x" or setup_call or rname then
  local env = { SCRIPT_NAME = setup_call and "/api/setup" or rname and "/api/remote" or "/api/x", PATH_INFO = setup_call or (rname and ("/" .. rname)) or nil,
                REMOTE_ADDR = os.getenv("TCPREMOTEIP") or (query:find("op=state", 1, true) or query:find("op=wifi", 1, true) or query == "") and peer() or nil, QUERY_STRING = query, HTTP_COOKIE = hdr.cookie, REQUEST_METHOD = method, CONTENT_LENGTH = hdr["content-length"],
                HTTP_X_LOOKOUT = hdr["x-lookout"], HTTP_AUTHORIZATION = hdr.authorization, HTTP_X_FORWARDED_PROTO = hdr["x-forwarded-proto"], CONTENT_TYPE = hdr["content-type"], HTTP_ORIGIN = hdr.origin }
  local getenv, write = os.getenv, io.write
  os.getenv = function(k) local v = env[k]; if v ~= nil then return v end; return getenv(k) end
  local buf = {}
  io.write = function(...) for i = 1, select("#", ...) do buf[#buf + 1] = tostring((select(i, ...))) end end
  local okc, err = pcall(dofile, BASE .. "/api.lua")
  io.write, os.getenv = write, getenv
  if not okc then return send("500 Internal Server Error", { ["Content-Type"] = "application/json" }, '{"error":"server"}') end
  local out = table.concat(buf)
  local he = out:find("\r\n\r\n", 1, true)
  if not he then return send("500 Internal Server Error", { ["Content-Type"] = "application/json" }, '{"error":"server"}') end
  local status, hs = "200 OK", {}
  for l in out:sub(1, he - 1):gmatch("[^\r\n]+") do
    local k, v = l:match("^([^:]+):%s*(.*)$")
    if k and k:lower() == "status" then status = v elseif k then hs[k] = v end
  end
  return send(status, hs, out:sub(he + 4))
end

-- static files
if method ~= "GET" and method ~= "HEAD" then return send("405 Method Not Allowed", { Allow = "GET, HEAD" }, "") end
if path == "/" then path = "/index.html" end
path = path:gsub("%%(%x%x)", function(h) return string.char(tonumber(h, 16)) end)
if path:find("..", 1, true) or not path:match("^/[%w%-%._/]+$") then return send("404 Not Found", { ["Content-Type"] = "text/plain" }, "not found") end
local st = fs.stat(WWW .. path)
if not st or st.type ~= "reg" then return send("404 Not Found", { ["Content-Type"] = "text/plain" }, "not found") end
local lm = os.date("!%a, %d %b %Y %H:%M:%S GMT", st.mtime)
local TYPES = { html = "text/html; charset=utf-8", js = "text/javascript; charset=utf-8", css = "text/css; charset=utf-8",
                svg = "image/svg+xml", png = "image/png", ico = "image/x-icon", json = "application/json", woff2 = "font/woff2" }
local h = { ["Content-Type"] = TYPES[path:match("%.(%w+)$") or ""] or "application/octet-stream", ["Last-Modified"] = lm, ["Cache-Control"] = "no-cache" }
-- Caches in between (Cloudflare's Browser Cache TTL) can override "no-cache" and keep old scripts for
-- hours. So a page is never cached, and it asks for each script and stylesheet by a version
-- (its file time): a changed file gets a new address, and a versioned address never changes.
-- Every *.html, like packaging/stage.sh at build time; its content versions are replaced here.
if path:match("%.html$") then
  local f = io.open(WWW .. path, "rb"); local body = f:read("*a"); f:close()
  body = body:gsub('(src="([%w%-_]+%.js)[^"]*")', function(all, file) local t = fs.stat(WWW .. "/" .. file); return t and ('src="' .. file .. "?v=" .. t.mtime .. '"') or all end)
  body = body:gsub('(href="([%w%-_]+%.css)[^"]*")', function(all, file) local t = fs.stat(WWW .. "/" .. file); return t and ('href="' .. file .. "?v=" .. t.mtime .. '"') or all end)
  h["Last-Modified"] = nil; h["Cache-Control"] = "no-store"
  return send("200 OK", h, method == "HEAD" and "" or body)
end
if query == "v=" .. st.mtime then h["Cache-Control"] = "public, max-age=31536000, immutable" end
if hdr["if-modified-since"] == lm then return send("304 Not Modified", h, "") end
local f = io.open(WWW .. path, "rb"); local body = f:read("*a"); f:close()
send("200 OK", h, method == "HEAD" and "" or body)
