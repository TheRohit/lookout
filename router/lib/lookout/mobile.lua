-- Pair a phone with read-only access to GET op=state. The web user owns one
-- signing key across reboots. Replacing it invalidates every invitation and
-- phone immediately, without keeping a growing list of clients on flash.
local sys = require "lookout.sys"
local random = require("lookout.setupcode").hex
local sha = require "lookout.sync.sha256"
local edge = require "lookout.edge"
local M = {}

local function private_dir(path, create)
  -- No writes to replacement storage when a USB stick is missing. The parent
  -- must be managed by the router, never a symlink or a shared writable path.
  if sys.rd(path) ~= path then return false end
  local parent = sys.lstat(path:match("^(.*)/[^/]+$"))
  if not parent or parent.type ~= "dir" or (parent.uid ~= 0 and parent.uid ~= sys.getuid())
     or parent.modestr:sub(5, 5) == "w" or parent.modestr:sub(8, 8) == "w" then return false end
  local st = sys.lstat(path)
  if not st and create then sys.mkdir_private(path); st = sys.lstat(path) end
  return st and st.type == "dir" and st.modestr == "rwx------" and st.uid == sys.getuid()
end

local function private_file(st)
  return st and st.type == "reg" and st.nlink == 1 and st.uid == sys.getuid() and st.modestr == "rw-------"
end

local function signer(dir, create)
  if not private_dir(dir, create) then return nil end
  local file = dir .. "/signing-key"
  local st = sys.lstat(file)
  if not st and create then
    local key = random(32)
    if not key then return nil end
    -- The first two invites can arrive in parallel from separate CGI processes.
    sys.writef_private(file, key, true)
    st = sys.lstat(file)
  end
  if not private_file(st) or st.size ~= 64 then return nil end
  local key = sys.readf(file)
  if key and #key == 64 and key:match("^%x+$") then return key end
end

local function failure() return "503 Service Unavailable", { error = "storage" } end
local function invalid() return "401 Unauthorized", { error = "code" } end

-- Include the current dashboard key in both MACs. Changing it invalidates
-- credentials too. No QR code or phone token can be used as a dashboard key.
local function signature(secret, key, id)
  return sha.hmac_hex(secret, "state:" .. id .. ":" .. key)
end
function M.valid(dir, key, token)
  if key == "" or type(token) ~= "string" or #token ~= 99 then return false end
  local id, tag = token:match("^m%.(%x+)%.(%x+)$")
  if not id or #id ~= 32 or #tag ~= 64 then return false end
  local secret = signer(dir, false)
  return secret and edge.same(tag, signature(secret, key, id))
end

local function invitation(run, secret, key, code)
  return run .. "/websetup/mobile-" .. sha.hmac_hex(secret, "invite:" .. code .. ":" .. key)
end

function M.invite(dir, run, key)
  local secret = signer(dir, true)
  local ws = run .. "/websetup"
  if not secret or not private_dir(ws, true) then return failure() end
  local now = sys.time()
  for _, name in ipairs(sys.ls(ws)) do
    if name:match("^mobile%-%x+$") then
      local path = ws .. "/" .. name
      local st = sys.lstat(path)
      if private_file(st) and (now < st.mtime or now - st.mtime >= 60) then sys.remove(path) end
    end
  end
  local code = random(16)
  if not code or not sys.writef_private(invitation(run, secret, key, code), "", true) then return failure() end
  return "200 OK", { code = code }
end

function M.pair(dir, run, key, code)
  if key == "" or type(code) ~= "string" or #code ~= 32 or not code:match("^%x+$") then return invalid() end
  local secret = signer(dir, false)
  if not secret or not private_dir(run .. "/websetup", false) then return invalid() end
  local path = invitation(run, secret, key, code)
  local st = sys.lstat(path)
  -- Only the caller whose unlink succeeds may issue a token. Keep the same
  -- signer through this transaction so racing revocation cannot be bypassed.
  if not private_file(st) or not sys.remove(path) then return invalid() end
  local age = sys.time() - st.mtime
  if age < 0 or age >= 60 then return invalid() end
  local id = random(16)
  if not id then return failure() end
  return "200 OK", { key = "m." .. id .. "." .. signature(secret, key, id) }
end

function M.revoke(dir)
  if not private_dir(dir, true) then return failure() end
  local key = random(32)
  if not key or not sys.writef_private(dir .. "/signing-key", key) then return failure() end
  return "200 OK", { ok = true }
end

return M
