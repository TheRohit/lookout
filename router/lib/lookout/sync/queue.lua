-- sync/queue: rows for the cloud database (Turso). Buffered in RAM, written as SQL batches to
-- <run dir>/q every hour (sooner past 2000 rows); turso-send.sh pushes them. Off unless
-- <data>/turso.env exists. (Plan section 17.5 generalises this into sinks; phase 11.)
-- Public:
--   init(L)                 decide SYNC, make the queue dir
--   SYNC, QDIR              on/off, queue dir (set by init)
--   uprow(table, ...)       buffer one row
--   pending()               rows buffered in RAM
--   spill()                 RAM -> queue file (no network)
--   flush()                 spill, then start turso-send.sh in the background
--   layout()                1 or 2: the cloud table layout this router writes (sync/libsql.lua;
--                           <data>/turso.layout, read at every spill). Layout 2 adds the router
--                           column (cfg.router_id) to every row and keys devices/router by it.
local sys = require "lookout.sys"
local json = sys.json
local now, readf, writef = sys.now, sys.readf, sys.writef

local M = {}
local SYNC, QDIR, BASE, SCRIPTENV, CFG, LAST
function M.init(L)
  local cfg = L.cfg
  CFG, LAST = cfg, 1   -- LAST: queued files from before a restart may still be layout 1
  BASE, SCRIPTENV = cfg.base, L.SCRIPTENV
  SYNC = (not cfg.oneshot or cfg.synctest) and readf(cfg.data_dir .. "/turso.env") ~= nil
  QDIR = cfg.run_dir .. "/q"
  if SYNC then sys.exec("mkdir -p " .. QDIR) end
  M.SYNC, M.QDIR = SYNC, QDIR
end
local UP = { dns = {}, flows = {}, traffic = {}, events = {}, router = {}, devices = {} }
local UPN = 0
local COLS = { dns = "ts,mac,ip,domain,app", flows = "ts,mac,ip,dst,proto,port,bytes", traffic = "ts,mac,down,up,sig",
               events = "ts,mac,kind,text", router = "ts,wan_rx,wan_tx,cpu,mem,conns,clients", devices = "mac,name,host,ip,first_seen,last_seen" }
local function sq(v)
  if v == nil then return "NULL" end
  if type(v) == "number" and (v ~= v or v == math.huge or v == -math.huge) then return "NULL" end
  if type(v) == "number" then return (v == math.floor(v)) and string.format("%.0f", v) or string.format("%.2f", v) end
  if type(v) == "boolean" then return v and "1" or "0" end
  return "'" .. tostring(v):gsub("'", "''"):gsub("[%z\1-\31]", "") .. "'"
end
local function uprow(tbl, ...)
  if not SYNC then return end
  local a = { ... }; local n = select("#", ...)
  local t = {}; for i = 1, n do t[i] = sq(a[i]) end
  local b = UP[tbl]; b[#b + 1] = "(" .. table.concat(t, ",") .. ")"; UPN = UPN + 1
end
local function qsize()
  local n = 0; for _, f in ipairs(sys.ls(QDIR)) do local st = sys.stat(QDIR .. "/" .. f); n = n + (st and st.size or 0) end; return n
end
function M.layout() return require("lookout.sync.libsql").local_layout(CFG) end
-- spill: move rows from memory to a queue file in /tmp (no network)
local function spill()
  if not SYNC or UPN == 0 then return end
  local reqs = {}
  local v2 = M.layout() >= 2
  local rid = v2 and sq(require("lookout.ident").router_id(CFG)) or nil
  -- the layout changed under us (`lookout sync upgrade`, or turso-send.sh saw the database
  -- reject a layout 1 batch): batches still queued are rewritten so they are not rejected
  if v2 and LAST == 1 then require("lookout.sync.libsql").convert_queue(QDIR, require("lookout.ident").router_id(CFG)) end
  LAST = v2 and 2 or 1
  for tbl, rows in pairs(UP) do
    local i = 1
    while i <= #rows do
      local chunk = {}
      for j = i, math.min(#rows, i + 299) do chunk[#chunk + 1] = v2 and (rows[j]:sub(1, -2) .. "," .. rid .. ")") or rows[j] end
      local sql = "INSERT INTO " .. tbl .. "(" .. COLS[tbl] .. (v2 and ",router" or "") .. ") VALUES " .. table.concat(chunk, ",")
      local key = v2 and "router, " or ""
      if tbl == "devices" then sql = sql .. " ON CONFLICT(" .. key .. "mac) DO UPDATE SET name=excluded.name, host=excluded.host, ip=excluded.ip, last_seen=excluded.last_seen"
      elseif tbl == "router" then sql = sql .. " ON CONFLICT(" .. key .. "ts) DO NOTHING" end
      reqs[#reqs + 1] = { type = "execute", stmt = { sql = sql } }
      i = i + 300
    end
  end
  reqs[#reqs + 1] = { type = "close" }
  -- drop the oldest batches if the queue passes ~20 MB (long internet outage)
  if qsize() > 20e6 then
    local n = 0
    for _, f in ipairs(sys.ls(QDIR)) do if n < 5 and f:match("%.json$") then sys.remove(QDIR .. "/" .. f); n = n + 1 end end
  end
  writef(QDIR .. "/" .. string.format("%.0f", now() * 1000) .. ".json", json.stringify({ requests = reqs }))
  for k in pairs(UP) do UP[k] = {} end; UPN = 0
end
-- flush: spill, then upload every queued file
local function flush()
  if not SYNC then return end
  spill(); sys.exec(SCRIPTENV .. BASE .. "/turso-send.sh </dev/null >/dev/null 2>&1 &")
end
function M.pending() return UPN end
M.sq, M.uprow, M.spill, M.flush = sq, uprow, spill, flush

return M
