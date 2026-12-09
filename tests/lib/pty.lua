-- An interactive shell on a terminal, for text pasted the way an owner pastes it over SSH: the
-- whole text written at once into the terminal of a `busybox ash -i`, whose line editor reads it
-- (OpenWrt builds it with FEATURE_EDITING_MAX_LEN=512: each line it reads keeps 511 characters).
-- nixio has no openpt, so a one-line ucode call (fs ioctl) unlocks the pseudo-terminal and says
-- its number; nixio does the rest. Linux only.
--   paste(text, o) -> transcript | nil, why     o = { secs = 15, env = { NAME = value } }
--   The transcript is everything the terminal showed (\r removed), the shell's echo included.
--   The shell ends when it reads `exit` (put it at the end of the text) or after secs, killed.
local nixio = require "nixio"
nixio.fs = require "nixio.fs"
require "nixio.util"
local M = {}

local UNLOCK = [[import * as fs from "fs"; let f = fs.fdopen(int(ARGV[0]), "r+");
f.ioctl(fs.IOC_DIR_WRITE, ord("T"), 0x31, "\u0000\u0000\u0000\u0000");
let b = f.ioctl(fs.IOC_DIR_READ, ord("T"), 0x30, 4);
print(type(b) == "string" ? ord(b, 0) + ord(b, 1) * 256 : "");]]

local function sleep(s) nixio.nanosleep(math.floor(s), math.floor((s % 1) * 1e9)) end

function M.available()
  if not nixio.fs.stat("/dev/ptmx") then return nil, "no /dev/ptmx" end
  if os.execute("command -v ucode >/dev/null 2>&1") ~= 0 then return nil, "no ucode" end
  if os.execute("busybox ash -c : >/dev/null 2>&1") ~= 0 then return nil, "no busybox ash" end
  return true
end

local function openpt()
  local m = nixio.open("/dev/ptmx", "r+")
  if not m then return nil, "cannot open /dev/ptmx" end
  local p = io.popen("ucode -e '" .. UNLOCK:gsub("\n", " ") .. "' " .. m:fileno() .. " 2>&1")
  local out = p:read("*a"); p:close()
  local n = tonumber(out:match("^(%d+)%s*$"))
  if not n then m:close(); return nil, "cannot unlock the terminal: " .. out end
  return m, "/dev/pts/" .. n
end

function M.paste(text, o)
  o = o or {}
  local m, path = openpt()
  if not m then return nil, path end
  local pid = nixio.fork()
  if pid == 0 then
    nixio.setsid()
    local s = nixio.open(path, "r+")
    if not s then os.exit(111) end
    nixio.dup(s, nixio.stdin); nixio.dup(s, nixio.stdout); nixio.dup(s, nixio.stderr)
    m:close(); s:close()
    local env = { HOME = "/root", PATH = "/usr/sbin:/usr/bin:/sbin:/bin", TERM = "xterm", PS1 = "root@ap:~# " }
    for k, v in pairs(o.env or {}) do env[k] = v end
    -- through env -i: nixio.exece's environment table does not reach the shell whole
    local args = { "env", "-i" }
    for k, v in pairs(env) do args[#args + 1] = k .. "=" .. v end
    args[#args + 1] = "/bin/busybox"; args[#args + 1] = "ash"; args[#args + 1] = "-i"
    nixio.exec("/bin/busybox", unpack(args))
    os.exit(112)
  end
  sleep(0.3)                                      -- the shell up and its line editor waiting
  m:setblocking(false)
  local sent, buf, t0 = 1, {}, nixio.gettimeofday()
  while nixio.gettimeofday() - t0 < (o.secs or 15) do
    if sent <= #text then
      local n = m:write(text, sent - 1)            -- as fast as the terminal takes it, like a paste
      if n and n > 0 then sent = sent + n end
    end
    local r = nixio.poll({ { fd = m, events = nixio.poll_flags("in") } }, 100)
    if r and r > 0 then
      local d = m:read(4096)
      if d == nil or d == "" then
        if sent > #text then break end           -- EIO once the shell has gone: its terminal is closed
      else buf[#buf + 1] = d end
    end
    local done = nixio.waitpid(pid, "nohang")
    if done == pid then
      for _ = 1, 20 do local d = m:read(4096); if not d or d == "" then break end; buf[#buf + 1] = d end
      pid = nil; break
    end
  end
  if pid then nixio.kill(pid, 9); nixio.waitpid(pid) end
  m:close()
  return (table.concat(buf):gsub("\r", ""))
end

return M
