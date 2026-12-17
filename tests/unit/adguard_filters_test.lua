local T = ...
local M = require "lookout.adguard_filters"
local sys = require "lookout.sys"
local base = "https://adguardteam.github.io/HostlistsRegistry/assets/filter_"
local function fixture()
  return {protection_enabled=true}, {enabled=true,
    filters={{id=1,name="Base",url=base.."1.txt",enabled=true,rules_count=5}},
    whitelist_filters={{id=2,name="Exceptions",url=base.."2.txt",enabled=false,rules_count=2}},
    user_rules={"! keep", "||EXAMPLE.com^", "", "@@||example.com^$important", "# unchanged\t"}}
end
local function doc(st,f) return assert(M.status(st,f,false,true,"connection")) end
local function plan(d,f,a)
  a.rev = a.rev or d.rev
  return M.plan(assert(M.validate(a)),d,f)
end
local rev = string.rep("a",64)
T.test("adguard_filters: strict action schemas and subscription authorities", function()
  for _, a in ipairs({{}, {action="status",rev=rev}, {action="queries",search="\n"}, {action="permission",enabled=1,rev=rev},
    {action="protection",enabled=false}, {action="protection",enabled=true,minutes=5,rev=rev},
    {action="protection",enabled=false,minutes=15,rev=rev}, {action="remove",id="1",rev=rev},
    {action="rules",rules={[2]="gap"},rev=rev}, {action="rules",rules={"a\nb"},rev=rev},
    {action="domain",domain="a..com",mode="block",rev=rev}, {action="refresh",allow=false,url="extra",rev=rev}}) do
    T.eq(M.validate(a),nil)
  end
  for _, url in ipairs({"http://example.com", "https://127.0.0.1/", "https://[::1]/", "https://localhost/",
    "https://router.lan", "https://a.local", "https://private@a.com", "https://a.com?secret", "https://a.com/#x",
    "https://a.com:443/", "https://a.com\\@localhost", "https://a.com%00/", "/tmp/filter"}) do
    T.eq(M.validate({action="add",url=url,name="List",allow=false,rev=rev}),nil)
  end
  T.ok(M.validate({action="queries",search="client"})); T.ok(M.validate({action="permission",enabled=false,rev=rev}))
end)

T.test("adguard_filters: private snapshot, connection-bound revisions, stale and readonly writes", function()
  local s,f = fixture()
  local d = doc(s,f)
  T.eq(#d.rev,64); T.eq(#d.lists,2); T.eq(d.lists[2].allow,true)
  f.filters[1].last_updated = "2018-10-30T12:18:57+03:00"
  T.eq(doc(s,f).rev,d.rev); T.ok(doc(s,f).lists[1].updated)
  T.ok(M.status(s,f,false,true,"other").rev ~= d.rev)
  T.ok(M.status(s,f,true,false,"other").editable)
  local ro = M.status(s,f,false,false,"connection")
  local _,err = plan(ro,f,{action="refresh",allow=false}); T.eq(err,"adguard_readonly")
  f.filters[1].url = "https://secret@example.com/list"
  f.filters[1].name = f.filters[1].url
  local fresh = doc(s,f)
  T.ok(not sys.json.stringify(fresh):find("secret"))
  _,err = plan(fresh,f,{action="refresh",allow=false,rev=d.rev}); T.eq(err,"adguard_stale")
  _,err = plan(fresh,f,{action="remove",id=fresh.lists[1].id}); T.eq(err,"adguard_private")
  T.eq(plan(fresh,f,{action="refresh",allow=false}),nil)
  f.filters[1].id = 2; T.eq(M.status(s,f,false,true,"connection"),nil)
end)

T.test("adguard_filters: preserve unrelated rules verbatim and verify the full replacement", function()
  local s,f = fixture()
  local p = plan(doc(s,f),f,{action="domain",domain="Example.COM",mode="allow"})
  T.eq(p.path,"/control/filtering/set_rules"); T.eq(p.verify(doc(s,f),f),false)
  T.eq(table.concat(p.body.rules,"\n"),"! keep\n\n@@||example.com^$important\n# unchanged\t\n@@||example.com^")
  f.user_rules = p.body.rules; T.ok(p.verify(doc(s,f),f))
  T.eq(#plan(doc(s,f),f,{action="domain",domain="example.com",mode="clear"}).body.rules,4)
  T.eq(#plan(doc(s,f),f,{action="rules",rules={}}).body.rules,0)
  f.user_rules = {string.rep("x",8192)}
  T.eq(plan(doc(s,f),f,{action="domain",domain="example.com",mode="block"}),nil)
  local many = {}; for i=1,257 do many[i] = "x" end
  for _,rules in ipairs({many,{string.rep("x",8193)},{"! https://private.example.com/token"},{false},false}) do
    f.user_rules = rules
    local d = doc(s,f); T.ok(d.rules_locked); T.eq(#d.rules,0)
    T.eq(plan(d,f,{action="rules",rules={}}),nil)
    T.eq(plan(d,f,{action="domain",domain="example.com",mode="clear"}),nil)
  end
end)

T.test("adguard_filters: allowlist endpoints, duplicate URLs and readback", function()
  local s,f = fixture()
  local d = doc(s,f)
  local id = d.lists[2].id
  local p = plan(d,f,{action="toggle",id=id,enabled=true})
  T.eq(p.path,"/control/filtering/set_url"); T.ok(p.body.whitelist); T.eq(p.body.data.url,p.body.url)
  T.eq(p.verify(d,f),false); f.whitelist_filters[1].enabled=true; T.ok(p.verify(doc(s,f),f))
  local _,err = plan(doc(s,f),f,{action="add",name="Dup",url=p.body.url,allow=false}); T.eq(err,"adguard_duplicate")
  p = plan(doc(s,f),f,{action="remove",id=id}); T.ok(p.body.whitelist); T.eq(p.verify(doc(s,f),f),false)
  local old = f.whitelist_filters; f.whitelist_filters={}; T.ok(p.verify(doc(s,f),f))
  T.eq(M.validate({action="add",name="Exceptions",url=old[1].url,allow=true,rev=rev}),nil)
  p = plan(doc(s,f),f,{action="add",name="Exceptions",url=old[1].url,allow=false})
  T.eq(p.verify(doc(s,f),f),false); f.filters[2]=old[1]; T.ok(p.verify(doc(s,f),f))
  f.filters[2]=nil; f.whitelist_filters=old
  T.ok(plan(doc(s,f),f,{action="refresh",allow=true}).body.whitelist)
end)

T.test("adguard_filters: existing URL aliases do not block unrelated list actions", function()
  local s,f = fixture()
  f.whitelist_filters[1].url = base:gsub("adguardteam","ADGUARDTEAM").."1.txt"
  local d=doc(s,f)
  T.ok(plan(d,f,{action="refresh",allow=false}))
  T.ok(plan(d,f,{action="toggle",id=d.lists[1].id,enabled=false}))
  T.ok(plan(d,f,{action="remove",id=d.lists[2].id}).body.whitelist)
  T.ok(plan(d,f,{action="add",name="Other",url=base.."2.txt",allow=false}))
  local _,err=plan(d,f,{action="add",name="Dup",url=f.filters[1].url,allow=false})
  T.eq(err,"adguard_duplicate")
  f.filters[2]={id=3,name="Duplicate",url=f.filters[1].url,enabled=false,rules_count=0}
  local fresh=doc(s,f)
  T.eq(fresh.lists[1].can_toggle,false); T.eq(fresh.lists[2].can_remove,false)
  T.ok(fresh.lists[3].can_remove)
  T.eq(select(2,plan(fresh,f,{action="remove",id=fresh.lists[1].id})),"adguard_unsupported")
end)

T.test("adguard_filters: pause uses milliseconds without a ticking revision", function()
  local s,f = fixture()
  local p = plan(doc(s,f),f,{action="protection",enabled=false,minutes=5})
  T.eq(p.body.duration,300000); s.protection_enabled=false; T.eq(p.verify(doc(s,f)),false)
  s.protection_disabled_duration=299900; local d=doc(s,f); T.ok(p.verify(d)); T.ok(d.paused_until > sys.now())
  local observed=assert(M.status(s,f,false,true,"connection",100))
  s.protection_disabled_duration=298900
  T.eq(M.status(s,f,false,true,"connection",101).rev,observed.rev)
  T.ok(M.current(observed.rev,M.status(s,f,false,true,"connection",102)))
  s.protection_disabled_duration=3600000
  T.eq(select(2,plan(doc(s,f),f,{action="protection",enabled=true,rev=d.rev})),"adguard_stale")
end)

T.test("adguard_filters: only enabled catalog entries may be downloaded", function()
  local s,f = fixture()
  for _,url in ipairs({"https://lists.example.com/base",base.."1.txt/extra","/tmp/local"}) do
    T.eq(M.validate({action="add",url=url,name="List",allow=false,rev=rev}),nil)
    f.filters[2]={id=3,name="External",url=url,enabled=false,rules_count=0}
    local d=doc(s,f)
    T.eq(d.lists[2].can_refresh,false); T.eq(d.lists[2].can_toggle,false)
    T.eq(plan(d,f,{action="toggle",id=d.lists[2].id,enabled=true}),nil)
    T.ok(plan(d,f,{action="refresh",allow=false}))
    f.filters[2].enabled=true
    T.eq(plan(doc(s,f),f,{action="refresh",allow=false}),nil)
    T.ok(plan(doc(s,f),f,{action="refresh",allow=true}))
  end
end)
