-- lib/lookout/fetch.lua: the download program. The Airtel AOT5222ZY ships a /bin/curl that cannot
-- start (a libtool wrapper: "aarch64-openwrt-linux-gnu-gcc: not found"); it must not count.
local T = ...
local F = require "lookout.fetch"
local MP = require "minpath"
local function q(s) return "'" .. tostring(s):gsub("'", "'\\''") .. "'" end

-- stub programs in <d>/stub
local function stubs(d)
  os.execute("mkdir -p " .. q(d .. "/stub"))
  T.writef(d .. "/stub/curl-broken", "#!/bin/sh\n# libtool wrapper\necho 'curl: line 1: aarch64-openwrt-linux-gnu-gcc: not found' >&2\nexit 127\n")
  T.writef(d .. "/stub/curl-good", "#!/bin/sh\n[ \"$1\" = --version ] && { echo 'curl 8.11.1 (aarch64-openwrt-linux-gnu)'; exit 0; }\nexit 0\n")
  T.writef(d .. "/stub/wget", "#!/bin/sh\nexit 0\n")
  os.execute("chmod +x " .. q(d) .. "/stub/*")
  return d .. "/stub"
end
-- the Airtel-like PATH without uclient-fetch and wget, plus `extra`
local function airtel_without_fetchers(extra)
  local tools = {}
  for _, t in ipairs(MP.AIRTEL) do if t ~= "uclient-fetch" and t ~= "wget" and t ~= "curl" then tools[#tools + 1] = t end end
  return MP.dir(tools, extra)
end

T.test("a curl that cannot start is not a download tool", function()
  local s = stubs(T.tmpdir())
  local bin = airtel_without_fetchers({ curl = s .. "/curl-broken" })
  T.eq(F.curl_works(bin .. "/curl"), false)
  T.eq(F.tool(bin), nil)
end)

T.test("a curl that runs is used, by its full path", function()
  local s = stubs(T.tmpdir())
  local bin = airtel_without_fetchers({ curl = s .. "/curl-good" })
  local name, prog = F.tool(bin)
  T.eq(name, "curl"); T.eq(prog, bin .. "/curl")
  local c = F.cmd(name, prog, "https://x.test/geo.bin", "/tmp/o")
  T.eq(c:sub(1, #bin + 14), "'" .. bin .. "/curl' -fsSL ")
end)

T.test("wget (and uclient-fetch) come before curl", function()
  local s = stubs(T.tmpdir())
  local bin = airtel_without_fetchers({ curl = s .. "/curl-broken", wget = s .. "/wget" })
  T.eq((F.tool(bin)), "wget")
  local bin2 = airtel_without_fetchers({ curl = s .. "/curl-good", wget = s .. "/wget", ["uclient-fetch"] = s .. "/wget" })
  T.eq((F.tool(bin2)), "uclient-fetch")
end)

T.test("geo update with only a broken curl says so, and runs nothing", function()
  local d = T.tmpdir()
  local s = stubs(d)
  local bin = airtel_without_fetchers({ curl = s .. "/curl-broken" })
  os.execute("mkdir -p " .. q(d .. "/data") .. " " .. q(d .. "/run"))
  T.writef(d .. "/lookout.conf", ("config lookout 'main'\n\toption data_dir '%s/data'\n\toption run_dir '%s/run'\n"):format(d, d))
  -- the system directories are searched too, so hide them: only <bin> is on the search path
  local o = T.sh("cd " .. q(d) .. " && env -i PATH=" .. q(bin) .. " LOOKOUT_BASE=" .. q(d) .. " LOOKOUT_FETCH_PATH=" .. q(bin)
    .. " LUA_PATH=" .. q(T.ROOT .. "/router/lib/?.lua;;") .. " lua " .. q(T.ROOT .. "/router/cli.lua")
    .. " geo update --sha256 " .. string.rep("0", 64) .. " 2>&1")
  T.ok(o:find("no working download tool", 1, true), o)
end)
