-- Replace-by-name upstream API: refuse ambiguous identity and stale snapshots.
local T = ...
local sys = require "lookout.sys"
local http = require "lookout.adguard_http"
local links = require "lookout.adguard_connection"
local jobs = require "lookout.adguard_filter_job"
local CMD = require "lookout.commands"
local dns = require "lookout.dns_provider"
local policies = require "lookout.adguard_policies"
local function clone(x) return sys.json.parse(sys.json.stringify(x)) end
local function client(id)
  return {name="Family tablet",ids={id},use_global_settings=true,filtering_enabled=true,
    use_global_blocked_services=false,blocked_services={"chat"},tags={"user_child"},
    blocked_services_schedule={time_zone="UTC"},ignore_querylog=true,ignore_statistics=true,
    upstreams_cache_enabled=true,upstreams_cache_size=1234,parental_enabled=false,
    safe_search={enabled=false,bing=true,google=false},safebrowsing_enabled=false}
end
local address = "02:34:56:78:90:ab"
local function request(d)
  return {action="policy",rev=d.rev,key=d.devices[1] and d.devices[1].key,inherit=false,filtering=true,
    parental=true,safe_search=true,safe_browsing=true,inherit_services=false,blocked={"video"},dns="inherit"}
end
local function rig(fn)
  local ctx = {cfg={},run=T.tmpdir()}
  local x = { clients={client("tablet")}, posts=0, probes=0, gets=0,
    dhcp={enabled=true,leases={},static_leases={}},
    link={url="http://127.0.0.1:3000",user="test",password="secret",generation="v1",editable=true} }
  local real = {http.get,http.post,links.load,dns.read_dnsmasq,dns.test_encrypted}
  http.get = function(_,c,path)
    x.gets = x.gets+1
    if path == "/control/clients" then
      local result = {clients=clone(x.clients),auto_clients={{name="secret"}}}
      if x.concurrent then x.clients[1].ignore_querylog=true end
      return result
    end
    if path == "/control/dhcp/status" then return x.dhcp end
    T.eq(path,"/control/blocked_services/all")
    return {blocked_services={{id="video",name="Video",icon_svg="secret"},{id="chat",name="Chat"}}}
  end
  http.post = function(_,c,path,b)
    x.posts=x.posts+1
    if x.fail then return nil,"adguard_unverified" end
    if path == "/control/clients/add" then x.clients[#x.clients+1] = clone(b)
    else
      T.eq(path,"/control/clients/update")
      T.eq(b.name,x.clients[1].name)
      x.clients[1]=clone(b.data)
      if x.strip then x.clients[1].ignore_querylog=false end
    end
    if x.omit_empty then
      for _,record in ipairs(x.clients) do
        for _,k in ipairs({"blocked_services","tags","upstreams"}) do
          if record[k] and #record[k]==0 then record[k]=nil end
        end
      end
    end
    return {}
  end
  dns.read_dnsmasq=function() return {count=1,inst={port=54},domain="home.arpa"} end
  dns.test_encrypted=function(_,id)
    x.probes=x.probes+1
    if x.race then x.clients[1].ids={"other"} end
    if x.offline then return nil,"dns_test" end
    return true
  end
  links.load=function() return x.link end
  function x.run(a)
    local clean,why = CMD.validate("adguard_filter",{request=a or {action="policies"}})
    if not clean then return nil,why end
    local r,err = policies.run(ctx,x.link,clean.request)
    if r then T.ok(not sys.json.stringify(r):find("secret",1,true)) end
    return r,err
  end
  local ok,err=pcall(fn,x)
  http.get,http.post,links.load,dns.read_dnsmasq,dns.test_encrypted=unpack(real)
  if not ok then error(err,0) end
end
T.test("adguard policies: filtering grant required; provider and client writes share lock",function()
  rig(function(x)
    x.link.editable=false
    local h=jobs.handlers({cfg={}}).adguard_filter
    T.eq(select(2,h({request={action="policies"}})),"adguard_readonly")
    T.eq(x.gets,0)
    for _,k in ipairs({"dns_provider","adguard_filter"}) do
      T.ok(CMD.spec(k).queue); T.eq(CMD.spec(k).background,"adguard")
    end
  end)
end)
T.test("adguard policies: no IP, CIDR, arbitrary MAC, duplicate identity, path or unknown service",function()
  rig(function(x)
    local d=assert(x.run())
    for _,id in ipairs({"10.0.0.1","::1","192.168.0.0/24",address,"-bad","bad-","x/other","A",string.rep("x",64)}) do
      local a=request(d); a.key=nil; a.client_id=id
      T.eq(select(2,x.run(a)),"adguard_invalid")
    end
    local a=request(d); a.key=nil; a.client_id="tablet"
    T.eq(select(2,x.run(a)),"adguard_duplicate")
    for k,v in pairs({client_id="other",filtering=1,blocked={"bogus"},dns="https://invalid",name="other",data={}}) do
      a=request(d); a[k]=v
      T.eq(select(2,x.run(a)),"adguard_invalid")
    end
    T.eq(x.posts,0)
  end)
end)
T.test("adguard policies: reject overly deep client metadata before any write",function()
  rig(function(x)
    local a = request(assert(x.run()))
    local extra = {enabled=true}
    for i=1,12 do extra = {child=extra} end
    x.clients[1].extra = extra
    T.eq(select(2,x.run()),"adguard_unsupported")
    T.eq(select(2,x.run(a)),"adguard_unsupported")
    T.eq(x.posts,0)
  end)
end)
T.test("adguard policies: preserve metadata, dormant values and search engine choices",function()
  rig(function(x)
    local d=assert(x.run())
    local a=request(d)
    local changed=assert(x.run(a))
    local raw=x.clients[1]
    T.ok(raw.safe_search.enabled and raw.safe_search.bing and not raw.safe_search.google)
    T.ok(raw.parental_enabled and raw.safebrowsing_enabled and raw.ignore_querylog and raw.ignore_statistics)
    T.eq(raw.upstreams_cache_size,1234); T.eq(raw.tags[1],"user_child")
    T.eq(raw.blocked_services_schedule.time_zone,"UTC"); T.eq(raw.blocked_services[1],"video")
    T.eq(select(2,x.run(a)),"adguard_stale")
    a=request(changed); a.inherit=true; a.inherit_services=true; a.blocked={}; a.parental=false
    local inherited=assert(x.run(a)).devices[1]
    T.ok(inherited.inherit and inherited.inherit_services and inherited.parental)
    T.eq(inherited.blocked[1],"video")
    T.eq(x.posts,2)
  end)
end)
T.test("adguard policies: only single stable IDs, not arbitrary leases, expired or conflicting addresses",function()
  rig(function(x)
    x.clients={client("10.0.0.5"),client("multi")}
    x.clients[2].ids={"multi","two"}; x.clients[2].name="Multiple"
    local l={mac=address,ip="10.0.0.6",expires="2000-01-01T00:00:00Z"}
    x.dhcp.leases={l}
    local d=assert(x.run())
    T.eq(#d.devices,0); T.eq(d.skipped,2)
    l.expires="2037-01-01T00:00:00Z"
    d=assert(x.run())
    T.eq(d.devices[1].identifier,address); T.ok(not d.devices[1].configured)
    local a=request(d)
    x.dhcp.enabled=false
    T.eq(select(2,x.run(a)),"adguard_stale")
    x.dhcp.enabled=true; l.ip="10.0.0.5"
    T.eq(#assert(x.run()).devices,0)
    l.ip="10.0.0.6"; x.dhcp.static_leases={{mac="02:00:00:00:00:06",ip=l.ip}}
    T.eq(#assert(x.run()).devices,0)
    x.dhcp.static_leases={}; x.clients[1].ids={"10.0.0.0/24"}
    T.eq(#assert(x.run()).devices,0)
    x.clients[1].ids={"10.0.0.5"}
    local saved=assert(x.run(a))
    T.eq(x.clients[3].ids[1],address); T.ok(saved.devices[1].configured)
    T.ok(x.clients[3].safe_search.google and x.clients[3].safe_search.youtube)
    x.dhcp.leases={}
    T.eq(#assert(x.run()).devices,0)
  end)
end)
T.test("adguard policies: reject replaced links and client IDs, including changes during resolver test",function()
  rig(function(x)
    local a=request(assert(x.run()))
    x.link.generation="new"
    T.eq(select(2,x.run(a)),"adguard_stale")
    a=request(assert(x.run())); x.clients[1].ignore_statistics=false
    T.eq(select(2,x.run(a)),"adguard_stale")
    a=request(assert(x.run())); a.dns="google_doh"
    T.eq(select(2,x.run(a)),"adguard_readonly")
    x.link.managed=true; a.rev=assert(x.run()).rev
    a.key=assert(x.run()).devices[1].key
    x.offline=true
    T.eq(select(2,x.run(a)),"dns_test")
    x.offline=false; x.race=true
    T.eq(select(2,x.run(a)),"adguard_stale")
    T.eq(x.posts,0); T.eq(x.probes,2)
  end)
end)
T.test("adguard policies: encrypted override retains local suffix, reset and custom lock",function()
  rig(function(x)
    x.link.managed=true
    local a=request(assert(x.run())); a.dns="adguard_doq"
    local d=assert(x.run(a))
    T.eq(d.devices[1].dns,"adguard_doq")
    T.same(x.clients[1].upstreams,{"[/home.arpa/]127.0.0.1:54",dns.ENCRYPTED.adguard_doq})
    T.eq(assert(x.run(request(d))).devices[1].dns,"inherit")
    x.clients[1].upstreams={"10.0.1.1"}
    a=request(assert(x.run()))
    T.eq(select(2,x.run(a)),"adguard_unsupported")
    a.dns="custom"; T.ok(x.run(a)); T.eq(x.clients[1].upstreams[1],"10.0.1.1")
    x.clients[1].upstreams={"https://user:secret@resolver.invalid/dns-query"}
    T.eq(#assert(x.run()).devices,0)
  end)
end)
T.test("adguard policies: one lease collection suffices, malformed siblings fail closed",function()
  rig(function(x)
    x.clients={}
    local l={mac=address,ip="10.0.0.6",expires="2037-01-01T00:00:00Z"}
    x.dhcp={enabled=true,leases={l}}
    T.eq(assert(x.run()).devices[1].identifier,address)
    x.dhcp={enabled=true,static_leases={l}}
    T.eq(assert(x.run()).devices[1].identifier,address)
    x.dhcp.leases=false
    T.eq(#assert(x.run()).devices,0)
  end)
end)
T.test("adguard policies: empty optional lists may disappear on add and reset",function()
  rig(function(x)
    x.clients={}; x.link.managed=true; x.omit_empty=true
    local a=request(assert(x.run())); a.client_id="tablet"; a.blocked={}
    local d=assert(x.run(a))
    a=request(d); a.dns="google_doh"
    d=assert(x.run(a))
    a=request(d); a.blocked={}
    d=assert(x.run(a))
    T.eq(d.devices[1].dns,"inherit"); T.eq(#d.devices[1].blocked,0)
    x.clients[1].tags=false
    T.eq(#assert(x.run()).devices,0)
  end)
end)
T.test("adguard policies: a retired service excludes the client from edits",function()
  rig(function(x)
    local a=request(assert(x.run()))
    x.clients[1].blocked_services={"retired"}
    local d=assert(x.run())
    T.eq(#d.devices,0); T.eq(d.skipped,1)
    a.rev=d.rev
    T.eq(select(2,x.run(a)),"adguard_stale"); T.eq(x.posts,0)
  end)
end)
T.test("adguard policies: recheck privacy before a filtering-only update",function()
  rig(function(x)
    x.clients[1].ignore_querylog=false
    local a=request(assert(x.run()))
    x.concurrent=true
    T.eq(select(2,x.run(a)),"adguard_stale")
    T.eq(x.posts,0); T.ok(x.clients[1].ignore_querylog)
  end)
end)
T.test("adguard policies: one attempt on ambiguous writes, require full readback",function()
  rig(function(x)
    local a=request(assert(x.run())); x.fail=true
    T.eq(select(2,x.run(a)),"adguard_unverified"); T.eq(x.posts,1)
    x.fail=false; x.strip=true
    T.eq(select(2,x.run(a)),"adguard_unverified"); T.eq(x.posts,2)
  end)
end)

T.test("adguard policies: malformed addresses and lease timestamps cannot identify devices",function()
  rig(function(x)
    x.clients={}
    local lease={mac=address,ip="10.0.0.9",expires="2037-01-01T00:00:00Z"}
    x.dhcp.leases={lease}
    for _,ip in ipairs({"999.1.1.1","10.0.0.09","0.0.0.0","255.255.255.255"}) do
      lease.ip=ip
      T.eq(#assert(x.run()).devices,0)
    end
    lease.ip="10.0.0.9"
    for _,expires in ipairs({"2037-01-01T00:00:00bad","2037-02-31T00:00:00Z","2037-01-01T25:70:00Z"}) do
      lease.expires=expires
      T.eq(#assert(x.run()).devices,0)
    end
    lease.expires="2037-01-01T00:00:00.123+05:30"
    T.eq(#assert(x.run()).devices,1)
  end)
end)
