local T = ...
local A = require "lookout.mcp_view"
local sys = require "lookout.sys"
local access = require "lookout.mcp_access"
local sha = require "lookout.sync.sha256"
local root = T.tmpdir()
local cfg = { base = root, run_dir = root, data_dir = root }
local function write(name, data) T.writef(root .. "/" .. name .. ".json", sys.json.stringify(data)) end
local function view(what,q,p) return assert(A.view(cfg,what,q,p or access.parse(access.all))) end
local mac, hidden, flagged = "00:01:02:03:04:05", "00:02:03:04:05:06", "00:03:04:05:06:07"
local now = sys.time()
local function fixture()
  local s = { ts = now, features = { per_device_domains = true },
    wan = { up = true, isp = "A.C.T Fibernet", today_rx_bytes = 100, today_tx_bytes = 50 },
    router = { cpu_pct = 30, password = "FORBIDDEN" },
    health = { { id = "storage_missing", level = "warn", text = "FORBIDDEN" } },
    events = { { now, hidden, "join", "FORBIDDEN" }, { now, mac, "warn", "FORBIDDEN" } },
    devices = {
      { mac = mac, name = "Desk\r\n\t" .. string.rep("é", 80), ip4 = "192.168.1.2", down_bps = 42,
        first_seen = now - 30, link = { type = "wifi", band = "2.4", ssid = "FORBIDDEN", channel = 6 },
        dns = { domains = { "FORBIDDEN" }, apps = { "FORBIDDEN" } }, app_bytes = { "FORBIDDEN" },
        flows = { "FORBIDDEN" }, using = { sites = { "FORBIDDEN" } }, vpn = { key = "FORBIDDEN" } },
      { mac = hidden, name = "Private", down_bps = 888, first_seen = now, blocked = true } },
    offline = { { mac = flagged, private = true, last_seen = 888, host = "Lamp.example.invalid" } },
    sync = { secret = "FORBIDDEN" }, peers = { token = "FORBIDDEN" } }
  T.writef(root .. "/VERSION", "2.1.1-r7\n")
  write("state", s)
  write("privacy", { [hidden] = true })
  write("doctor", { checks = { { id = "wan.detect", status = "degraded", summary = "FORBIDDEN" } } })
  write("ins", { out = { { now-20, now-5, "FORBIDDEN" } }, days = {
    [sys.date("%Y-%m-%d")] = { geo = "FORBIDDEN", p = { 240 }, pn = { 2 } } } })
  os.execute("mkdir -p " .. root .. "/days")
  for i = 1, 2 do
    write("days/" .. require("lookout.store").first_day(now, i), { rx = 20, tx = 30,
      dev = { [mac] = { b = 40, dom = "FORBIDDEN" }, [hidden] = { b = 888 }, [flagged] = { b = 888 } } })
  end
  return s
end

T.test("mcp checks a separate bearer digest", function()
  local path, token = root .. "/mcp.sha256", string.rep("0", 32)
  local ok, code = access.check(path, "Bearer " .. token)
  T.eq(ok, false); T.eq(code, "404 Not Found")
  T.writef(path, sha.hex(token) .. ":" .. require("lookout.mcp_access").all)
  T.ok(access.check(path, "Bearer " .. token))
  for _, auth in ipairs({ "", token, "Bearer " .. string.rep("1", 32), "Bearer " .. sha.hex(token) }) do
    ok, code = access.check(path, auth)
    T.eq(ok, false); T.eq(code, "401 Unauthorized")
  end
end)

T.test("mcp projects only permitted fields and sanitizes labels", function()
  fixture()
  for _, what in ipairs({ "status", "devices", "device", "usage", "insights" }) do
    local raw = sys.json.stringify(view(what, mac))
    for _, forbidden in ipairs({ "FORBIDDEN", "example.invalid", '"dns"', '"domains"', '"apps"', '"flows"', '"vpn"', '"geo"', '"secret"', '"token"' }) do
      T.ok(not raw:find(forbidden, 1, true), forbidden)
    end
  end
  local s = view("status")
  T.eq(s.version, "2.1.1-r7"); T.eq(s.isp, "A.C.T Fibernet"); T.eq(#s.problems, 2)
  local d = view("device", "192.168.1.2").matches[1]
  T.eq(d.name, "Desk" .. string.rep("é", 60)); T.eq(d.channel, 6); T.eq(d.band, 2.4)
  T.eq(d.today_bytes, 40); T.eq(view("device", "missing").count, 0)
  T.eq(A.view(cfg, "state"), nil)
end)

T.test("privacy map and live flags cover offline devices, old records and events", function()
  fixture()
  T.same(view("device", "PRIVATE").matches[1], { private = true, name = "Private", mac = hidden, online = true })
  T.same(view("devices").devices[3], { private = true, name = "Lamp", mac = flagged, online = false })
  local u = view("usage")
  T.eq(u.today.bytes, 150); T.eq(u["7d"].bytes, 200); T.eq(#u["7d"].top, 1); T.eq(u["7d"].top[1].bytes, 80)
  local i = view("insights")
  T.eq(#i.events, 1); T.eq(i.new_online_24h, 1); T.eq(i.peak_hourly_latency_ms, 120)
  T.writef(root .. "/privacy.json", "{")
  T.eq(A.view(cfg, "usage", nil, access.parse(access.all)), nil)
end)

T.test("device and event limits still allow exact lookup past the list", function()
  local s = fixture()
  for i = 1, 110 do
    s.devices[#s.devices + 1] = { mac = string.format("aa:00:00:00:00:%02x", i), name = "Lamp " .. i }
    s.events[#s.events + 1] = { now, "router", "wan", "ignored" }
  end
  write("state", s)
  local doc = view("devices")
  T.eq(#doc.devices, sys.low_mem and 50 or 100); T.ok(doc.truncated)
  T.eq(doc.total_online, 112); T.eq(doc.total_offline, 1)
  T.eq(view("device", "lamp 110").matches[1].name, "Lamp 110")
  T.eq(#view("insights").events, 8)
end)

T.test("lookup ranks exact addresses, then exact names, then partial labels and hosts", function()
  local s = fixture()
  s.devices = {}
  for i = 1, 7 do
    s.devices[i] = { mac = string.format("00:00:00:00:00:%02x", i), name = "Book " .. i, ip4 = "192.168.1." .. i }
  end
  s.devices[8] = { mac = mac, name = "Book", host = "Study-Desk.local" }
  s.devices[9] = { mac = hidden, name = "192.168.1.1" }
  s.devices[10] = { mac = "00:00:00:00:00:aa", name = "Rohit's MacBook Air" }
  write("state", s)
  local q = view("device", "bOoK")
  T.eq(q.count, 9); T.eq(#q.matches, 5); T.eq(q.matches[1].mac, mac)
  T.eq(view("device", "macbook").matches[1].name, "Rohit's MacBook Air")
  T.eq(view("device", "DESK").matches[1].name, "Book")
  T.eq(view("device", "local").count, 0)
  T.eq(view("device", "192.168.1.1").matches[1].name, "Book 1")
  T.eq(view("device", "00:00:00:00:00:AA").count, 1)
end)

T.test("malformed labels and missing MACs do not break a snapshot", function()
  local s = fixture()
  s.devices[1].name = nil
  s.devices[1].host = string.rep("\191", 5000) .. "Desk"
  s.devices[2].name = "A\226\128\139\226\128\143\226\129\160\226\129\164\239\187\191\237\160\128\244\144\128\128B"
  s.devices[3] = { name = "no address" }; s.devices[4] = { mac = 123 }
  s.offline[1].name = string.rep("𐐀", 80)
  write("state", s)
  local doc = view("devices")
  T.eq(doc.total_online, 2); T.eq(doc.devices[1].name, "Desk"); T.eq(doc.devices[2].name, "AB")
  T.eq(doc.devices[3].name, string.rep("𐐀", 48))
  T.eq(view("device", "desk").count, 1); view("usage"); view("insights")
end)

T.test("missing history differs from inaccessible, invalid and oversized files", function()
  fixture()
  local day = root .. "/days/" .. sys.date("%Y-%m-%d") .. ".json"
  local stamp = now - 900
  require("nixio.fs").utimes(day, stamp, stamp)
  for _, what in ipairs({ "devices", "device", "usage" }) do T.eq(view(what, mac).as_of, stamp) end
  local open = sys.open
  sys.open = function(p, ...)
    if p == day then return nil, "Permission denied", 13 end
    return open(p, ...)
  end
  local ok, doc = pcall(view, "usage")
  sys.open = open
  T.ok(ok); T.eq(doc.today.history_reason, "unreadable"); T.ok(doc["7d"].history_partial)
  os.remove(day)
  T.eq(view("usage").today.history_reason, "missing")
  T.writef(day, "{")
  T.eq(view("device", mac).history_reason, "invalid")
  local f = assert(io.open(root .. "/ins.json", "w")); f:seek("set", 2097152); f:write(" "); f:close()
  T.eq(view("insights").history_reason, "oversized")
end)

T.test("outage types use only known labels", function()
  fixture()
  write("ins", { out = { { now-90, now-70, "FORBIDDEN" }, { now-50, now-10, "reboot" } }, down = { now, "drop" } })
  local i = view("insights")
  T.eq(i.outages[1].kind, "reboot"); T.eq(i.outages[2].kind, "unknown"); T.eq(i.down_kind, "drop")
end)

T.test("a full device response fits the client read limit, even with long Unicode names", function()
  local s = fixture()
  s.devices = {}
  for i = 1, 101 do
    s.devices[i] = { mac = string.format("aa:00:00:00:00:%02x", i), ip4 = "192.168.101.101",
      name = string.rep("界", 64), down_bps = 1000000000, up_bps = 1000000000, blocked = false,
      link = { type = "wifi", band = 2.4, signal_dbm = -60 } }
  end
  s.events = { { now, mac, "warn", "Weak signal: FORBIDDEN" } }
  s.devices[1].mac = mac
  write("state", s)
  for _, low in ipairs({ true, false }) do
    local saved = sys.low_mem
    sys.low_mem = low
    local result = view("devices")
    sys.low_mem = saved
    T.eq(#result.devices, low and 50 or 100)
    T.ok(#sys.json.stringify(result) < 65536)
  end
  T.eq(view("insights").events[1].kind, "weak_signal")
end)

local MCP = require "lookout.mcp_server"
T.test("MCP renders only projected fields and disambiguates labels", function()
  fixture()
  local text = MCP.render("devices", view("devices"), {})
  T.ok(text:find("2.4 GHz",1,true) and text:find("private"))
  T.ok(not text:find("888") and not text:find("FORBIDDEN") and not text:find("Desk\r"))
  local rows = { { name = "Lamp", ip = "192.168.1.2", band = 5, online = true, down_bps = 12340000 },
    { name = "Lamp", mac = hidden, online = false } }
  text = MCP.render("device", { matches = rows, count = 2, history_partial = true, as_of = sys.time()-600 }, {})
  for _, s in ipairs({"Lamp (192.168.1.2)", "Lamp (04:05:06)", "5 GHz", "12.34 Mbps", "history could not be read", "as of 10 min ago"}) do
    T.ok(text:find(s, 1, true), text)
  end
  local d = view("usage")
  d.today.bytes = 1250000000
  T.ok(MCP.render("usage", d, {}):find("1.25 GB", 1, true))
end)
T.test("MCP explains outage types and device events", function()
  local d = { new_online_24h = 1, events = {}, outages = {} }
  for _, k in ipairs({"join","leave","roam","weak_signal","wan"}) do
    table.insert(d.events, { ts = now, kind = k })
  end
  for _, k in ipairs({"power","crash","restart","reboot","drop"}) do
    table.insert(d.outages, { start = now, finish = now+10, kind = k })
  end
  local text = MCP.render("insights", d, {})
  T.ok(text:find("1 online device first seen",1,true),text)
  for _, s in ipairs({"joined","left","moved between access points","weak signal","internet connection changed",
      "Router reboot","Power loss","Router crash","Restart by the internet provider","Internet outage"}) do T.ok(text:find(s), text) end
end)
T.test("MCP uses the same gate for visibility and execution", function()
  local function call(method)
    local req = { length = 100, ctype = "application/json", raw_body = sys.json.stringify({
      id = 2, jsonrpc = "2.0", method = method, params = { name = "list_devices" } }) }
    local r = MCP.handle(req, cfg, T.ROOT .. "/router", { status = true })
    return type(r.json) == "string" and sys.json.parse(r.json) or r.json
  end
  local tools = call("tools/list").result.tools
  T.eq(#tools, 1); T.eq(tools[1].name, "network_status")
  T.eq(call("tools/call").error.code, -32602)
end)
T.test("all MCP tools and raw views enforce their grants", function()
  fixture()
  local names = {network_status="status",network_insights="insights",device_status="device",list_devices="devices",
    bandwidth_usage="usage",network_activity="activity",wifi_status="wifi",blocking_status="blocking",access_status="access",network_events="events"}
  for k in access.all:gmatch("[a-z]+") do
    local p = access.parse(k)
    local function call(method,name)
      local req={length=200,ctype="application/json",raw_body=sys.json.stringify({id=1,jsonrpc="2.0",method=method,params={name=name,arguments=name=="device_status" and {query="desk"} or nil}})}
      local r=MCP.handle(req,cfg,T.ROOT .. "/router",p)
      return type(r.json)=="string" and sys.json.parse(r.json) or r.json
    end
    local listed={}
    for _,t in ipairs(call("tools/list").result.tools) do listed[t.name]=true end
    for name,v in pairs(names) do
      local ok = k==v or k=="devices" and v=="device" or k=="status" and v=="insights"
      T.eq(not not listed[name],ok,name)
      local r=call("tools/call",name)
      if ok then T.ok(r.result and not r.result.isError,name) else T.same(r.error,call("tools/call","missing").error) end
      T.eq(A.view(cfg,v,"desk",p)~=nil,ok,name)
    end
  end
  local row=view("devices",nil,access.parse("devices")).devices[1]
  T.ok(not row.today_bytes and not row.down_bps and row.blocked==nil)
  T.eq(#view("usage",nil,access.parse("usage")).today.top,0)
end)

T.test("MCP records fail closed and never project private activity or secrets", function()
  local path=root .. "/mcp.sha256"
  for _,tail in ipairs({"",":",":status,",":status,status",":unknown",":devices\n",":devices,,wifi"}) do
    T.writef(path,sha.hex(string.rep("0",32)) .. tail)
    T.ok(not access.check(path,"Bearer " .. string.rep("0",32)),tail)
  end
  local s=fixture()
  s.radios={{channel=1,password="WIFI_SECRET"}}
  s.vpn={conns={{id="c1",state="up",key="VPN_SECRET",psk="PRESHARED_SECRET"}}}
  s.adblock={top={{"private.example",7}}}
  s.key="DASHBOARD_SECRET"
  local h=s.devices[2]
  h.dns={domains={{"private.example",7}}}; h.using={apps={{"HIDDEN",2}}}; h.flows={{"private.example","tcp",22}}
  h.vpn={via="c1",state="on"}; h.roams_today=9876
  s.devices[1].flows={{"public\n.example","tcp",443}}
  write("state",s)
  T.writef(root .. "/err.log","lookout: doctor: DASHBOARD_SECRET\nunknown HIDDEN\n")
  for _,v in ipairs({"status","devices","device","usage","insights","wifi","events","blocking","activity","access"}) do
    local raw=sys.json.stringify(view(v,"desk"))
    for _,x in ipairs({"private.example","HIDDEN","SECRET","9876","FORBIDDEN"}) do T.ok(not raw:find(x,1,true),v .. x) end
    if v~="devices" then T.ok(not raw:find(hidden,1,true),v) end
  end
  T.eq(view("events").log.total,1); T.eq(view("activity").connections.items[1].label,"public.example")
  local old=sys.low_mem
  for _,low in ipairs({true,false}) do
    sys.low_mem=low
    for i=1,60 do s.devices[1].flows[i]={"example.test","tcp",443} end
    write("state",s)
    local l=view("activity").connections
    T.eq(l.total,60);T.ok(l.truncated);T.eq(#l.items,low and 12 or 32)
  end
  sys.low_mem=old
end)
T.test("missing sources are unknown and a second inventory cannot expose a private device", function()
  local s=fixture()
  s.devices[1].mac = flagged
  s.devices[1].flows = {{"private.example","tcp",443}}
  s.devices[1].blocked = true
  write("state",s)
  T.ok(view("devices").devices[1].private)
  T.ok(view("activity").connections_unknown)
  T.ok(view("wifi").radios_unknown)
  T.ok(view("access").vpn_unknown)
  T.ok(view("blocking").blocking_unknown)
  T.eq(view("blocking").blocked.total,0)
  T.eq(A.view(cfg,"status"),nil)
  s.devices=nil; s.events=nil
  write("state",s)
  T.eq(view("status").online,nil)
  T.ok(view("insights").events_unknown)
  T.eq(A.view(cfg,"devices",nil,access.parse(access.all)),nil)
end)
T.test("MCP uses a published slim snapshot except for events and enforces the small state cap", function()
  local s=fixture()
  local old=sys.low_mem
  sys.low_mem=true
  T.writef(root .. "/state.json",sys.json.stringify(s)..string.rep(" ",262144))
  write("state-slim",s)
  T.eq(A.view(cfg,"status",nil,{status=true}),nil)
  T.writef(root .. "/state.ev","test")
  T.ok(view("status").online)
  T.eq(A.view(cfg,"events",nil,{events=true}),nil)
  T.eq(A.view(cfg,"insights",nil,{insights=true}),nil)
  sys.low_mem=old
  os.remove(root .. "/state.ev")
end)
T.test("MCP speaks recognised checks and lists without exposing internal codes", function()
  local x = {checks={total=3,truncated=true,items={{id="wan.detect",status="degraded"},{id="SECRET",status="ok"}}}}
  local text=MCP.render("events",x,{})
  T.ok(text:find("Showing 2 of 3",1,true) and text:find("Internet connection needs attention",1,true),text)
  T.ok(not text:find("SECRET") and not text:find("wan.detect",1,true))
  local d=view("blocking")
  T.eq(d.domains_withheld,"private_device")
  T.ok(MCP.render("blocking",d,{}):find("withheld because a device is private",1,true))
end)
T.test("structured numbers lose encoder noise, strings stay exact", function()
  local raw = '{"cpu_pct":14.699999999999999,"n":109628648,"name":"a 1.3999999999999999 \\" 7.0999999999999996","r":[-1.3500000000000001,6.25]}'
  T.eq(MCP.tidy(raw), '{"cpu_pct":14.7,"n":109628648,"name":"a 1.3999999999999999 \\" 7.0999999999999996","r":[-1.35,6.25]}')
  T.eq(MCP.tidy('{}'), '{}')
  T.eq(MCP.tidy('"open 1.3999999999999999'), '"open 1.3999999999999999')
end)
os.execute("rm -rf " .. root)
