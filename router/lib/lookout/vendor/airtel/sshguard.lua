-- Airtel vendor module: SSH guard. Keeps root SSH on the LAN reachable on the Airtel
-- firmware, where the vendor settings service (ccctest) can switch it off.
-- Every 60 s: is anything listening on TCP 22? (a /proc read, no processes started)
-- At startup, every 30 min, and whenever port 22 is down: ask the settings service whether
-- SSH is enabled on the LAN. If something turned it off, turn it back on. If the setting is on
-- but nothing has listened on 22 for two checks in a row, start dropbear with the firmware's
-- own arguments. Also logs firmware changes, since new firmware could close the unlock.
-- Its status appears as state.vendor.ssh_guard in schema v2 (state.router.ssh in v1; the
-- dashboard's SSH card renders only when present), and caps.vendor lists "ssh_guard".
--
-- Vendor module interface (lookoutd.lua): init(ctx), tick(t), state() -> table for
-- state.vendor[cap], firmware() -> the firmware version the settings service reports.
-- ctx = { cfg, P (history), status (router status table), event(mac, kind, text), save_hist() }.
local sys = require "lookout.sys"
local M = { name = "ssh guard", cap = "ssh_guard" }
local C, SSHG
local SSHKEY = "/tmp/app/ssh.rsa"
local SSHOBJ = "InternetGatewayDevice.X_5067F0_RemoteMGMT.SSH"
local SSHBAK, RUN

-- schema v2 vendor.ssh_guard: { ok, listening, iface, type, port, firmware, checked }
function M.state()
  local g = C and C.status.ssh
  if not g then return nil end
  return { ok = g.ok, listening = g.listening, iface = g.iface, type = g.type, port = g.port, firmware = g.sw, checked = g.checked }
end
function M.firmware() local g = C and C.status.ssh; return g and g.sw or nil end

function M.init(ctx)
  C = ctx
  SSHG = { last = -1e9, rdm = -1e9, down = 0 }
  SSHBAK, RUN = ctx.cfg.data_dir .. "/ssh.rsa.bak", ctx.cfg.run_dir
end

local function ssh_listening()
  for _, f in ipairs({ "/proc/net/tcp", "/proc/net/tcp6" }) do
    for line in (sys.readf(f) or ""):gmatch("[^\n]+") do
      if line:match("^%s*%d+: %x+:0016 %x+:%x+ 0A ") then return true end
    end
  end
  return false
end
M.listening = ssh_listening

-- one request to the vendor settings service; returns { key = value } for each GET
local function ccc(body, bg)
  local f = RUN .. "/guard.ccc"
  sys.writef(f, "RDMNAME config;\nREQUEST;\n" .. body .. "\nSEND;\n")
  if bg then sys.exec("(ccctest -f " .. f .. "; rm -f " .. f .. ") </dev/null >/dev/null 2>&1 &"); return {} end
  local out = sys.run("ccctest -f " .. f .. " 2>&1"); sys.remove(f)
  return M.parse_ccc(out)
end
function M.parse_ccc(out)
  local r = {}
  for blk in (out .. "\n\n"):gmatch("(.-)\n%s*\n") do
    local k, v = blk:match("GET (%S+): success"), blk:match("\n%s*Value=([^\n]*)")
    if k and v then r[k] = v end
  end
  return r
end

function M.tick(t)
  if not C then return end
  if t - SSHG.last < 60 then return end
  SSHG.last = t
  local up = ssh_listening()
  SSHG.down = up and 0 or SSHG.down + 1
  local st, P = C.status, C.P
  local g = st.ssh or {}
  g.listening, g.checked = up, math.floor(t)
  st.ssh = g
  if up and t - SSHG.rdm < 1800 then return end
  SSHG.rdm = t
  local r = ccc("SEL InternetGatewayDevice.DeviceInfo;\nGET SoftwareVersion;\nSEL " .. SSHOBJ .. ";\nGET Type;\nGET Interface;\nGET Port;")
  if not r.Interface then return end  -- settings service didn't answer; try again next time
  g.iface, g.type, g.port = r.Interface, r.Type, tonumber((r.Port or ""):match("%((%d+)%)") or r.Port)
  local changed = false
  -- firmware: version string plus kernel build, so a same-name rebuild is caught too
  local fw = (r.SoftwareVersion or "?") .. " / " .. ((sys.readf("/proc/version") or ""):match("#%d+ (.-)%s*$") or "?")
  g.sw = r.SoftwareVersion
  if P.fw and P.fw ~= fw then
    C.event("router", "fw", "Router firmware changed: " .. P.fw .. " -> " .. fw .. ". Check SSH and the unlock still work."); changed = true
  end
  if P.fw ~= fw then P.fw = fw; changed = true end
  if r.Interface ~= "LAN" or (r.Type and r.Type ~= "all") then
    ccc("SEL " .. SSHOBJ .. ";\nSET Interface string LAN;\nSET Type string all;\nSAVE;", true)
    C.event("router", "ssh", "SSH was switched off (setting was \"" .. r.Interface .. "\"). lookout switched it back on for the LAN.")
    changed = true
  elseif SSHG.down >= 2 then
    -- setting is on but dropbear is gone: start it like the firmware does
    if not sys.stat(SSHKEY) and sys.stat(SSHBAK) then sys.exec("cp -p " .. SSHBAK .. " " .. SSHKEY .. "; chmod 600 " .. SSHKEY) end
    sys.exec("/usr/sbin/dropbear -r /var/app/ssh.rsa" .. (sys.stat(SSHKEY) and "" or " -R") .. " -p 22 -P /var/run/dropbear.pid </dev/null >/dev/null 2>&1")
    C.event("router", "ssh", "SSH server was not running. lookout restarted it.")
    SSHG.down, SSHG.rdm, changed = 0, -1e9, true
  end
  -- spare copy of the SSH host key, so a deleted key file doesn't change the fingerprint
  local key = sys.readf(SSHKEY)
  if key and #key > 100 and sys.readf(SSHBAK) ~= key then sys.writef(SSHBAK, key); sys.exec("chmod 600 " .. SSHBAK) end
  g.ok = r.Interface == "LAN" and (up or SSHG.down == 0)
  if changed then C.save_hist() end
end

return M
