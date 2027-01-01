-- probes/dns_dnsmasq: the dnsmasq query log, written by dnsmasq with log-queries: the
-- `logfile` UCI gives it when the dns_setup probe (dnsmasq_uci) reports one, else <run>/dns.log
-- (a vendor module may keep the dnsmasq config pointing at that).
-- Probe interface (plan section 4):
--   dns_p:poll()        -> { events newer than the last call }; trims the log past 512 kB
--   dns_p:seed()        -> { every event in the log as it is now } (startup: learn names
--                          without counting); the next poll() starts after them
--   dns_p:status()      -> { logging, source = "dnsmasq", covers_all_clients, note }
--   dns_p:setup(on)     -> nil, "manual", true   (never restarts dnsmasq on its own; phase 5/7)
-- An event: { ts, kind, client, name, qtype, value, id, cached }
--   kind   query | answer | cname | blocked | failed | forwarded | other
--          answer/cname/failed come from "reply" and "cached" lines (cached = true for the
--          latter); "other" is any line that ends a CNAME chain without meaning anything else
--   name   lower-case for query/blocked; as logged for answers (dnsstate lower-cases)
-- Plain functions:
--   init(cfg, path); read(off) -> text, new offset, size; trim(); each_line(fn) -> end offset;
--   logging() -> is there a log; parse_line(line) -> event or nil
local sys = require "lookout.sys"

local M = { DOMAIN = "dns", SRC = "dnsmasq" }
local LOG
function M.init(cfg, path) LOG = path or (cfg.run_dir .. "/dns.log"); M.PATH = LOG end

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

function M.logging()
  local f = sys.open(LOG, "r")
  if not f then return false end
  f:close()
  return true
end

-- both dnsmasq line formats: plain log-queries, and log-queries=extra ("<serial> <client>/<port> ...")
-- Preserves (txid, client, sport) on query, forwarded, reply, and cached lines so interleaved transactions never collide!
function M.parse_line(line)
  local txid, cip, sport = line:match("dnsmasq%[%d+%]:%s*(%d+)%s+([%x%.:]+)/(%d+)%s+")
  if not txid then
    txid, cip, sport = line:match(":%s*(%d+)%s+([%x%.:]+)/(%d+)%s+")
  end
  local id_n = txid and tonumber(txid) or nil
  local qt, dom, ip = line:match("query%[(%w+)%]%s+(%S+)%s+from%s+(%S+)")
  if qt then
    return { kind = "query", qtype = qt, name = dom:lower(), client = ip or cip, id = id_n, sport = sport }
  end
  if line:find("query[", 1, true) then return { kind = "other", id = id_n, client = cip, sport = sport } end
  local bd = line:match("adblock%.hosts%s+(%S+)%s+is%s+0%.0%.0%.0")
  if bd then return { kind = "blocked", name = bd:lower(), value = "0.0.0.0", id = id_n, client = cip, sport = sport } end
  local k, d2, ans = line:match("%s(%a+)%s+(%S+)%s+is%s+(%S+)")
  if k == "reply" or k == "cached" then
    if ans == "NODATA" or ans == "NODATA-IPv4" or ans == "NODATA-IPv6" then
      return { kind = "nodata", name = d2:lower(), value = ans, cached = k == "cached", id = id_n, client = cip, sport = sport }
    end
    if ans == "NXDOMAIN" then
      return { kind = "nxdomain", name = d2:lower(), value = ans, cached = k == "cached", id = id_n, client = cip, sport = sport }
    end
    local kind = (ans == "SERVFAIL" or ans == "REFUSED") and "failed" or ans == "<CNAME>" and "cname" or "answer"
    return { kind = kind, name = d2, value = ans, cached = k == "cached", id = id_n, client = cip, sport = sport }
  end
  if line:find(" forwarded ", 1, true) then return { kind = "forwarded", id = id_n, client = cip, sport = sport } end
  return { kind = "other", id = id_n, client = cip, sport = sport }
end

------------------------------------------------------------------ probe interface
local P = {}
P.__index = P
local ACTIVITY_CONFIG_TTL = 120

-- usable with a query log, or when dnsmasq is installed (logging can be turned on: degraded)
-- the query log: where UCI tells dnsmasq to write it (dns_setup probe, dnsmasq_uci), else
-- <run>/dns.log (vendor firmware: a profile module keeps dnsmasq pointed there)
local function log_of(ctx)
  local ds = ctx.probes and ctx.probes.dns_setup
  if ds and ds.log_path then local ok, p = pcall(ds.log_path, ds); if ok and type(p) == "string" and p ~= "" then return p end end
  return (ctx.cfg.run_dir or "/tmp/lookout") .. "/dns.log"
end
M.log_of = log_of

function M.detect(ctx)
  local log = log_of(ctx)
  local f = sys.open(log, "r")
  if f then f:close(); return 10, "logging" end
  if sys.exists("/usr/sbin/dnsmasq") or sys.exists("/etc/init.d/dnsmasq") then return 5, "logging_off" end
  return 0, "no_dnsmasq"
end

function M.new(ctx) M.init(ctx.cfg, log_of(ctx)); return setmetatable({ cfg = ctx.cfg, dns_setup = ctx.probes and ctx.probes.dns_setup, off = 0 }, P) end

function P:activity()
  if not self.dns_setup or not self.dns_setup.instances then return nil end
  local now = sys.time()
  if not self.activity_checked or now < self.activity_checked or now - self.activity_checked >= ACTIVITY_CONFIG_TTL then
    local instances = self.dns_setup:instances()
    local i = instances[1]
    self.activity_supported = #instances == 1 and i.port ~= 0 and i.logqueries and i.logfile == LOG
    self.activity_checked = now
  end
  if not self.activity_supported then return nil end
  local m = sys.ubus("dnsmasq", "metrics")
  if type(m) ~= "table" or type(m.dns_queries_forwarded) ~= "number" or type(m.dns_local_answered) ~= "number" then return nil end
  return m.dns_queries_forwarded + m.dns_local_answered
end

local function events(text, out, now)
  for line in text:gmatch("[^\n]+") do
    local e = M.parse_line(line)
    e.ts = now
    out[#out + 1] = e
  end
  return out
end

function P:poll()
  local data, off, size = M.read(self.off)
  if not data then return {} end
  self.off = off
  local out = events(data, {}, sys.time())
  if size > 524288 then M.trim(); self.off = 0 end   -- keep the log small; dnsmasq appends with O_APPEND
  return out
end

function P:seed()
  local out, now = {}, sys.time()
  local off = M.each_line(function(line) local e = M.parse_line(line); e.ts = now; out[#out + 1] = e end)
  if off then self.off = off end
  return out
end

function P:status()
  local on = M.logging()
  return { logging = on, source = "dnsmasq", covers_all_clients = nil, note = not on and "logging_off" or nil }
end

function P:setup() return nil, "manual", true end

return M
