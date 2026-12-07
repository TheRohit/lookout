-- actions: what the collector does for each command-spool request (spool.lua, plan section 10).
-- These are the privileged operations api.lua performs itself today when it runs as root
-- (tarball installs); the bodies are the same so both paths behave alike. Arguments arrive
-- already validated by spool.validate().
--
--   new(ctx) -> handlers      ctx = { cfg, base, data, run, scriptenv, fw }
--     cfg        the effective config (fw_chain, wifi, lan, lan4)
--     base/data/run  directories (default from cfg)
--     scriptenv  prefix for helper scripts (lookoutd's SCRIPTENV)
--     fw         optional firewall probe with block(mac)/unblock(mac) (phase 5 fw_nft); when
--                absent, the iptables rules api.lua uses today
--     adblock    optional ad block probe; a read-only one (AdGuard Home) refuses the ad block actions
--   handlers[action](args) -> result table | nil, error
--
-- Every handler that changes names or blocks writes <run>/reload, so lookoutd re-reads them at
-- the end of the same cycle (its existing reload()).
local sys = require "lookout.sys"
local M = {}

function M.new(ctx)
  local cfg = ctx.cfg or {}
  local BASE = ctx.base or cfg.base or "."
  local DATA = ctx.data or cfg.data_dir or (BASE .. "/data")
  local RUN = ctx.run or cfg.run_dir or "/tmp/lookout"
  local SCRIPTENV = ctx.scriptenv or ""
  local json = sys.json
  local function loadjson(p) return sys.loadjson(p, {}) end
  local function touch() sys.writef(RUN .. "/reload", "1") end
  local function adblock(cmd) sys.exec(SCRIPTENV .. BASE .. "/adblock.sh " .. cmd .. " </dev/null >/dev/null 2>&1 &") end
  local function kick(mac)
    local del = {}
    for _, ifn in ipairs(cfg.wifi or {}) do del[#del + 1] = "iw dev " .. ifn .. " station del " .. mac .. " 2>/dev/null" end
    if #del > 0 then sys.exec(table.concat(del, "; ")) end
  end
  local function rule(mac) return (cfg.fw_chain or "LOOKOUT_BLOCK") .. " -m mac --mac-source " .. mac .. " -j DROP" end

  local H = {}

  function H.block(a)
    local b = loadjson(DATA .. "/blocked.json")
    b[a.mac] = true
    if ctx.fw and ctx.fw.block then ctx.fw.block(a.mac)
    else
      local r = rule(a.mac)
      sys.exec("iptables -C " .. r .. " 2>/dev/null || iptables -A " .. r)
      sys.exec("ip6tables -C " .. r .. " 2>/dev/null || ip6tables -A " .. r)
    end
    -- kick it off Wi-Fi so flows already in the hardware fast path are dropped too
    kick(a.mac)
    sys.writef(DATA .. "/blocked.json", json.stringify(b)); touch()
    return { blocked = true }
  end

  function H.unblock(a)
    local b = loadjson(DATA .. "/blocked.json")
    b[a.mac] = nil
    if ctx.fw and ctx.fw.unblock then ctx.fw.unblock(a.mac)
    else
      local r = rule(a.mac)
      sys.exec("while iptables -D " .. r .. " 2>/dev/null; do :; done; while ip6tables -D " .. r .. " 2>/dev/null; do :; done")
    end
    sys.writef(DATA .. "/blocked.json", json.stringify(b)); touch()
    return { blocked = false }
  end

  function H.kick(a) kick(a.mac); return { kicked = true } end

  function H.rename(a)
    local names = loadjson(DATA .. "/names.json")
    local name = a.name or ""
    if name == "" then names[a.mac] = nil else names[a.mac] = name end
    sys.writef(DATA .. "/names.json", json.stringify(names)); touch()
    return { name = name }
  end

  function H.capture(a)
    if not (cfg.lan4 and a.ip:match(cfg.lan4 .. "[%d%.]+$")) then return nil, "ip" end
    if not cfg.lan then return nil, "no_lan" end
    local id = a.mac:gsub(":", "")
    local f = RUN .. "/cap-" .. id .. ".pcap"
    sys.exec("rm -f " .. RUN .. "/cap-*.pcap; (tcpdump -i " .. cfg.lan .. " -s 256 -c 30000 -U -w " .. f .. " host " .. a.ip ..
               " >/dev/null 2>&1 & P=$!; sleep 30; kill $P 2>/dev/null) </dev/null >/dev/null 2>&1 &")
    return { ready_in = 31, file = "cap-" .. id .. ".pcap" }
  end

  local RO = ctx.adblock and ctx.adblock.read_only
  function H.adblock(a)
    if RO then return nil, "the ad blocker is managed by AdGuard Home" end
    if a.on then sys.writef(DATA .. "/adblock.on", "1") else sys.remove(DATA .. "/adblock.on") end
    adblock(a.on and "on" or "off"); touch()
    return { on = a.on }
  end

  function H.adblock_update() if RO then return nil, "the ad blocker is managed by AdGuard Home" end; adblock("update"); return { updating = true } end

  function H.adblock_allow(a)
    if RO then return nil, "the ad blocker is managed by AdGuard Home" end
    local l = {}
    for x in (sys.readf(DATA .. "/adblock.allow") or ""):gmatch("[^\n]+") do if x ~= a.domain then l[#l + 1] = x end end
    if a.allow ~= false then l[#l + 1] = a.domain end
    sys.writef(DATA .. "/adblock.allow", #l > 0 and table.concat(l, "\n") .. "\n" or ""); adblock("apply")
    return { allowed = a.allow ~= false }
  end

  -- Wi-Fi coverage rooms (www/wifi.js): the same rules as api.lua's wifi_save / wifi_del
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

  function H.reload() touch(); return { ok = true } end

  return H
end

return M
