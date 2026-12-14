local T = ...
local sys = require "lookout.sys"
local W = require "lookout.wifi_net"
local text = [[wireless.radio0=wifi-device
wireless.radio0.type='mac80211'
wireless.radio0.band='5g'
wireless.home=wifi-iface
wireless.home.device='radio0'
wireless.home.mode='ap'
wireless.home.network='lan'
wireless.home.ssid='Home'
wireless.home.key='secret'
wireless.home.encryption='sae-mixed'
wireless.guest=wifi-iface
wireless.guest.device='radio0'
wireless.guest.mode='ap'
wireless.guest.network='guest'
wireless.guest.ssid='Guest'
wireless.guest.hidden='1'
wireless.guest.disabled='1'
wireless.guest.encryption='none'
]]
local status = { radio0={ up=true, config={ key="secret" }, interfaces={
  { section="home", ifname="phy0-ap1", config={ ssid="Home", key="secret" } }
} } }
local radios = { { id="ra0", band="2.4", bss={ { ssid="Home", ifname="ra0", segment="lan", key="secret" } } } }
local function clean(t)
  for k,v in pairs(t) do
    T.ok(k ~= "key" and k ~= "config" and not tostring(v):find("secret"))
    if type(v) == "table" then clean(v) end
  end
end
local function plan(doc, action, ssid)
  return W.plan(doc, { action=action, id="home", radio="radio0", expected_ssid="Home", ssid=ssid })
end

T.test("wifi_net: public AP projection includes disabled networks", function()
  local doc = W.inventory(text, status)
  clean(doc)
  T.same(doc, { supported=true, radios={{ id="radio0", band="5" }}, lan=false, guest=false, networks={
    { id="home", radio="radio0", band="5", ifname="phy0-ap1", ssid="Home", enabled=true, up=true,
      network="lan", hidden=false, isolate=false, security="WPA2/WPA3", editable=true, can_password=true, removable=false },
    { id="guest", radio="radio0", band="5", ifname="", ssid="Guest", enabled=false, up=false,
      network="guest", hidden=true, isolate=false, security="Open", editable=true, can_password=false, removable=false }
  } })
  T.same(plan(doc, "rename", "Home 2"), { id="home", radio="radio0", option="ssid", value="Home 2" })
  T.same(W.plan(doc, { action="enable", id="guest", radio="radio0", expected_ssid="Guest" }),
    { id="guest", radio="radio0", option="disabled", value="0" })
  local p, why = plan(doc, "disable")
  T.eq(p, nil); T.eq(why, "last_network")
  doc.networks[2].enabled = true
  T.eq(plan(doc, "disable"), nil)
  doc.networks[2].up = true
  T.eq(plan(doc, "disable").value, "1")
end)

T.test("wifi_net: reject unsafe, stale and complex changes", function()
  local doc = W.inventory(text, status)
  for _, v in ipairs({ "", " ", "a ", "a\nb", " a", "\0", "\194\128", "\255", string.rep("a", 33), "Home" }) do
    T.eq(plan(doc, "rename", v), nil)
  end
  T.eq(plan(doc, "enable"), nil); T.eq(plan(doc, "delete"), nil)
  doc.networks[1].ssid = "Changed"
  T.eq(plan(doc, "rename", "New"), nil)
  for _, extra in ipairs({ "wireless.home.mlo='1'", "wireless.home.ieee80211r='1'",
    "wireless.client=wifi-iface\nwireless.client.mode='sta'\nwireless.client.device='radio0'" }) do
    doc = W.inventory(text .. extra, status)
    T.eq(#doc.networks, 2); T.eq(plan(doc, "rename", "New"), nil)
  end
  T.eq(W.inventory(text, nil).supported, false)
  T.eq(W.inventory(text .. "wireless.radio0.disabled='1'", status).networks[1].enabled, false)
end)

T.test("wifi_net: anonymous selectors, unknown encryption and network lists stay read only", function()
  local anon = text:gsub("%.home", ".@wifi-iface[0]"):gsub("sae%-mixed", "secret"):gsub("'lan'", "'lan' 'secret'")
  local doc = W.inventory(anon, { radio0={ up=true, interfaces={ { section="@wifi-iface[0]", ifname="wlan0" } } } })
  clean(doc)
  local n = doc.networks[1]
  T.eq(n.id, "@wifi-iface[0]"); T.eq(n.ifname, "wlan0"); T.eq(n.editable, false)
  T.eq(n.security, "Unknown"); T.eq(n.network, "")
end)

T.test("wifi_net: missing status keeps unknown distinct from disabled and includes unmatched live APs", function()
  local got = W.inventory(text, nil, {
    { id="radio0", band="5", bss={ { ssid="Home", ifname="wlan0" }, { ssid="Lab", ifname="wlan0-1" } } },
    { id="other", node="abcdef12", bss={ { ssid="Paired", ifname="wlan0" } } },
  })
  T.eq(#got.networks, 3)
  T.eq(got.networks[1].ifname, "wlan0"); T.eq(got.networks[1].up, nil)
  T.eq(got.networks[2].enabled, false); T.eq(got.networks[2].up, false)
  T.eq(got.networks[3].ssid, "Lab"); T.eq(got.networks[3].enabled, nil)
  T.eq(got.supported, false)
end)

T.test("wifi_net: anonymous netifd section matches only a unique same-radio AP", function()
  local anon = text:gsub("%.home", ".@wifi-iface[0]")
  local st = { radio0={ up=true, interfaces={
    { section="cfg01234", ifname="wlan0", config={ ssid="Home", mode="ap" } }
  } } }
  local n = W.inventory(anon, st).networks[1]
  T.eq(n.up, true); T.eq(n.ifname, "wlan0"); T.eq(n.live_id, "cfg01234"); T.eq(n.editable, false)
  local amb = anon:gsub("'Guest'", "'Home'")
  T.eq(W.inventory(amb, st).networks[1].ifname, "")
end)

T.test("wifi_net: never attribute clients to a different configured SSID", function()
  local st = { radio0={ up=true, interfaces={
    { section="home", ifname="wlan0", config={ ssid="Other", mode="ap" } }
  } } }
  local n = W.inventory(text, st).networks[1]
  T.eq(n.up, nil); T.eq(n.ifname, ""); T.eq(n.editable, false)
  local bad = text:gsub("'Home'", "'bad" .. string.char(255) .. "'")
  T.eq(W.inventory(bad, status).networks[1].ssid, "")
  local broken = text .. "wireless.home.key='broken\nwireless.home.ssid='secret'\n'"
  clean(W.inventory(broken, status, radios))
end)

local generated = "lookout_012345abcdef"
T.test("wifi_net: validate exact fields, byte limits and opaque rollback ids", function()
  for _, action in ipairs({ "confirm", "rollback" }) do
    local a = { action=action, id=string.rep("a9", 16) }
    T.same(W.validate(a), a)
    T.eq(W.plan(W.inventory(text, status), a), nil)
    for _, bad in ipairs({ false, 1, {}, "home", string.rep("z",32), string.rep("0",33) }) do
      a.id = bad; T.eq(W.validate(a), nil)
    end
  end
  for _, bad in ipairs({ false, 1, {}, {action="delete"}, {action="enable",id="@wifi-iface[0]",
    radio="radio0",expected_ssid="Home"}, {action="rename",radio="radio0",id="home",ssid="New"} }) do
    T.eq(W.validate(bad), nil)
  end
  local a = { action="password", radio="radio0", id="home", expected_ssid="Home" }
  local doc = W.inventory(text .. "wireless.home.wmm='1'\nwireless.home.disassoc_low_ack='0'", status)
  clean(doc)
  for _, bad in ipairs({ {}, false, "1234567", "abcdefgh\n", "abcdefghé", string.rep("x",64) }) do
    a.password = bad
    T.eq(W.validate(a), nil); T.eq(W.plan(doc,a), nil)
  end
  a.password = " '$(id) "
  T.same(W.plan(doc,a), { id="home", radio="radio0", option="key", value=a.password })
  a.password = string.rep("~",63)
  T.same(W.validate(a), a)
  a.caller = "bad"; T.eq(W.validate(a), nil); a.caller = nil
  a.id, a.expected_ssid = "guest", "Guest"
  T.eq(W.plan(doc,a), nil)
  local full = string.rep("é",16)
  T.eq(plan(doc,"rename",full).value, full)
  T.eq(plan(doc,"rename",full .. "x"), nil)
  T.eq(plan(doc,"rename","Café's $(id)").option, "ssid")
  T.eq(plan(doc,"rename","Guest"), nil)
end)

T.test("wifi_net: additions require a supported radio, bridge and fresh managed id", function()
  local doc = W.inventory(text,status)
  local a = { action="add", radio="radio0", ssid="New", network="guest", password="secret!!" }
  T.eq(W.plan(doc,a,generated), nil)
  doc.guest = true
  a.isolate = false; T.eq(W.validate(a),nil); a.isolate = nil
  T.same(W.plan(doc,a,generated), { id=generated, radio="radio0", values={
    device="radio0", mode="ap", network="guest", ssid="New", encryption="psk2",
    key="secret!!", isolate="1", lookout_managed="1" } })
  clean(doc)
  a.network = "wan"; T.eq(W.validate(a), nil)
  a.network = "lan"; T.eq(W.plan(doc,a,generated), nil)
  doc.lan = true
  T.eq(W.plan(doc,a,generated).values.isolate, nil)
  T.eq(W.plan(doc,a,"home"), nil)
  a.radio = "radio1"; T.eq(W.plan(doc,a,generated), nil)
  a.radio, a.ssid = "radio0", "Guest"; T.eq(W.plan(doc,a,generated), nil)
  a.ssid = "New"; doc.networks[2].id = generated
  T.eq(W.plan(doc,a,generated), nil)
end)

T.test("wifi_net: remove only marked managed sections, never last active", function()
  local a = { action="remove", radio="radio0", id="guest", expected_ssid="Guest" }
  local marked = text .. "wireless.guest.lookout_managed='1'"
  T.eq(W.plan(W.inventory(marked,status),a), nil)
  a.id = generated
  T.eq(W.plan(W.inventory(text:gsub("%.guest","." .. generated),status),a), nil)
  local doc = W.inventory(marked:gsub("%.guest","." .. generated),status)
  T.same(W.plan(doc,a), { id=generated, radio="radio0", remove=true })
  doc.networks[2].enabled, doc.networks[2].up, doc.networks[1].up = true, true, false
  local p, why = W.plan(doc,a)
  T.eq(p,nil); T.eq(why,"last_network")
end)

T.test("wifi_net: exclude ambiguous, complex and unsupported radios", function()
  for _, raw in ipairs({ text:gsub("5g","6g"), text:gsub("5g","60g"), text:gsub("'Guest'","'Home'"),
    text .. "wireless.radio0.mlo='1'", text .. "wireless.home.multi_ap='1'",
    text .. "wireless.home.wpa_psk_file='secret'" }) do
    local doc = W.inventory(raw,status)
    clean(doc); T.eq(#doc.radios,0); T.eq(doc.networks[1].editable,false)
  end
  local st = { radio0={ up=true, interfaces={ status.radio0.interfaces[1],
    { section="extra", ifname="wlan1", config={ mode="ap", ssid="Home" } } } } }
  T.eq(W.inventory(text,st).supported,false)
  local doc = W.inventory(text,status)
  doc.networks[2].ssid = "Home"
  T.eq(plan(doc,"rename","New"),nil)
end)

T.test("wifi_net: vendor fallback never asks UCI or ubus", function()
  local sh, ubus = sys.sh, sys.ubus
  sys.sh, sys.ubus = error, error
  local ok, err = pcall(function()
    for _, cfg in ipairs({ { profile="airtel-aot5222zy", P={} }, { P={ wifi_change=false } } }) do
      local doc = W.collect(cfg, radios)
      clean(doc); T.eq(doc.supported, false); T.eq(doc.networks[1].ssid, "Home")
      T.eq(doc.networks[1].up, nil); T.eq(doc.networks[1].enabled, nil)
      T.eq(doc.networks[1].editable, false); T.eq(plan(doc, "disable"), nil)
    end
    sys.sh = function(cmd) T.eq(cmd, "uci -q show wireless"); return text end
    local guest = { up=true, device="br-guest", key="secret" }
    local kind = "bridge"
    sys.ubus = function(obj, op, args)
      T.eq(op, "status")
      if obj == "network.device" then
        return { type=kind, ["bridge-members"]={ args.name == "br-lan" and "home" or "visitors" } }
      end
      if obj == "network.interface.lan" then return { up=true, l3_device="br-lan" } end
      if obj == "network.interface.guest" then return guest end
      T.eq(obj, "network.wireless"); return status
    end
    local doc = W.collect({}, {})
    clean(doc); T.ok(doc.supported and doc.lan and doc.guest)
    T.eq(W.bridge("guest", "visitors"),"br-guest"); T.eq(W.bridge("guest","home"),nil)
    kind="ethernet"; T.eq(W.collect({}, {}).guest,false); kind="bridge"
    guest.up = false
    T.eq(W.collect({}, {}).guest, false)
    guest.up, guest.device = true, "eth0"
    T.eq(W.collect({}, {}).guest, false)
    guest.device = "br-lan"
    T.eq(W.collect({}, {}).guest, false)
  end)
  sys.sh, sys.ubus = sh, ubus
  if not ok then error(err, 0) end
end)
