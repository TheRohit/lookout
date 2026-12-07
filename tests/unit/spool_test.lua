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

T.test("validate: Settings (features, cloud sync): typed, shape-checked, the rest dropped", function()
  T.same(spool.validate("features", { set = { per_device_domains = true } }), { set = { per_device_domains = true } })
  T.eq(select(2, spool.validate("features", { set = { per_device_domains = "1" } })), "per_device_domains must be a boolean")
  T.match(select(2, spool.validate("features", { set = { ["sites; reboot"] = true } })), "^unknown feature sitesreboot")
  T.eq(select(2, spool.validate("features", { set = {} })), "no feature given")
  T.eq(select(2, spool.validate("features", {})), "features")
  local sink = { id = "home_db", label = "Home DB", type = "libsql", url = "libsql://db.example.com", level = "aggregate",
                 interval = "3600", enabled = true, header = "X-Extra: 1", token_file = "/etc/shadow", migrated_from = "x", extra = { 1 } }
  T.same(spool.validate("sync_apply", { sink = sink, token = "abc.def-123", consents = { "sync_migrate" }, other = 1 }),
         { sink = { id = "home_db", label = "Home DB", type = "libsql", url = "libsql://db.example.com", level = "totals", interval = 3600,
                    enabled = true, header = "X-Extra: 1" }, token = "abc.def-123", consents = { "sync_migrate" } })
  T.same(spool.validate("sync_test", { sink = { type = "metrics", enabled = "0" } }), { sink = { type = "metrics", enabled = false } })
  local function bad(field, value, why, extra)
    local s = { id = "a", type = "webhook", url = "https://h.example/x" }
    s[field] = value
    local args = { sink = s }
    for k, v in pairs(extra or {}) do args[k] = v end
    T.eq(select(2, spool.validate("sync_apply", args)), why, field .. "=" .. tostring(value))
  end
  bad("id", "a; reboot", "id"); bad("id", string.rep("a", 25), "id"); bad("id", 7, "id")
  bad("type", "shell", "type"); bad("type", true, "type")
  bad("url", "https://h.example/$(reboot)", "url"); bad("url", "https://a b", "url"); bad("url", "no-scheme", "url")
  bad("url", string.rep("a", 301), "url"); bad("url", { "x" }, "url")
  bad("label", "line\nbreak", "label"); bad("label", string.rep("x", 41), "label")
  bad("header", "X-A: 1\r\nHost: evil", "header"); bad("header", "a\\b", "header")
  bad("level", "everything", "level"); bad("interval", "soon", "interval"); bad("enabled", "yes", "enabled")
  bad("id", "a", "token", { token = "has space" }); bad("id", "a", "token", { token = "tab\tch" })
  bad("id", "a", "token", { token = string.rep("t", 4097) }); bad("id", "a", "token", { token = "" })
  bad("id", "a", "consents", { consents = { "$(x)" } })
  T.eq(select(2, spool.validate("sync_apply", { token = "t" })), "sink", "a draft is required")
  T.same(spool.validate("sync_remove", { id = "home_db", forget_queue = true }), { id = "home_db", forget_queue = true })
  T.eq(select(2, spool.validate("sync_remove", { id = "../x" })), "id")
  T.same(spool.validate("sync_history", { from = "2026-01-02" }), { from = "2026-01-02" })
  T.same(spool.validate("sync_history", {}), {})
  T.eq(select(2, spool.validate("sync_history", { from = "2026-01-02; x" })), "date")
end)

T.test("allowlist: every action api.lua runs is on the fixed list, and has a handler", function()
  local src = T.readf(T.ROOT .. "/router/api.lua")
  local H = actions.new({ cfg = {} })
  -- lookoutd adds the setup wizard's and remote access's handlers to the same table
  for k, v in pairs(require("lookout.remote.handlers").new({ cfg = { run_dir = T.tmpdir() } }).handlers) do H[k] = v end
  local seen = 0
  for name in src:gmatch('act%("([%w_]+)"') do seen = seen + 1; T.ok(spool.ACTIONS[name], name .. " listed"); T.ok(H[name], name .. " handled") end
  for name in src:gmatch('op == "([%w_]+)"') do
    if spool.ACTIONS[name] then T.ok(H[name], name .. " handled") end
  end
  T.ok(seen >= 2, "act() calls found")
  for name in pairs(spool.ACTIONS) do
    if not name:match("^setup_") then T.ok(H[name], name .. " has a handler") end
  end
end)

T.test("submit -> take: atomic files, oldest first, deleted after reading", function()
  local _, run = fresh()
  local a = assert(spool.submit(run, "block", { mac = "02:00:5e:00:00:0a" }))
  local b = assert(spool.submit(run, "adblock", { on = false }))
  T.ok(a ~= b, "ids differ")
  T.match(a, "^[%w%-]+$")
  T.eq(spool.submit(run, "block", { mac = "nope" }), nil, "invalid requests are not queued")
  T.eq(#files(run .. "/cmd"), 2)
  T.eq(spool.pending(run, a), true, "waiting for the collector")
  T.eq(spool.pending(run, "../x"), false)
  local reqs, bad = spool.take(run)
  T.eq(spool.pending(run, a), false, "taken")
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

-- fake probe objects with the probes' method shape (fw_p:block(mac), wifi_p:kick(mac), ab_p:set(on))
local function fakes(log, ro)
  local function rec(what) return function(_, ...) log[#log + 1] = what .. " " .. table.concat({ ... }, " "); return true end end
  return { fw = { block = rec("block"), unblock = rec("unblock") }, wifi = { kick = rec("kick") },
           adblock = ro and { read_only = true } or { set = function(_, on) log[#log + 1] = "adblock " .. tostring(on); return true end,
                                                      update = rec("update"),
                                                      allow = function(_, d, yes) log[#log + 1] = "allow " .. d .. " " .. tostring(yes); return d ~= "bad" end } }
end

T.test("actions: names, blocks and kicks through the chosen probes, ad block, Wi-Fi rooms, capture", function()
  local _, run, data = fresh()
  local ran = {}
  local P = fakes(ran)
  local H = actions.new({ cfg = { wifi = {}, lan4 = "^10%.0%.0%.", lan = "br-lan" }, base = "/nonexistent", data = data, run = run,
                          probe = function(dom) return P[dom] end })
  T.same(H.rename({ mac = "02:00:5e:00:00:0a", name = "Phone" }), { name = "Phone" })
  T.same(sys.loadjson(data .. "/names.json"), { ["02:00:5e:00:00:0a"] = "Phone" })
  T.ok(sys.exists(run .. "/reload"), "reload requested")
  H.rename({ mac = "02:00:5e:00:00:0a" })
  T.same(sys.loadjson(data .. "/names.json"), {})
  T.same(H.block({ mac = "02:00:5e:00:00:0b" }), { blocked = true })
  T.same(sys.loadjson(data .. "/blocked.json"), { ["02:00:5e:00:00:0b"] = true })
  T.same(H.unblock({ mac = "02:00:5e:00:00:0b" }), { blocked = false })
  T.same(sys.loadjson(data .. "/blocked.json"), {})
  T.same(H.adblock({ on = true }), { on = true })
  T.same(H.adblock_update({}), {})
  T.same(H.adblock_allow({ domain = "a.example" }), { allowed = true })
  T.same({ H.adblock_allow({ domain = "bad" }) }, { nil, "domain" })
  T.same(ran, { "block 02:00:5e:00:00:0b", "kick 02:00:5e:00:00:0b", "unblock 02:00:5e:00:00:0b", "adblock true", "update ", "allow a.example true", "allow bad true" })
  T.eq(select(2, H.capture({ mac = "02:00:5e:00:00:0b", ip = "192.0.2.9" })), "ip", "capture only inside the LAN")
  local W = H.wifi_save({ room = "Kitchen", band = "5", sig = -61.4, link = 866.7, rt = 2.44 })
  T.eq(W.rooms[1].n, "Kitchen"); T.eq(W.rooms[1].r["5"].sig, -61); T.eq(W.rooms[1].r["5"].link, 866); T.eq(W.rooms[1].r["5"].rt, 2.4)
  T.eq(select(2, H.wifi_save({ room = "Hall", band = "5" })), "reading")
  T.eq(#H.wifi_save({ room = "Hall", only = true }).rooms, 2)
  T.eq(#H.wifi_del({ room = "Kitchen" }).rooms, 1)
  -- AdGuard Home manages the blocking: every ad block action is refused, nothing runs
  local RO = fakes({}, true)
  local H2 = actions.new({ cfg = {}, data = data, run = run, probe = function(dom) return RO[dom] end })
  for _, a in ipairs({ { "adblock", { on = true } }, { "adblock_update", {} }, { "adblock_allow", { domain = "a.example" } } }) do
    T.match(select(2, H2[a[1]](a[2])), "AdGuard Home", a[1])
  end
end)

T.test("actions: the real ad block probe and the default probe choice (doctor.json, then the fallback)", function()
  local d, run, data = fresh()
  T.writef(run .. "/doctor.json", '{"probes":{"adblock":"adblock_hosts"}}')
  local H = actions.new({ cfg = { run_dir = run, data_dir = data, profile = "generic" }, base = d, data = data, run = run })
  T.same(H.adblock_allow({ domain = "a.example" }), { allowed = true })
  H.adblock_allow({ domain = "b.example" }); H.adblock_allow({ domain = "a.example", allow = false })
  T.eq(T.readf(data .. "/adblock.allow"), "b.example\n")
  T.same(H.adblock({ on = true }), { on = true }); T.ok(sys.exists(data .. "/adblock.on"))
  T.same(H.adblock({ on = false }), { on = false }); T.ok(not sys.exists(data .. "/adblock.on"))
end)

T.test("actions: features and the API answer for each action (same on both paths)", function()
  local d, run, data = fresh()
  T.writef(d .. "/lookout.conf", "config lookout 'main'\n\toption run_dir '" .. run .. "'\n")
  local H = actions.new({ cfg = { run_dir = run, data_dir = data }, base = d, data = data, run = run })
  T.same(H.features({ set = { per_device_domains = true } }), { features = { per_device_domains = true } })
  T.eq(require("lookout.config").read_features(d).per_device_domains, true)
  local A = actions.answer
  T.same({ A("rename", true, { name = "x" }) }, { "200 OK", { ok = true, name = "x" } })
  T.same({ A("adblock_update", true, {}) }, { "200 OK", { ok = true } })
  T.same({ A("block", false, nil, "mac") }, { "400 Bad Request", { error = "mac" } })
  T.same({ A("wifi_save", true, { rooms = {} }) }, { "200 OK", { rooms = {} } })
  T.same({ A("sync_apply", true, { ok = false, detail = "Enter the database token." }) }, { "400 Bad Request", { ok = false, detail = "Enter the database token." } })
  T.same({ A("sync_apply", true, { ok = false, need_consent = "sync_migrate" }) }, { "200 OK", { ok = false, need_consent = "sync_migrate" } })
  T.same({ A("sync_test", true, { ok = false, detail = "x" }) }, { "200 OK", { ok = false, detail = "x" } })
  T.same({ A("sync_history", true, { status = "404 Not Found", error = "no libSQL destination" }) }, { "404 Not Found", { error = "no libSQL destination" } })
  T.same({ A("sync_history", true, { answer = { n = 3 } }) }, { "200 OK", { n = 3 } })
end)

T.test("spool + actions end to end, as lookoutd would run it", function()
  local _, run, data = fresh()
  local id = spool.submit(run, "rename", { mac = "02:00:5E:00:00:0C", name = "Laptop" })
  spool.process(run, actions.new({ cfg = {}, data = data, run = run }))
  T.eq(spool.result(run, id).ok, true)
  T.same(sys.loadjson(data .. "/names.json"), { ["02:00:5e:00:00:0c"] = "Laptop" })
end)
