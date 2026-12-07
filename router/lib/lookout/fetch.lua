-- fetch: the download program to use here (geo update, the doctor's downloads check, setup).
--
-- Order: uclient-fetch, then wget, then curl. curl counts only when it runs: some vendor firmware
-- ships a /bin/curl that cannot start (one seen in the field is a libtool wrapper pointing at the
-- vendor's build tree: "aarch64-openwrt-linux-gnu-gcc: not found"), so `curl --version` must exit
-- with output that starts with "curl ". The program is used by its full path, so the copy that was
-- checked is the one that runs.
--
--   find(cmd[, path]) -> full path | nil     PATH, then the usual system directories
--                                             (minimal vendor sh builds have no `command -v`);
--                                             $LOOKOUT_FETCH_PATH replaces both (tests)
--   tool([path]) -> name, full path | nil     cmd(name, prog, url, out) -> command line
local sys = require "lookout.sys"
local M = {}

M.SYSTEM = "/usr/sbin:/sbin:/usr/bin:/bin"

local function q(s) return "'" .. tostring(s):gsub("'", "'\\''") .. "'" end

-- path: a PATH-style list; nil means $PATH plus M.SYSTEM
function M.find(cmd, path)
  path = path or sys.getenv("LOOKOUT_FETCH_PATH") or ((sys.getenv("PATH") or "") .. ":" .. M.SYSTEM)
  for d in path:gmatch("[^:]+") do
    local p = d .. "/" .. cmd
    if sys.exists(p) then return p end
  end
  return nil
end

function M.curl_works(prog)
  return (sys.sh(q(prog) .. " --version </dev/null"):match("^curl ")) ~= nil
end

function M.tool(path)
  local p = M.find("uclient-fetch", path); if p then return "uclient-fetch", p end
  p = M.find("wget", path); if p then return "wget", p end
  p = M.find("curl", path); if p and M.curl_works(p) then return "curl", p end
  return nil
end

function M.cmd(name, prog, url, out)
  if name == "uclient-fetch" or name == "wget" then return q(prog) .. " -q -T 30 -O " .. q(out) .. " " .. q(url) .. " 2>/dev/null" end
  if name == "curl" then return q(prog) .. " -fsSL --max-time 300 -o " .. q(out) .. " " .. q(url) .. " 2>/dev/null" end
  return nil
end

return M
