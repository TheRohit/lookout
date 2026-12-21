-- Read-only credential. Load on demand for the API, CLI or a full reset.
local sys = require "lookout.sys"
local M = {}
local WEB_USER = "lookout"
local function user_exists(user)
  return ("\n" .. (sys.readf("/etc/passwd") or "")):find("\n" .. user .. ":", 1, true) ~= nil
end

-- Keep the verifier outside history storage, including removable media and RAM snapshots.
function M.path(base)
  return (require("lookout.settings").where(base) == "uci" and "/etc/lookout" or base) .. "/mcp.sha256"
end

M.all = "status,devices,usage,wifi,activity,blocking,access,events"
function M.parse(csv)
  if type(csv) ~= "string" or #csv > #M.all then return end
  local p = {}
  for k in (csv .. ","):gmatch("([^,]*),") do
    if k == "" or p[k] or not ("," .. M.all .. ","):find("," .. k .. ",", 1, true) then return end
    p[k] = true
  end
  p.device, p.insights = p.devices, p.status
  return p
end
function M.load(path)
  local h, csv = (sys.readf_head(path, 160) or ""):match("^(%x+):([a-z,]+)$")
  if h and #h == 64 and M.parse(csv) then return h, csv end
end
function M.hash(token)
  local name = "lookout.sync.sha256"
  local loaded = package.loaded[name]
  local digest = require(name).hex(token)
  package.loaded[name] = loaded
  return digest
end
function M.check(path, auth)
  local hash, csv = M.load(path)
  if not hash then return false, "404 Not Found", "off" end
  local token = (auth or ""):match("^[Bb]earer (%x+)$")
  if token and #token == 32 and require("lookout.edge").same(M.hash(token), hash) then
    return true, nil, nil, M.parse(csv), hash
  end
  return false, "401 Unauthorized", "token"
end

-- Only a generation tag and times in tmpfs. A stale CGI completion cannot authenticate
-- or attribute a read to the next token. Contention may skip a simultaneous update.
local function stamp(run) return run .. "/mcp/read" end
function M.status(base, run)
  local h, csv = M.load(M.path(base))
  local t = { enabled = h ~= nil, groups = csv }
  if h then
    local tag, first, last, count = (sys.readf_head(stamp(run), 100) or ""):match("^(%x+) (%d+) (%d+) (%d+)$")
    if tag and tag == M.hash(h):sub(1,16) then t.first, t.last, t.count = tonumber(first), tonumber(last), tonumber(count) end
  end
  return t
end
function M.record(base, run, digest)
  -- OpenWrt keeps /tmp in RAM. Never put per-read stamps on custom flash storage.
  if run ~= "/tmp" and not run:match("^/tmp/") then
    local mount = require("lookout.store").mount_of(run, sys.readf_head("/proc/mounts", 32768))
    if not mount or (mount.fstype ~= "tmpfs" and mount.fstype ~= "ramfs") then return end
  end
  local path = stamp(run)
  if not sys.exists(run .. "/mcp") then sys.mkdir(run .. "/mcp") end
  local lock = sys.try_lock(path .. ".lock")
  if not lock then return end
  if digest == M.load(M.path(base)) then
    local tag, now = M.hash(digest):sub(1,16), sys.time()
    local first, count = (sys.readf_head(path, 100) or ""):match("^" .. tag .. " (%d+) %d+ (%d+)$")
    sys.writef_private(path, tag .. " " .. (first or now) .. " " .. now .. " " .. ((tonumber(count) or 0)+1))
  end
  lock:close()
end

local function change(base, run, a)
  local path = M.path(base)
  local h, groups = M.load(path)
  local op = a.op
  if op == "disable" then
    if sys.exists(path) and not sys.remove(path) then return nil, "write" end
    sys.remove(stamp(run))
    return true
  end
  if op == "enable" then
    if h then return nil, "enabled" end
    groups = a.groups or M.all
  elseif not h then return nil, "off"
  elseif op == "save" then groups = a.groups
  elseif op ~= "rotate" then return nil, "operation" end
  if op ~= "save" then h = a.digest end
  if not h or #h ~= 64 or not h:match("^%x+$") or not M.parse(groups) then return nil, "selection" end
  if op == "save" and select(2, M.load(path)) == groups then return true end
  if not sys.writef_private(path, h .. ":" .. groups) then return nil, "write" end
  if path == "/etc/lookout/mcp.sha256" and user_exists(WEB_USER) then
    local rc = sys.exec("chgrp " .. WEB_USER .. " " .. path .. " && chmod 640 " .. path)
    if rc ~= true and rc ~= 0 then sys.remove(path); return nil, "permissions" end
  end
  if op ~= "save" then sys.remove(stamp(run)) end
  return true
end
-- Serialize owner actions so a concurrent selection save cannot restore a revoked token.
function M.change(base, run, a)
  local lock = sys.try_lock(run .. "/mcp-settings.lock")
  if not lock then return nil, "busy" end
  local ok, why = change(base, run, a)
  lock:close()
  return ok, why
end
return M
