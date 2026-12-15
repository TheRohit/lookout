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
  for _,k in ipairs({"report-client-info","setup-router","auto-activate","detect-captive-portals","use-hosts"}) do
    T.ok(c:find("\n"..k.." false\n",1,true))
  end
  T.ok(c:find("\nlisten 127.0.0.1:5354\n",1,true))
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
