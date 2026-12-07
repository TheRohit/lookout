-- lib/lookout/spool.lua (command spool, plan section 10) and lib/lookout/actions.lua.
-- Real files in a temp run dir; no replay (the spool is lookout's own files only).
local T = ...
local sys = require "lookout.sys"
local spool = require "lookout.spool"
local actions = require "lookout.actions"

local function q(s) return "'" .. tostring(s):gsub("'", "'\\''") .. "'" end
local function fresh()
  local d = T.tmpdir()
  os.execute("mkdir -p " .. d .. "/run/cmd " .. d .. "/data")
  return d, d .. "/run", d .. "/data"
end
local function files(dir) local o = {}; for _, n in ipairs(sys.ls(dir)) do o[#o + 1] = n end; return o end

T.test("validate: the fixed list, argument kinds, optional and dropped arguments", function()
  T.same(spool.validate("block", { mac = "02:00:5E:00:00:0A", extra = "x" }), { mac = "02:00:5e:00:00:0a" })
  T.eq(select(2, spool.validate("block", { mac = "02:00:5e:00:00" })), "mac")
  T.eq(select(2, spool.validate("shell", { cmd = "reboot" })), "action")
  T.eq(select(2, spool.validate(nil, {})), "action")
  T.eq(select(2, spool.validate("block", "02:00:5e:00:00:0a")), "args")
  T.same(spool.validate("rename", { mac = "02:00:5e:00:00:0a", name = 'TV <"living">\n' }), { mac = "02:00:5e:00:00:0a", name = "TV living" })
  T.same(spool.validate("rename", { mac = "02:00:5e:00:00:0a" }), { mac = "02:00:5e:00:00:0a" })
  T.same(spool.validate("capture", { mac = "02:00:5e:00:00:0a", ip = "10.0.0.7" }), { mac = "02:00:5e:00:00:0a", ip = "10.0.0.7" })
  for _, ip in ipairs({ "10.0.0.256", "10.0.0", "010.0.0.1", "10.0.0.1; reboot" }) do
    T.eq(select(2, spool.validate("capture", { mac = "02:00:5e:00:00:0a", ip = ip })), "ip", ip)
  end
  T.same(spool.validate("adblock", { on = true }), { on = true })
  T.eq(select(2, spool.validate("adblock", { on = "yes" })), "bool")
  T.same(spool.validate("adblock_allow", { domain = " Ads.Example.COM " }), { domain = "ads.example.com" })
  T.eq(select(2, spool.validate("adblock_allow", { domain = "a.com; rm -rf /" })), "domain")
  T.same(spool.validate("adblock_update"), {})
  T.same(spool.validate("wifi_save", { room = "  Kitchen ", band = "5", sig = "-61" }), { room = "Kitchen", band = "5", sig = -61 })
  T.eq(select(2, spool.validate("wifi_save", { room = "", band = "5" })), "room")
end)

T.test("submit -> take: atomic files, oldest first, deleted after reading", function()
  local _, run = fresh()
  local a = assert(spool.submit(run, "block", { mac = "02:00:5e:00:00:0a" }))
  local b = assert(spool.submit(run, "adblock", { on = false }))
  T.ok(a ~= b, "ids differ")
  T.match(a, "^[%w%-]+$")
  T.eq(spool.submit(run, "block", { mac = "nope" }), nil, "invalid requests are not queued")
  T.eq(#files(run .. "/cmd"), 2)
  local reqs, bad = spool.take(run)
  T.eq(#reqs, 2); T.eq(#bad, 0)
  T.eq(reqs[1].id, a); T.eq(reqs[1].action, "block"); T.same(reqs[1].args, { mac = "02:00:5e:00:00:0a" })
  T.eq(reqs[2].action, "adblock"); T.eq(reqs[2].args.on, false)
  T.eq(#files(run .. "/cmd"), 0, "spool emptied")
end)

T.test("take: refuses what the web user could plant", function()
  local d, run = fresh()
  local cmd = run .. "/cmd"
  T.writef(d .. "/secret", "root:x:0:0")
  os.execute("ln -s " .. q(d .. "/secret") .. " " .. q(cmd .. "/1-link.json"))
  T.writef(cmd .. "/2-bad.json", "{not json")
  T.writef(cmd .. "/3-evil.json", '{"action":"shell","args":{"cmd":"reboot"}}')
  T.writef(cmd .. "/4-args.json", '{"action":"block","args":{"mac":"02:00:5e:00:00:0a; reboot"}}')
  T.writef(cmd .. "/5-big.json", '{"action":"reload","pad":"' .. string.rep("x", spool.MAX_BYTES) .. '"}')
  T.writef(cmd .. "/6-half.json.tmp", '{"action":"rel')
  T.writef(cmd .. "/7-old.json", '{"action":"reload"}')
  os.execute("touch -d '2000-01-01 00:00:00' " .. q(cmd .. "/7-old.json") .. " 2>/dev/null || touch -t 200001010000 " .. q(cmd .. "/7-old.json"))
  os.execute("mkdir " .. q(cmd .. "/8-dir.json"))
  T.writef(cmd .. "/9-ok.json", '{"action":"reload"}')
  local reqs, bad = spool.take(run)
  T.eq(#reqs, 1); T.eq(reqs[1].id, "9-ok")
  local why = {}
  for _, b in ipairs(bad) do why[b.id] = b.error end
  T.same(why, { ["2-bad"] = "json", ["3-evil"] = "action", ["4-args"] = "mac", ["5-big"] = "too_large", ["7-old"] = "expired" })
  T.ok(T.readf(d .. "/secret") == "root:x:0:0", "the symlink target is untouched")
  T.same(files(cmd), { "6-half.json.tmp" }, "only a fresh temporary file waits (being written)")
end)

T.test("process: handlers, results for the API, failures recorded, unsupported refused", function()
  local _, run = fresh()
  local ok_id = spool.submit(run, "rename", { mac = "02:00:5e:00:00:0a", name = "Phone" })
  local fail_id = spool.submit(run, "kick", { mac = "02:00:5e:00:00:0a" })
  local raise_id = spool.submit(run, "block", { mac = "02:00:5e:00:00:0b" })
  local none_id = spool.submit(run, "reload", {})
  T.writef(run .. "/cmd/0-bad.json", "[]")
  local seen = {}
  local n = spool.process(run, {
    rename = function(a, req) seen[#seen + 1] = req.id; return { name = a.name } end,
    kick = function() return nil, "station not found" end,
    block = function() error("boom") end,
  })
  T.eq(n, 5)
  T.same(seen, { ok_id })
  T.same(spool.result(run, ok_id).result, { name = "Phone" }); T.eq(spool.result(run, ok_id).ok, true)
  T.eq(spool.result(run, fail_id).ok, false); T.eq(spool.result(run, fail_id).error, "station not found")
  T.match(spool.result(run, raise_id).error, "^failed: .*boom")
  T.eq(spool.result(run, none_id).error, "unsupported")
  T.eq(spool.result(run, "0-bad").error, "action")
  T.eq(spool.result(run, "../../etc/passwd"), nil, "ids are checked before use as a path")
  T.eq(spool.process(run, {}), 0, "nothing pending")
end)

T.test("process: no spool directory (tarball install as root) is a no-op", function()
  local d = T.tmpdir()
  T.eq(spool.process(d .. "/run", {}), 0)
  T.eq(sys.lstat(d .. "/run/cmd-done"), nil)
end)

T.test("actions: names, blocks (iptables and a firewall probe), ad block allow list, Wi-Fi rooms", function()
  local _, run, data = fresh()
  local ran = {}
  local fw = { block = function(m) ran[#ran + 1] = "block " .. m end, unblock = function(m) ran[#ran + 1] = "unblock " .. m end }
  local H = actions.new({ cfg = { wifi = {}, lan4 = "^10%.0%.0%.", lan = "br-lan" }, base = "/nonexistent", data = data, run = run, fw = fw })
  T.same(H.rename({ mac = "02:00:5e:00:00:0a", name = "Phone" }), { name = "Phone" })
  T.same(sys.loadjson(data .. "/names.json"), { ["02:00:5e:00:00:0a"] = "Phone" })
  T.ok(sys.exists(run .. "/reload"), "reload requested")
  H.rename({ mac = "02:00:5e:00:00:0a" })
  T.same(sys.loadjson(data .. "/names.json"), {})
  H.block({ mac = "02:00:5e:00:00:0b" })
  T.same(sys.loadjson(data .. "/blocked.json"), { ["02:00:5e:00:00:0b"] = true })
  H.unblock({ mac = "02:00:5e:00:00:0b" })
  T.same(sys.loadjson(data .. "/blocked.json"), {})
  T.same(ran, { "block 02:00:5e:00:00:0b", "unblock 02:00:5e:00:00:0b" })
  T.eq(select(2, H.capture({ mac = "02:00:5e:00:00:0b", ip = "192.0.2.9" })), "ip", "capture only inside the LAN")
  H.adblock_allow({ domain = "a.example" }); H.adblock_allow({ domain = "b.example" }); H.adblock_allow({ domain = "a.example", allow = false })
  T.eq(T.readf(data .. "/adblock.allow"), "b.example\n")
  local W = H.wifi_save({ room = "Kitchen", band = "5", sig = -61.4, link = 866.7, rt = 2.44 })
  T.eq(W.rooms[1].n, "Kitchen"); T.eq(W.rooms[1].r["5"].sig, -61); T.eq(W.rooms[1].r["5"].link, 866); T.eq(W.rooms[1].r["5"].rt, 2.4)
  T.eq(select(2, H.wifi_save({ room = "Hall", band = "5" })), "reading")
  T.eq(#H.wifi_save({ room = "Hall", only = true }).rooms, 2)
  T.eq(#H.wifi_del({ room = "Kitchen" }).rooms, 1)
end)

T.test("spool + actions end to end, as lookoutd would run it", function()
  local _, run, data = fresh()
  local id = spool.submit(run, "rename", { mac = "02:00:5E:00:00:0C", name = "Laptop" })
  spool.process(run, actions.new({ cfg = {}, data = data, run = run }))
  T.eq(spool.result(run, id).ok, true)
  T.same(sys.loadjson(data .. "/names.json"), { ["02:00:5e:00:00:0c"] = "Laptop" })
end)
