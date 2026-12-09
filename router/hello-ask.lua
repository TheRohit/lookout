#!/usr/bin/lua
-- lookout: ask one address whether a lookout is there (run by lib/lookout/peers.lua on an
-- access point, in the background, for its main router):
--   lua hello-ask.lua <ipv4> <port> [<port>]
-- Asks http://<ipv4>:<port>/api/x?op=hello on each port in turn and prints, for the first one
-- that answers 200, the port on one line and then the body as it came (at most BODY bytes).
-- The caller checks what the body says (peers.parse_hello); nothing here trusts it.
-- Never follows a redirect, never waits long: WAIT seconds to connect and WAIT for the answer
-- on each port, so the whole run ends within 4 x WAIT whatever the other side does.
-- A standalone helper like probe.lua (busybox nc cannot time out; some firmware's wget cannot).
local nixio = require "nixio"
local WAIT, BODY, HEAD = 2, 1024, 4096
local ip = arg[1] or ""
do
  -- one spelling of an address: four numbers to 255, none with a leading zero
  local o = { ip:match("^(%d%d?%d?)%.(%d%d?%d?)%.(%d%d?%d?)%.(%d%d?%d?)$") }
  if #o ~= 4 then os.exit(1) end
  for _, v in ipairs(o) do if tonumber(v) > 255 or (#v > 1 and v:sub(1, 1) == "0") then os.exit(1) end end
end
local ports = {}
for i = 2, 3 do
  local p = tonumber(arg[i] or "")
  if p and p >= 1 and p <= 65535 and p == math.floor(p) then ports[#ports + 1] = p end
end
if #ports == 0 then os.exit(1) end
local function now() local s, us = nixio.gettimeofday(); return s + us / 1e6 end

local function ask(port)
  local s = nixio.socket("inet", "stream"); if not s then return nil end
  s:setblocking(false)
  local ok, code = s:connect(ip, port)
  if not ok and code ~= nixio.const.EINPROGRESS then s:close(); return nil end
  if not ok then
    local r = nixio.poll({ { fd = s, events = nixio.poll_flags("out") } }, WAIT * 1000)
    if not r or r < 1 then s:close(); return nil end
    local err = s:getopt("socket", "error")
    if err and err ~= 0 then s:close(); return nil end
  end
  -- HTTP/1.0: the answer is not chunked and the connection closes after it. The Host is the
  -- address asked: the other node answers only a caller that names it by its own LAN address.
  s:send("GET /api/x?op=hello HTTP/1.0\r\nHost: " .. ip .. ":" .. port .. "\r\nUser-Agent: lookout\r\nAccept: application/json\r\nConnection: close\r\n\r\n")
  local buf, deadline = "", now() + WAIT
  while #buf < HEAD + BODY and now() < deadline do
    local r = nixio.poll({ { fd = s, events = nixio.poll_flags("in") } }, 200)
    if r and r > 0 then
      local d = s:recv(HEAD + BODY - #buf)
      if not d or d == "" then break end
      buf = buf .. d
    end
  end
  s:close()
  local head, body = buf:match("^(.-)\r\n\r\n(.*)$")
  if not head or #head > HEAD then return nil end
  if not head:match("^HTTP/1%.[01] 200[ \r]") then return nil end   -- anything else, a redirect too, is "no"
  return body:sub(1, BODY)
end

for _, port in ipairs(ports) do
  local body = ask(port)
  if body then io.write(string.format("%d", port), "\n", body); os.exit(0) end
end
os.exit(2)
