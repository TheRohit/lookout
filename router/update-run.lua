#!/usr/bin/lua
-- update-run.lua <id>: one "Update now" (lib/lookout/update_install.lua), started by the
-- update_install action as a procd service of its own (lookout-update) or, without procd, in a
-- session of its own. Runs as root. Reports progress in <run>/update/job-<id>.json and exits.
-- Environment: LOOKOUT_BASE, LOOKOUT_RUN.
--
-- The install replaces the files under LOOKOUT_BASE while this runs. Lua compiled this file
-- whole before running it, and every module it needs is loaded below, before anything changes.
do
  local here = (arg and arg[0] or ""):match("^(.*)/[^/]*$") or "."
  package.path = here .. "/lib/?.lua;" .. package.path
end
local sys = require "lookout.sys"
local id = arg and arg[1]
local base = (sys.getenv("LOOKOUT_BASE") or ((arg and arg[0] or ""):match("^(.*)/[^/]*$")) or "."):gsub("/+$", "")
local cfg = require("lookout.config").load({ base = base })
local C = require "lookout.remote.common"
local JOBS = require "lookout.jobs"
local UI = require "lookout.update_install"
require "lookout.fetch"
local E = C.env({ sys = sys, cfg = cfg, base = base, run = sys.getenv("LOOKOUT_RUN") or cfg.run_dir })
if not JOBS.validid(id) then io.stderr:write("update-run: bad id\n"); os.exit(2) end
local ok, err = pcall(UI.run, E, id)
if not ok then
  -- a bug: record it on the job so the page does not wait forever, and leave lookout running
  local S = UI.store(E)
  local j = S:read(id)
  if j and not j.done then S:finish(j, false, "failed", { reason = tostring(err):sub(1, 200) }, true) end
  if sys.exists("/etc/init.d/lookout") then sys.exec("/etc/init.d/lookout start >/dev/null 2>&1")
  elseif sys.exists(base .. "/start.sh") then sys.exec("'" .. base .. "/start.sh' >/dev/null 2>&1") end
  os.exit(1)
end
