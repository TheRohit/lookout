local T = ...
local sys = require "lookout.sys"
local package_dns = require "lookout.dns_package"

local function install(opts)
  local log, old = {}, {}
  local function record(c) log[#log + 1] = c end
  local mocks = {
    exists = function(p) return p == "/usr/bin/apk" and opts.apk or p == "/bin/opkg" end,
    lstat = function() if opts.exists then return {} end end,
    stat = function() return {size = 10000000} end,
    statvfs = function(p) return {free = p ~= "/tmp" and opts.flash or 100000000} end,
    getpid = function() return 1 end, writef = function() return true end,
    readf = function(p) return p:match("/pid$") and "1" or "MemAvailable: " .. (opts.ram or 100000) end,
    sh = function(c) record(c); return "/tmp/lookout-dns.abcdef\n" end,
    run_for = function(c) record(c); return opts.result or "ready\n", opts.timeout end,
    remove = function(p) record("remove " .. p) end,
    exec = function(c)
      record(c)
      if opts.write_error and c:find("cp ", 1, true) then return 1 end
      return 0
    end,
  }
  for k, v in pairs(mocks) do old[k] = sys[k]; sys[k] = v end
  local ran, ok, why = pcall(package_dns.install, {}, opts.name or "dnsproxy", "/private")
  for k in pairs(mocks) do sys[k] = old[k] end
  assert(ran, ok)
  return ok, why, table.concat(log, "\n")
end

T.test("dns_package: apk uses a private root with scripts and hooks disabled", function()
  local ok, _, log = install{apk = true}
  T.eq(ok, true)
  assert(log:find('apk --root "$PWD/root"', 1, true))
  assert(log:find("--no-scripts --no-commit-hooks", 1, true))
  assert(not log:find("--allow-untrusted", 1, true))
  assert(log:find("usr/bin/dnsproxy /private/proxy && chmod 700 /private/proxy", 1, true))
end)

T.test("dns_package: opkg requires signed metadata and verified archive before extraction", function()
  local ok, _, log = install{name = "dnsproxy"}
  T.eq(ok, true)
  assert(log:find("set %-e.*usign %-V.*sha256sum %-c.*tar xzOf.*usr/bin/dnsproxy /private/proxy"))
  assert(not log:find("opkg install", 1, true))
end)

T.test("dns_package: failures clean scratch space and release package lock", function()
  for _, opts in ipairs({
    {result = "", error = "dns_package"}, {timeout = "timeout", error = "dns_package"},
    {flash = 11000000, error = "dns_storage"}, {write_error = true, error = "dns_write"},
  }) do
    local ok, why, log = install(opts)
    T.eq(ok, nil); T.eq(why, opts.error)
    assert(log:find("rm -rf /tmp/lookout-dns.abcdef", 1, true))
    assert(log:find("rm %-rf .*lookout%-pkg%.lock"))
    if opts.write_error then assert(log:find("remove /private/proxy", 1, true))
    else assert(not log:find("cp ", 1, true)) end
  end
end)

T.test("dns_package: refuse existing proxy, unknown package or low memory before fetching", function()
  for _, opts in ipairs({
    {exists = true, error = "dns_conflict"}, {name = "other", error = "dns_unsupported"},
    {name = "nextdns", error = "dns_unsupported"},
    {ram = 20000, error = "dns_memory"},
  }) do
    local ok, why, log = install(opts)
    T.eq(ok, nil); T.eq(why, opts.error)
    assert(not log:find("mktemp", 1, true))
  end
end)
