-- remote/common: what the Tailscale and Cloudflare Tunnel modules share (plan 17.2).
--
--   env(o) -> E            the environment every remote function takes:
--                          { sys, cfg, base, run, uci (bool), port, web_user }
--   section(E, kind)       the `config remote '<kind>'` options as stored (UCI, else lookout.conf)
--   set(E, kind, t)        write options (string/number/bool; a table is a UCI list); root only
--   pkg_manager(sys)       "apk" | "opkg" | nil
--   firmware(E)            "openwrt" | "vendor" (no package manager, or a vendor profile)
--   dry_run(E, pkg)        { pkg, source = "feed", packages = [ { name, version, download, installed } ],
--                            download_bytes, installed_bytes, estimated } | nil, why
--   mem(sys)               { total_kb, avail_kb }
--   rss_kb(sys, name)      resident memory of a running program, or nil when it is not running
--   overlay_free_kb(sys)
--   mask(line)             a log line with tokens, keys, sign-in links and e-mail addresses masked
--   clean(v)               a value safe to put in single quotes in a shell command, or nil
-- Parsers are pure functions; tests feed them recorded output (tests/fixtures/remote/).
local M = {}

M.MIN_RAM_KB = 64 * 1024     -- refuse to install under this much RAM (plan 17.2)
M.WARN_RAM_KB = 128 * 1024   -- warn under this
M.KINDS = { tailscale = true, cloudflare = true }
M.NAMES = { tailscale = "Tailscale", cloudflare = "Cloudflare Tunnel" }

-- why a check refused: one sentence that says what to do (the page shows it as is)
function M.why_text(kind, why, chk)
  local n = M.NAMES[kind] or kind
  local need = chk and chk.install and chk.install.installed_bytes and string.format(" (about %.0f MB)", chk.install.installed_bytes / 1048576) or ""
  local t = {
    vendor_firmware = "This router's firmware can't add packages, so lookout can only show remote access that's already set up.",
    low_memory = "This router has too little free memory to run " .. n .. " safely.",
    clock = "The router's clock is wrong, so secure downloads would fail. Check System → Time, then check again.",
    no_space = "There isn't enough free storage for " .. n .. need .. ". Free up space, then check again.",
    offline = "Couldn't reach the package server. Check the router's internet connection, then check again.",
    no_pkg = "Your firmware's package list doesn't include " .. n .. ".",
    no_pkg_manager = "This firmware has no package manager, so lookout can't install " .. n .. ".",
    no_tun = "This firmware lacks the TUN driver that Tailscale needs.",
    no_build = "Cloudflare doesn't publish a build for this router's processor.",
  }
  return t[why] or ("Couldn't check this router (" .. tostring(why) .. "). Try again.")
end

------------------------------------------------------------------ environment
function M.env(o)
  o = o or {}
  local sys = o.sys or require "lookout.sys"
  local cfg = o.cfg or {}
  local base = (o.base or cfg.base or "."):gsub("/+$", "")
  local E = { sys = sys, cfg = cfg, base = base, run = (o.run or cfg.run_dir or "/tmp/lookout"):gsub("/+$", ""),
              data = o.data or cfg.data_dir or (base .. "/data"), scriptenv = o.scriptenv or "" }
  E.uci = o.uci
  if E.uci == nil then E.uci = sys.exists("/etc/config/lookout") and (sys.readf("/etc/config/lookout") or "") ~= "" end
  E.rdir = E.run .. "/remote"            -- job progress, results (root, group web user)
  E.pdir = E.rdir .. "/private"          -- requests with secrets in them (root only)
  local srv = M.section(E, "server", "server")
  E.port = tonumber(o.port or srv.port) or 8080
  E.web_user = srv.user or "lookout"
  E.listen = type(srv.listen) == "table" and srv.listen or (srv.listen and { srv.listen } or {})
  return E
end

local function sections(E)
  local CONFIG = require "lookout.config"
  if E.uci then return CONFIG.parse_uci_show(E.sys.uci_show("lookout")) end
  local f = E.sys.readf(E.base .. "/lookout.conf")
  return f and CONFIG.parse_conf(f) or {}
end

-- options of `config <typ> '<name>'`; typ defaults to "remote"
function M.section(E, name, typ)
  for _, s in ipairs(sections(E)) do
    if s.type == (typ or "remote") and s.name == name then return s.o or {} end
  end
  return {}
end

function M.clean(v)
  if type(v) == "boolean" then return v and "1" or "0" end
  if type(v) == "number" then return tostring(v) end
  if type(v) ~= "string" or #v > 300 or not v:match("^[%w%._:/@%-%+, ]*$") then return nil end
  return v
end

-- write options of `config remote '<kind>'` (or another section with typ); false/"" clears a list
function M.set(E, kind, t, typ)
  typ = typ or "remote"
  local sys = E.sys
  if E.uci then
    local cmd = { "uci -q set lookout." .. kind .. "=" .. typ }
    for k, v in pairs(t) do
      assert(k:match("^[%w_]+$"), "option name")
      if type(v) == "table" then
        cmd[#cmd + 1] = "uci -q delete lookout." .. kind .. "." .. k
        for _, x in ipairs(v) do local c = assert(M.clean(x), "value"); cmd[#cmd + 1] = "uci -q add_list lookout." .. kind .. "." .. k .. "='" .. c .. "'" end
      else
        local c = assert(M.clean(v), "value")
        cmd[#cmd + 1] = "uci -q set lookout." .. kind .. "." .. k .. "='" .. c .. "'"
      end
    end
    cmd[#cmd + 1] = "uci -q commit lookout"
    sys.exec(table.concat(cmd, "; "))
    return true
  end
  local CONFIG = require "lookout.config"
  local p = E.base .. "/lookout.conf"
  local text = sys.readf(p) or ""
  for k, v in pairs(t) do
    if type(v) == "table" then v = table.concat(v, " ") end
    text = CONFIG.conf_set(text, typ, kind, k, assert(M.clean(v), "value"))
  end
  return sys.writef(p, text)
end

------------------------------------------------------------------ system
function M.pkg_manager(sys)
  if sys.exists("/usr/bin/apk") or sys.exists("/sbin/apk") then return "apk" end
  if sys.exists("/bin/opkg") or sys.exists("/usr/bin/opkg") then return "opkg" end
  return nil
end

function M.firmware(E)
  if not M.pkg_manager(E.sys) then return "vendor" end
  local P = E.cfg.P
  if type(P) == "table" and type(P.vendor) == "table" and #P.vendor > 0 then return "vendor" end
  return "openwrt"
end

function M.parse_meminfo(text)
  local t = tonumber((text or ""):match("MemTotal:%s*(%d+)"))
  local a = tonumber((text or ""):match("MemAvailable:%s*(%d+)")) or tonumber((text or ""):match("MemFree:%s*(%d+)"))
  return { total_kb = t, avail_kb = a }
end
function M.mem(sys) return M.parse_meminfo(sys.readf("/proc/meminfo")) end

function M.rss_kb(sys, name)
  local pid = (sys.sh("pidof " .. name) or ""):match("^%s*(%d+)")
  if not pid then return nil end
  local st = sys.readf("/proc/" .. pid .. "/status") or ""
  return tonumber(st:match("VmRSS:%s*(%d+)")) or 0
end

function M.overlay_free_kb(sys)
  for _, p in ipairs({ "/overlay", "/" }) do
    local v = sys.statvfs and sys.lstat(p) and sys.statvfs(p)
    if v and v.free then return math.floor(v.free / 1024) end
  end
  return nil
end

function M.clock_ok(sys) return sys.time() > 1704067200 end   -- after 2024-01-01: TLS can work

------------------------------------------------------------------ package manager dry runs
-- apk 3 (OpenWrt 25.12): `apk add --simulate <pkg>` lists what would be installed
function M.parse_apk_simulate(text)
  local out = {}
  for name, ver in (text or ""):gmatch("Installing ([%w%._%+%-]+) %(([^)]+)%)") do out[#out + 1] = { name = name, version = ver } end
  local err = (text or ""):match("ERROR: ([^\n]+)")
  return out, err
end
-- `apk query --fields name,version,file-size,installed-size <names>`
function M.parse_apk_query(text)
  local out = {}
  for block in ((text or "") .. "\n\n"):gmatch("(.-)\n%s*\n") do
    local name = block:match("Name:%s*(%S+)")
    if name then
      out[name] = { version = block:match("Version:%s*(%S+)"), download = tonumber(block:match("File%-Size:%s*(%d+)")),
                    installed = tonumber(block:match("Installed%-Size:%s*(%d+)")) }
    end
  end
  return out
end
-- `opkg info <pkg>` (OpenWrt 24.10). Index files have Size (the .ipk) but no installed size.
function M.parse_opkg_info(text)
  local out = {}
  for block in ((text or "") .. "\n\n"):gmatch("(.-)\n%s*\n") do
    local name = block:match("Package:%s*(%S+)")
    if name then
      local deps = {}
      for d in (block:match("Depends:%s*([^\n]*)") or ""):gmatch("[^,]+") do
        local n = d:match("^%s*([%w%._%+%-]+)")
        if n then deps[#deps + 1] = n end
      end
      local status = block:match("Status:%s*([^\n]*)") or ""
      out[name] = { version = block:match("Version:%s*(%S+)"), download = tonumber(block:match("Size:%s*(%d+)")),
                    depends = deps, installed = status:find(" installed", 1, true) ~= nil and not status:find("not%-installed") }
    end
  end
  return out
end
M.OPKG_SIZE_FACTOR = 3   -- installed size of an .ipk, estimated (apk's real figures run 2.6 to 2.9x)

function M.dry_run(E, pkg)
  local sys = E.sys
  assert(pkg:match("^[%w%-]+$"), "package name")
  local pm = M.pkg_manager(sys)
  if not pm then return nil, "no_pkg_manager" end
  local r = { pkg = pkg, source = "feed", packages = {}, download_bytes = 0, installed_bytes = 0, manager = pm }
  if pm == "apk" then
    local out = sys.run("apk add --simulate " .. pkg .. " 2>&1")
    local list, err = M.parse_apk_simulate(out)
    if #list == 0 then
      local t = sys.sh("apk query --installed --fields name " .. pkg) or ""
      if t:find("Name: " .. pkg, 1, true) then r.already = true; return r end
      -- apk fetches its index itself; a failed fetch is a warning before "unable to select"
      if out:find("WARNING: fetching", 1, true) or out:find("[Nn]etwork") or out:find("DNS", 1, true) then return nil, "offline" end
      return nil, (err and err:find("unable to select", 1, true)) and "no_pkg" or "offline"
    end
    local names = {}
    for _, p in ipairs(list) do names[#names + 1] = p.name end
    local q = M.parse_apk_query(sys.sh("apk query --fields name,version,file-size,installed-size " .. table.concat(names, " ")))
    for _, p in ipairs(list) do
      local s = q[p.name] or {}
      r.packages[#r.packages + 1] = { name = p.name, version = p.version, download = s.download, installed = s.installed }
      r.download_bytes = r.download_bytes + (s.download or 0); r.installed_bytes = r.installed_bytes + (s.installed or 0)
    end
    return r
  end
  -- opkg: `opkg install --noaction` downloads the package, so walk the dependencies by hand
  if #sys.ls("/var/opkg-lists") == 0 then sys.sh("opkg update >/dev/null 2>&1") end
  local seen, todo = {}, { pkg }
  while #todo > 0 do
    local n = table.remove(todo, 1)
    if not seen[n] and n ~= "libc" and n ~= "kernel" then
      seen[n] = true
      local info = M.parse_opkg_info(sys.sh("opkg info " .. n))[n]
      if not info then
        if n == pkg then return nil, #sys.ls("/var/opkg-lists") == 0 and "offline" or "no_pkg" end
      elseif info.installed then
        if n == pkg then r.already = true; return r end
      else
        local inst = (info.download or 0) * M.OPKG_SIZE_FACTOR
        r.packages[#r.packages + 1] = { name = n, version = info.version, download = info.download, installed = inst }
        r.download_bytes = r.download_bytes + (info.download or 0); r.installed_bytes = r.installed_bytes + inst
        for _, d in ipairs(info.depends) do todo[#todo + 1] = d end
      end
    end
  end
  r.estimated = true
  return r
end

function M.install_cmd(pm, pkg)
  if pm == "apk" then return "apk add " .. pkg end
  return "opkg install " .. pkg
end
function M.remove_cmd(pm, pkg)
  if pm == "apk" then return "apk del " .. pkg end
  return "opkg remove " .. pkg
end

------------------------------------------------------------------ logs
-- secrets that can appear in tailscaled / cloudflared log lines
function M.mask(line)
  line = tostring(line or "")
  line = line:gsub("(https://login%.tailscale%.com/)[%w%./%?=&_%-]+", "%1…")
  line = line:gsub("tskey%-[%w%-]+", "tskey-…")
  line = line:gsub("eyJ[%w%+/=_%-]+", "eyJ…")
  line = line:gsub("([%?&]token=)[^&%s]+", "%1…")
  line = line:gsub("([Tt]oken[\"']?[:=]%s*[\"']?)[%w%+/=_%-%.]+", "%1…")
  line = line:gsub("(%w+key:)%x+", "%1…")
  line = line:gsub("%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x+", "…")
  line = line:gsub("[%w%.%+%-_]+@[%w%-]+%.[%w%.%-]+", "…@…")
  return line
end

-- the last n lines of the system log that match one of the patterns (plain substrings), masked
function M.logs(sys, pats, n)
  local out = {}
  for l in (sys.run("logread 2>/dev/null") or ""):gmatch("[^\n]+") do
    for _, p in ipairs(pats) do
      if l:find(p, 1, true) then out[#out + 1] = M.mask(l); break end
    end
  end
  n = n or 50
  local s = math.max(1, #out - n + 1)
  local r = {}
  for i = s, #out do r[#r + 1] = out[i] end
  return r
end

------------------------------------------------------------------ misc
-- "10.20.30.1/24" -> "10.20.30.0/24"
function M.network_of(cidr)
  local a, b, c, d, m = tostring(cidr or ""):match("^(%d+)%.(%d+)%.(%d+)%.(%d+)/(%d+)$")
  if not a then return nil end
  m = tonumber(m); if m < 8 or m > 32 then return nil end
  local n = ((tonumber(a) * 256 + tonumber(b)) * 256 + tonumber(c)) * 256 + tonumber(d)
  local size = 2 ^ (32 - m)
  n = math.floor(n / size) * size
  local o = {}
  for i = 4, 1, -1 do o[i] = n % 256; n = math.floor(n / 256) end
  return string.format("%d.%d.%d.%d/%d", o[1], o[2], o[3], o[4], m)
end

-- the IPv4 networks of the LAN (cfg.lan device), for --advertise-routes
function M.lan_routes(E)
  local dev = E.cfg.lan
  if type(dev) ~= "string" or not dev:match("^[%w%._%-]+$") then return {} end
  local out, seen = {}, {}
  for cidr in (E.sys.sh("ip -4 -o addr show dev " .. dev) or ""):gmatch("inet (%d+%.%d+%.%d+%.%d+/%d+)") do
    local n = M.network_of(cidr)
    if n and not seen[n] then seen[n] = true; out[#out + 1] = n end
  end
  return out
end

-- n random bytes as hex (the verification nonce)
function M.random_hex(sys, n)
  local f = sys.open("/dev/urandom", "rb")
  local b = f and f:read(n) or ""
  if f then f:close() end
  if #b < n then b = tostring(sys.time()) .. tostring(sys.getpid()) .. tostring({}) end
  return (b:gsub(".", function(c) return string.format("%02x", c:byte()) end)):sub(1, n * 2)
end

return M
