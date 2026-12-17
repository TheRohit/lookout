-- Filtering jobs use a saved target, a fresh revision and one verified POST.
local T = ...
local sys = require "lookout.sys"
local api = require "lookout.adguard_http"
local links = require "lookout.adguard_connection"
local jobs = require "lookout.adguard_filter_job"
local store = require "lookout.store"
local CMD = require "lookout.commands"
local function rig(fn)
  local ctx = { cfg={data_dir="/data"}, run="/run" }
  local x = { c={url="http://127.0.0.1:8081", user="demo", password="secret", generation="test", editable=false},
    f={enabled=true,filters={},user_rules={"! retained", "||other.org^"}}, n=0, privacy={}, on=true }
  local old = {}
  local function stub(t,k,v) old[#old+1]={t,k,t[k]}; t[k]=v end
  stub(sys,"now",function() return x.now or 100 end)
  stub(links,"load",function() return x.c end)
  stub(links,"permission",function(_,c,on) T.eq(c,x.c); c.editable=on; x.saved=true; return true end)
  stub(store,"attach",function() return {mode=x.storage or "flash",path="/data",fallback=x.missing==true} end)
  stub(sys,"stat",function(p) if not x.lost and p=="/data" then return {type="dir"} end end)
  stub(sys,"readf",function() return x.marker end)
  stub(sys,"lstat",function() if x.link then return {type="lnk"} end end)
  stub(require("lookout.query_permit"),"allowed",function(_,id) return id=="test" end)
  stub(sys,"read_checked",function(path)
    T.eq(path,"/data/privacy.json")
    if x.file_error then return nil,x.file_error end
    return x.raw or sys.json.stringify(x.privacy)
  end)
  stub(api,"get",function(_,c,path)
    T.eq(c,x.c)
    if x.saved and x.offline then return nil,"adguard_unreachable" end
    if path=="/control/status" then return {protection_enabled=x.on, protection_disabled_duration=x.ms, running=true} end
    if path=="/control/filtering/status" then
      if x.delay then x.now=x.now+x.delay; x.on=true; x.ms=nil end
      return x.f
    end
    T.eq(path,"/control/querylog?limit=50")
    x.queries=true
    return {data={{question={name="Ads.Example.com."},time="2026-12-14T12:01:00Z",client="192.168.1.8",reason="FilteredBlackList",upstream="secret"},
                  {question={name="https://secret/"},time="2026-12-14T12:00:00Z"}}}
  end)
  stub(api,"post",function(_,c,path,body)
    T.eq(c,x.c); x.n=x.n+1; x.last=path
    if x.timeout then error("secret") end
    if not x.ignore then
      if path=="/control/protection" then x.on=body.enabled end
      if path=="/control/filtering/set_rules" then x.f.user_rules=body.rules end
    end
    return {updated=0}
  end)
  local function run(a)
    local clean = assert(CMD.validate("adguard_filter", {request=a or {action="status"}}))
    local out = CMD.run(jobs.handlers(ctx).adguard_filter,clean,{id="test"})
    T.ok(not sys.json.stringify(out):find("secret"))
    return out.result,out.error
  end
  local ok,err=pcall(fn,x,run,ctx.cfg)
  for _,s in ipairs(old) do s[1][s[2]]=s[3] end
  if not ok then error(err,0) end
end
T.test("adguard_filter: private queries expire and the old rules editor respects the lock",function()
  local sp=require "lookout.spool"
  local run=T.tmpdir(); sys.mkdir(run.."/cmd",run.."/cmd-done/private",run.."/setup")
  local old=sys.exec; sys.exec=function() end
  local read,up=sys.readf,"100.00"
  sys.readf=function(p) if p=="/proc/uptime" then return up end; return read(p) end
  local ok,err=pcall(function()
    local start=sp.starter({run=run,base=".",queries_ok=function() return true end})
    local id=assert(sp.submit(run,"adguard_filter",{request={action="queries"}}))
    T.eq(sys.lstat(run.."/cmd/"..id..".json").modestr,"rw-------")
    sp.process(run,{},{start=start}); T.ok(require("lookout.query_permit").allowed(run,id))
    local req=assert(sp.claim(run,id))
    local legacy=assert(sp.submit(run,"adblock_allow",{domain="example.org"}))
    local deny=assert(sp.submit(run,"adblock_deny",{domain="example.org",block=true}))
    sp.process(run,{},{start=start}); T.eq(sp.result(run,legacy).error,"adguard_busy")
    T.eq(sp.result(run,deny).error,"adguard_busy")
    local o={ok=true,result={ok=true,queries={{domain="example.org"}}}}
    sp.record(run,id,o,"adguard_filter"); T.ok(sp.result(run,id).result.queries)
    up="131.00"
    T.eq(sp.result(run,id).error,"adguard_privacy")
    assert(sp.submit(run,"device_privacy",{enabled=true,mac="02:00:5e:00:00:02"}))
    sp.process(run,{device_privacy=function() return true end},{start=start})
    T.ok(not require("lookout.query_permit").allowed(run,id)); T.eq(sp.result(run,id).error,"adguard_privacy")
    sp.record(run,id,o,"adguard_filter"); T.eq(sp.result(run,id).error,"adguard_privacy")
    sp.release(run,req)
    T.writef(run.."/setup/restart","1")
    local fired=false
    local handlers={adblock_update=function() fired=true; return true end}
    local pending=assert(sp.submit(run,"adblock_update",{}))
    sp.process(run,handlers,{start=start})
    T.eq(sp.result(run,pending).error,"adguard_busy"); T.eq(fired,false)
    sys.remove(run.."/setup/restart")
    assert(sp.submit(run,"adblock_update",{}))
    sp.process(run,handlers,{start=start}); T.ok(fired)

    -- Erasure revokes a still-live query result before resetting the collector.
    -- The reset barrier must take priority over both worker and legacy paths.
    id=assert(sp.submit(run,"adguard_filter",{request={action="queries"}}))
    sp.process(run,{},{start=start})
    sp.record(run,id,o,"adguard_filter"); T.ok(sp.result(run,id).result.queries)
    local collector={}
    handlers.reset_all=function()
      T.eq(sp.result(run,id).error,"adguard_privacy")
      collector.reset_restart=true
      return true
    end
    local reset=assert(sp.submit(run,"reset_all",{}))
    deny=assert(sp.submit(run,"adblock_deny",{domain="example.org",block=true}))
    local query=assert(sp.submit(run,"adguard_filter",{request={action="queries"}}))
    sp.process(run,handlers,{start=start,collector=collector})
    T.ok(sp.result(run,reset).ok)
    T.match(sp.result(run,deny).error,"Retry"); T.match(sp.result(run,query).error,"Retry")
    T.ok(not require("lookout.query_permit").allowed(run,query))
  end)
  sys.readf=read
  sys.exec=old; assert(ok,err)
end)
T.test("adguard_filter: access is explicit, revision bound, and not ownership",function()
  rig(function(x,run,cfg)
    local d=assert(run()); T.eq(d.editable,false); T.eq(#d.rules,0)
    T.eq(select(2,run({action="protection",enabled=false,rev=d.rev})),"adguard_readonly")
    local granted=assert(run({action="permission",enabled=true,rev=d.rev}))
    T.eq(granted.editable,true); T.eq(granted.managed,false); T.eq(x.n,0)
    T.eq(select(2,run({action="protection",enabled=false,rev=d.rev})),"adguard_stale")
    local off=assert(run({action="protection",enabled=false,rev=granted.rev})); T.eq(off.protection,false)
    x.f.user_rules[3]="! edited elsewhere"; x.offline=true
    T.eq(select(2,run({action="permission",enabled=false,rev=off.rev})),"adguard_stale")
    local revoked=assert(run({action="permission",enabled=false,rev=off.grant_rev})); T.eq(revoked.editable,false); T.eq(x.n,1)
    cfg.topology="ap"; T.eq(select(2,run()),"adguard_unsupported")
  end)
end)
T.test("adguard_filter: confirmed permission survives status outage",function()
  rig(function(x,run)
    x.offline=true
    local saved=assert(run({action="permission",enabled=true,rev=run().rev}))
    T.ok(saved.permission_saved); T.ok(saved.editable); T.ok(saved.status_unavailable); T.eq(saved.rev,nil)
  end)
end)
T.test("adguard_filter: slow list reads cannot extend a pause",function()
  rig(function(x,run)
    x.now,x.on,x.ms,x.delay=100,false,1000,1.5
    local d=assert(run()); T.ok(d.protection); T.eq(d.paused_until,nil)
    x.now,x.on,x.ms=200,false,5000
    T.eq(run().paused_until,205)
  end)
end)
T.test("adguard_filter: refuse external edits and verify writes without replay",function()
  rig(function(x,run)
    x.c.editable=true
    local a={action="domain",domain="news.example.org",mode="allow",rev=run().rev}
    x.f.user_rules[3]="! external change"
    T.eq(select(2,run(a)),"adguard_stale"); T.eq(x.n,0)
    a.rev=run().rev; x.ignore=true
    T.eq(select(2,run(a)),"adguard_unverified"); T.eq(x.n,1)
    x.ignore=false; x.timeout=true
    T.eq(select(2,run(a)),"adguard_unverified"); T.eq(x.n,2)
    x.timeout=false; local d=assert(run(a)); T.eq(x.n,3)
    T.same(d.rules,{"! retained","||other.org^","! external change","@@||news.example.org^"})
    local refresh=run({action="refresh",allow=false,rev=d.rev})
    T.eq(refresh.updated,0); T.eq(refresh.updates_confirmed,false)
  end)
end)
T.test("adguard_filter: query window is explicit, sanitized, and honors privacy settings",function()
  rig(function(x,run,cfg)
    local a={action="queries",search="ads."}
    T.eq(select(2,run(a)),"adguard_readonly")
    x.c.editable=true; x.raw="  "; T.eq(select(2,run(a)),"adguard_privacy"); x.raw=nil; x.privacy.hidden=true
    T.eq(select(2,run(a)),"adguard_privacy"); x.privacy.hidden=nil; x.missing=true
    T.eq(select(2,run(a)),"adguard_privacy"); T.eq(x.queries,nil); x.missing=false
    x.file_error="unreadable"; T.eq(select(2,run(a)),"adguard_privacy")
    x.file_error="missing"; x.lost=true; T.eq(select(2,run(a)),"adguard_privacy")
    x.lost=false; x.storage="usb"; T.eq(select(2,run(a)),"adguard_privacy")
    x.marker="wrong"; T.eq(select(2,run(a)),"adguard_privacy")
    x.marker="lookout\n"; T.ok(run(a).queries)
    x.storage="flash"; x.link=true; T.eq(select(2,run(a)),"adguard_privacy")
    x.link=false; T.ok(run(a).queries) -- fresh install, no privacy file yet
    x.file_error=nil
    local d=assert(run(a)); T.eq(#d.queries,1); T.eq(d.queries[1].blocked,true); T.eq(d.queries[1].client,nil)
    cfg.per_device_domains=true; T.eq(run(a).queries[1].client,"192.168.1.8")
    T.eq(#run({action="queries",search="nomatch"}).queries,0); T.eq(x.n,0)
  end)
end)

T.test("adguard_filter: disabling site lists revokes cached and pending replies, including root writes",function()
  for _,root in ipairs({true,false}) do
    local sp=require "lookout.spool"
    local base=T.tmpdir()
    local run=base.."/run"
    sys.mkdir(run.."/cmd",run.."/cmd-done/private")
    T.writef(base.."/lookout.conf","config lookout 'main'\n\toption per_device_domains '1'\n")
    local ctx={cfg={run_dir=run,data_dir=base},base=base,data=base,run=run}
    local H=require("lookout.actions").new(ctx)
    local start=sp.starter({run=run,base=base,queries_ok=function() return true end})
    local id=assert(sp.submit(run,"adguard_filter",{request={action="queries"}}))
    local old=sys.exec; sys.exec=function() end
    local ok,err=pcall(sp.process,run,{},{start=start});sys.exec=old;assert(ok,err)
    local req=assert(sp.claim(run,id))
    local o={ok=true,result={ok=true,queries={{domain="example.org",client="192.168.1.8"}}}}
    sp.record(run,id,o,"adguard_filter"); T.ok(sp.result(run,id).result.queries)
    local args={set={per_device_domains=false}}
    if root then
      local r=CMD.new({root=true,run=run,handlers=H}).call("features",args,0)
      T.ok(r.ok)
    else
      local change=assert(sp.submit(run,"features",args))
      sp.process(run,H,{start=start});T.ok(sp.result(run,change).ok)
    end
    T.eq(require("lookout.config").read_features(base).per_device_domains,false)
    T.eq(sp.result(run,id).error,"adguard_privacy")
    sp.record(run,id,o,"adguard_filter")
    T.eq(sp.result(run,id).error,"adguard_privacy")
    sp.release(run,req)
  end
end)
