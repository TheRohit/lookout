#!/usr/bin/lua
-- Send one webhook sink's queued batches in the background (lookoutd starts it; one run per sink
-- at a time): `lua sink-send.lua <sink id>`. Reads the shared secret from the sink's token file
-- and signs each batch here (lib/lookout/sync/sink_webhook.lua), so the secret never appears on
-- a command line. Paths from LOOKOUT_BASE / LOOKOUT_RUN / LOOKOUT_DATA like the other helpers.
local HERE = (debug.getinfo(1, "S").source:match("^@(.*)/sink%-send%.lua$")) or "."
if not package.path:find(HERE .. "/lib/?.lua", 1, true) then package.path = HERE .. "/lib/?.lua;" .. package.path end
local sys = require "lookout.sys"
local id = arg and arg[1]
if not id or not id:match("^[%w_]+$") then io.stderr:write("usage: sink-send.lua <sink id>\n"); os.exit(2) end
local cfg = require("lookout.config").load({ base = os.getenv("LOOKOUT_BASE") or HERE, quick = true })
local SINKS = require "lookout.sync.sinks"
local s = SINKS.get(cfg, id)
if not s or s.type ~= "webhook" then os.exit(0) end
local W = require "lookout.sync.sink_webhook"
local o = W.new(s, { cfg = cfg, run = cfg.run_dir, data = cfg.data_dir, base = HERE, scriptenv = "",
                     persist = SINKS.settings(cfg).queue_persist })
local pid = tonumber(sys.readf(o.lock) or "")
if pid and sys.kill(pid, 0) then os.exit(0) end
sys.writef(o.lock, tostring(sys.getpid()))
local secret = SINKS.read_token(s)
if not secret then sys.writef(o.status_err, tostring(sys.time()) .. " no secret (" .. tostring(s.token_file) .. ")")
else W.send_dir(s, secret, o) end
sys.remove(o.lock)
