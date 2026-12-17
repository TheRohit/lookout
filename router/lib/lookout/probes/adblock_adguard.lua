-- probes/adblock_adguard: AdGuard Home as the ad blocker, read-only (owner's decision, plan 8.5
-- and 18.1 #5: the dashboard card shows its state and links to AdGuard; driving AdGuard through
-- its API is left for later). Status from GET /control/status and /control/filtering/status.
-- Probe interface (plan section 4):
--   ab_p:status() -> { on, count, updated, busy = false, msg, allow = {}, managed = false, link }
--   ab_p:set(on) ab_p:update() ab_p:allow(domain, yes): through AdGuard's API when lookout installed
--     it (cfg.adguard_managed); otherwise nil, "read_only" and ab_p.read_only = true (api.lua
--     answers 400 instead of acting)
-- detect():
--   90 the DNS probe is AdGuard (it answers the lookups, so it is the blocker)
--   20 AdGuard Home answers but the DNS source is something else (it filters behind dnsmasq:
--      a second, hosts-file blocker in front of it would only confuse the counts)
--    0 no AdGuard Home ("no_adguard")
local A = require "lookout.probes.adguard"
local sys = require "lookout.sys"

local M = { DOMAIN = "adblock", SRC = "adguard" }
local P = {}
P.__index = P

function M.detect(ctx)
  local dns = ctx.probes and ctx.probes.dns
  if dns and dns.SRC == "adguard" then return 90, "adguard" end
  local st = A.status(ctx.cfg or {})
  if st then return 20, "adguard_present" end
  return 0, "no_adguard"
end

-- read-only unless lookout installed this AdGuard Home (cfg.adguard_managed)
function M.new(ctx) local cfg = ctx.cfg or {}; return setmetatable({ cfg = cfg, read_only = cfg.adguard_managed ~= true }, P) end

-- the address a browser on the LAN can open (127.0.0.1 means the router itself)
function M.link(cfg)
  local url = A.conf(cfg).url
  local host = url:match("^https?://([^/:]+)")
  if (host == "127.0.0.1" or host == "localhost") and cfg.lan_ip then url = url:gsub("^(https?://)[^/:]+", "%1" .. cfg.lan_ip, 1) end
  return url
end

-- the memory of the AdGuard Home lookout installed (on this router). Its pid is kept, checked by
-- name, and looked up again (at most once a minute) when it restarts
local function rss_kb(self)
  if self.read_only then return nil end
  for _ = 1, 2 do
    local st = self.pid and sys.readf("/proc/" .. self.pid .. "/status") or ""
    local kb = st:match("^Name:%s*AdGuardHome") and tonumber(st:match("VmRSS:%s*(%d+)") or "")
    if kb then return kb end
    local now = sys.now()
    if self.pid_at and now - self.pid_at < 60 then return nil end
    self.pid_at = now
    self.pid = (sys.sh("pidof AdGuardHome") or ""):match("^%s*(%d+)")
    if not self.pid then return nil end
  end
end

function P:status()
  local st, why = A.status(self.cfg)
  local link = M.link(self.cfg)
  local mine = not self.read_only
  if not st then return { on = false, managed = mine, engine = "adguard", allow = {}, busy = false, msg = "AdGuard Home is not answering (" .. tostring(why) .. ").", link = link } end
  local f = A.get(self.cfg, "/control/filtering/status")
  local s = A.filtering(f)
  local kb = rss_kb(self)
  return { on = st.protection_enabled ~= false and s.on, count = f and s.count or nil, updated = s.updated, busy = false,
           msg = nil, allow = s.allow, managed = mine, engine = "adguard", lists = s.lists, link = link,
           -- the list lookout added before 0.9.10 on top of AdGuard's own (adguard_setup EXTRA)
           extra_list = mine and s.urls and s.urls[require("lookout.adguard_setup").EXTRA.url] or nil,
           rss_bytes = kb and kb * 1024 or nil }
end

-- AdGuard Home lookout installed: protection on or off, the lists refreshed, a domain allowed
function P:set(on)
  if self.read_only then return nil, "read_only" end
  A.reset()
  local ok, why = A.send(self.cfg, "POST", "/control/protection", { enabled = on == true })
  if not ok then return nil, "adguard_" .. tostring(why) end
  return true
end
function P:update()
  if self.read_only then return nil, "read_only" end
  local f = A.get(self.cfg, "/control/filtering/status")
  if not f then return nil, "adguard_unverified" end
  if not require("lookout.adguard_filters").can_refresh(f.filters) then return nil, "adguard_private" end
  local reply = A.send(self.cfg, "POST", "/control/filtering/refresh", { whitelist = false }, 2)
  local ok, result = pcall(sys.json.parse, reply or "")
  if not ok or type(result) ~= "table" or type(result.updated) ~= "number" or result.updated <= 0 then
    return nil, "adguard_unverified"
  end
  return true
end
function P:allow(d, yes)
  if self.read_only then return nil, "read_only" end
  d = tostring(d or ""):lower():gsub("^%s+", ""):gsub("%s+$", "")
  if #d > 253 or not d:match("^[a-z0-9][a-z0-9%.%-_]*$") then return nil, "domain" end
  local f, why = A.get(self.cfg, "/control/filtering/status")
  if not f then return nil, "adguard_" .. tostring(why) end
  local plan, unchanged = require("lookout.adguard_filters").allow_plan(d, yes ~= false, f)
  if not plan then return nil, unchanged end
  if not unchanged(A.get(self.cfg, "/control/filtering/status")) then return nil, "adguard_stale" end
  local ok = A.send(self.cfg, "POST", plan.path, plan.body)
  if not ok then return nil, "adguard_unverified" end
  local fresh = A.get(self.cfg, "/control/filtering/status")
  if not fresh or type(fresh.user_rules) ~= "table" or not plan.verify({rules=fresh.user_rules}) then
    return nil, "adguard_unverified"
  end
  return true
end

return M
