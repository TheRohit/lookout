-- probes/flows_procfs: connections from /proc/net/nf_conntrack.
-- Phase 2 shape; phase 3 turns it into flows_p:scan(fn) / flows_p:limits() (plan section 4).
--   each(fn)       calls fn(proto, src, dst, sport, dport, bytes) for every entry that has an
--                  address pair (strings as printed, bytes = both directions); returns the number
--                  of lines, or nil when the file can't be read
--   max()          nf_conntrack_max, 0 if unknown
--   parse(line)    -> proto, src, dst, sport, dport, bytes  (src nil when the line has none)
local sys = require "lookout.sys"
local readf = sys.readf

local M = { PATH = "/proc/net/nf_conntrack" }

function M.parse(line)
  local proto = line:match("^%S+%s+%d+%s+(%a+)")
  local src, dst = line:match("src=(%S+) dst=(%S+)")
  if not src then return proto end
  local b1, b2 = line:match("bytes=(%d+).-bytes=(%d+)")
  return proto, src, dst, line:match("sport=(%d+)"), line:match("dport=(%d+)"), (tonumber(b1) or 0) + (tonumber(b2) or 0)
end

function M.each(fn)
  local f = sys.open(M.PATH, "r"); if not f then return nil end
  local n = 0
  for line in f:lines() do
    n = n + 1
    local proto, src, dst, sport, dport, bytes = M.parse(line)
    if src then fn(proto, src, dst, sport, dport, bytes) end
  end
  f:close()
  return n
end

function M.max() return tonumber(readf("/proc/sys/net/netfilter/nf_conntrack_max") or "") or 0 end

return M
