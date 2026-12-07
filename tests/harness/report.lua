#!/usr/bin/lua
-- Builds the router report (`lookout doctor --report`) in replay and prints it as JSON:
--   LOOKOUT_REPLAY=<fixture> LOOKOUT_BASE=<dir> LOOKOUT_RUN=<dir> [LOOKOUT_NO_REDACT=1] lua tests/harness/report.lua
-- The same steps as cli.lua's doctor --report: record, load config, run the doctor, build.
local ROOT = (debug.getinfo(1, "S").source:match("^@(.*)/tests/harness/report%.lua$")) or "."
package.path = ROOT .. "/router/lib/?.lua;" .. package.path
local sys = require "lookout.sys"
local base = (sys.getenv("LOOKOUT_BASE") or (ROOT .. "/router")):gsub("/+$", "")
local run = sys.getenv("LOOKOUT_RUN")
sys.setup({ own = { BASE = base, RUN = run } })
local REP = require "lookout.report"
local rec = REP.record(sys, { base = base })
local cfg = require("lookout.config").load({ base = base })
if cfg.run_dir ~= run then sys.add_own("RUN", cfg.run_dir) end
if cfg.data_dir:sub(1, #base + 1) ~= base .. "/" then sys.add_own("DATA", cfg.data_dir) end
rec.own({ run = cfg.run_dir, data = cfg.data_dir }); rec.skip(cfg.P and cfg.P.report_skip)
local rep = require("lookout.runtime").open(base, { cfg = cfg }):doctor()
rec.stop()
local doc = REP.build(rec, rep, { version = "test", date = "2026-12-07", redact = sys.getenv("LOOKOUT_NO_REDACT") ~= "1" })
io.write(sys.json.stringify(doc))
