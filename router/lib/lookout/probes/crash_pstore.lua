-- probes/crash_pstore: the last kernel crash, as kept by pstore/ramoops across a reboot.
-- Phase 3 adds crash_p:reboots() here (plan section 4); reboot logs are vendor hooks today.
--   dump()             -> the raw dump text, or nil
--   last_crash(text)   -> { fn = function, module = kernel module or nil } for a panic / oops, else nil
--   signature(text)    -> a string that changes when a new crash replaces the old one
local sys = require "lookout.sys"

local M = { PATH = "/sys/fs/pstore/dmesg-ramoops-0" }

function M.dump() return sys.readf(M.PATH) end

function M.last_crash(d)
  if not d or not d:find("Kernel panic") and not d:find("Internal error") then return nil end
  local fn, mod = d:match("pc : ([%w_%.]+)%+0x%x+/0x%x+ %[([%w_]+)%]")
  fn = fn or d:match("pc : ([%w_%.]+)")
  return { fn = fn, module = mod }
end

function M.signature(d)
  return (d:match("(%[%s*[%d%.]+%] Unable to handle[^\n]*)") or d:match("(%[%s*[%d%.]+%] Kernel panic[^\n]*)") or "") .. #d
end

return M
