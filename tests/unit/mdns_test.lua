-- tests/unit/mdns_test.lua: what a device's own mDNS answers say about it. The names, models and
-- services are what the Devices page shows, so these pin the two things that were breaking them:
-- a TXT key belongs to the service it arrived with (RAOP's "md" is a mode list, a printer's "ty"
-- is not a TV's model), and the exact model from AirPlay/device-info wins over a generic Cast or
-- HomeKit "md" whatever order the answers come in. Parsing is bounded: a truncated or malformed
-- packet ends itself, never the collector. An address handed to another device drops the old
-- answers.
local T = ...
local MD = require "lookout.analytics.mdns"

local function name(n) local o = {}; for p in n:gmatch("[^%.]+") do o[#o + 1] = string.char(#p) .. p end; return table.concat(o) .. "\0" end
local function u16(v) return string.char(math.floor(v / 256), v % 256) end
local function rr(nm, ty, rdata) return nm .. u16(ty) .. u16(1) .. "\0\0\0\120" .. u16(#rdata) .. rdata end
local function rrlen(nm, ty, rdlen, rdata) return nm .. u16(ty) .. u16(1) .. "\0\0\0\120" .. u16(rdlen) .. rdata end
local function txt(t) local o = {}; for _, s in ipairs(t) do o[#o + 1] = string.char(#s) .. s end; return table.concat(o) end
local function pkt(an, nq) return "\0\0\132\0" .. u16(nq or 0) .. u16(#an) .. u16(0) .. u16(0) .. table.concat(an) end
-- a whole answer: the PTR that introduces a service, then its instance's TXT
local function answer(svc, inst, keys)
  return { rr(name(svc), 12, name(inst .. "." .. svc)), rr(name(inst .. "." .. svc), 16, txt(keys or {})) }
end
local function drop(...) for _, ip in ipairs({ ... }) do MD.state.byip[ip] = nil end end

T.test("mdns: the exact AirPlay model beats a generic Cast one, in any order", function()
  local ip = "198.51.100.21"; drop(ip)
  -- Cast TXT last: a last-one-wins parse would end up with "Chromecast with Google TV"
  local rrs = answer("_airplay._tcp.local", "Living Room TV", { "model=AppleTV14,1" })
  for _, r in ipairs(answer("_device-info._tcp.local", "Living Room TV", { "model=AppleTV14,1" })) do rrs[#rrs + 1] = r end
  for _, r in ipairs(answer("_googlecast._tcp.local", "Living Room TV", { "fn=Living Room TV", "md=Chromecast with Google TV", "mf=Google Inc." })) do rrs[#rrs + 1] = r end
  MD.parse(pkt(rrs), ip)
  T.same(MD.info(ip), { n = "Living Room TV", m = "AppleTV14,1", s = { "airplay", "cast", "info" } })
  drop(ip)
end)

T.test("mdns: accessory category comes only from a valid accessory instance", function()
  local ip, svc = "198.51.100.65", "_hap._tcp.local"; drop(ip)
  MD.parse(pkt({ rr(name(svc), 16, txt({ "ci=5" })) }), ip)
  MD.parse(pkt(answer("_googlecast._tcp.local", "Cast", { "ci=17" })), ip)
  MD.parse(pkt(answer(svc, "Lamp", { "ci=0", "ci=005", "ci=101", "ci=x" })), ip)
  T.eq(MD.info(ip).category, nil)
  MD.parse(pkt(answer(svc, "Lamp", { "CI=5", "md=Bulb" })), ip)
  T.eq(MD.info(ip).category, 5)
  MD.parse(pkt(answer(svc, "Sensor", { "md=Thermometer" })), ip)
  T.eq(MD.info(ip).category, nil, "a different accessory must not inherit the lamp category")
  drop(ip)
end)

T.test("mdns: RAOP md is a mode list, not a model; am is the model", function()
  local ip = "198.51.100.22"; drop(ip)
  local rrs = answer("_raop._tcp.local", "AABBCCDDEE01@Kitchen", { "md=0,1,2", "am=AudioAccessory5,1", "vn=65537" })
  MD.parse(pkt(rrs), ip)
  T.same(MD.info(ip), { n = "Kitchen", m = "AudioAccessory5,1", s = { "raop" } })
  drop(ip)
end)

T.test("mdns: a printer is recognised from IPP/IPPS, with its maker and model", function()
  local ip = "198.51.100.23"; drop(ip)
  local keys = { "ty=HP OfficeJet Pro 9010 series", "usb_MFG=HP", "usb_MDL=HP OfficeJet Pro 9010 series",
                 "product=(HP OfficeJet Pro 9010 series)" }
  local rrs = answer("_ipp._tcp.local", "HP OfficeJet Pro 9010 series", keys)
  for _, r in ipairs(answer("_ipps._tcp.local", "HP OfficeJet Pro 9010 series", keys)) do rrs[#rrs + 1] = r end
  MD.parse(pkt(rrs), ip)
  T.same(MD.info(ip), { n = "HP OfficeJet Pro 9010 series", m = "HP OfficeJet Pro 9010 series", mf = "HP", s = { "ipps", "printer" } })
  drop(ip)
end)

T.test("mdns: TXT keys only count for the service they came with", function()
  local ip = "198.51.100.24"; drop(ip)
  -- an AirPlay instance sending printer keys and a RAOP mode list: none of them is its model
  local rrs = answer("_airplay._tcp.local", "Front Room", { "ty=HP LaserJet", "usb_MDL=HP LaserJet", "md=0,1,2", "model=LG webOS TV" })
  MD.parse(pkt(rrs), ip)
  T.same(MD.info(ip), { n = "Front Room", m = "LG webOS TV", s = { "airplay" } }, "the printer keys and the mode list are ignored")
  -- ...and a service nobody knows is weak evidence, weaker than the AirPlay model above
  local rrs2 = answer("_weird._tcp.local", "Ghost", { "model=Espressif", "manufacturer=Espressif Systems" })
  local ip2 = "198.51.100.25"; drop(ip2)
  MD.parse(pkt(rrs2), ip2)
  T.same(MD.info(ip2), { m = "Espressif", mf = "Espressif Systems", s = {} }, "an unknown service still says its model, but names nothing")
  drop(ip, ip2)
end)

T.test("mdns: a new friendly name replaces an old one; a second service can't steal the model", function()
  local ip = "198.51.100.38"; drop(ip)
  for _, n in ipairs({ "Bedroom", "Kitchen" }) do
    MD.parse(pkt(answer("_googlecast._tcp.local", "Cast-abcdef", { "fn=" .. n, "md=Hub", "mf=Google" })), ip)
    T.eq(MD.info(ip).n, n)
  end
  MD.parse(pkt(answer("_airplay._tcp.local", "Kitchen", { "manufacturer=Other" })), ip)
  T.eq(MD.info(ip).mf, "Google")
  drop(ip)
end)

T.test("mdns: the same answers give the same identity in either order", function()
  local a, b = "198.51.100.26", "198.51.100.27"; drop(a, b)
  local cast = answer("_googlecast._tcp.local", "Den TV", { "md=Chromecast", "mf=Google Inc." })
  local info = answer("_device-info._tcp.local", "Den TV", { "model=Mac16,12" })
  local rrs1, rrs2 = {}, {}
  for _, r in ipairs(info) do rrs1[#rrs1 + 1] = r end
  for _, r in ipairs(cast) do rrs1[#rrs1 + 1] = r end
  for _, r in ipairs(cast) do rrs2[#rrs2 + 1] = r end
  for _, r in ipairs(info) do rrs2[#rrs2 + 1] = r end
  MD.parse(pkt(rrs1), a); MD.parse(pkt(rrs2), b)
  local x, y = MD.info(a), MD.info(b)
  T.eq(x.m, "Mac16,12"); T.eq(x.mf, nil, "the Cast maker does not belong to the device-info model")
  T.same(x, y, "order of the answers does not matter")
  drop(a, b)
end)

T.test("mdns: a truncated or malformed packet ends itself, not the collector", function()
  local ip = "198.51.100.28"; drop(ip)
  -- a PTR whose rdata goes past the packet: nothing is recorded from it
  MD.parse(pkt({ rrlen(name("_airplay._tcp.local"), 12, 200, name("Loft._airplay._tcp.local")) }), ip)
  T.eq(MD.info(ip), nil, "a record that does not fit is dropped")
  -- a good PTR, then a TXT whose declared length runs past the packet: the service stays, the keys do not
  local rrs = { rr(name("_airplay._tcp.local"), 12, name("Loft._airplay._tcp.local")),
                rrlen(name("Loft._airplay._tcp.local"), 16, 100, string.char(20) .. "model=AppleTV6,2") }
  MD.parse(pkt(rrs), ip)
  T.same(MD.info(ip), { n = "Loft", s = { "airplay" } })
  -- a TXT string longer than its record: no key is taken from it
  local ip2 = "198.51.100.29"; drop(ip2)
  MD.parse(pkt({ rr(name("_googlecast._tcp.local"), 12, name("Hall._googlecast._tcp.local")),
                 rr(name("Hall._googlecast._tcp.local"), 16, string.char(40) .. "md=Chromecast") }), ip2)
  T.same(MD.info(ip2), { s = { "cast" } }, "a Cast instance ID is not a friendly name")
  -- no crash on any of these
  MD.parse("\0\0\132\0\0\0\0\1\0\0\0\0\192\12\0\12", "198.51.100.30")          -- pointer loop
  MD.parse("\0\0\132\0\0\0\0\255\255\0\0\0\0", "198.51.100.31")                -- claims 65k answers, has none
  MD.parse("", "198.51.100.32"); MD.parse("\0\0\132", "198.51.100.33")          -- short packets
  MD.parse(pkt({ rr(name("_hap._tcp.local"), 12, name("Plug._hap._tcp.local")),
                 rr(name("Plug._hap._tcp.local"), 16, txt({ "md=AB2", "no equals sign here", "=", "c#=1" })) }), "198.51.100.34")
  T.same(MD.info("198.51.100.34"), { n = "Plug", m = "AB2", s = { "homekit" } })
  drop(ip, ip2, "198.51.100.30", "198.51.100.31", "198.51.100.32", "198.51.100.33", "198.51.100.34")
end)

T.test("mdns: dnsname bounds labels, pointers and length", function()
  local d = name("Living Room._airplay._tcp.local")
  local nm, nx = MD.dnsname(d, 1)
  T.eq(nm, "Living Room._airplay._tcp.local"); T.eq(nx, #d + 1)
  T.eq(select(1, MD.dnsname(string.char(100) .. string.rep("a", 100) .. "\0", 1)), nil, "a label longer than 63 bytes")
  T.eq(select(1, MD.dnsname(string.char(192, 40), 1)), nil, "a pointer forward or past the end")
  T.eq(select(1, MD.dnsname("\0", 1)), "", "the root")
  -- a pointer back to an earlier name still resolves, and reports the index after it
  local msg = name("_airplay._tcp.local") .. string.char(192, 0)
  T.eq(select(1, MD.dnsname(msg, #msg - 1)), "_airplay._tcp.local")
end)

T.test("mdns: values are cleaned and bounded", function()
  local ip = "198.51.100.35"; drop(ip)
  local long = "Apple" .. string.rep("x", 60)
  MD.parse(pkt(answer("_airplay._tcp.local", "TV", { "model=" .. long .. string.char(1, 2) .. "  " })), ip)
  local md = MD.info(ip)
  T.eq(#md.m, 48, "a model is cut to 48 characters")
  T.eq(md.m:find(string.char(1), 1, true), nil, "control characters are dropped")
  T.eq(md.n, "TV", "a name is stored as it came")
  drop(ip)
end)

T.test("mdns: service scope, malformed counts and UTF-8 boundaries", function()
  local ip = "198.51.100.37"; drop(ip)
  MD.parse(pkt(answer("_airplay._tcp.local", "Live", { "model=Fake" }), 17), ip)
  T.eq(MD.info(ip), nil)
  MD.parse(pkt({ rr(name("_ipp._tcp.local"), 12, name("Wrong._airplay._tcp.local")) }), ip)
  T.eq(MD.info(ip), nil)
  MD.parse(pkt(answer("not_googlecast._tcp.local", "Other", { "fn=Bad", "md=Fake" })), ip)
  T.eq(MD.info(ip), nil)
  MD.parse(pkt(answer("_ipps._tcp.local", "Office", { "product=(Brother HL-L2350DW)" })), ip)
  T.eq(MD.info(ip).m, "Brother HL-L2350DW")
  MD.parse(pkt(answer("_googlecast._tcp.local", "Office", { "fn=" .. string.rep("x", 47) .. "é" })), ip)
  T.eq(MD.info(ip).n, string.rep("x", 47))
  drop(ip)
end)

T.test("mdns: an address handed to another device drops what the old one said", function()
  local ip = "198.51.100.36"; drop(ip)
  local mac = "02:00:5e:10:00:01"
  MD.parse(pkt(answer("_airplay._tcp.local", "The old TV", { "model=AppleTV11,1" })), ip)
  T.eq(MD.info(ip, mac).n, "The old TV", "the entry is bound to the device that answered")
  T.eq(MD.info(ip, mac).n, "The old TV", "and stays with it")
  T.eq(MD.info(ip, "02:00:5e:10:00:02"), nil, "another device with that address gets nothing")
  T.eq(MD.info(ip), nil, "the stale entry is gone, not just hidden")
  MD.parse(pkt(answer("_airplay._tcp.local", "The new TV", { "model=AppleTV14,1" })), ip)
  T.same(MD.info(ip, "02:00:5e:10:00:02"), { n = "The new TV", m = "AppleTV14,1", s = { "airplay" } })
  drop(ip)
end)
