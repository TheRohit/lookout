-- The transaction boundary, with an in-memory rpcd and clock. No real UCI or ubus calls.
local T = ...
local sys = require "lookout.sys"
local W = require "lookout.wifi_net"
local C = require "lookout.wifi_change"
local CMD = require "lookout.commands"
local function copy(o)
  if type(o) ~= "table" then return o end
  local c = {}; for k,v in pairs(o) do c[k] = copy(v) end; return c
end
local function trial(fn)
  local saved, oldCollect, oldBridge = {}, W.collect, W.bridge
  for k, v in pairs(sys) do saved[k] = v end
  local sid, mac = string.rep("f",32), "02:00:00:00:00:01"
  local ctx = { cfg={ profile="generic" }, run="/run", base="/lookout", collector={} }
  local a = { action="rename", radio="radio0", id="home", expected_ssid="Home", ssid="New" }
  local x = { now=500, clients={}, live=true, calls={}, files={}, data={
    home={ [".type"]="wifi-iface", mode="ap", device="radio0", ssid="Home", key="Old secret" },
    other={ [".type"]="wifi-iface", mode="ap", device="radio0", ssid="Other" }
  } }
  local journal = "/run/wifi-trial.json"
  local snap, recovery = "/var/run/rpcd/snapshot-files/wireless", "/run/wifi-recovery"
  x.config = "before"
  x.snap, x.recovery = snap, recovery
  for _, s in pairs(x.data) do s.encryption="psk2"; s.key=s.key or "Other secret" end
  local function clean(t)
    if type(t) == "table" then for k,v in pairs(t) do clean(k); clean(v) end
    elseif type(t) == "string" then assert(t ~= sid and not t:find("secret",1,true)) end
  end
  sys.replay = false
  sys.rpc_methods = function() return not x.unsupported end
  sys.time = function() return x.now end
  sys.statvfs = function(p) return { free=x.full == p and 0 or 1024*1024 } end
  sys.rename = function() error("must retain the recovery copy") end
  sys.stat = function(p)
    if x.files[p] or p:match("/uci%-.+/wireless$") then return {size=1} end
  end
  sys.age = function() return x.channel end
  sys.ls = function()
    if not x.delta then return {} end
    return x.concurrent and {"uci-randomdir", "uci-second"} or {"uci-randomdir"}
  end
  sys.open = function(p) assert(p == "/dev/urandom"); return { read=function() return string.rep("b",16) end, close=function() end } end
  sys.readf = function(p)
    if p == "/proc/uptime" then return tostring(x.now) end
    if p == "/etc/config/wireless" then return x.config end
    if p:match("wifi%-reload%-") then return x.files[p]=="armed" and not x.no_event and "seen" or "waiting" end
    if p == "/var/run/hostapd-phy0.conf" then
      local out={}
      for id,s in pairs(x.stale_live and x.orig or x.data) do
        if s.disabled ~= "1" then
          local modes = ({psk2="WPA-PSK",sae="SAE",["sae-mixed"]="WPA-PSK SAE"})[s.encryption]
          out[#out+1]=table.concat({"bss="..id, "ssid="..s.ssid, "wpa=2", "wpa_key_mgmt="..modes,
            (#s.key==64 and "wpa_psk=" or "wpa_passphrase=")..s.key, "ap_isolate="..(x.ap_isolate or s.isolate or "0"), "ignore_broadcast_ssid="..(s.hidden or "0")}, "\n")
        end
      end
      return table.concat(out,"\n")
    end
    return x.files[p]
  end
  sys.exec = function(c) clean(c); assert(c:find("wifi-watch.uc",1,true)) end
  sys.sh = function(c)
    clean(c)
    if c:match("^uci") then return x.pending and "delta\nok\n" or "ok\n" end
    if c=="iw dev" then
      local out = "phy#0\n"
      for _,s in pairs(x.data) do if s.disabled~="1" then out=out.."    type AP\n" end end
      return out
    end
    if c=="iw phy phy0 info" then
      return "valid interface combinations:\n * #{ managed } <= 1, #{ AP } <= "..(x.limit or 4)..",\n total <= 4, #channels <= 1"
    end
    return x.no_sae and "" or "yes\n"
  end
  sys.json = { stringify=copy }
  sys.writef_private = function(p,t)
    if p == "/etc/config/wireless" then
      if x.fail_restore then return false end
      x.reload_saved=x.files[journal].reload
      assert(t == x.old); x.config=t; x.data=x.orig; return true
    end
    assert(p == journal or p == recovery or p == snap or p:match("wifi%-reload%-"))
    if x.fail_save or (p==snap and x.fail_repair) then return false end
    x.files[p]=p==recovery and x.corrupt_copy and "bad" or copy(t); return true
  end
  sys.loadjson = function(p) return copy(x.files[p]) end
  sys.remove = function(p) if not x.crash then x.files[p]=nil end end
  sys.rpc = function(obj, method, args)
    x.calls[#x.calls+1] = obj .. "." .. method
    if method == x.fail then return nil, 7 end
    if obj == "session" then
      if method == "create" then return { ubus_rpc_session=sid } end
      assert(args.ubus_rpc_session == sid)
      if method == "destroy" then x.delta=false end
      if method == "grant" then T.same(args.objects, {{"wireless","read"},{"wireless","write"}}); x.staged=copy(x.data) end
      return {}
    end
    if obj == "network" and method=="reload" then x.reloaded=true; return {} end
    if obj == "hostapd" then
      local s=x.data[args.iface]
      return { ssid=s.ssid, wpa="2", wpa_key_mgmt=({psk2="WPA-PSK",sae="SAE",["sae-mixed"]="WPA-PSK SAE"})[s.encryption] }
    end
    if obj == "network.wireless" then
      local list = {}
      for id,s in pairs(x.data) do
        if s.disabled ~= "1" then list[#list+1]={ section=id, ifname=id, config=copy(s) } end
      end
      return { radio0={ up=true, interfaces=list } }
    end
    if obj:match("^hostapd%.") then
      if method == "get_clients" then return { clients=x.clients } end
      local s=(x.linger and x.orig or x.data)[obj:sub(9)]
      if not s or s.disabled=="1" then return nil,4 end
      return { phy="phy0", status=x.live and "ENABLED" or "DISABLED", ssid=s and s.ssid }
    end
    assert(obj == "uci")
    if method == "get" then return { values=copy(args.ubus_rpc_session and x.staged or x.data) } end
    assert(args.ubus_rpc_session == sid)
    if method == "set" or method == "delete" or method == "add" then x.delta=true end
    if method == "set" then for k,v in pairs(args.values) do x.staged[args.section][k]=v end
    elseif method == "add" then x.staged[args.name]=copy(args.values); x.staged[args.name][".type"]=args.type
    elseif method == "delete" then x.staged[args.section]=nil
    elseif method == "apply" then
      assert(args.rollback == true and args.timeout == 90)
      x.orig=x.data; x.data=x.staged; x.changed=true; x.delta=false
      if x.external_edit then x.data.other.hidden="1" end
      x.old=x.config; x.config=x.config..":new"
      if not x.missing_snapshot then x.files[snap]=x.bad_snapshot and "bad" or x.old end
    elseif method == "rollback" then
      if x.files[snap]==nil then return {} end
      assert(x.files[snap]==x.old)
      if not x.short_restore then x.data=x.orig; x.config=x.files[snap]; x.changed=false end
      x.files[snap]=nil
    elseif method == "confirm" then x.confirmed=true; x.changed=false; x.files[snap]=nil
    else error(method) end
    return {}
  end
  W.bridge = function(segment, member)
    if member and (x.wrong_bridge or x.data[member].network ~= segment) then return end
    return "br-"..segment
  end
  W.collect = function(_,radios)
    x.cached=radios
    local doc = { supported=true, networks={}, radios={{id="radio0",band="5"}}, lan=true, guest=true }
    for id,s in pairs(x.data) do doc.networks[#doc.networks+1]={ id=x.anon==id and "@wifi-iface[1]" or id, radio=s.device, ssid=s.ssid, ifname=id,
      live_id=x.anon==id and id or nil,
      up=s.disabled ~= "1", enabled=s.disabled ~= "1", editable=x.anon~=id, can_password=true, network=s.network,
      hidden=s.hidden == "1", isolate=s.isolate == "1", removable=s.lookout_managed == "1" } end
    return doc
  end
  local function run(change)
    local args = assert(CMD.validate("network_change", { change=change or a, caller=mac }))
    local result, why = C.handlers(ctx).network_change(args, {ts=x.now})
    clean(result); clean(why); return result, why
  end
  local function get() local d=C.document(ctx); clean(d); return d end
  local ok, why = pcall(fn,x,run,get,a,mac,ctx)
  for k,v in pairs(saved) do sys[k]=v end
  W.collect=oldCollect; W.bridge=oldBridge
  if not ok then error(why,0) end
end

T.test("Wi-Fi trial: explicit Keep requires the right trial and verified APs", function()
  trial(function(x,run,get)
    local p=assert(run()).pending_change
    T.eq(p.remaining_s,90); T.eq(p.ready,false); T.eq(x.data.home.ssid,"New")
    T.eq(select(2,run()),"busy")
    T.eq(select(2,run({action="confirm",id=string.rep("a",32)})),"expired")
    local keep={action="confirm",id=p.id}
    T.eq(select(2,run(keep)),"not_ready")
    x.now=x.now+8; x.live=false; T.eq(get().pending_change.ready,false)
    x.live=true; T.eq(get().pending_change.ready,true); T.ok(run(keep).ok)
    T.ok(x.confirmed); T.eq(get().pending_change,nil); T.eq(select(2,run(keep)),"expired")
  end)
end)
T.test("Wi-Fi trial: Undo restores credentials, and expiry is safe even after rpcd reverted", function()
  for _, how in ipairs({"undo","expire","already"}) do
    trial(function(x,run,get,a)
      a.action="password"; a.ssid=nil; a.password="New secret"
      local p=assert(run(a)).pending_change; T.eq(x.data.home.key,"New secret")
      if how=="undo" then T.ok(run({action="rollback",id=p.id}).ok)
      else
        if how=="already" then x.data=x.orig; x.changed=false; x.config=x.old; x.files[x.snap]=nil end
        x.now=x.now+91
      end
      T.eq(get().pending_change,nil); T.eq(x.data.home.key,"Old secret"); T.ok(not x.confirmed)
    end)
  end
end)
T.test("Wi-Fi trial: unmanaged, busy and self-disconnecting changes are refused", function()
  trial(function(x,run,get,a,mac,ctx)
    x.pending=true; T.eq(select(2,run()),"pending_uci"); x.pending=false
    x.channel=5; T.eq(select(2,run()),"busy"); x.channel=nil
    ctx.cfg.profile="airtel-aot5222zy"; T.eq(select(2,run()),"unsupported"); ctx.cfg.profile="generic"
    x.unsupported=true; T.eq(get().can_manage,false); T.eq(select(2,run()),"unsupported"); x.unsupported=false
    x.clients[mac]={}; a.action="disable"; a.ssid=nil; T.eq(select(2,run(a)),"connected"); T.ok(not x.changed)
  end)
end)
T.test("Wi-Fi trial: staging, apply and snapshot failures never leave the change saved", function()
  for _,failure in ipairs({"grant","set","apply","bad_snapshot","missing_snapshot"}) do
    trial(function(x,run)
      x.fail=failure; x[failure]=true
      T.eq(select(2,run()),"apply_failed"); T.ok(not x.changed); T.eq(x.data.home.ssid,"Home")
    end)
  end
end)
T.test("Wi-Fi trial: fail closed before mutation on storage, capacity and live status", function()
  trial(function(x,run,get)
    for _,dir in ipairs({"/etc/config","/var/run/rpcd","/run"}) do x.full=dir; T.eq(select(2,run()),"storage") end
    x.full=nil; x.corrupt_copy=true; T.eq(select(2,run()),"storage")
    x.corrupt_copy=nil; x.fail_save=true; T.eq(select(2,run()),"storage"); x.fail_save=nil
    x.live=false; T.eq(get().can_manage,false); T.eq(select(2,run()),"unsupported"); x.live=true
    x.limit=2; T.eq(get().radios[1].can_add,false)
    local add={action="add",radio="radio0",ssid="IoT",network="lan",password="New secret"}
    T.eq(select(2,run(add)),"unsupported")
    x.limit=nil; x.no_sae=true; add.security="sae"; T.eq(select(2,run(add)),"unsupported")
    T.eq(x.config,"before")
  end)
end)
T.test("Wi-Fi trial: stale runtime credentials and flags prevent Keep", function()
  for _,key in ipairs({"password","hidden","isolate","security"}) do
    trial(function(x,run,get,a)
      a.action="options"; a.ssid=nil; a.hidden=key=="hidden"; a.isolate=key=="isolate"
      if key=="password" then a.action="password"; a.password="New secret"; a.hidden=nil; a.isolate=nil end
      if key=="security" then a.security="sae-mixed" end
      local p=assert(run(a)).pending_change
      T.eq(p.target,"home"); T.eq(p.ssid,"Home"); T.eq(p.action,a.action)
      x.now=x.now+8; x.stale_live=true
      T.eq(get().pending_change.ready,false)
      T.eq(select(2,run({action="confirm",id=p.id})),"not_ready")
      x.stale_live=false; x.no_event=true; T.eq(get().pending_change.ready,false)
      x.no_event=false; T.eq(get().pending_change.ready,true)
    end)
  end
end)
T.test("Wi-Fi trial: recovery never submits a damaged snapshot or undoes a completed Keep", function()
  trial(function(x,run,get)
    x.bad_snapshot=true; x.fail_repair=true; x.fail_restore=true
    T.eq(select(2,run()),"rollback_failed"); T.eq(x.files[x.recovery],"before")
    T.eq(x.files[x.snap],nil); T.eq(x.config,"before:new")
    x.now=x.now+100; T.eq(get().error,"rollback_failed")
  end)
  trial(function(x,run,get)
    local p=assert(run()).pending_change; x.now=x.now+8; x.crash=true
    T.ok(run({action="confirm",id=p.id}).ok)
    x.crash=false; T.eq(get().pending_change,nil); T.eq(x.files[x.recovery],nil)
    T.eq(x.data.home.ssid,"New")
  end)
end)
T.test("Wi-Fi trial: if a broken snapshot cannot be repaired, recover from the private copy", function()
  trial(function(x,run)
    x.bad_snapshot=true; x.fail_repair=true
    T.eq(select(2,run()),"apply_failed"); T.eq(x.config,"before"); T.ok(x.reloaded)
  end)
end)
T.test("Wi-Fi trial: recover a lost rpcd snapshot only over our unchanged trial", function()
  for _,mode in ipairs({"restore","conflict","failed","reload"}) do
    trial(function(x,run,get)
      local p=assert(run()).pending_change
      x.files[x.snap]=nil; x.now=x.now+91
      if mode=="failed" then x.fail_restore=true end
      if mode=="conflict" then x.config="foreign" end
      if mode=="reload" then x.fail="reload" end
      local d=get()
      if mode=="restore" then T.ok(x.reload_saved); T.ok(x.reloaded); T.eq(x.config,"before"); T.eq(x.files[x.recovery],nil)
      else T.eq(d.error,"rollback_failed"); T.eq(x.files[x.recovery],"before") end
      if mode=="conflict" then T.eq(x.config,"foreign") end
      if mode=="reload" then x.fail=nil; T.eq(get().error,nil); T.ok(x.reloaded) end
    end)
  end
end)
T.test("Wi-Fi trial: require bridge membership, stopped APs and passphrases for SAE", function()
  trial(function(x,run,get)
    assert(run({ action="add",radio="radio0",network="guest",ssid="Visitors",password="Guest secret" }))
    x.now=x.now+8; x.wrong_bridge=true; T.eq(get().pending_change.ready,false)
  end)
  trial(function(x,run,get,a)
    a.action="disable"; a.ssid=nil; assert(run(a))
    x.now=x.now+8; x.linger=true; T.eq(get().pending_change.ready,false)
    x.linger=nil; T.eq(get().pending_change.ready,true)
  end)
  trial(function(x,run,get,a)
    x.data.home.key=string.rep("a",64)
    a.action="options"; a.ssid=nil; a.security="sae"; a.hidden=false; a.isolate=false
    T.eq(run(a),nil); T.eq(x.config,"before")
  end)
end)
T.test("Wi-Fi trial: anonymous siblings use their live IDs; stale cache is not reused after Keep", function()
  trial(function(x,run,get,a,mac,ctx)
    x.anon="other"; x.ap_isolate="1"
    local p=assert(run()).pending_change
    local doc=get()
    local sibling=doc.networks[1].id=="home" and doc.networks[2] or doc.networks[1]
    T.eq(sibling.editable,false); T.eq(sibling.live_id,nil)
    x.now=x.now+6; T.ok(get().pending_change.ready)
    T.ok(run({action="confirm",id=p.id}).ok)
    T.ok(ctx.collector.wifi_dirty)
    C.document(ctx,{{id="stale"}}); T.eq(x.cached,nil)
    x.data.home.isolate="0"; T.eq(get().can_manage,false)
  end)
end)
T.test("Wi-Fi trial: reject concurrent staging and never adopt an unrelated post-apply edit", function()
  trial(function(x,run)
    x.concurrent=true
    T.eq(select(2,run()),"conflict"); T.eq(x.config,"before")
  end)
  trial(function(x,run,get)
    x.external_edit=true
    T.eq(select(2,run()),"conflict")
    local p=get().pending_change
    T.eq(select(2,run({action="rollback",id=p.id})),"rollback_failed")
    T.eq(x.data.other.hidden,"1")
    for _,method in ipairs(x.calls) do assert(method~="uci.rollback") end
  end)
end)
T.test("Wi-Fi trial: rollback without creation capabilities; retain backup after failed rpcd restore", function()
  trial(function(x,run)
    local p=assert(run()).pending_change
    x.unsupported=true; x.files[x.snap]=nil
    T.ok(run({action="rollback",id=p.id}).ok); T.eq(x.config,"before")
  end)
  trial(function(x,run,get)
    x.bad_snapshot=true; x.short_restore=true
    T.eq(select(2,run()),"rollback_failed")
    T.eq(x.files[x.recovery],"before")
    x.now=x.now+91; T.eq(get().error,nil); T.eq(x.config,"before"); T.ok(x.reloaded)
  end)
end)
T.test("Wi-Fi trial: guest, advanced options, disable, enable and removal use typed operations", function()
  trial(function(x,run,get)
    local function apply(a)
      local t=assert(run(a)).pending_change; x.now=x.now+6
      T.ok(get().pending_change.ready); T.ok(run({ action="confirm",id=t.id }).ok)
    end
    apply({action="add", radio="radio0", network="guest", ssid="Guest", password="Guest secret", security="sae", hidden=true})
    local id="lookout_" .. string.rep("62",6)
    T.eq(x.data[id].isolate,"1"); T.eq(x.data[id].encryption,"sae"); T.eq(x.data[id].hidden,"1")
    local a={action="options", id=id, radio="radio0", expected_ssid="Guest", hidden=false, isolate=false}
    T.eq(select(2,run(a)),"unsupported"); a.isolate=true; apply(a); T.eq(x.data[id].hidden,"0")
    for _,op in ipairs({"disable","enable","remove"}) do apply({action=op, id=id, radio="radio0", expected_ssid="Guest"}) end
    T.eq(x.data[id],nil)
  end)
end)
