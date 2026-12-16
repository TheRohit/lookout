-- Private forwarder behind the stock OpenWrt dnsmasq. Never commit a proxy
-- address to UCI: the router must be able to resolve NTP names before TLS.
local sys = require "lookout.sys"
local DM = require "lookout.probes.dnsmasq_uci"
local platform = require "lookout.platform"
local M = {}
local DIR = "/usr/libexec/lookout-dns"
local OWNER, BIN, CONF = DIR .. "/owner.json", DIR .. "/proxy", DIR .. "/config"
local NAME, PORT = "lookout-dns", 5354
local FILE = "lookout-upstream.conf"
local VERIFIED = "/var/run/lookout-dns.verified"
local ROUTE = "# lookout upstream v1\nno-resolv\nserver=127.0.0.1#5354\n"
local PLAIN = { isp=true, google=true, cloudflare=true }
M.PROVIDERS = {
  google_doh="https://dns.google/dns-query",
  cloudflare_doh="https://cloudflare-dns.com/dns-query",
  cloudflare_h3="h3://cloudflare-dns.com/dns-query",
  adguard_doq="quic://dns.adguard-dns.com:853",
  -- DNSCrypt public-resolvers v3, quad9-dnscrypt-ip4-filter-pri (no ECS).
  quad9_dnscrypt="sdns://AQMAAAAAAAAADDkuOS45Ljk6ODQ0MyBnyEe4yHWM0SAkVUO-dWdG3zTfHYTAC4xHA2jfgh2GPhkyLmRuc2NyeXB0LWNlcnQucXVhZDkubmV0",
  nextdns=true, custom_doh=true,
}
local reserved = {localhost=true, ["local"]=true, lan=true, internal=true, home=true,
  arpa=true, invalid=true, test=true, onion=true}
local function host(url)
  local h = type(url) == "string" and url:match("^https://([%w%.%-]+)/dns%-query$")
  if not h or #h > 253 then return end
  h = h:lower()
  local tld = h:match("%.([a-z]+)$")
  if not tld or #tld < 2 or reserved[tld] then return end
  for label in (h .. "."):gmatch("(.-)%.") do
    if #label == 0 or #label > 63 or label:match("^%-") or label:match("%-$") then return end
  end
  return h
end
function M.validate(a)
  local p = type(a) == "table" and a.provider
  if not PLAIN[p] and not M.PROVIDERS[p] and p ~= "restore" then return nil, "provider" end
  local field = p == "nextdns" and "profile" or p == "custom_doh" and "url" or nil
  for k in pairs(a) do if k ~= "provider" and k ~= field then return nil, "provider" end end
  if p == "nextdns" then
    if type(a.profile) ~= "string" or #a.profile ~= 6 or not a.profile:match("^%x+$") then return nil, "provider" end
    return {provider=p, profile=a.profile:lower()}
  elseif p == "custom_doh" then
    local h = host(a.url)
    if not h then return nil, "provider" end
    return {provider=p, url="https://" .. h .. "/dns-query"}
  end
  return {provider=p}
end
-- The profile CLI can silently use port 53 at startup even when captive
-- portal detection is disabled. Use a single HTTPS upstream instead.
function M.config(a)
  if a.provider == "nextdns" then return "https://dns.nextdns.io/" .. a.profile .. "\n" end
  return (a.url or M.PROVIDERS[a.provider]) .. "\n"
end
local function legacy(p)
  return p == "nextdns" and (sys.readf(CONF) or ""):match("^profile ")
end
local function command(p)
  -- Recognize the previous executable for verified removal, never startup.
  if legacy(p) then return {BIN,"run","-config-file",CONF} end
  return {BIN,"-l","127.0.0.1","-p","5354","-u",CONF,"-b","1.1.1.1:53","--timeout=4s"}
end
function M.ping(up, net)
  if up.pending or up.degraded then return end
  if up.provider == "custom_doh" then return up.ping_ms end
  local ip = ({nextdns="45.90.28.0", quad9_dnscrypt="9.9.9.9", adguard_doq="94.140.14.14"})[up.provider]
  if ip then return net:ping(ip) end
  -- Don't put a user-supplied hostname in a shell command or process list.
end
local function exec(c)
  local r = sys.exec(c .. " >/dev/null 2>&1")
  return r == 0 or r == true
end
local function safe(p, kind, mode)
  local s = sys.lstat(p)
  return s and s.uid == 0 and s.type == kind and (not mode or s.modedec == mode)
end
local function digest(p)
  return sys.sh("sha256sum " .. p):match("^(%x+)%s")
end
local function directory(id) return "/tmp/dnsmasq." .. id .. ".d" end
local function drop(id) return directory(id) .. "/" .. FILE end
function M.present() return not sys.replay and sys.lstat(DIR) ~= nil end
function M.external()
  for _, n in ipairs({"nextdns","dnsproxy","https-dns-proxy","dnscrypt-proxy","dnscrypt-proxy2","stubby","unbound","smartdns"}) do
    if sys.lstat("/etc/init.d/" .. n) or sys.lstat("/etc/config/" .. n) then return true end
  end
  return false
end
local function owner(check)
  if not safe(DIR,"dir",700) or not safe(OWNER,"reg",600) then return end
  local o = sys.loadjson(OWNER, {})
  if o.v ~= 1 or not (o.phase == "trial" or o.phase == "on" or o.phase == "restore" or o.phase == "cleanup") or not M.PROVIDERS[o.provider] or type(o.id) ~= "string" or not o.id:match("^[%w_]+$") then return end
  if check and (not safe(BIN,"reg",700) or not safe(CONF,"reg",600)
    or not o.bin or not o.conf or digest(BIN) ~= o.bin or digest(CONF) ~= o.conf) then return end
  return o
end
local function service(name)
  local r = sys.ubus("service","list",{name=name})
  if not r then return end
  if not r[name] then return false end
  return r[name].instances or {}
end
local function running(id)
  local instances = service("dnsmasq")
  local d = instances and instances[id]
  if d and d.running and d.command and d.command[2] == "-C" and d.command[3] == "/var/etc/dnsmasq.conf." .. id then
    return d.pid
  end
end
-- Only local-only server=/domain/ entries are safe. no-resolv suppresses
-- resolv.conf, NOT an explicit server, a servers-file or a nested include.
local function compatible(text, dir)
  if not text then return false end
  local found = false
  for line in text:gmatch("[^\r\n]+") do
    local opt, arg = line:match("^%s*([%w%-]+)%s*=?%s*(.-)%s*$")
    if opt == "conf-dir" then
      if not dir or found or arg ~= dir then return false end
      found = true
    elseif opt == "conf-file" then
      if not dir or (arg ~= "/etc/dnsmasq.conf" and arg ~= "/usr/share/dnsmasq/rfc6761.conf"
        and arg ~= "/usr/share/dnsmasq/dhcpbogushostname.conf" and arg ~= "/usr/share/dnsmasq/trust-anchors.conf")
        or not compatible(sys.readf(arg)) then return false end
    elseif opt == "server" or opt == "local" then
      if not arg:match("^/[%w%.%-/]+/$") then return false end
    elseif opt == "no-resolv" or opt == "servers-file" or opt == "rev-server" or opt == "enable-dbus"
      or opt == "conf-script" or opt == "add-mac" or opt == "add-subnet" or opt == "add-cpe-id"
      or opt == "resolv-file" and arg ~= "/tmp/resolv.conf.d/resolv.conf.auto" then return false end
  end
  return not dir or found
end
M.compatible = compatible
local function clean_dir(id)
  local d = directory(id)
  return safe(d,"dir",755) or safe(d,"dir",700)
end
function M.eligible(cfg, active)
  if sys.replay or cfg.topology == "ap" or cfg.role == "feeder" or cfg.adguard_managed or cfg.dns_source == "adguard"
    or platform.open{cfg=cfg}.firmware ~= "openwrt" or M.external() then return end
  local dm = require("lookout.dns_provider").read_dnsmasq()
  if not dm or not dm.editable or dm.provider ~= "isp" or dm.inst.noresolv or next(dm.inst.servers) then return end
  local ids = DM.section_ids(sys.sh("uci -q -X show dhcp"))
  local id = ids[1]
  if #ids ~= 1 or not clean_dir(id) or not running(id) or sys.sh("uci changes dhcp && echo ok") ~= "ok\n" then return end
  local d = directory(id)
  if not compatible(sys.readf("/var/etc/dnsmasq.conf." .. id), d) then return end
  for _, f in ipairs(sys.ls(d)) do
    if not active or f ~= FILE or not safe(drop(id),"reg",600) or sys.readf(drop(id)) ~= ROUTE then return end
  end
  return id
end

-- procd owns the process and respawns it. Never send a URL/profile over
-- ubus or log raw daemon output. A service of the same name is not proof.
local function instance(o)
  local all = service(NAME)
  if not all then return all end
  local inst = all.main
  if not inst or not inst.command or next(all) ~= "main" or next(all, "main") then return end
  local cmd = command(o.provider)
  if #inst.command ~= #cmd then return end
  for i, s in ipairs(cmd) do if inst.command[i] ~= s then return end end
  return inst
end
-- /proc/net prints native integers. EI_DATA gives the interpreter's byte order.
local function loopback()
  local f = sys.open("/proc/self/exe","rb")
  if not f then return end
  local h = f:read(6)
  f:close()
  if h and h:sub(1,4) == "\127ELF" then
    return ({[1]="0100007F",[2]="7F000001"})[h:byte(6)]
  end
end
local function sockets(pid)
  local addr = pid and loopback()
  if pid and not addr then return false end
  local fds = {}
  if pid then
    if sys.readlink("/proc/" .. pid .. "/exe") ~= BIN then return false end
    local dir = "/proc/" .. pid .. "/fd"
    for _, f in ipairs(sys.ls(dir)) do
      local n = (sys.readlink(dir .. "/" .. f) or ""):match("^socket:%[(%d+)%]$")
      if n then fds[n] = true end
    end
  end
  local bound, suffix = {}, string.format(":%04X$", PORT)
  for _,proto in ipairs({"udp","tcp","udp6","tcp6"}) do
    local t = sys.readf("/proc/net/" .. proto)
    if not t and #proto == 3 then return false end
    for line in (t or ""):gmatch("[^\n]+") do
      local a = {}
      for v in line:gmatch("%S+") do a[#a+1] = v end
      if a[2] and a[2]:match(suffix) and (proto:match("^udp") or a[4] == "0A") then
        if not pid or not a[2]:match("^" .. addr .. suffix) or not fds[a[10]] then return false end
        bound[proto] = true
      end
    end
  end
  return not pid or (bound.udp and bound.tcp)
end
local function ready(o)
  if legacy(o.provider) then return false end
  local i = instance(o)
  return i and i.running and i.pid and sockets(i.pid)
end
local function start(o)
  if legacy(o.provider) then return nil, "dns_unsupported" end
  local inst = instance(o)
  if inst == false then
    if not sockets() then return nil, "dns_conflict" end
    local body = {name=NAME,instances={main={command=command(o.provider),respawn={"3600","5","5"},stdout=false,stderr=false}}}
    if not exec("ubus call service add '" .. sys.json.stringify(body) .. "'") then return nil, "dns_write" end
  elseif not inst then return nil, "dns_conflict" end
  for _=1,50 do if ready(o) then return true end; sys.sleep(0.2) end
  return nil, "dns_test"
end
local function stop(o)
  local i = instance(o)
  if i == false then return true end
  if not i or not exec([[ubus call service delete '{"name":"lookout-dns"}']]) then return false end
  for _=1,30 do
    if instance(o) == false and (not i.pid or sys.readlink("/proc/" .. i.pid .. "/exe") ~= BIN) then return true end
    sys.sleep(0.2)
  end
end
-- A response on a socket alone (REFUSED, SERVFAIL, NXDOMAIN) isn't success.
function M.lookup(port)
  local s = sys.udp()
  if not s then return false end
  local id = sys.getpid() % 65536
  local tag = string.char(math.floor(id/256),id%256)
  local q = "\7example\3com\0\0\1\0\1"
  local msg = tag .. "\1\0\0\1\0\0\0\0\0\0" .. q
  local r = s:setopt("socket","rcvtimeo",5) and s:connect("127.0.0.1", port) and s:send(msg) and s:recv(2048)
  s:close()
  return type(r) == "string" and #r >= #msg+16 and r:sub(1,2) == tag and r:byte(3) >= 128 and r:byte(4)%16 == 0
    and r:sub(5,6) == "\0\1" and r:sub(7,8) ~= "\0\0" and r:sub(13,#msg) == q
end
local function restart(id)
  local old = running(id)
  if not exec("/etc/init.d/dnsmasq restart") then return false end
  for _=1,40 do
    sys.sleep(0.2)
    local pid = running(id)
    if pid and pid ~= old then
      sys.sleep(0.6)
      if running(id) == pid then return true end
    end
  end
end
local function publish(o)
  local tmp = directory(o.id) .. "/.lookout-dns"
  if sys.lstat(tmp) or not sys.writef_private(tmp,ROUTE) then return nil, "dns_write" end
  local published = sys.publish_new(tmp,drop(o.id))
  sys.remove(tmp)
  if not published then return nil, "dns_conflict" end
  return true
end
local function remove_route(o, restoring)
  local f = drop(o.id)
  local attached = sys.lstat(f)
  if attached then
    if not clean_dir(o.id) or not safe(f,"reg",600) or sys.readf(f) ~= ROUTE then return false end
    if not sys.remove(f) then return false end
  end
  -- Also restart if a previous attempt unlinked the file but failed to
  -- reload: the old daemon may still be sending queries to this process.
  if not restart(o.id) or sys.lstat(f) or not M.lookup(53) then
    -- A failed return to automatic DNS should not strand clients. Put
    -- back only the route we just removed, and only if still healthy.
    if restoring and attached and ready(o) and M.lookup(PORT)
      and M.eligible({}) == o.id and publish(o) then restart(o.id) end
    return false
  end
  sys.remove(VERIFIED)
  return true
end
local function phase(o,value)
  local old = o.phase
  o.phase = value
  if sys.writef_private(OWNER,sys.json.stringify(o)) then return true end
  o.phase = old
  return false
end
local function verify(cfg,o,ms)
  local pid = running(o.id)
  if not pid or M.eligible(cfg,true) ~= o.id or sys.readf(drop(o.id)) ~= ROUTE
    or not ready(o) or not M.lookup(53) or running(o.id) ~= pid then return false end
  return sys.writef_private(VERIFIED,sys.json.stringify({pid=pid,ms=ms,at=sys.time()}))
end
local function activate(cfg,o)
  if sys.time() <= 1704067200 then return nil, "dns_clock" end
  if M.eligible(cfg) ~= o.id then return nil, "dns_conflict" end
  local ok, why = start(o)
  if not ok then return nil, why end
  local t = sys.now()
  if not M.lookup(PORT) or not ready(o) then return nil, "dns_test" end
  local ms = math.max(0,math.floor((sys.now()-t)*1000+0.5))
  if M.eligible(cfg) ~= o.id then return nil, "dns_conflict" end
  local published, err = publish(o)
  if not published then return nil, err end
  if restart(o.id) and verify(cfg,o,ms) and (o.phase == "on" or phase(o,"on")) then
    return {ok=true,provider=o.provider}
  end
  if not remove_route(o) then
    if o.phase ~= "trial" then phase(o,"restore") end
    return nil, "dns_unverified"
  end
  return nil, "dns_test"
end
local function cleanup(dir)
  dir = dir or DIR
  for _,f in ipairs({dir.."/config",dir.."/proxy",dir.."/control.sock",dir.."/owner.json",dir}) do
    if sys.lstat(f) and not sys.remove(f) then return false end
  end
  return true
end
-- Only enter cleanup after detachment and stop. Missing payloads are
-- expected on retry, but never unlink a replacement or touch a live route.
local function finish(o)
  if o.phase ~= "cleanup" and not phase(o,"cleanup") then return false end
  if sys.lstat(drop(o.id)) or service(NAME) ~= false then return false end
  for _,item in ipairs({{CONF,600,o.conf},{BIN,700,o.bin}}) do
    local path = item[1]
    if sys.lstat(path) and (not safe(path,"reg",item[2]) or not item[3]
      or digest(path) ~= item[3] or not sys.remove(path)) then return false end
  end
  local sock = DIR .. "/control.sock"
  if sys.lstat(sock) and not sys.remove(sock) then return false end
  -- Retire journal and directory together so a crash cannot leave an
  -- ownerless directory blocking the next installation.
  local retired = DIR .. ".done." .. sys.getpid()
  if sys.lstat(retired) or not sys.rename(DIR,retired) then return false end
  sys.remove(retired .. "/owner.json")
  sys.remove(retired)
  return true
end
function M.restore(uninstall)
  local o = owner(false)
  if not o or sys.replay then return nil, "dns_conflict" end
  if o.phase ~= "cleanup" then
    o = owner(true)
    if not o then return nil, "dns_conflict" end
    -- Keep interrupted trials retryable until automatic DNS is verified.
    if sys.sh("uci changes dhcp && echo ok") ~= "ok\n"
      or (o.phase ~= "trial" and not phase(o,"restore"))
      -- A package removal hook cannot veto apk deletion. Never reattach
      -- the proxy on this path; the temporary route also vanishes on boot.
      or not remove_route(o,not uninstall and o.phase ~= "trial") or not stop(o) then return nil, "dns_unverified" end
  end
  if not finish(o) then return nil, "dns_unverified" end
  local dm = require("lookout.dns_provider").read_dnsmasq()
  return {ok=true,provider=dm and dm.provider or "custom"}
end
function M.enable(cfg, request)
  local a = M.validate(request)
  if not a or not M.PROVIDERS[a.provider] then return nil, "provider" end
  if sys.time() <= 1704067200 then return nil, "dns_clock" end
  local id = M.eligible(cfg)
  if not id then return nil, "dns_unsupported" end
  if M.present() or service(NAME) ~= false or not sockets() then return nil, "dns_conflict" end
  -- Publish the whole private installation at once. A power loss during a
  -- download cannot leave a half-written installation at the service path.
  local dir = sys.sh("mktemp -d /usr/libexec/.lookout-dns.XXXXXX"):match("^(/usr/libexec/%.lookout%-dns%.%w+)\n$")
  if not dir or not safe(dir,"dir",700) then return nil, "dns_write" end
  local ok, why = require("lookout.dns_package").install(cfg,"dnsproxy",dir)
  if not ok then cleanup(dir); return nil, why end
  local o = {v=1,phase="trial",provider=a.provider,id=id,bin=digest(dir.."/proxy")}
  local config = dir.."/config"
  if sys.writef_private(config,M.config(a)) then o.conf = digest(config) end
  if not o.bin or not o.conf or not sys.writef_private(dir.."/owner.json",sys.json.stringify(o))
    or M.present() or not sys.rename(dir,DIR) then cleanup(dir); return nil, "dns_write" end
  if not owner(true) then return nil, "dns_unverified" end
  local r, reason = activate(cfg,o)
  if not r and reason ~= "dns_unverified" then
    if not stop(o) or not finish(o) then return nil, "dns_unverified" end
  end
  return r, reason
end
function M.resume(cfg)
  local o = owner(false)
  if o and (o.phase == "trial" or o.phase == "cleanup") then return M.restore() end
  if not o or o.phase ~= "on" then return nil, "dns_conflict" end
  sys.remove(VERIFIED)
  o = owner(true)
  if not o or o.phase ~= "on" then return nil, "dns_conflict" end
  -- An older CLI can fall back to plaintext. Do not restart it or
  -- stop it underneath an attached route. Offer explicit restoration.
  if legacy(o.provider) then return nil, "dns_unsupported" end
  if sys.lstat(drop(o.id)) then
    -- dnsmasq may have been independently restarted. Never rewrite an
    -- existing drop-in, or quietly fall back on failure.
    if M.eligible(cfg,true) ~= o.id then return nil, "dns_conflict" end
    if not ready(o) and (not stop(o) or not start(o)) then return nil, "dns_test" end
    local t = sys.now()
    if not M.lookup(PORT) or not verify(cfg,o,math.max(0,math.floor((sys.now()-t)*1000))) then return nil,"dns_test" end
    return {ok=true,provider=o.provider}
  end
  local r, why = activate(cfg,o)
  if not r and why ~= "dns_unverified" then stop(o) end
  return r, why
end
function M.status(cfg)
  local o = owner(false)
  if not o then return {provider="custom",editable=false} end
  local f = drop(o.id)
  if sys.lstat(f) and (not clean_dir(o.id) or not safe(f,"reg",600) or sys.readf(f) ~= ROUTE) then
    return {provider="custom",editable=false}
  end
  local u = {provider=o.provider,editable=true,owned=true}
  local v = sys.loadjson(VERIFIED,{})
  if o.phase ~= "on" or legacy(o.provider) then u.degraded = true
  elseif not sys.lstat(f) then u.pending = true
  elseif type(v.at) ~= "number" or v.at > sys.time() or sys.time()-v.at >= 180
    or not v.pid or v.pid ~= running(o.id) or not ready(o) or M.eligible(cfg,true) ~= o.id then u.degraded = true
  elseif o.provider == "custom_doh" then u.ping_ms = tonumber(v.ms) end
  return u
end
function M.rearm(run, spool, cfg)
  local o = owner(false)
  if not o then return end
  if o.phase == "trial" or o.phase == "cleanup" then
    spool.submit(run,"dns_resume",{})
  elseif o.phase == "on" and not legacy(o.provider) and sys.time() > 1704067200 then
    local u = M.status(cfg)
    local at = sys.loadjson(VERIFIED,{}).at
    if u.pending or u.degraded or type(at) ~= "number" or sys.time()-at >= 60 then
      spool.submit(run,"dns_resume",{})
    end
  end
end
return M
