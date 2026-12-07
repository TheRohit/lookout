-- probes/dns_dnsmasq: the dnsmasq query log (<run>/dns.log, written by dnsmasq with log-queries).
-- Phase 2 shape: raw text; analytics/dnsstate.lua parses the lines. Phase 3 turns this into
-- dns_p:poll() returning events (plan section 4) and moves the line parsing here.
--   init(cfg)
--   read(off)       -> text, new offset, file size: up to 256 kB from `off` (from 0 if the
--                      file shrank); nil if there is no log
--   trim()          empty the log (dnsmasq appends with O_APPEND, so it carries on)
--   each_line(fn)   fn(line) for the whole log; returns the end offset, nil if no log
--   logging()       is there a log at all
local sys = require "lookout.sys"

local M = {}
local LOG
function M.init(cfg) LOG = cfg.run_dir .. "/dns.log"; M.PATH = LOG end

function M.read(off)
  local f = sys.open(LOG, "r"); if not f then return nil end
  local size = f:seek("end")
  if size < off then off = 0 end
  f:seek("set", off)
  local data = f:read(262144) or ""
  off = f:seek(); f:close()
  return data, off, size
end

function M.trim() local w = sys.open(LOG, "w"); if w then w:close() end end

function M.each_line(fn)
  local f = sys.open(LOG, "r"); if not f then return nil end
  for line in f:lines() do fn(line) end
  local off = f:seek(); f:close()
  return off
end

function M.logging() return sys.open(LOG, "r") ~= nil end

return M
