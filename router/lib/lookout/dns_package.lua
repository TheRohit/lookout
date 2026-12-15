-- Keep package scripts, UCI defaults and service files off the live router.
local sys = require "lookout.sys"
local platform = require "lookout.platform"
local M = {}
local binaries = { dnsproxy = "usr/bin/dnsproxy", nextdns = "usr/sbin/nextdns" }
local MiB = 1048576

-- OpenWrt signs the APK index, not individual APKs. Let apk verify the
-- package against that index, using an empty throwaway root and database.
local apk = [[
grep '^https://downloads\.openwrt\.org/' /etc/apk/repositories.d/distfeeds.list > feeds
mkdir root
apk --root "$PWD/root" --arch "$(cat /etc/apk/arch)" --keys-dir /etc/apk/keys \
    --repositories-file "$PWD/feeds" add --initdb --no-scripts --no-commit-hooks "$name"
]]

-- opkg info omits the digest. Verify the uncompressed index ourselves
-- and take both the filename and SHA-256 from the same signed stanza.
local opkg = [[
feed=$(awk '$1=="src/gz" && $2=="openwrt_packages" {print $3; exit}' /etc/opkg/distfeeds.conf)
case "$feed" in https://downloads.openwrt.org/*) ;; *) exit 1 ;; esac
wget -O Packages.gz "$feed/Packages.gz"
wget -O Packages.sig "$feed/Packages.sig"
gzip -dc Packages.gz > Packages
usign -V -P /etc/opkg/keys -m Packages -x Packages.sig
awk -v name="$name" '
  /^Package:/ {found=($2==name); file=""}
  found && /^Filename:/ {file=$2}
  found && /^SHA256sum:/ && file {print file, $2; exit}
' Packages > entry
read file digest < entry
wget -O package.ipk "$feed/$file"
echo "$digest  package.ipk" | sha256sum -c -
tar xzOf package.ipk ./data.tar.gz > data.tar.gz
mkdir root
tar xzf data.tar.gz -C root "./$binary"
]]

local function stage(manager, name, dir, tmp)
  local binary = binaries[name]
  local command = "set -e; umask 077; cd " .. tmp .. "; name=" .. name .. "; binary=" .. binary .. "\n"
  local result, why = sys.run_for(command .. "{\n" .. (manager == "apk" and apk or opkg)
    .. '} >/dev/null 2>&1\ntest -f "root/$binary" && test ! -L "root/$binary" && echo ready', 120)
  if why or result ~= "ready\n" then return nil, "dns_package" end
  local src, dst = tmp .. "/root/" .. binary, dir .. "/proxy"
  local st, fs = sys.stat(src), sys.statvfs(dir)
  if not st or st.size <= 0 then return nil, "dns_package" end
  if not fs or fs.free < st.size + 4 * MiB then return nil, "dns_storage" end
  local rc = sys.exec("umask 077; cp " .. src .. " " .. dst .. " && chmod 700 " .. dst .. " && cmp " .. src .. " " .. dst .. " >/dev/null")
  if rc ~= 0 and rc ~= true then sys.remove(dst); return nil, "dns_write" end
  return true
end

-- dir is a new, empty, private directory created by the caller.
function M.install(cfg, name, dir)
  if not binaries[name] then return nil, "dns_unsupported" end
  if not dir:match("^/[%w%._/-]+$") or sys.lstat(dir .. "/proxy") then return nil, "dns_conflict" end
  local manager = platform.open{sys = sys, cfg = cfg}.manager
  if manager == "none" then return nil, "dns_unsupported" end
  if not platform.pkg_lock(sys, 0) then return nil, "dns_busy" end
  local tmp
  local ok, installed, why = pcall(function()
    local available = tonumber((sys.readf("/proc/meminfo") or ""):match("MemAvailable:%s*(%d+)")) or 0
    local ram = sys.statvfs("/tmp")
    if available < 48 * 1024 or not ram or ram.free < 24 * MiB then return nil, "dns_memory" end
    tmp = sys.sh("mktemp -d /tmp/lookout-dns.XXXXXX"):match("^(/tmp/lookout%-dns%.%w+)\n$")
    if not tmp then return nil, "dns_write" end
    return stage(manager, name, dir, tmp)
  end)
  if tmp then sys.exec("rm -rf " .. tmp) end
  platform.pkg_unlock(sys)
  if not ok then return nil, "dns_package" end
  return installed, why
end

return M
