#!/usr/bin/env python3
"""python3 dev/bench-mcp.py — local, isolated OpenWrt benchmarks, no router required."""
import json
import os
from pathlib import Path
import subprocess as sp
import tempfile

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
# The built-in server forks a short-lived Lua worker for POST. Time the worker
# itself around the protocol path, excluding the fork and the socket write.
START = '  local req = EDGE.request('
END = '  return send(C, ver, keep, status, hs, rbody, cookies, method == "HEAD") and keep'
PROBE = """
  local cpu = (os.clock()-bench_start)*1e6
  assert(not package.loaded["lookout.mcp_server"] and not package.loaded["lookout.mcp_view"] and not package.loaded["lookout.mcp_access"])
  if env.QUERY_STRING=="op=state&v=1" then assert(C.child) end
  -- Hold the worker set together only for the separate concurrency trial.
  if fs.stat("/tmp/burst") then
    local marker=assert(io.open("/tmp/burst/"..nixio.getpid(),"w"))
    marker:write(req.mcp_lock and "reader" or "busy"); marker:close()
    for i=1,500 do
      if fs.stat("/tmp/release") then break end
      nixio.nanosleep(0,10000000)
    end
  end
  local info=assert(io.open("/proc/self/status"))
  local peak=info:read("*a"):match("VmHWM:%s+(%d+)")
  info:close()
  local f=assert(io.open("/tmp/cpu","a"))
  f:write(cpu," ",peak,"\\n"); f:close()
"""
REPLAY = """
      collectgarbage(); collectgarbage()
      local f=assert(io.open('/proc/self/status'))
      local s=f:read('*a');f:close()
      print("collector",os.getenv("LABEL"),s:match("VmRSS:%s+(%d+)"),s:match("VmHWM:%s+(%d+)"),collectgarbage("count"))
"""
DRIVE = r"""
local n,J=require'nixio',require'luci.jsonc'
local function read(path)
 local f=assert(io.open(path));local d=f:read('*a');f:close();return d
end
local function write(path,text)
 local f=assert(io.open(path,'w'));f:write(text);f:close()
end
local function mem(label)
 local s=read('/proc/'..arg[1]..'/status')
 print("server",os.getenv("LOOKOUT_LOW_MEM"),label,s:match("VmRSS:%s+(%d+)"),s:match("VmHWM:%s+(%d+)"))
end
local fs=require "nixio.fs"
local function receive(s)
 local b=""
 while true do local v=s:read(65536); if not v or v=="" then break end;b=b..v end
 return b
end
local low=os.getenv("LOOKOUT_LOW_MEM")=="1"
if arg[2]=="main" or arg[2]=="branch" then mem(arg[2].."-idle");return end
local function control(label)
 for i=1,1000 do
   -- No collector runs here. Keep the snapshot fresh to avoid the dashboard's
   -- 2.5 s stale-state wait. This runs in the driver, outside the measured server.
   if i%100==1 then assert(os.execute("touch run/state.json")==0) end
   local s=assert(n.socket("inet","stream"))
   assert(s:connect("127.0.0.1",22002))
   s:write("GET /api/x?op=state&v=1 HTTP/1.0\r\nHost: localhost\r\nCookie: lookout_key=test\r\n\r\n")
   local b=receive(s)
   assert(b:find("200 OK"),b:sub(1,120))
   s:close()
 end
 mem(label)
end
if arg[2]=="control" then
 mem("control-idle");control("control1000");return
end
local token="Authorization: Bearer "..string.rep("0",32).."\r\n"
local names={}
for _,x in ipairs(J.parse(read("lib/lookout/mcp_tools.json"))) do names[#names+1]=x.name end
local function call(name,burst)
 local poll=name=="poll"
 local body=poll and "" or J.stringify({jsonrpc="2.0",id=1,method="tools/call",params={name=name,arguments=name=="device_status" and {query="a"} or nil}})
 local auth=poll and "Cookie: lookout_key=test\r\n" or name=="missing" and "" or name=="wrong" and token:gsub("0","1") or token
 local raw=burst and burst%2==0
 if raw then body="" end
 local s=assert(n.socket("inet","stream"))
 assert(s:connect("127.0.0.1",22002))
 assert(s:write((raw and "GET /api/x?op=mcp&what=status" or poll and "GET /api/x?op=mcp_status" or "POST /api/mcp").." HTTP/1.0\r\nHost: localhost\r\n"..auth.."MCP-Protocol-Version: 2025-11-25\r\nContent-Type: application/json\r\nContent-Length: "..#body.."\r\n\r\n"..body))
 if burst then return s end
 local b=receive(s)
 s:close()
 if name=="missing" or name=="wrong" then assert(b:find("401 Unauthorized"),b:sub(1,300))
 else assert(b:find("200 OK") and b:find(poll and '"enabled"' or '"structuredContent"'),name..b:sub(1,350)) end
 if name=="list_devices" and #read("run/state.json")>=262144 then
   local doc=J.parse(b:match("\r\n\r\n(.*)"))
   assert(#doc.result.structuredContent.devices==(os.getenv("LOOKOUT_LOW_MEM")=="1" and 50 or 100),"device cap")
 end
end
local function cpu(name,size,count)
 write('/tmp/cpu','')
 for i=1,count do call(name) end
 local samples,peak={},0
 for v,hw in read('/tmp/cpu'):gmatch("(%d+%.?%d*) (%d+)\n") do
   samples[#samples+1]=tonumber(v);peak=math.max(peak,tonumber(hw))
 end
 assert(#samples==count,#samples)
 table.sort(samples)
 print("us",size,name,count,(samples[math.ceil(count/2)]+samples[math.floor(count/2)+1])/2,samples[count],peak)
end
-- One full worker pool, alternating raw and JSON-RPC. Sample the entire
-- server process group while all responses are still held at the barrier.
local function burst()
 local sockets, ids, readers = {},{},0
 local total=low and 4 or 8
 os.remove("/tmp/release")
 assert(fs.mkdir("/tmp/burst"))
 for i=1,total do sockets[i]=call("network_status",i) end
 local rss,hwm,pss=0,0,0
 -- Readiness files appear before parsing and contain a role after encoding.
 -- Sample RSS/PSS throughout. The sum of independent HWMs is an upper bound.
 for i=1,2000 do
   ids={}
   for pid in fs.dir("/tmp/burst") do ids[#ids+1]=pid end
   local ready,r,p,h=0,0,0,0
   for j=0,#ids do
     local pid=ids[j] or arg[1]
     if j>0 and read("/tmp/burst/"..pid)~="" then ready=ready+1 end
     local dir="/proc/"..pid.."/"
     local st=read(dir.."status")
     r=r+tonumber(st:match("VmRSS:%s+(%d+)"))
     h=h+tonumber(st:match("VmHWM:%s+(%d+)"))
     local f=io.open(dir.."smaps_rollup")
     if f then p=p+tonumber(f:read("*a"):match("Pss:%s+(%d+)")); f:close() end
   end
   rss,hwm,pss=math.max(rss,r),math.max(hwm,h),math.max(pss,p)
   if ready==total then break end
   n.nanosleep(0,500000)
 end
 assert(#ids==total,"worker barrier: "..#ids)
 for _,pid in ipairs(ids) do
   if read("/tmp/burst/"..pid)=="reader" then readers=readers+1 end
   os.remove("/tmp/burst/"..pid)
 end
 write("/tmp/release","1")
 fs.rmdir("/tmp/burst")
 local busy=0
 for i,s in ipairs(sockets) do
   local b=receive(s);s:close()
   if b:find("Retry shortly",1,true) then
     assert(i%2==0 and b:find("503 Service Unavailable") and b:find("Retry%-After: 1") or i%2==1 and b:find('"isError"'))
     busy=busy+1
   else assert(b:find("200 OK") and b:find('"version"'),b:sub(1,200)) end
 end
 print("burst",total,readers,busy,rss,hwm,pss)
 assert(readers==1 and busy==total-1)
end
mem("idle")
for _,k in ipairs(names) do call(k);mem(k) end
for i=1,1000 do call(names[1+(i-1)%#names]) end
mem("mixed1000")
control("mixed+control1000")
if os.getenv("LOOKOUT_LOW_MEM")=="1" then
 os.execute("cp /work/low run/state.json")
 for _,k in ipairs(names) do cpu(k,"low",200) end
 mem("low2000");burst()
 return
end
for _,k in ipairs(names) do cpu(k,"normal",200) end
cpu("poll","normal",200);cpu("missing","normal",3);cpu("wrong","normal",3)
os.execute("cp /work/large run/state.json")
for _,k in ipairs(names) do cpu(k,"large",200) end
mem("large2000");burst()
"""
SCRIPT = """
set -eu
fx=tests/fixtures/generic/jio-pppoe
for label in main off on; do
 src=/branch; [ "$label" != main ] || src=/main
 t=$(mktemp -d); mkdir -p "$t/base/data" "$t/run"
 cp -R "$src/$fx/data/." "$t/base/data/" 2>/dev/null || :
 cp -R "$src/$fx/run/." "$t/run/" 2>/dev/null || :
 if [ "$label" = on ]; then cp /work/record "$t/base/mcp.sha256"; fi
 LABEL=$label TZ=IST-5:30 LOOKOUT_REPLAY=$src/$fx LOOKOUT_BASE=$t/base LOOKOUT_RUN=$t/run lua /work/replay.lua replay $src $src/$fx idle
done
for low in 0 1; do
 for kind in main branch control mcp; do
 export LOOKOUT_LOW_MEM=$low LOOKOUT_BASE=/tmp/server$low-$kind
 mkdir -p "$LOOKOUT_BASE"; cd "$LOOKOUT_BASE"
 if [ "$kind" = main ]; then cp -R /main/router/. .
 else
   cp -R /branch/router/. .
   if [ "$kind" != branch ]; then cp /work/server.lua httpd.lua; fi
   cp /work/record mcp.sha256
 fi
 mkdir -p run data/days
 echo test >data/key
 echo "config lookout 'main'
 option profile 'generic'
 option run_dir '$PWD/run'
 option data_dir '$PWD/data'
config setup 'setup'
 option state 'complete'" >lookout.conf
 cp /work/normal run/state.json
 echo '{"out":[],"days":{}}' >run/ins.json
 for i in 0 1 2 3 4 5 6; do cp /work/day "data/days/$(date -d @$(( $(date +%s) - i * 86400 )) +%F).json"; done
 lua httpd.lua --daemon 127.0.0.1:22002 &
 pid=$!
 sleep 1
 lua /work/drive.lua $pid $kind
 kill $pid; wait $pid || :
 done
done
"""

def run():
    import hashlib
    with tempfile.TemporaryDirectory() as name:
        tmp = Path(name)
        base = tmp / "main"
        base.mkdir()
        sp.run(["tar", "-xf", "-", "-C", base], input=sp.check_output(["git","archive","origin/main"]), check=True)
        for label, src in (("main", base), ("branch", ROOT)):
            stage = tmp / label.replace("main","old")
            sp.run(["sh", "packaging/stage.sh", "package", stage], cwd=src, check=True)
            files = [f for f in stage.rglob("*") if f.is_file()]
            print(label, "bytes", sum(f.stat().st_size for f in files), "lua", sum(f.stat().st_size for f in files if f.suffix == ".lua"),
                  "www", sum(f.stat().st_size for f in files if "www" in f.parts))
        server = Path("router/httpd.lua").read_text()
        assert server.count(START) == server.count(END) == 1
        (tmp/"server.lua").write_text(server.replace(START, "  if fs.stat(\"/tmp/burst\") then io.open(\"/tmp/burst/\"..nixio.getpid(),\"w\"):close() end\n  local bench_start=os.clock()\n"+START).replace(END,PROBE+END))
        (tmp/"drive.lua").write_text(DRIVE)
        (tmp/"replay.lua").write_text(Path("dev/bench-optimisation.lua").read_text().replace('error("__BENCH_DONE__")',REPLAY+'error("__BENCH_DONE__")'))
        (tmp/"record").write_text(hashlib.sha256(b"0"*32).hexdigest()+":status,devices,usage,wifi,activity,blocking,access,events")
        s = json.loads(Path("tests/golden/airtel-v2/oneshot/stdout.json").read_text())
        def dump(obj):
            return json.dumps(obj, separators=(",",":"))
        (tmp/"normal").write_text(dump(s))
        original = s["devices"]
        s["devices"] = [dict(original[i%len(original)], mac="02:00:00:00:01:%02x"%i, name="Station %d"%i) for i in range(100)]
        s["offline"] = []
        for key, n in dict(h1=60,d1=144,w1=168,m1=120).items():
            s["history"][key]={k:list(range(n)) for k in "duwc"}
        day = {"rx":1000000,"tx":500000,"dev":{d["mac"]:{"b":15000} for d in original+s["devices"]}}
        (tmp/"day").write_text(dump(day))
        # Maximise the bounded input, including the cost of parsing a long flow list.
        flow=["destination.example", "tcp", 443, 1000, "Video"]
        for d in s["devices"]: d["flows"]=[]
        cap=2097152
        per=(cap-len(dump(s)))//(100*(len(dump(flow))+1))
        for d in s["devices"]: d["flows"]=[flow]*per
        raw=dump(s)
        assert 0 < cap-len(raw) < 6000
        (tmp/"large").write_text(raw.ljust(cap))
        for d in s["devices"]: d["flows"]=[]
        n=(262144-len(dump(s)))//(100*(len(dump(flow))+1))
        for d in s["devices"]: d["flows"]=[flow]*n
        (tmp/"low").write_text(dump(s).ljust(262144))
        print("fixture bytes", (tmp/"normal").stat().st_size,cap, "flows per device", per)
        for tag in ("25.12.6","24.10.4"):
            print("OpenWrt",tag,flush=True)
            sp.run(["docker","run","--rm","--network","none","--tmpfs","/tmp","--pull","never",
                    "-v",f"{ROOT}:/branch:ro","-v",f"{base}:/main:ro","-v",f"{tmp}:/work:ro",
                    "lookout-test:"+tag,"sh","-c",SCRIPT],check=True)

if __name__ == "__main__":
    run()
