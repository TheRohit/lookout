-- ident: this router's id, the label of its rows in cloud sync (plan 6.2 `router_id`, 17.5).
-- From the config (UCI `lookout.main.router_id`, lookout.conf, or the profile: a vendor
-- profile may pin one, the id its existing Turso rows get in the layout 2 upgrade). When none
-- is set, a random 8-hex-digit id is made once and kept in /etc/lookout/router-id (package
-- installs; kept across sysupgrade) or <data_dir>/router-id (tarball installs).
-- Public: router_id(cfg) -> id;  valid(id) -> bool;  file(cfg) -> where a made id is kept;
--         node_id(cfg[, new]) -> this node's id for the other lookouts on the network (new: make
--         and keep a fresh one, when another box was heard giving this one);  node_file(cfg)
local sys = require "lookout.sys"

local M = {}

function M.valid(id) return type(id) == "string" and #id >= 1 and #id <= 64 and id:match("^[%w%._%-]+$") ~= nil end

function M.file(cfg)
  if sys.exists("/etc/config/lookout") or sys.stat("/etc/lookout") then return "/etc/lookout/router-id" end
  return cfg.data_dir .. "/router-id"
end

-- This node's id among the lookouts of one network (peers.lua: the hello). Random, 16 hex
-- digits, made once and kept next to the router id, so it survives restarts and upgrades. Not
-- a secret and not made from anything else: not the MAC, not the cloud label above (which a
-- profile may pin to the same value on every unit, and which the owner may have typed).
function M.node_file(cfg) return (M.file(cfg):gsub("router%-id$", "node-id")) end
function M.node_id(cfg, new)
  local f = M.node_file(cfg)
  local id = not new and (sys.readf(f) or ""):match("^%s*(%x+)%s*$")
  if not id or #id ~= 16 then
    id = ((sys.readf("/proc/sys/kernel/random/uuid") or ""):gsub("[^%x]", "")):sub(1, 16)
    if #id < 16 then id = string.format("%08x%08x", math.floor(sys.now() * 1000) % 4294967296, math.floor(sys.now() * 1e6) % 4294967296) end
    sys.writef(f, id .. "\n")
  end
  return id:lower()
end

function M.router_id(cfg)
  if M.valid(cfg.router_id) then return cfg.router_id end
  local f = M.file(cfg)
  local id = (sys.readf(f) or ""):match("^%s*([%w%._%-]+)")
  if not M.valid(id) then
    local r = sys.readf("/proc/sys/kernel/random/uuid") or ""
    id = r:gsub("[^%x]", ""):sub(1, 8)
    if #id < 8 then id = string.format("%08x", math.floor(sys.now() * 1000) % 4294967296) end
    sys.writef(f, id .. "\n")
  end
  cfg.router_id = id
  return id
end

return M
