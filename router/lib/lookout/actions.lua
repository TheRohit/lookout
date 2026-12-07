-- actions: the dashboard's write actions, one implementation for both ways they run (plan section 10).
--
--   * Tarball installs (and a package with server.user root): api.lua is root and calls these
--     handlers itself, in the request.
--   * Package installs: api.lua runs as the unprivileged user `lookout`. It only queues a request
--     in the command spool (spool.lua, which checks the action against its fixed list and every
--     argument against its kind); the root collector (lookoutd.lua) runs the same handler on its
--     next cycle and api.lua reads the outcome back.
--
-- Arguments arrive already validated by spool.validate() on either path. No argument reaches a
-- shell except values of fixed shapes (a MAC, an IPv4 address inside the LAN, fixed words); the
-- interface names in command lines come from the router's own config.
--
--   new(ctx) -> handlers      ctx = { cfg, base, data, run, scriptenv, probe }
--     cfg        the effective config (lan, lan4, run_dir, data_dir, base)
--     base/data/run  directories (default from cfg)
--     scriptenv  prefix for helper scripts (lookoutd's SCRIPTENV)
--     probe(domain) -> the probe object the collector chose for "fw", "wifi", "adblock"
--                (default: M.prober, which reads <run>/doctor.json as api.lua does)
--     fw, wifi, adblock   probe objects, used instead of probe(domain) when given
--   handlers[action](args) -> result table | nil, error
--   answer(action, ok, result, err) -> http status, body     the API's reply, either path
--   prober(cfg, base, scriptenv) -> probe(domain)
--
-- Handlers that change names, blocks or the ad blocker write <run>/reload, so lookoutd re-reads
-- them at the end of the cycle (its existing reload()).
local sys = require "lookout.sys"
local M = {}

-- the probe object the collector chose for a domain: <run>/doctor.json "probes", else the
-- profile pin, else caps.FALLBACK (what api.lua always did)
function M.prober(cfg, base, scriptenv)
  local cache = {}
  return function(dom)
    if cache[dom] then return cache[dom] end
    local CAPS = require "lookout.caps"
    local rep = sys.loadjson((cfg.run_dir or "/tmp/lookout") .. "/doctor.json", nil)
    local prof = cfg.P or require("lookout.config").profile(cfg.profile or "generic") or {}
    local name = (type(rep) == "table" and type(rep.probes) == "table" and rep.probes[dom]) or (prof.probes and prof.probes[dom]) or CAPS.FALLBACK[dom]
    local mod = CAPS.load(name) or CAPS.load(CAPS.FALLBACK[dom])
    cache[dom] = mod.new({ cfg = cfg, base = base, scriptenv = scriptenv or "", probes = {} })
    return cache[dom]
  end
end

local ADGUARD = "the ad blocker is managed by AdGuard Home"

function M.new(ctx)
  local cfg = ctx.cfg or {}
  local BASE = ctx.base or cfg.base or "."
  local DATA = ctx.data or cfg.data_dir or (BASE .. "/data")
  local RUN = ctx.run or cfg.run_dir or "/tmp/lookout"
  local json = sys.json
  local lazy
  local function probe(dom)
    if ctx[dom] then return ctx[dom] end
    if ctx.probe then local p = ctx.probe(dom); if p then return p end end
    lazy = lazy or M.prober(cfg, BASE, ctx.scriptenv)
    return lazy(dom)
  end
  local function loadjson(p) return sys.loadjson(p, {}) end
  local function touch() sys.writef(RUN .. "/reload", "1") end

  local H = {}

  function H.block(a)
    local b = loadjson(DATA .. "/blocked.json")
    b[a.mac] = true
    probe("fw"):block(a.mac)
    -- kick it off Wi-Fi so flows already in the hardware fast path are dropped too
    probe("wifi"):kick(a.mac)
    sys.writef(DATA .. "/blocked.json", json.stringify(b)); touch()
    return { blocked = true }
  end

  function H.unblock(a)
    local b = loadjson(DATA .. "/blocked.json")
    b[a.mac] = nil
    probe("fw"):unblock(a.mac)
    sys.writef(DATA .. "/blocked.json", json.stringify(b)); touch()
    return { blocked = false }
  end

  function H.kick(a) probe("wifi"):kick(a.mac); return { kicked = true } end

  function H.rename(a)
    local names = loadjson(DATA .. "/names.json")
    local name = a.name or ""
    if name == "" then names[a.mac] = nil else names[a.mac] = name end
    sys.writef(DATA .. "/names.json", json.stringify(names)); touch()
    return { name = name }
  end

  -- 30 s of the device's traffic into <run>/cap-<mac>.pcap (op=pcap serves it)
  function H.capture(a)
    if not (cfg.lan4 and a.ip:match(cfg.lan4 .. "[%d%.]+$")) then return nil, "ip" end
    if not cfg.lan or not tostring(cfg.lan):match("^[%w%.%-_@]+$") then return nil, "no_lan" end
    local id = a.mac:gsub(":", "")
    local f = RUN .. "/cap-" .. id .. ".pcap"
    sys.exec("rm -f " .. RUN .. "/cap-*.pcap; (tcpdump -i " .. cfg.lan .. " -s 256 -c 30000 -U -w " .. f .. " host " .. a.ip ..
               " >/dev/null 2>&1 & P=$!; sleep 30; kill $P 2>/dev/null) </dev/null >/dev/null 2>&1 &")
    return { ready_in = 31, file = "cap-" .. id .. ".pcap" }
  end

  function H.adblock(a)
    local ab = probe("adblock")
    if ab.read_only then return nil, ADGUARD end
    ab:set(a.on); touch()
    return { on = a.on }
  end

  function H.adblock_update()
    local ab = probe("adblock")
    if ab.read_only then return nil, ADGUARD end
    ab:update()
    return {}
  end

  function H.adblock_allow(a)
    local ab = probe("adblock")
    if ab.read_only then return nil, ADGUARD end
    if not ab:allow(a.domain, a.allow ~= false) then return nil, "domain" end
    return { allowed = a.allow ~= false }
  end

  -- Wi-Fi coverage rooms (www/wifi.js)
  local function rooms()
    local W = loadjson(DATA .. "/wifi.json"); if type(W.rooms) ~= "table" then W.rooms = {} end
    return W
  end
  local function find(W, n) for i, r in ipairs(W.rooms) do if r.n == n then return i end end end
  function H.wifi_save(a)
    local W = rooms()
    if not a.only and (not a.band or not a.sig or a.sig < -100 or a.sig > -10) then return nil, "reading" end
    local i = find(W, a.room)
    if not i then
      if #W.rooms >= 16 then return nil, "16 rooms at most" end
      W.rooms[#W.rooms + 1] = { n = a.room, r = {} }; i = #W.rooms
    end
    local r = W.rooms[i]; if type(r.r) ~= "table" then r.r = {} end
    if not a.only then
      r.r[a.band] = { sig = math.floor(a.sig + .5), link = a.link and math.floor(a.link) or nil,
                      rt = a.rt and math.floor(a.rt * 10 + .5) / 10 or nil, dev = a.dev, t = sys.time() }
    end
    sys.writef(DATA .. "/wifi.json", json.stringify(W))
    return W
  end
  function H.wifi_del(a)
    local W = rooms()
    local i = find(W, a.room); if i then table.remove(W.rooms, i); sys.writef(DATA .. "/wifi.json", json.stringify(W)) end
    return W
  end

  -- Settings switches (config.FEATURES), written to UCI or lookout.conf
  function H.features(a)
    local CONFIG = require "lookout.config"
    local done = {}
    for k, v in pairs(a.set) do
      local ok, err = CONFIG.set_feature(BASE, k, v)
      if not ok then return nil, err end
      done[k] = v
    end
    touch()
    return { features = done }
  end

  -- Settings → Cloud sync (sync/admin.lua): saving and removing write the config and token
  -- files; a test and the history read-back read a token file. All root's on a package install.
  local function adm() return require "lookout.sync.admin" end
  function H.sync_apply(a) return adm().apply(cfg, a) end
  function H.sync_remove(a) return adm().remove(cfg, a) end
  function H.sync_test(a) return adm().test(cfg, a.sink, a.token) end
  function H.sync_history(a)
    local v, st, why
    if a.from then v, st, why = adm().history(cfg, a.from) else v, st, why = adm().hello(cfg) end
    if not v then return { status = st, error = why } end
    return { answer = v }
  end

  function H.reload() touch(); return { ok = true } end

  return H
end

-- The API's reply for an action, the same whether api.lua ran it or the collector did.
-- ok/result/err as a handler returned them (or as the spool recorded them).
function M.answer(action, ok, res, err)
  if not ok then return "400 Bad Request", { error = tostring(err or "failed") } end
  res = type(res) == "table" and res or {}
  if action == "wifi_save" or action == "wifi_del" or action == "sync_test" then return "200 OK", res end
  if action == "sync_apply" or action == "sync_remove" then
    return (res.ok == false and not res.need_consent) and "400 Bad Request" or "200 OK", res
  end
  if action == "sync_history" then
    if res.status then return res.status, { error = res.error } end
    return "200 OK", res.answer or {}
  end
  local o = { ok = true }
  for k, v in pairs(res) do o[k] = v end
  return "200 OK", o
end

return M
