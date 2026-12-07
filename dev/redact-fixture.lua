#!/usr/bin/lua
-- Redact a raw capture (dev/capture-fixtures.sh) into a fixture that can be committed.
--   lua dev/redact-fixture.lua <raw dir> <out dir>
-- Replaces, consistently across every file (the same input always maps to the same output):
--   MAC addresses            -> 02:00:5e:10:xx:yy (locally administered), also inside DHCP client
--                               ids (01:<mac>) and DUID-LL/LLT hex strings
--   public IPv4              -> 203.0.113.n; CGNAT 100.64/10 -> 100.64.0.n
--                               (private ranges, loopback and 1.1.1.1/1.0.0.1/8.8.8.8/8.8.4.4 kept)
--   global/link-local IPv6   -> 2001:db8::/32 and fe80::n, keeping full or short notation
--   SSIDs (iw info, uci)     -> ExampleNet-n
--   host names (/etc/hosts, leases, uci system) -> Host-n
-- Lua 5.1 (run it in a test image: docker run ... lookout-test:25.12.6 lua dev/redact-fixture.lua ...).
-- Read the result before committing; the rules are good, not perfect.
local RAW, OUT = arg[1], arg[2]
assert(RAW and OUT, "usage: redact-fixture.lua <raw dir> <out dir>")
local function sh(c) local p = io.popen(c); local d = p:read("*a"); p:close(); return d end
local function readf(p) local f = io.open(p, "rb"); if not f then return nil end; local d = f:read("*a"); f:close(); return d end

local files = {}
for rel in sh("cd '" .. RAW .. "' && find . -type f | sort"):gmatch("[^\n]+") do files[#files + 1] = rel:sub(3) end

-- pass 1: names to replace literally
local literal, nl = {}, 0
local function addlit(s, kind)
  if not s or #s < 3 or literal[s] or s == "OpenWrt" or s:match("^localhost") or s:match("^ip6%-") or s:match("^%d") then return end
  nl = nl + 1; literal[s] = kind .. "-" .. nl
end
for _, rel in ipairs(files) do
  local d = readf(RAW .. "/" .. rel) or ""
  if rel:match("^cmd/iw_dev_.*_info$") or rel:match("iw_dev$") then for s in d:gmatch("\n%s*ssid ([^\n]+)") do addlit(s, "ExampleNet") end end
  if rel:match("uci_%-q_show_wireless") then for s in d:gmatch("%.ssid='([^']+)'") do addlit(s, "ExampleNet") end end
  if rel:match("fs/etc/hosts$") then for line in d:gmatch("[^\n]+") do if not line:match("^%s*#") then local h = line:match("^%S+%s+(%S+)"); addlit(h, "Host") end end end
  if rel:match("dhcp%.leases$") then for line in d:gmatch("[^\n]+") do addlit(line:match("^%S+ %S+ %S+ (%S+)"), "Host") end end
  if rel:match("uci_%-q_show_system") then addlit(d:match("%.hostname='([^']+)'"), "Host") end
  if rel:match("ubus_call_system_board") then addlit(d:match('"hostname":%s*"([^"]+)"'), "Host") end
end
local lits = {}
for k, v in pairs(literal) do lits[#lits + 1] = { k, v } end
table.sort(lits, function(a, b) return #a[1] > #b[1] end)

-- pass 2: patterns
local macs, nm = {}, 0
local function mac(m)
  local l = m:lower()
  if l == "00:00:00:00:00:00" or l == "ff:ff:ff:ff:ff:ff" or l:match("^33:33:") or l:match("^01:00:5e:") then return m end
  if not macs[l] then nm = nm + 1; macs[l] = string.format("02:00:5e:10:%02x:%02x", math.floor(nm / 256), nm % 256) end
  return macs[l]
end
local v4, n4, ncg = {}, 0, 0
local function ipv4(s)
  local a, b, c, d = s:match("^(%d+)%.(%d+)%.(%d+)%.(%d+)$"); a, b = tonumber(a), tonumber(b)
  if not a or a > 255 or tonumber(c) > 255 or tonumber(d) > 255 then return s end
  if a == 10 or a == 127 or a == 0 or a >= 224 or (a == 172 and b >= 16 and b < 32) or (a == 192 and b == 168) or (a == 169 and b == 254) then return s end
  if s == "1.1.1.1" or s == "1.0.0.1" or s == "8.8.8.8" or s == "8.8.4.4" or s == "9.9.9.9" then return s end
  if a == 192 and b == 0 or a == 198 and (b == 51 or b == 18 or b == 19) or a == 203 and b == 0 then return s end  -- documentation/test ranges
  if not v4[s] then
    if a == 100 and b >= 64 and b < 128 then ncg = ncg + 1; v4[s] = "100.64.0." .. ncg
    else n4 = n4 + 1; v4[s] = "203.0.113." .. (n4 % 254 + 1) end
  end
  return v4[s]
end
local function expand(a)
  local l, r = a:match("^(.-)::(.*)$")
  local g = {}
  local function add(part) for h in part:gmatch("[^:]+") do g[#g + 1] = string.format("%04x", tonumber(h, 16) or 0) end end
  if l then add(l); local rg = {}; for h in r:gmatch("[^:]+") do rg[#rg + 1] = h end; for _ = 1, 8 - #g - #rg do g[#g + 1] = "0000" end; add(r) else add(a) end
  return table.concat(g, ":")
end
local v6, n6 = {}, 0
local function ipv6(tok)
  local colons = select(2, tok:gsub(":", ""))
  if tok:match("^%x%x:%x%x:%x%x:%x%x:%x%x:%x%x$") then return tok end
  if not (tok:find("::", 1, true) or colons == 7) or colons < 2 or #tok < 6 then return tok end
  if tok:match("^[%d:]+$") and not tok:find("::", 1, true) then return tok end   -- clock times
  local full = expand(tok:lower())
  if #full ~= 39 then return tok end
  local first = tonumber(full:sub(1, 4), 16)
  local global, ll = first >= 0x2000 and first < 0x4000, full:sub(1, 4) == "fe80"
  if not global and not ll then return tok end
  if full:sub(1, 9) == "2001:0db8" or full:sub(1, 9) == "2606:4700" or full:sub(1, 9) == "2001:4860" then return tok end
  local key = full
  if not v6[key] then n6 = n6 + 1; v6[key] = n6 end
  local n = v6[key]
  local short = (ll and "fe80::5eff:fe10:" or "2001:db8:ffff::") .. string.format("%x", n)
  if #tok == 39 then return expand(short) end
  return short
end

os.execute("rm -rf '" .. OUT .. "' && mkdir -p '" .. OUT .. "'")
for _, rel in ipairs(files) do
  local d = readf(RAW .. "/" .. rel) or ""
  for _, l in ipairs(lits) do
    local i, j = d:find(l[1], 1, true)
    while i do d = d:sub(1, i - 1) .. l[2] .. d:sub(j + 1); i, j = d:find(l[1], i + #l[2], true) end
  end
  -- MACs hidden in DHCP identifiers first: client id "01:<mac>", DUID-LL "00030001<mac hex>",
  -- DUID-LLT "00010001<time><mac hex>" (odhcpd, dnsmasq DHCPv6, `config host` duid)
  local M6 = "%x%x:%x%x:%x%x:%x%x:%x%x:%x%x"
  local H12 = string.rep("%x", 12)
  local function hexmac(h) return (mac(h:gsub("(%x%x)", "%1:"):sub(1, 17)):gsub(":", "")) end
  d = d:gsub("%f[%x:]01:(" .. M6 .. ")%f[^%x:]", function(m) return "01:" .. mac(m) end)
  d = d:gsub("%f[%x](00030001)(" .. H12 .. ")%f[^%x]", function(p, h) return p .. hexmac(h) end)
  d = d:gsub("%f[%x](00010001%x%x%x%x%x%x%x%x)(" .. H12 .. ")%f[^%x]", function(p, h) return p .. hexmac(h) end)
  d = d:gsub("%f[%x:]" .. M6 .. "%f[^%x:]", mac)   -- whole MACs only (not the tail of a client id)
  d = d:gsub("%f[%d]%d+%.%d+%.%d+%.%d+%f[^%d]", ipv4)
  d = d:gsub("[%x:]+", ipv6)
  local p = OUT .. "/" .. rel
  os.execute("mkdir -p '" .. p:match("^(.*)/") .. "'")
  local f = assert(io.open(p, "wb")); f:write(d); f:close()
end
print(string.format("redacted %d files: %d MACs, %d IPv4, %d IPv6, %d names -> %s", #files, nm, n4 + ncg, n6, nl, OUT))
