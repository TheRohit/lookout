local sys = require "lookout.sys"
local validid = require("lookout.jobs").validid
local M = {}

-- Query windows are short-lived, unlike ordinary job replies. Only the
-- collector can issue a permit. Replacing it invalidates even a late worker.
local function permit(run) return run .. "/cmd-done/.query-window" end
local function uptime()
  return tonumber((sys.readf("/proc/uptime") or ""):match("^([%d.]+)"))
end
local function grant(run, id)
  local now = uptime()
  return now and sys.writef(permit(run), id .. " " .. (now + 30))
end
local function active(raw)
  local id, deadline = raw:match("^([%w%-]+) ([%d.]+)$")
  local now = uptime()
  deadline = tonumber(deadline)
  if now and deadline and now >= deadline - 30 and now < deadline then return id, deadline - now end
end
function M.allowed(run, id)
  return validid(id) and active(sys.readf(permit(run)) or "") == id
end

-- Rename first to revoke immediately. Keep the revoked id until a terminal
-- reply is durable, even if the worker hasn't produced any result yet.
local function finish_revocation(run)
  local p = permit(run) .. ".revoked"
  local raw, why = sys.read_checked(p)
  if not raw then return why == "missing" end
  local id = raw:match("^([%w%-]+)") -- also accept legacy id-only permits
  if validid(id) and not require("lookout.spool").record(run, id, { ok = false, error = "adguard_privacy" }, "adguard_filter") then
    return false
  end
  return sys.remove(p)
end
function M.revoke(run)
  if not finish_revocation(run) then return false end
  local p = permit(run)
  local present, why = sys.exists_checked(p)
  if not present then return why == "missing" end
  return sys.rename(p, p .. ".revoked") and finish_revocation(run)
end


function M.sweep(run)
  if sys.lstat(permit(run) .. ".revoked") then finish_revocation(run) end
  local window = sys.readf(permit(run))
  if window and not active(window) then M.revoke(run) end
end

-- A revoked marker already makes the result unreadable. If only writing
-- the replacement reply failed, let privacy changes proceed. Sweep retries
-- cleanup. A new query still requires complete cleanup before admission.
function M.invalidate(run)
  if M.revoke(run) then return end
  local _, why = sys.exists_checked(permit(run))
  if why ~= "missing" then return "adguard_storage" end
end

-- Called by the collector while the connection lock is reserved.
function M.admit(run, r, o)
  local action = r.args.request.action
  if action == "permission" then return M.invalidate(run) end
  if action ~= "queries" then return end
  if not M.revoke(run) then return "adguard_storage" end
  if not o.queries_ok or not o.queries_ok() or not grant(run, r.id) then return "adguard_privacy" end
end

function M.guard(run, id, result)
  if not result.queries then return end
  local current, left = active(sys.readf(permit(run)) or "")
  if current ~= id then return "adguard_privacy" end
  result.remaining_ms = math.floor(left * 1000)
end

return M
