local T = ...
local F = require "lookout.dns_forward"
local sys = require "lookout.sys"
local D = require "lookout.dns_provider"

T.test("DNS forwarder: provider-specific arguments, no injected config or reporting", function()
  T.same(F.validate({provider="nextdns",profile="123ABC"}),{provider="nextdns",profile="123abc"})
  for _,a in ipairs({
    {provider="isp",profile="123abc"}, {provider="restore",url="x"}, {provider="nextdns"},
    {provider="nextdns",profile="abcdef\n"}, {provider="nextdns",profile="abcdef",report_client_info=true},
    {provider="custom_doh",url="https://dns.company.lan/dns-query"},
    {provider="custom_doh",url="https://dns..org/dns-query"},
    {provider="custom_doh",url="https://dns.localhost/dns-query"},
    {provider="custom_doh",url="https://dns.org/dns-query\n1.1.1.1"},
    {provider="custom_doh",url="https://dns.org/dns-query?secret"},
    {provider="custom_doh",url="https://user@dns.org/dns-query"},
    {provider="custom_doh",url="https://[::1]/dns-query"},
    {provider="custom_doh",url="https://" .. string.rep("a",64) .. ".org/dns-query"},
  }) do T.same({F.validate(a)}, {nil,"provider"}) end
  local c = F.config(F.validate({provider="nextdns",profile="123abc"}))
  T.eq(c, "https://dns.nextdns.io/123abc\n")
  T.eq(F.config(F.validate({provider="custom_doh",url="https://Dns.Example.Org/dns-query"})), "https://dns.example.org/dns-query\n")
  T.eq(F.config({provider="cloudflare_h3"}),"h3://cloudflare-dns.com/dns-query\n")
  T.match(F.config({provider="quad9_dnscrypt"}),"^sdns://")
end)

T.test("DNS forwarder: no server bypass, metadata, or extra config sources", function()
  local d = "/tmp/dnsmasq.main.d"
  local base = "port=53\nlocal=/lan/\nserver=/localhost/\nconf-dir=" .. d .. "\n"
  T.ok(F.compatible(base,d))
  for _,v in ipairs({"server=1.1.1.1","server=/corp/192.0.2.1","local=/lan/1.1.1.1",
    "no-resolv","servers-file=/tmp/external","rev-server=10.0.0.0/8,192.0.2.1",
    "conf-file=/tmp/other","conf-dir=/tmp/other","conf-script=/tmp/other",
    "add-mac"," add-subnet=32,128","add-cpe-id=123","resolv-file=/tmp/custom"}) do
    T.ok(not F.compatible(base .. v .. "\n",d),v)
  end
  T.ok(not F.compatible(base,"/tmp/other"))
end)

T.test("DNS forwarder: refuse vendor, access point, feeder and unmanaged server before installation", function()
  for _,cfg in ipairs({{topology="ap"},{role="feeder"},{dns_source="adguard"},{adguard_managed=true},
    {P={firmware={openwrt=false}}}}) do T.ok(not F.eligible(cfg)) end
  for _,cfg in ipairs({{topology="ap"},{role="feeder"}}) do
    T.same({D.apply({cfg=cfg},"restore")},{nil,"ap_mode"})
  end
end)

T.test("DNS forwarder: readiness rejects other transactions, no answers and errors", function()
  local real, mode = sys.udp, "valid"
  sys.udp = function()
    local q
    return { setopt=function() return true end, connect=function(_,host,port)
      T.eq(host,"127.0.0.1"); T.eq(port,5354); return true end,
      send=function(_,v) q=v; return #v end, close=function() end, recv=function()
        if mode=="timeout" then return nil end
        return (mode=="foreign" and "zz" or q:sub(1,2)) .. "\129" .. (mode=="failed" and "\130" or "\128")
          .. "\0\1\0" .. (mode=="none" and "\0" or "\1") .. q:sub(9) .. "\192\12\0\1\0\1\0\0\0\1\0\4\93\184\216\34"
      end }
  end
  local ok,err = pcall(function()
    T.ok(F.lookup(5354))
    for _,m in ipairs({"failed","timeout","foreign","none"}) do mode=m; T.ok(not F.lookup(5354)) end
  end)
  sys.udp=real
  if not ok then error(err,0) end
end)

local function installed(test)
  local dir = "/usr/libexec/lookout-dns"
  local owner, bin, conf = dir.."/owner.json", dir.."/proxy", dir.."/config"
  local d = "/tmp/dnsmasq.main.d"
  local route, verified = d.."/lookout-upstream.conf", "/var/run/lookout-dns.verified"
  local state = {phase="on",time=1800000000,ok=true,addr="0100007F",order=1,pid=3,live=true,inode="42"}
  local files = {[dir]=700,[owner]=600,[bin]=700,[conf]=600,[d]=755,[route]=600}
  local saved = {}
  local function mock(t,k,v)
    local old = t[k]
    saved[#saved+1] = function() t[k]=old end
    t[k]=v
  end
  mock(sys,"replay",false)
  mock(sys,"time",function() return state.time end)
  mock(sys,"sleep",function() end)
  mock(sys,"lstat",function(p)
    if files[p] then return {uid=0,type=(p==dir or p==d) and "dir" or "reg",modedec=files[p]} end
  end)
  mock(sys,"loadjson",function(p)
    if p==owner then return {phase=state.phase,v=1,provider=state.provider or "google_doh",id="main",bin="aa",conf="aa"} end
    return state.v or {}
  end)
  mock(sys,"writef_private",function(p,data)
    local v = sys.json.parse(data)
    if p==owner then state.phase=v.phase else T.eq(p,verified); state.v=v end
    return true
  end)
  mock(sys,"remove",function(p)
    if p==bin and state.block then return false end
    if p==verified then state.v=nil end
    files[p]=nil
    return true
  end)
  mock(sys,"rename",function(p) T.eq(p,dir); files[dir]=nil; return true end)
  mock(sys,"sh",function(c) return c:match("^uci") and "ok\n" or "aa  file\n" end)
  mock(sys,"exec",function(c)
    if c:match("service delete") then state.live=false
    else T.match(c,"dnsmasq restart"); state.pid=state.pid+1 end
    return 0
  end)
  mock(sys,"ubus",function(_,_,a)
    if a.name=="dnsmasq" then
      return {dnsmasq={instances={main={running=true,pid=state.pid,command={"dnsmasq","-C","/var/etc/dnsmasq.conf.main"}}}}}
    end
    if not state.live then return {} end
    local cmd = {bin,"-l","127.0.0.1","-p","5354","-u",conf,"-b","1.1.1.1:53","--timeout=4s"}
    return {["lookout-dns"]={instances={main={running=true,pid=4,command=cmd}}}}
  end)
  mock(sys,"open",function(p)
    T.eq(p,"/proc/self/exe")
    return {read=function() return "\127ELF\1"..string.char(state.order) end,close=function() end}
  end)
  mock(sys,"ls",function() return {"1"} end)
  mock(sys,"readlink",function(p)
    if state.live then return p:match("/exe$") and bin or "socket:[42]" end
  end)
  mock(sys,"readf",function(p)
    if p==conf and state.legacy then return "profile abcdef\n" end
    if p==route and files[p] then return "# lookout upstream v1\nno-resolv\nserver=127.0.0.1#5354\n" end
    if p=="/proc/net/udp" or p=="/proc/net/tcp" then
      return "0: "..state.addr..":14EA remote 0A 0 0 0 0 0 "..state.inode
    end
  end)
  mock(F,"eligible",function() return "main" end)
  mock(F,"lookup",function(port)
    state.probes=(state.probes or 0)+1
    if port==53 and state.offline then return false end
    return port==53 and not files[route] or state.ok
  end)
  mock(D,"read_dnsmasq",function() return {provider="isp"} end)
  state.rearm=function()
    local queued
    F.rearm("run",{submit=function(_,name) queued=name end},{})
    return queued
  end
  local ok,err=pcall(test,state,files,conf,route)
  for i=#saved,1,-1 do saved[i]() end
  if not ok then error(err,0) end
end

T.test("DNS forwarder: never rearm a legacy profile or stop it under an attached route",function()
  installed(function(s,files,conf,route)
    s.provider,s.legacy="nextdns",true
    T.ok(F.status({}).degraded)
    T.eq(s.rearm(),nil)
    T.same({F.resume({})},{nil,"dns_unsupported"})
    T.ok(files[route] and s.live)
  end)
end)

T.test("DNS forwarder: refresh in worker, expire and invalidate stale success",function()
  installed(function(s)
    T.ok(F.resume({}))
    T.eq(s.rearm(),nil)
    s.time=s.time+60
    T.eq(s.rearm(),"dns_resume")
    T.eq(s.probes,2)
    T.ok(not F.status({}).degraded)
    s.ok=false
    T.same({F.resume({})},{nil,"dns_test"})
    T.ok(F.status({}).degraded)
    s.ok=true
    T.ok(F.resume({}))
    T.ok(not F.status({}).degraded)
    s.time=s.time+180
    T.ok(F.status({}).degraded)
  end)
end)

T.test("DNS forwarder: only native loopback and owned inodes on either byte order",function()
  installed(function(s)
    T.ok(F.resume({}))
    s.order=2
    T.ok(F.status({}).degraded)
    s.addr="7F000001"
    T.ok(not F.status({}).degraded)
    s.inode="43"
    T.ok(F.status({}).degraded)
    s.inode="42"
    s.addr="00000000"
    T.ok(F.status({}).degraded)
  end)
end)

T.test("DNS forwarder: package removal never reattaches a proxy after failed automatic DNS",function()
  installed(function(s,files,conf,route)
    s.offline=true
    T.same({F.restore(true)},{nil,"dns_unverified"})
    T.ok(not files[route] and files[conf] and s.live)
    T.eq(s.phase,"restore"); T.eq(s.rearm(),nil)
    s.offline=false
    T.eq(F.restore().provider,"isp")
  end)
end)

T.test("DNS forwarder: interrupted trial rolls back; cleanup survives a missing config",function()
  installed(function(s,files,conf,route)
    s.phase,s.ok,s.block="trial",false,true
    T.eq(s.rearm(),"dns_resume")
    T.same({F.resume({})},{nil,"dns_unverified"})
    T.eq(s.phase,"cleanup")
    T.ok(not files[conf] and not files[route] and not s.live)
    T.eq(s.rearm(),"dns_resume")
    s.block=false
    T.eq(F.restore().provider,"isp")
    T.ok(not F.present())
    T.eq(s.pid,4)
  end)
end)

T.test("DNS forwarder: private queue, no parameters in results or occupied-worker takeover", function()
  local spool = require "lookout.spool"
  local d = T.tmpdir()
  sys.mkdir(d .. "/cmd")
  local id = assert(spool.submit(d,"dns_provider",{request={provider="nextdns",profile="abcdef"}}))
  local f = d .. "/cmd/" .. id .. ".json"
  T.eq(sys.lstat(f).modestr,"rw-------")
  local reqs = spool.take(d)
  T.eq(reqs[1].args.request.profile,"abcdef")
  T.ok(not sys.lstat(f))
  local jobs = require("lookout.jobs").store({sys=sys,dir=d.."/cmd-done"})
  T.ok(jobs:put_secret(id,{action="dns_provider",args=reqs[1].args,lock="adguard"}))
  local lock = jobs.pdir .. "/adguard.lock"
  sys.writef(lock,"start replacement")
  T.eq(spool.claim(d,id),nil)
  T.eq(sys.readf(lock),"start replacement")
  T.eq(spool.result(d,id).error,"busy")
  T.ok(not sys.json.stringify(spool.result(d,id)):find("abcdef",1,true))
  os.execute("rm -rf " .. d)
end)
