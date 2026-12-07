#!/usr/bin/lua
-- Runs the doctor the way lookoutd.lua does at start-up and prints the report as JSON (or as
-- text with LOOKOUT_DOCTOR_TEXT=1). Used by the tests with LOOKOUT_REPLAY=<fixture>; phase 6's
-- `lookout doctor` CLI does the same against the live system.
--   LOOKOUT_REPLAY=tests/fixtures/airtel LOOKOUT_BASE=/tmp/x/base LOOKOUT_RUN=/tmp/x/run lua tests/harness/doctor.lua
local ROOT = (debug.getinfo(1, "S").source:match("^@(.*)/tests/harness/doctor%.lua$")) or "."
package.path = ROOT .. "/router/lib/?.lua;" .. package.path
local sys = require "lookout.sys"
local base = (sys.getenv("LOOKOUT_BASE") or (ROOT .. "/router")):gsub("/+$", "")
local run = sys.getenv("LOOKOUT_RUN")
sys.setup({ own = { BASE = base, RUN = run } })
local cfg = require("lookout.config").load({ base = base })
if cfg.run_dir ~= run then sys.add_own("RUN", cfg.run_dir) end
if cfg.data_dir:sub(1, #base + 1) ~= base .. "/" then sys.add_own("DATA", cfg.data_dir) end
local VENDOR = {}
for _, m in ipairs(cfg.vendor or {}) do local ok, v = pcall(require, m); if ok and type(v) == "table" then VENDOR[#VENDOR + 1] = v end end
local function vcall(fn, ...) for _, v in ipairs(VENDOR) do if v[fn] then local a, b = v[fn](...); if a ~= nil then return a, b end end end end
local D = require "lookout.doctor"
local rep = D.run({ cfg = cfg, vcall = vcall, vendor = VENDOR, base = base, scriptenv = "", probes = {} })
if sys.getenv("LOOKOUT_DOCTOR_TEXT") == "1" then io.write(D.text(rep))
else io.write(sys.json.stringify(rep)) end
