-- vpn/api: the VPN page's two readers for api.lua (run as the web server's user; nothing here
-- changes the router: a check it needs is started as the vpn_job action, through commands.lua).
--
--   view(ctx) -> status, body      GET op=vpn
--     { check = { ok, why?, why_text?, installed, proto, zone, zones, other, multiwan, guard_off?, slots_free, install?,
--                 adopt_ok, adopt_why?, checked_at }?,
--       tunnels = [ { dev, iface?, kind, zone?, up, ok, why? } ]? (tunnels already on the router, from the
--                 check; up read again from sysfs), ts = { state, nodes?, why? }? (Tailscale's exit nodes),
--       job = id of the running VPN job?, last = the last finished VPN job (no pid)? }
--     A missing or stale check (CHECK_FRESH_S) starts one when nothing runs: its id is `job` (its
--     own lock, kind vpn_check, so it never makes an Add answer busy), and
--     the page reads the result with GET /api/remote/job?id= (result = the check), then asks again.
--     Not available here (an access point, not nftables, vendor firmware): { check = { ok = false,
--     why, why_text } } and nothing is started.
--   plan(ctx, body) -> status, body   POST op=vpn_plan { id?, verb? ("apply" | "firewall" | "reinstall" | "adopt"), conf_has_dns?,
--                                     dev? | exit? (adopt) }
--     { actions = [ { id, text, impact, consent, tech } ], consents = [ id ], check = { ok, why, why_text }? }
--   ctx = { sys, cfg, base, run, data, commands (the dispatcher), fw_src = fn -> "nft" | ... }
local C = require "lookout.remote.common"
local JOBS = require "lookout.remote.jobs"
local M = {}

M.CHECK_FRESH_S = 600

local function env(ctx) return C.env({ sys = ctx.sys, cfg = ctx.cfg, base = ctx.base, run = ctx.run, data = ctx.data }) end

-- why the page cannot set up a connection here at all (nil: it can)
local function unavailable(ctx, E)
  local SET = require "lookout.vpn.setup"
  local why
  if (ctx.cfg or {}).topology == "ap" then why = "ap_mode"
  elseif ctx.fw_src and ctx.fw_src() ~= "nft" then why = "needs_nftables"
  elseif C.platform(E).firmware == "vendor" then why = "vendor_firmware" end
  if not why then return nil end
  return { ok = false, why = why, why_text = why ~= "ap_mode" and SET.why_text(why) or nil }
end

local function summary(chk)
  if type(chk) ~= "table" then return nil end
  return { ok = chk.ok, why = chk.why, why_text = chk.why_text, installed = chk.installed, proto = chk.proto, zone = chk.zone,
           zones = chk.zones, other = chk.other, multiwan = chk.multiwan, guard_off = chk.guard_off, slots_free = chk.slots_free,
           install = chk.install, adopt_ok = chk.adopt_ok, adopt_why = chk.adopt_why,
           adopt_text = chk.adopt_why and require("lookout.vpn.setup").why_text(chk.adopt_why, chk) or nil, checked_at = chk.checked_at }
end
-- the tunnels and exit nodes the page offers (no firewall details: the plan says those)
local function tunnels(sys, chk)
  if type(chk) ~= "table" or type(chk.tunnels) ~= "table" then return nil end
  local out = {}
  for _, t in ipairs(require("lookout.vpn.tunnels").live(sys, chk.tunnels)) do
    out[#out + 1] = { dev = t.dev, iface = t.iface, kind = t.kind, zone = t.zone, up = t.up, ok = t.ok, why = t.why }
  end
  return out
end
local function ts(chk)
  local t = type(chk) == "table" and type(chk.ts) == "table" and chk.ts or nil
  if not t then return nil end
  return { state = t.state, nodes = t.nodes, why = t.why, current = t.current, used = t.used }
end

function M.view(ctx)
  local E = env(ctx)
  local no = unavailable(ctx, E)
  if no then return "200 OK", { check = no } end
  local S = JOBS.store(E)
  local chk = E.sys.loadjson(E.rdir .. "/check-vpn.json", nil)
  local SET = require "lookout.vpn.setup"
  local running = S:busy(SET.KIND) or S:busy(SET.CHECK_KIND)
  local last = S:last("vpn")
  if last then last.pid = nil end
  if not running and ctx.commands and (not chk or E.sys.time() - (tonumber(chk.checked_at) or 0) >= M.CHECK_FRESH_S) then
    local _, body = ctx.commands.dispatch("vpn_job", { verb = "check" })
    if type(body) == "table" and type(body.job) == "string" then running = body.job end
  end
  return "200 OK", { check = summary(chk), job = running, last = last, tunnels = tunnels(E.sys, chk), ts = ts(chk) }
end

function M.plan(ctx, body)
  body = type(body) == "table" and body or {}
  local E = env(ctx)
  local no = unavailable(ctx, E)
  if no then return "200 OK", { actions = {}, consents = {}, check = no } end
  local verb = (body.verb == "firewall" or body.verb == "reinstall" or body.verb == "adopt") and body.verb or "apply"
  local id = type(body.id) == "string" and body.id:match("^c[1-4]$") and body.id or nil
  local chk = E.sys.loadjson(E.rdir .. "/check-vpn.json", nil)
  local SET = require "lookout.vpn.setup"
  local o = { id = id, verb = verb, conf_has_dns = body.conf_has_dns == true }
  if verb == "adopt" then
    o.exit = SET.exit_ip(body.exit)
    o.dev = not o.exit and require("lookout.vpn").devname(body.dev) or nil
  end
  local p = SET.plan(E, o, chk)
  p.check = chk and { ok = chk.ok, why = chk.why, why_text = chk.why_text } or nil
  -- using a tunnel or an exit node needs no package: only what stops that counts
  if chk and verb == "adopt" then p.check = { ok = chk.adopt_ok ~= false, why = chk.adopt_why, why_text = chk.adopt_why and SET.why_text(chk.adopt_why, chk) or nil } end
  return "200 OK", p
end

return M
