-- rename-from-netdash.sh (plan 12.2) against a fake copy of the Airtel layout under a temp
-- root: a real-shaped /etc/rc.local with the cloudflared block, the old install and its data,
-- the old run dir, a dnsmasq.conf written by the old watcher, and stubs for iptables, pidof and
-- everything that must never be called (killall, dnsmasq, logger...). The "collectors" are
-- small shell loops that honour the stop file like the real one.
local T = ...
local MP = require "minpath"
local REPO = T.ROOT
local SCRIPT = REPO .. "/packaging/tarball/rename-from-netdash.sh"

local function q(s) return "'" .. tostring(s):gsub("'", "'\\''") .. "'" end
local function w(p, d, mode) os.execute("mkdir -p " .. q(p:match("^(.*)/[^/]+$"))); T.writef(p, d); if mode then os.execute("chmod " .. mode .. " " .. q(p)) end end
local function exists(p) return os.execute("[ -e " .. q(p) .. " ]") == 0 end
local function islink(p) return os.execute("[ -L " .. q(p) .. " ]") == 0 end
local function alive(pidf) local p = T.readf(pidf); return p and os.execute("kill -0 " .. p:match("%d+") .. " 2>/dev/null") == 0 end

local RC = table.concat({
  "#!/bin/sh",
  "# BEGIN_UNLOCK_UI",
  "ccctest_settings_placeholder_not_real >/dev/null 2>&1",
  "# END_UNLOCK_UI",
  "# local additions below",
  "# BEGIN_CF_DNS",
  "/etc/cf-dns.sh </dev/null >/dev/null 2>&1 &",
  "# END_CF_DNS",
  "# BEGIN_NETDASH",
  "(sleep 20; [ -x /tmp/app/netdash/start.sh ] && /tmp/app/netdash/start.sh) </dev/null >/dev/null 2>&1 &",
  "# END_NETDASH",
  "# BEGIN_CLOUDFLARED",
  "(sleep 30; [ -x /tmp/app/cloudflared/run.sh ] && /tmp/app/cloudflared/run.sh) </dev/null >/dev/null 2>&1 &",
  "# END_CLOUDFLARED",
  "exit 0",
  "" }, "\n")
local RC_AFTER = RC:gsub("# BEGIN_NETDASH\n[^\n]*\n# END_NETDASH",
  "# BEGIN_LOOKOUT\n(sleep 20; [ -x /tmp/app/lookout/start.sh ] && /tmp/app/lookout/start.sh) </dev/null >/dev/null 2>&1 &\n# END_LOOKOUT")
local DNSCONF = "server=1.1.1.1@ppp111\nserver=1.0.0.1@ppp111\nserver=2606:4700:4700::1111@ppp111\nserver=2606:4700:4700::1001@ppp111\n" ..
  "log-queries\nlog-facility=/tmp/netdash/dns.log\nlog-async=25\naddn-hosts=/tmp/netdash/adblock.hosts\n"
local STATE = '{"v":1,"devices":[{"mac":"02:00:5e:10:00:01"},{"mac":"02:00:5e:10:00:02"},{"mac":"02:00:5e:10:00:03"}]}'

-- a stand-in collector: pid file, state.json every second but only while someone watches (like
-- lookoutd: the API touches <run>/viewer on each poll; here each write uses the touch up), saves
-- hist.json (same bytes) on stop
local FAKE_COLLECTOR = [[#!/bin/sh
R=$1; D=$2
echo $$ > $R/collector.pid
while [ ! -f $R/stop ]; do
  if [ -n "$3" ] && [ -f $R/viewer ]; then cp $3 $R/state.json.tmp && mv $R/state.json.tmp $R/state.json; rm -f $R/viewer; fi
  sleep 1
done
[ -f $D/hist.json ] && cp $D/hist.json $D/hist.json.tmp && mv $D/hist.json.tmp $D/hist.json
rm -f $R/collector.pid
]]

local function setup(opts)
  opts = opts or {}
  local tmp = T.tmpdir()
  local R, S = tmp .. "/root", tmp .. "/stub"
  -- stubs: log every call; iptables keeps chains as files
  local log = tmp .. "/calls"
  local function stub(name, body) w(S .. "/" .. name, "#!/bin/sh\necho \"" .. name .. " $*\" >> " .. log .. "\n" .. (body or "exit 0") .. "\n", "755") end
  for _, t in ipairs({ "iptables", "ip6tables" }) do
    stub(t, "D=" .. tmp .. "/fw/" .. t .. "\ncase \"$1\" in\n  -S) [ -f $D/$2 ] ;;\n  -E) [ -f $D/$2 ] && [ ! -f $D/$3 ] && mv $D/$2 $D/$3 ;;\n  *) exit 1 ;;\nesac")
    w(tmp .. "/fw/" .. t .. "/NETDASH_BLOCK", "-A NETDASH_BLOCK -m mac --mac-source 02:00:5e:10:00:08 -j DROP\n")
  end
  stub("pidof", "case \"$1\" in dnsmasq) echo 1111 ;; cloudflared) echo 2222 ;; *) exit 1 ;; esac")
  for _, n in ipairs({ "killall", "dnsmasq", "logger", "cloudflared", "dropbear", "wifi", "reboot", "tcpsvd" }) do stub(n, "exit 0") end
  w(S .. "/fake-collector.sh", FAKE_COLLECTOR, "755")
  w(S .. "/fake-httpd.sh", "#!/bin/sh\nwhile :; do sleep 1; done\n", "755")
  w(S .. "/fake-watcher.sh", "#!/bin/sh\necho $$ > " .. R .. "/var/run/cf-dns.pid\nwhile :; do sleep 1; done\n", "755")

  -- the router
  os.execute("mkdir -p " .. R .. "/var/run")
  w(R .. "/etc/rc.local", opts.rc or RC, "755")
  w(R .. "/etc/cf-dns.sh", "#!/bin/sh\n# old netdash watcher (test stand-in)\nexec " .. S .. "/fake-watcher.sh\n", "755")
  w(R .. "/etc/cf-dns.sh.pre-netdash", "#!/bin/sh\n# the firmware's own watcher (test stand-in)\n", "755")
  local dnsconf = DNSCONF:gsub("/tmp/netdash", R .. "/tmp/netdash")   -- what the old watcher wrote, in the fake root
  w(R .. "/var/fyi/sys/dnsmasq.conf", dnsconf)
  w(R .. "/proc/net/tcp", "  sl  local_address rem_address   st\n   0: 00000000:0016 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 1234 1\n")
  local OLD, ORUN = R .. "/tmp/app/netdash", R .. "/tmp/netdash"
  w(OLD .. "/collector.lua", "-- old collector (test stand-in)\n")
  w(OLD .. "/www/index.html", "<!-- old ui -->\n")
  w(OLD .. "/start.sh", "#!/bin/sh\nmkdir -p " .. ORUN .. "\n" ..
    S .. "/fake-collector.sh " .. ORUN .. " " .. OLD .. "/data " .. ORUN .. "/state.json.seed </dev/null >/dev/null 2>&1 &\n" ..
    S .. "/fake-httpd.sh </dev/null >/dev/null 2>&1 &\necho $! > " .. ORUN .. "/httpd.pid\n", "755")
  w(OLD .. "/data/hist.json", '{"h1":{"d":[1,2,3]},"events":[]}')
  w(OLD .. "/data/key", "fixture-not-a-key\n", "600")
  w(OLD .. "/data/names.json", '{"02:00:5e:10:00:01":"Phone"}')
  w(OLD .. "/data/days/2026-12-05.json", '{"day":"2026-12-05"}')
  w(ORUN .. "/dns.log", "Dec  5 22:10:50 dnsmasq[1]: query[A] example.com from 192.168.1.11\n")
  w(ORUN .. "/state.json.seed", STATE)
  w(ORUN .. "/state.json", STATE)
  w(ORUN .. "/adblock.hosts", "")
  -- the new bundle: the real files, with start.sh replaced by one that starts the stand-ins
  local B = tmp .. "/bundle"
  os.execute("mkdir -p " .. B .. " && cp -R " .. q(REPO .. "/router") .. "/. " .. B .. "/ && sh " .. q(REPO .. "/packaging/tarball/render.sh") .. " airtel-aot5222zy " .. B)
  local NRUN, NEW = R .. "/tmp/lookout", R .. "/tmp/app/lookout"
  w(B .. "/start.sh", "#!/bin/sh\nmkdir -p " .. NRUN .. "\n" ..
    S .. "/fake-collector.sh " .. NRUN .. " " .. NEW .. "/data " .. NRUN .. "/state.json.seed </dev/null >/dev/null 2>&1 &\n" ..
    S .. "/fake-httpd.sh </dev/null >/dev/null 2>&1 &\necho $! > " .. NRUN .. "/httpd.pid\n", "755")
  -- start the old install as it runs today
  os.execute(R .. "/etc/cf-dns.sh </dev/null >/dev/null 2>&1 &")
  os.execute(OLD .. "/start.sh </dev/null >/dev/null 2>&1")
  os.execute("sleep 1")
  -- the scripts run with the stubs first, then only what the Airtel firmware has (no md5sum,
  -- cmp, dirname, sort, ...: tests/lib/minpath.lua)
  local PATHV = S .. ":" .. MP.dir()
  return { dnsconf = dnsconf, tmp = tmp, R = R, S = S, B = B, log = log, OLD = OLD, ORUN = ORUN, NEW = NEW, NRUN = NRUN, PATH = PATHV }
end

local function run(e, args, env)
  local cmd = "cd " .. e.tmp .. " && env PATH=" .. e.PATH .. " ROOT=" .. e.R .. " RENAME_WAIT=6 " .. (env or "") ..
    " sh " .. SCRIPT .. " " .. args .. " > " .. e.tmp .. "/out 2>&1"
  local rc = os.execute(cmd)
  return rc, T.readf(e.tmp .. "/out") or ""
end

local function teardown(e)
  for _, p in ipairs({ e.ORUN .. "/collector.pid", e.ORUN .. "/httpd.pid", e.NRUN .. "/collector.pid", e.NRUN .. "/httpd.pid", e.R .. "/var/run/cf-dns.pid" }) do
    local pid = (T.readf(p) or ""):match("%d+"); if pid then os.execute("kill " .. pid .. " 2>/dev/null") end
  end
  os.execute("sleep 1")
  if e.tmp:match("^/tmp/lookout%-test%.") then os.execute("rm -rf " .. e.tmp) end
  local mp = e.PATH:match(":(.*)/bin$"); if mp and mp:match("^/tmp/lookout%-test%.") then os.execute("rm -rf " .. mp) end
end

-- nothing but iptables/pidof may have been called: no restarts of anything
local function only_safe_calls(e)
  for line in (T.readf(e.log) or ""):gmatch("[^\n]+") do
    local prog = line:match("^(%S+)")
    T.ok(prog == "iptables" or prog == "ip6tables" or prog == "pidof", "unexpected call: " .. line)
  end
end

local function assert_old_layout(e, out)
  T.ok(exists(e.OLD .. "/data/hist.json"), "old install back\n" .. out)
  T.ok(not exists(e.NEW), "no new install left")
  T.ok(not exists(e.OLD .. "/.old-code"), "no .old-code left in the old install")
  T.eq(T.readf(e.OLD .. "/collector.lua"), "-- old collector (test stand-in)\n", "old code restored")
  T.ok(not exists(e.OLD .. "/lookoutd.lua"), "new code removed")
  T.eq(T.readf(e.OLD .. "/data/hist.json"), '{"h1":{"d":[1,2,3]},"events":[]}', "history kept")
  T.ok(not islink(e.ORUN) and exists(e.ORUN .. "/dns.log"), "old run dir back")
  T.ok(not exists(e.NRUN), "new run dir gone")
  T.ok(exists(e.tmp .. "/fw/iptables/NETDASH_BLOCK") and not exists(e.tmp .. "/fw/iptables/LOOKOUT_BLOCK"), "iptables chain renamed back")
  T.ok(exists(e.tmp .. "/fw/ip6tables/NETDASH_BLOCK"), "ip6tables chain renamed back")
  T.eq(T.readf(e.R .. "/etc/rc.local"), RC, "rc.local restored byte for byte")
  T.match(T.readf(e.R .. "/etc/cf-dns.sh"), "old netdash watcher", "old DNS watcher restored")
  T.ok(exists(e.R .. "/etc/cf-dns.sh.pre-netdash") and not exists(e.R .. "/etc/cf-dns.sh.pre-lookout"), "watcher backup name restored")
  T.eq(T.readf(e.R .. "/var/fyi/sys/dnsmasq.conf"), e.dnsconf, "dnsmasq.conf untouched")
  T.ok(alive(e.ORUN .. "/collector.pid"), "old collector running again")
  T.ok(alive(e.R .. "/var/run/cf-dns.pid"), "a DNS watcher running again")
  only_safe_calls(e)
end

-- every path under the fake root's flash areas (/etc and /tmp/app): --check must add none
local function flash(e) return T.sh("cd " .. q(e.R) .. " && find etc tmp/app | sort") end

T.test("rename --check: preconditions pass and nothing changes", function()
  local e = setup()
  local before = flash(e)
  local rc, out = run(e, "--check " .. e.B)
  local ok, err = pcall(function()
    T.eq(rc, 0, "exit status\n" .. out)
    T.match(out, "%-%-check passed")
    T.eq(flash(e), before, "files in /etc or /tmp/app")
    T.eq(T.readf(e.R .. "/etc/rc.local"), RC, "rc.local untouched")
    T.ok(exists(e.OLD .. "/data/hist.json") and not exists(e.NEW), "nothing moved")
    T.ok(alive(e.ORUN .. "/collector.pid"), "old collector still running")
    only_safe_calls(e)
  end)
  teardown(e); if not ok then error(err, 0) end
end)

T.test("rename --check names a missing program and changes nothing", function()
  local e = setup()
  local tools = {}
  for _, t in ipairs(MP.AIRTEL) do if t ~= "tar" then tools[#tools + 1] = t end end
  local path = e.S .. ":" .. MP.dir(tools)
  local before = flash(e)
  local cmd = "cd " .. e.tmp .. " && env PATH=" .. path .. " ROOT=" .. e.R .. " sh " .. SCRIPT .. " --check " .. e.B .. " > " .. e.tmp .. "/out 2>&1"
  local rc = os.execute(cmd)
  local out = T.readf(e.tmp .. "/out") or ""
  local ok, err = pcall(function()
    T.ok(rc ~= 0, "must fail\n" .. out)
    T.match(out, "FAIL  programs present %(missing: tar%)")
    T.eq(flash(e), before, "files in /etc or /tmp/app (no log line on a failed check)")
    T.eq(T.readf(e.R .. "/etc/rc.local"), RC, "rc.local untouched")
    T.ok(alive(e.ORUN .. "/collector.pid"), "old collector still running")
  end)
  os.execute("rm -rf " .. q(path:match(":(.*)/bin$")))
  teardown(e); if not ok then error(err, 0) end
end)

T.test("rename refuses when exit 0 is not the last line of rc.local", function()
  -- the cloudflared block below exit 0 (where it once was): it would never run
  local i, j = RC:find("# BEGIN_CLOUDFLARED", 1, true); local _, k = RC:find("# END_CLOUDFLARED\n", 1, true)
  local bad = RC:sub(1, i - 1) .. RC:sub(k + 1) .. RC:sub(i, k)
  local e = setup({ rc = bad })
  local rc, out = run(e, e.B)
  local ok, err = pcall(function()
    T.ok(rc ~= 0, "must fail\n" .. out)
    T.match(out, "FAIL  rc.local ends with exit 0")
    T.eq(T.readf(e.R .. "/etc/rc.local"), bad, "rc.local untouched")
    T.ok(not exists(e.NEW), "nothing moved")
    T.ok(alive(e.ORUN .. "/collector.pid"), "old collector still running")
  end)
  teardown(e); if not ok then error(err, 0) end
end)

T.test("rename migrates the Airtel layout and keeps everything else as it was", function()
  local e = setup()
  local hist = T.readf(e.OLD .. "/data/hist.json")
  local rc, out = run(e, e.B, "RENAME_HTTP_CHECK=true")
  local ok, err = pcall(function()
    T.eq(rc, 0, "exit status\n" .. out)
    T.match(out, "10 done")
    -- data moved, not copied: same bytes, the old folder is gone
    T.eq(T.readf(e.NEW .. "/data/hist.json"), hist, "hist.json unchanged")
    T.eq(T.readf(e.NEW .. "/data/key"), "fixture-not-a-key\n", "key unchanged")
    T.ok(exists(e.NEW .. "/data/days/2026-12-05.json"), "days kept")
    T.ok(not exists(e.OLD), "old folder renamed away")
    -- new code in place, old code kept for rollback
    T.ok(exists(e.NEW .. "/lookoutd.lua") and exists(e.NEW .. "/lib/lookout/sys.lua"), "new code")
    T.eq(T.readf(e.NEW .. "/.old-code/collector.lua"), "-- old collector (test stand-in)\n", "old code kept")
    T.match(T.readf(e.NEW .. "/.old-code/etc-cf-dns.sh"), "old netdash watcher", "old watcher kept")
    -- run dir renamed, with the link dnsmasq still writes through
    T.ok(islink(e.ORUN), "/tmp/netdash is a link")
    T.ok(exists(e.ORUN .. "/dns.log") and exists(e.NRUN .. "/dns.log"), "dns.log reachable both ways")
    -- firewall chain renamed in place, rules kept
    T.match(T.readf(e.tmp .. "/fw/iptables/LOOKOUT_BLOCK") or "", "02:00:5e:10:00:08", "iptables rules kept")
    T.ok(exists(e.tmp .. "/fw/ip6tables/LOOKOUT_BLOCK") and not exists(e.tmp .. "/fw/ip6tables/NETDASH_BLOCK"), "ip6tables chain renamed")
    -- rc.local: only the block changed, where it stood
    local rcl = T.readf(e.R .. "/etc/rc.local")
    T.eq(rcl, RC_AFTER, "rc.local")
    T.ok(T.readf(e.R .. "/tmp/app/rc.local.pre-lookout") == RC, "rc.local backup")
    -- DNS watcher replaced, dnsmasq config left alone (old paths accepted)
    T.eq(T.readf(e.R .. "/etc/cf-dns.sh"), T.readf(REPO .. "/router/lib/lookout/vendor/airtel/cf-dns.sh"), "new watcher installed")
    T.ok(exists(e.R .. "/etc/cf-dns.sh.pre-lookout") and not exists(e.R .. "/etc/cf-dns.sh.pre-netdash"), "watcher backup renamed")
    T.eq(T.readf(e.R .. "/var/fyi/sys/dnsmasq.conf"), e.dnsconf, "dnsmasq.conf untouched")
    T.ok(alive(e.NRUN .. "/collector.pid"), "new collector running")
    T.ok(alive(e.R .. "/var/run/cf-dns.pid"), "new watcher running")
    only_safe_calls(e)
  end)
  teardown(e); if not ok then error(err, 0) end
end)

T.test("rename rolls back by itself when the dashboard does not answer", function()
  local e = setup()
  local rc, out = run(e, e.B, "RENAME_HTTP_CHECK=false")
  local ok, err = pcall(function()
    T.ok(rc ~= 0, "must fail\n" .. out)
    T.match(out, "dashboard did not answer")
    T.match(out, "rollback done")
    assert_old_layout(e, out)
  end)
  teardown(e); if not ok then error(err, 0) end
end)

T.test("rename --rollback undoes a finished migration", function()
  local e = setup()
  local rc, out = run(e, e.B, "RENAME_HTTP_CHECK=true")
  local ok, err = pcall(function()
    T.eq(rc, 0, "migration\n" .. out)
    rc, out = run(e, "--rollback")
    T.eq(rc, 0, "rollback\n" .. out)
    assert_old_layout(e, out)
  end)
  teardown(e); if not ok then error(err, 0) end
end)

-- the new watcher: old paths are accepted (no dnsmasq restart) and get the link; a config
-- without the lines is rewritten with the new paths
T.test("cf-dns.sh accepts the old paths and writes the new ones", function()
  local e = setup()
  local W = REPO .. "/router/lib/lookout/vendor/airtel/cf-dns.sh"
  local function once()
    local cmd = "env PATH=" .. e.PATH .. " CF_DNS_ONCE=1 CF_DNS_CONF=" .. e.R .. "/var/fyi/sys/dnsmasq.conf LOOKOUT_RUN=" .. e.NRUN ..
      " sh " .. W .. " > " .. e.tmp .. "/w.out 2>&1"
    return os.execute(cmd)
  end
  local ok, err = pcall(function()
    -- old lines (with /tmp/netdash rewritten to the fake root)
    local conf = e.dnsconf
    for _, f in ipairs({ "collector.pid", "httpd.pid" }) do   -- the old install's stand-ins write into ORUN
      local pid = (T.readf(e.ORUN .. "/" .. f) or ""):match("%d+"); if pid then os.execute("kill " .. pid .. " 2>/dev/null") end
    end
    os.execute("sleep 1; rm -rf " .. e.ORUN .. " && mkdir -p " .. e.NRUN)
    T.eq(once(), 0)
    T.eq(T.readf(e.R .. "/var/fyi/sys/dnsmasq.conf"), conf, "old paths accepted")
    T.ok(islink(e.ORUN), "link to the new run dir made")
    T.ok(not (T.readf(e.log) or ""):find("killall", 1, true), "dnsmasq not restarted")
    -- firmware regenerated the file at boot: written with the new paths, dnsmasq restarted once
    w(e.R .. "/var/fyi/sys/dnsmasq.conf", "server=203.0.113.53@ppp111\n")
    T.eq(once(), 0)
    local c = T.readf(e.R .. "/var/fyi/sys/dnsmasq.conf")
    T.match(c, "log%-facility=" .. e.NRUN:gsub("%p", "%%%0") .. "/dns%.log")
    T.match(c, "addn%-hosts=" .. e.NRUN:gsub("%p", "%%%0") .. "/adblock%.hosts")
    T.match(c, "server=1%.1%.1%.1@ppp111")
    T.match(T.readf(e.log) or "", "killall dnsmasq")
  end)
  teardown(e); if not ok then error(err, 0) end
end)
