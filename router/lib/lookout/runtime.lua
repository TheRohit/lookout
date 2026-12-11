-- runtime: what every entry point (lookoutd, api.lua, the CLI, `lookout setup`, the test
-- harnesses) needs once its configuration is loaded, built one way: the profile's vendor modules
-- and their hook dispatcher, the helper-script environment, the doctor, and the probe objects.
--
--   open(base, o) -> rt          o = { cfg (already loaded), quick (config.load quick mode) }
--   rt.base, rt.cfg
--   rt.vendor                    the profile's vendor modules (cfg.vendor), loaded
--   rt.vcall(fn, ...)            the first vendor hook fn that answers (not nil); nil when none does
--   rt.scriptenv                 "LOOKOUT_RUN=... LOOKOUT_DATA=... LOOKOUT_ABHOSTS=... " when the
--                                paths are not the defaults, for helper scripts (adblock.sh,
--                                turso-send.sh, the CLI)
--   rt:doctor(extra) -> report, probes   doctor.run with this runtime's vendor hooks; extra =
--                                { coverage } (analytics/coverage.lua state). The probes of the
--                                first run are kept: rt.probes
--   rt:probe(dom) -> probe       the probe object for a domain: the doctor's choice when it ran in
--                                this process, else <run>/doctor.json "probes", the profile pin,
--                                caps.FALLBACK; built with the probes it reads (DEPS) first
--   scriptenv(cfg, base) -> string
local sys = require "lookout.sys"
local M = {}

-- probes that read another domain's probe from ctx.probes when they are made (caps.select fills
-- ctx.probes in DOMAINS order, so these come first there too)
M.DEPS = { adblock = { "dns", "dns_setup" }, dns = { "dns_setup" }, ports = { "net" } }

function M.scriptenv(cfg, base)
  local run, data = cfg.run_dir or "/tmp/lookout", cfg.data_dir or (base .. "/data")
  local ab = cfg.adblock_hosts
  return (run ~= "/tmp/lookout" and ("LOOKOUT_RUN=" .. run .. " ") or "") .. (data ~= base .. "/data" and ("LOOKOUT_DATA=" .. data .. " ") or "") ..
         ((ab and ab ~= run .. "/adblock.hosts") and ("LOOKOUT_ABHOSTS=" .. ab .. " ") or "")
end

local R = {}
R.__index = R

function M.open(base, o)
  o = o or {}
  local cfg = o.cfg or require("lookout.config").load({ base = base, quick = o.quick })
  base = (base or cfg.base or "."):gsub("/+$", "")
  local vendor = {}
  for _, m in ipairs(cfg.vendor or {}) do local ok, v = pcall(require, m); if ok and type(v) == "table" then vendor[#vendor + 1] = v end end
  local rt = setmetatable({ base = base, cfg = cfg, vendor = vendor, scriptenv = M.scriptenv(cfg, base), built = {} }, R)
  function rt.vcall(fn, ...)
    for _, v in ipairs(vendor) do if v[fn] then local a, b = v[fn](...); if a ~= nil then return a, b end end end
  end
  return rt
end

function R:doctor(extra)
  local rep, probes = require("lookout.doctor").run({ cfg = self.cfg, sys = sys, vcall = self.vcall, vendor = self.vendor, base = self.base,
                                                      scriptenv = self.scriptenv, probes = {}, coverage = extra and extra.coverage })
  if not self.probes then self.probes = probes end
  return rep, probes
end

-- the module name for a domain when the doctor has not run here
local function chosen(self, dom)
  local CAPS = require "lookout.caps"
  local cfg = self.cfg
  if self.rep == nil then self.rep = sys.loadjson((cfg.run_dir or "/tmp/lookout") .. "/doctor.json", false) end
  local prof = cfg.P or require("lookout.config").profile(cfg.profile or "generic") or {}
  local rep = self.rep
  return (type(rep) == "table" and type(rep.probes) == "table" and rep.probes[dom]) or (prof.probes and prof.probes[dom]) or CAPS.FALLBACK[dom]
end

function R:probe(dom)
  if self.probes then return self.probes[dom] end
  if self.built[dom] ~= nil then return self.built[dom] or nil end
  self.built[dom] = false
  for _, d in ipairs(M.DEPS[dom] or {}) do self:probe(d) end
  local CAPS = require "lookout.caps"
  local name = chosen(self, dom)
  local mod = name and name ~= "none" and CAPS.load(name) or (CAPS.FALLBACK[dom] and CAPS.load(CAPS.FALLBACK[dom]))
  if not mod then return nil end
  local probes = {}
  for k, v in pairs(self.built) do if v then probes[k] = v end end
  local ctx = { cfg = self.cfg, base = self.base, scriptenv = self.scriptenv, probes = probes }
  local ok, obj = pcall(mod.new, ctx)
  if (not ok or type(obj) ~= "table") and CAPS.FALLBACK[dom] then mod = CAPS.load(CAPS.FALLBACK[dom]); ok, obj = pcall(mod.new, ctx) end
  if not ok or type(obj) ~= "table" then return nil end
  -- which module it is (caps.select stamps the same on the collector's probes): an action that
  -- runs in the request, as root, checks it (vpn/handlers.lua: nftables or not)
  obj.SRC, obj.DOMAIN = obj.SRC or mod.SRC, obj.DOMAIN or mod.DOMAIN
  self.built[dom] = obj
  return obj
end

return M
