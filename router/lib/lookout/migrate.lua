-- migrate: config versions (plan 16.8). `lookout.main.config_version` is an integer; STEPS[n]
-- brings a version n-1 config to version n. lookoutd runs run() at start (never in replay or
-- one-shot mode); the CLI runs it before `lookout setup`.
--
-- Version 1 (phase 7): setup exists. A config without a `config setup` section comes from an
-- install made before setup existed (a vendor tarball, an early package): it is marked
-- complete, so that install never sees the wizard, and keeps its key. A key that phase 6 left in
-- <data_dir>/key moves to server.key_file when the config names one (package installs).
--
-- A config newer than this code (a downgrade) is not rewritten: run() reports "newer" and
-- lookout runs with it as it is (lookoutd raises a health item).
--
-- Edits are made in place, one option at a time (uci set, or config.conf_set on lookout.conf),
-- so comments and everything else in the file stay. The old file is copied to the backup
-- directory first.
--
--   CURRENT                      the version this code writes
--   run(base, ctx) -> result     ctx = { data_dir, key_file, now, backup_dir }
--     result = { from, to, status = "current" | "migrated" | "newer" | "failed", notes = {}, why }
--   STEPS[n](edit, st, ctx, notes)   edit(sec, typ, opt, val) changes one option
local sys = require "lookout.sys"
local C = require "lookout.config"
local S = require "lookout.settings"
local M = {}

M.CURRENT = 1

M.STEPS = {
  [1] = function(edit, st, ctx, notes)
    if not S.find(st, "setup") then
      edit("setup", "setup", "state", "complete")
      edit("setup", "setup", "completed", tostring(ctx.now or sys.time()))
      edit("setup", "setup", "wizard_version", "0")   -- 0: done before the wizard existed
      notes[#notes + 1] = "setup marked complete (install from before the setup wizard)"
    end
    -- the key: phase 6 kept it in <data_dir>/key; a package config names /etc/lookout/key
    local kf = ctx.key_file
    if kf and ctx.data_dir and kf ~= ctx.data_dir .. "/key" and not sys.exists(kf) then
      local k = sys.readf(ctx.data_dir .. "/key")
      if k and k:match("%S") and sys.writef_private(kf, k) then
        if ctx.web_group then sys.exec("chgrp " .. ctx.web_group .. " '" .. kf .. "' && chmod 640 '" .. kf .. "'") end
        notes[#notes + 1] = "access key moved to " .. kf
      end
    end
  end,
}

function M.run(base, ctx)
  ctx = ctx or {}
  local st = S.load(base)
  local v = tonumber(S.get(st, "main", "config_version") or "") or 0
  local res = { from = v, to = v, notes = {} }
  if v > M.CURRENT then res.status = "newer"; return res end
  if v == M.CURRENT then res.status = "current"; return res end
  -- the backup first
  local old = sys.readf(st.path)
  if old and ctx.backup_dir then
    sys.mkdir(ctx.backup_dir)
    sys.writef(ctx.backup_dir .. "/" .. st.path:match("[^/]+$") .. ".v" .. v, old)
  end
  local text = old or ""
  local cmds = {}
  local function q(s) return "'" .. tostring(s):gsub("'", "'\\''") .. "'" end
  local function edit(sec, typ, opt, val)
    if not (sec:match("^[%w_]+$") and typ:match("^[%w_]+$") and opt:match("^[%w_]+$")) or tostring(val):find("['\n]") then error("bad option") end
    if st.src == "uci" then
      if not S.find(st, sec) and not cmds[sec] then cmds[#cmds + 1] = "uci -q set lookout." .. sec .. "=" .. typ; cmds[sec] = true end
      cmds[#cmds + 1] = "uci -q set lookout." .. sec .. "." .. opt .. "=" .. q(val)
    else
      text = C.conf_set(text, typ, sec, opt, tostring(val))
    end
  end
  local ok, err = pcall(function()
    for n = v + 1, M.CURRENT do M.STEPS[n](edit, st, ctx, res.notes) end
    edit("main", "lookout", "config_version", tostring(M.CURRENT))
  end)
  if not ok then res.status = "failed"; res.why = tostring(err); return res end
  if st.src == "uci" then
    cmds[#cmds + 1] = "uci -q commit lookout"
    local r = sys.exec(table.concat(cmds, " && "))
    if not (r == 0 or r == true) then res.status = "failed"; res.why = "uci"; return res end
  elseif not sys.writef(st.path, text) then
    res.status = "failed"; res.why = "cannot write " .. st.path; return res
  end
  res.to, res.status = M.CURRENT, "migrated"
  return res
end

return M
