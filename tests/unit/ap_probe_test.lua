-- The Add dialog's pre-check (op=ap_probe, actions.lua H.ap_probe): what the box at an address runs,
-- before a way to connect it is offered; and sys.ask, the one bounded exchange it uses.
local T = ...
local sys = require "lookout.sys"
local C = require "lookout.commands"
local A = require "lookout.aps"

-- the handlers with a scripted network: answers[port] = raw HTTP text | false (refused) | function(text)
local function site(answers, o)
  o = o or {}
  local tmp = T.tmpdir()
  T.writef(tmp .. "/lookout.conf", "config lookout 'main'\n")
  local asked = {}
  local H = require("lookout.actions").new({ cfg = { base = tmp, data_dir = tmp, run_dir = tmp, lan_ip = "10.0.0.1", lan_mask = "24", topology = o.topology },
    base = tmp, data = tmp, run = tmp,
    ask = function(addr, port, text, opts)
      asked[#asked + 1] = { addr = addr, port = port, text = text, max = opts and opts.max }
      local a = answers[port]
      if type(a) == "function" then a = a(text) end
      if a == nil or a == false then return nil, a == nil and "timeout" or "refused" end
      return a
    end })
  return H, asked, tmp
end
local function http(status, head, body)
  return "HTTP/1.1 " .. status .. " X\r\n" .. (head or "") .. "Content-Length: " .. #(body or "") .. "\r\n\r\n" .. (body or "")
end
local RPC = http(200, "Content-Type: application/json\r\n", '{"jsonrpc":"2.0","id":1,"result":{"hostapd.phy0-ap0":{},"hostapd.phy1-ap0":{}}}')
local DENIED = http(200, "", '{"jsonrpc":"2.0","id":1,"error":{"code":-32002,"message":"Access denied"}}')

T.test("ap_probe: arguments checked; runs in its own process (the network may keep it waiting)", function()
  T.same({ C.validate("ap_probe", { addr = "10.0.0.7", id = "x" }) }, { { addr = "10.0.0.7" } })
  T.eq((C.validate("ap_probe", { addr = "nope" })), nil)
  T.eq((C.validate("ap_probe", {})), nil)
  T.eq(C.LIST.ap_probe, "lookout.actions")
  local spec = require("lookout.actions").COMMANDS.ap_probe
  T.eq(spec.queue, true); T.eq(spec.background, "ap_probe")
end)

T.test("ap_probe: OpenWrt's JSON-RPC answers (with or without a session) -> openwrt, one unsigned request", function()
  local H, asked, tmp = site({ [80] = RPC })
  T.same(H.ap_probe({ addr = "10.0.0.7" }), { ok = true, runs = "openwrt" })
  T.eq(#asked, 1); T.eq(asked[1].addr, "10.0.0.7"); T.eq(asked[1].port, 80)
  T.match(asked[1].text, "^POST /ubus HTTP/1%.0\r\n"); T.ok(asked[1].text:find(A.probe_body(), 1, true), "the unsigned list")
  T.eq(asked[1].text:find("session", 1, true), nil, "nothing signed")
  T.ok(asked[1].max and asked[1].max <= 65536, "the read is capped")
  local H2 = site({ [80] = DENIED })
  T.same(H2.ap_probe({ addr = "10.0.0.7" }), { ok = true, runs = "openwrt" }, "a refusal in JSON-RPC is still OpenWrt")
  os.execute("rm -rf " .. tmp)
end)

T.test("ap_probe: HTTPS only, LuCI without the ubus plugin, another web page, no web page", function()
  T.same(site({ [80] = http(301, "Location: https://10.0.0.7/ubus\r\n") }).ap_probe({ addr = "10.0.0.7" }), { ok = true, runs = "https" }, "a redirect to HTTPS")
  T.same(site({ [80] = false, [443] = "" }).ap_probe({ addr = "10.0.0.7" }), { ok = true, runs = "https" }, "nothing on 80, something on 443")
  T.same(site({ [80] = false, [443] = false }).ap_probe({ addr = "10.0.0.7" }), { ok = true, runs = "none" }, "no web page at all")
  T.same(site({ [80] = nil, [443] = nil }).ap_probe({ addr = "10.0.0.7" }), { ok = true, runs = "none" }, "nothing answers in time")
  local luci = function(text) return text:match("^POST") and http(404, "", "Not Found") or http(200, "", '<meta http-equiv="refresh" content="0; URL=cgi-bin/luci/">') end
  T.same(site({ [80] = luci }).ap_probe({ addr = "10.0.0.7" }), { ok = true, runs = "luci" }, "LuCI's front page")
  local other = function(text) return text:match("^POST") and http(404, "", "") or http(200, "", "<html><title>Router login</title></html>") end
  local H, asked = site({ [80] = other })
  T.same(H.ap_probe({ addr = "10.0.0.7" }), { ok = true, runs = "other" })
  T.eq(#asked, 2); T.match(asked[2].text, "^GET / HTTP/1%.0\r\n")
  local tls = function(text) return text:match("^POST") and http(404, "", "") or http(302, "Location: https://10.0.0.7/\r\n", "") end
  T.same(site({ [80] = tls }).ap_probe({ addr = "10.0.0.7" }), { ok = true, runs = "https" }, "its front page goes to HTTPS")
  T.same(site({ [80] = "garbage" }).ap_probe({ addr = "10.0.0.7" }), { ok = true, runs = "other" }, "not HTTP at all")
end)

T.test("ap_probe: only a home network address, not this router's own, not on an access point", function()
  local H, asked = site({ [80] = RPC })
  T.eq(H.ap_probe({ addr = "8.8.8.8" }), nil)
  T.eq(H.ap_probe({ addr = "10.0.0.1" }), nil, "this router")
  T.eq(#asked, 0, "nothing asked")
  local H2 = site({ [80] = RPC }, { topology = "ap" })
  local r, why = H2.ap_probe({ addr = "10.0.0.7" })
  T.eq(r, nil); T.match(why, "access point")
end)

T.test("sys.ask: refused, connect only, a reply, and a box that never answers gives up in time", function()
  local ok, nixio = pcall(require, "nixio")
  if not ok then T.skip("no nixio") end
  local srv = nixio.socket("inet", "stream")
  T.ok(srv:setsockopt("socket", "reuseaddr", 1) ~= nil)
  T.ok(srv:bind("127.0.0.1", 0)); T.ok(srv:listen(4))
  local _, port = srv:getsockname()
  T.eq(sys.ask("127.0.0.1", port, nil, { wait = 1 }), "", "it takes connections")
  -- (the backlog takes the connection; nobody answers: the read gives up after wait)
  local t0 = sys.now()
  local r, why = sys.ask("127.0.0.1", port, "GET / HTTP/1.0\r\n\r\n", { wait = 0.3 })
  T.eq(r, nil); T.eq(why, "timeout"); T.ok(sys.now() - t0 < 1.5, "gave up in time")
  srv:close()
  local r2, why2 = sys.ask("127.0.0.1", port, "x", { wait = 1 })
  T.eq(r2, nil); T.eq(why2, "refused")
end)
