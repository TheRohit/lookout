-- A single, collector-serialized wireless trial. rpcd owns the rollback timer: no
-- browser, web server, or Lookout process has to survive the radio restart. Never
-- put a session id, UCI reply, change plan or password into a public document.
local sys = require "lookout.sys"
local W = require "lookout.wifi_net"
local Live = require "lookout.wifi_live"
local M = {}
local TIMEOUT, SETTLE = 90, 5
local wireless = "/etc/config/wireless"
local snapshot = "/var/run/rpcd/snapshot-files/wireless"
local function path(ctx) return ctx.run .. "/wifi-trial.json" end
local function backup(ctx) return ctx.run .. "/wifi-recovery" end
local function marker(ctx, t) return ctx.run .. "/wifi-reload-" .. t.id end
local function room(p, needed)
  local st = sys.statvfs(p)
  return st and st.free and st.free >= needed
end
local function uptime() return tonumber((sys.readf("/proc/uptime") or ""):match("^[%d.]+")) end
local function digest(file)
  local s = sys.readf(file)
  if s and #s > 0 then return require("lookout.sync.sha256").hex(s) end
end
local function available(cfg)
  return not sys.replay and cfg.role ~= "feeder" and cfg.profile ~= "airtel-aot5222zy"
    and not (cfg.P and cfg.P.wifi_change == false) and cfg.wifi_change ~= false
    and sys.rpc_methods("session", { "create", "grant", "destroy" })
    and sys.rpc_methods("uci", { "get", "set", "add", "delete", "apply", "confirm", "rollback" })
end
local function token()
  local f = sys.open("/dev/urandom", "rb")
  if not f then return end
  local s = f:read(16); f:close()
  if s and #s == 16 then return (s:gsub(".", function(c) return string.format("%02x", c:byte()) end)) end
end
local function clean(staged)
  -- A normal UCI command and a web session have separate staging directories.
  -- Don't apply over either, even if our own session would not commit their edits.
  local out = sys.sh("uci -q changes wireless 2>/dev/null && echo ok")
  if out ~= "ok\n" then return false end
  -- Newer rpcd assigns random directory names unrelated to the SID. Before
  -- staging there must be no deltas. After verifying the private session's
  -- change there must be exactly one; any second writer blocks apply.
  local count = 0
  for _, dir in ipairs(sys.ls("/var/run/rpcd")) do
    if dir:match("^uci%-") then
      local st = sys.stat("/var/run/rpcd/" .. dir .. "/wireless")
      if st and st.size > 0 then count = count + 1 end
    end
  end
  return count == (staged and 1 or 0) and not sys.stat(snapshot)
end
local function session(sid, method, args)
  args = args or {}
  args.ubus_rpc_session = sid
  return sys.rpc("uci", method, args)
end
local function destroy(sid) sys.rpc("session", "destroy", { ubus_rpc_session=sid }) end
local function settings(sid)
  local reply = session(sid, "get", { config="wireless" })
  return reply and type(reply.values) == "table" and reply.values or nil
end
-- Compare all options, list order and sections, not just the edited field.
-- The full staged image stays in memory and never enters the trial journal.
local function same(a, b)
  if type(a) ~= "table" or type(b) ~= "table" then return a == b end
  for k,v in pairs(a) do if not same(v,b[k]) then return false end end
  for k in pairs(b) do if a[k] == nil then return false end end
  return true
end
local function saved(plan, all)
  if not all then return false end
  local s = all[plan.id]
  if plan.remove then return s == nil end
  if not s or s[".type"] ~= "wifi-iface" or s.device ~= plan.radio or s.mode ~= "ap" then return false end
  for k,v in pairs(plan.values or { [plan.option]=plan.value }) do if s[k] ~= v then return false end end
  return true
end
local function stage(sid, plan, add)
  if not sys.rpc("session", "grant", { ubus_rpc_session=sid, scope="uci",
    objects={{"wireless","read"},{"wireless","write"}} }) then return false end
  local all = settings(sid)
  if not all or (add and all[plan.id]) or (not add and not all[plan.id]) then return false end
  if not add and plan.values and (plan.values.encryption == "sae" or plan.values.encryption == "sae-mixed") then
    local key = all[plan.id].key
    if type(key) ~= "string" or #key < 8 or #key > 63 then return false end
  end
  local args = { config="wireless", section=plan.id }
  if not plan.remove then args.values = plan.values or { [plan.option]=plan.value } end
  if add then args.name, args.type, args.section = plan.id, "wifi-iface", nil end
  if not session(sid, add and "add" or plan.remove and "delete" or "set", args) then return end
  local staged = settings(sid)
  if saved(plan, staged) and not same(staged, all) then return staged end
end
local function find(doc, id)
  for _, n in ipairs(doc.networks) do if n.id == id then return n end end
end
local function can_disconnect(n, caller)
  if not n or not n.enabled then return true end
  if not caller or not n.ifname or n.ifname == "" then return false end
  local reply = sys.rpc("hostapd." .. n.ifname, "get_clients")
  if not reply or type(reply.clients) ~= "table" then return false end
  for mac in pairs(reply.clients) do if mac:lower() == caller then return false end end
  return true
end
-- Verify every previously live local AP on the affected radio, including a newly
-- created one. A successful UCI commit alone does not mean it is broadcasting.
local function expected(doc, a, plan)
  local want = {}
  for _, n in ipairs(doc.networks) do
    if n.radio == plan.radio and n.up then want[n.live_id or n.id] = n.ssid end
  end
  if a.action == "add" then want[plan.id] = a.ssid
  elseif a.action == "enable" then want[plan.id] = a.expected_ssid
  elseif a.action == "disable" or a.action == "remove" then want[plan.id] = nil
  elseif a.action == "rename" and want[plan.id] then want[plan.id] = a.ssid end
  return want
end
local function ready(ctx, t, doc, now)
  if not t.verified or not t.after or now < t.start + SETTLE or now >= t.deadline or digest(wireless) ~= t.after then return false end
  if t.watch and sys.readf(marker(ctx,t)) ~= "seen" then return false end
  local live = sys.rpc("network.wireless", "status")
  local r = live and live[t.radio]
  if not r or r.pending or r.retry_setup_failed or type(r.interfaces) ~= "table" then return false end
  local all = settings()
  if not all or digest(snapshot) ~= t.before then return false end
  for id, label in pairs(t.want) do
    local n = find(doc, id)
    if not n then
      for _, row in ipairs(doc.networks) do if row.live_id == id then n = row; break end end
    end
    if not n or not n.up or n.radio ~= t.radio or n.ssid ~= label or n.ifname == "" then return false end
    local section = n.live_id or id
    if not r.up or not Live.matches(n, all[section]) then return false end
    if t.segment and id == t.target then
      local bridge = W.bridge(t.segment, n.ifname)
      if not bridge or bridge ~= t.bridge then return false end
      if t.segment == "guest" then
        local lan = W.bridge("lan")
        if not lan or lan == bridge or W.bridge("lan", n.ifname) then return false end
      end
    end
    local present = false
    for _, i in ipairs(r.interfaces) do
      if i.section == section and i.ifname == n.ifname and i.config and i.config.ssid == label then
        local c, s = i.config, all[section]
        if (c.key and c.key ~= s.key) or (c.encryption and c.encryption ~= s.encryption) then return false end
        present = true
      end
    end
    if not present then return false end
  end
  if t.off then
    if t.oldif then
      local old, code = sys.rpc("hostapd." .. t.oldif, "get_status")
      -- The name may now belong to a different BSS. Only a definitive miss
      -- or an enabled, differently named AP proves the old one is gone.
      if (not old and code ~= 4) or (old and (old.status ~= "ENABLED" or not old.ssid or old.ssid == t.ssid)) then return false end
    end
    for _, i in ipairs(r.interfaces or {}) do
      if i.section == t.off and i.ifname and i.ifname ~= "" and not i.disabled and not (i.config and i.config.disabled) then return false end
    end
  end
  return true
end
local function invalidate(ctx)
  if ctx.collector then ctx.collector.wifi_dirty = true end
  sys.remove(ctx.run .. "/networks.json")
  sys.remove(ctx.run .. "/channels.json")
end
local function save(ctx, t) return sys.writef_private(path(ctx), sys.json.stringify(t)) end
local function finish(ctx, t)
  destroy(t.sid)
  if t.watch then sys.remove(marker(ctx,t)) end
  sys.remove(backup(ctx)); sys.remove(path(ctx)); invalidate(ctx)
end
local function undo(ctx, t)
  -- The rpcd timer may already have fired. Do not overwrite a third party's edit.
  local current, snap = digest(wireless), digest(snapshot)
  if current ~= t.before and (t.conflict or (t.after and current ~= t.after)) then return nil, "rollback_failed" end
  if snap == t.before then
    session(t.sid, "rollback")
  elseif t.verified and not sys.stat(snapshot) and current ~= t.before and current == t.after and clean() then
    -- rpcd may have restarted and lost both its session and its snapshot.
    -- Restore only the exact file we applied, never a subsequent edit.
    local original = sys.readf(backup(ctx))
    -- A crash between replacing the file and reloading netifd must resume
    -- the reload, not mistake the restored digest for a finished rollback.
    t.reload = true
    if not original or require("lookout.sync.sha256").hex(original) ~= t.before
      or not save(ctx,t) or digest(wireless) ~= t.after or not sys.writef_private(wireless, original)
      or digest(wireless) ~= t.before then return nil, "rollback_failed" end
  elseif current ~= t.before or sys.stat(snapshot) then
    return nil, "rollback_failed"
  end
  if t.reload and not sys.rpc("network", "reload") then return nil, "rollback_failed" end
  if digest(wireless) ~= t.before or sys.stat(snapshot) then return nil, "rollback_failed" end
  finish(ctx, t)
  return { ok=true }
end
local function pending(t, now, is_ready)
  return { id=t.id, remaining_s=math.max(0, math.floor(t.deadline - now)), ready=is_ready == true,
    action=t.action, ssid=t.ssid, target=t.target, band=t.band, radio=t.radio }
end
local function collect(ctx, radios, trial)
  local doc = W.collect(ctx.cfg, radios)
  local all = not trial and doc.supported and available(ctx.cfg) and settings()
  if all and Live.restrict(doc, all, ctx) then
    doc.can_manage = true
    -- Some builds print a version and exit successfully for *any* -v argument.
    doc.sae = sys.sh("hostapd -v sae >/dev/null 2>&1 && ! hostapd -v lookout_unknown >/dev/null 2>&1 && echo yes") == "yes\n"
  else
    doc.can_manage = false
    for _, n in ipairs(doc.networks) do n.editable, n.can_password, n.removable = false, false, false end
  end
  return doc
end
local function public(doc)
  for _, n in ipairs(doc.networks) do n.live_id = nil end
  return doc
end
function M.document(ctx, radios)
  local t = sys.loadjson(path(ctx), nil)
  -- The normal radio cache can predate the change by a minute.
  if not t and sys.stat(path(ctx)) then
    local doc = collect(ctx, radios, true)
    doc.v, doc.supported, doc.error = 1, nil, "rollback_failed"
    return public(doc)
  end
  if t and t.confirming and not sys.stat(snapshot) and digest(wireless) == t.after then
    -- Confirm succeeded but the process stopped before unlinking the journal.
    finish(ctx,t); t = nil
  end
  local doc = collect(ctx, not t and not (ctx.collector and ctx.collector.wifi_dirty) and radios or nil, t)
  doc.v, doc.supported = 1, nil
  if t then
    local now = uptime()
    if not now or now < t.start or now >= t.deadline then
      local ok = undo(ctx, t)
      if not ok then doc.can_manage, doc.error = false, "rollback_failed" end
      if ok then doc = collect(ctx); doc.v, doc.supported = 1, nil end
    else
      local verified = ready(ctx, t, doc, now)
      local checked = uptime() or t.deadline
      doc.pending_change = pending(t, checked, verified and checked < t.deadline)
    end
  end
  return public(doc)
end
local function change(ctx, args, req)
  local a, err = W.validate(args.change)
  if not a then return nil, err end
  local now = uptime()
  if sys.replay then return nil, "unsupported" end
  if not req or not req.ts or math.abs(sys.time() - req.ts) > 20 then return nil, "expired" end
  local t = sys.loadjson(path(ctx), nil)
  if a.action == "confirm" or a.action == "rollback" then
    if not t or a.id ~= t.id then return nil, "expired" end
    if a.action == "rollback" then return undo(ctx, t) end
    if not now or now < t.start or now >= t.deadline then return nil, "expired" end
    if not ready(ctx, t, W.collect(ctx.cfg), now) then return nil, "not_ready" end
    if (uptime() or t.deadline) >= t.deadline or digest(wireless) ~= t.after then return nil, "expired" end
    t.confirming = true
    if not save(ctx,t) then return nil, "storage" end
    if not session(t.sid, "confirm") then return nil, "expired" end
    finish(ctx,t)
    return { ok=true }
  end
  if not now or not available(ctx.cfg) then return nil, "unsupported" end
  local ch = sys.age(ctx.run .. "/chan.last")
  if t or sys.stat(path(ctx)) or (ch and ch < 90) then return nil, "busy" end
  if not clean() then return nil, "pending_uci" end
  local original, id = sys.readf(wireless), token()
  if not original or #original == 0 or not id then return nil, "unsupported" end
  local before = require("lookout.sync.sha256").hex(original)
  -- rpcd copies the file and delta without checking for short writes. Reserve
  -- headroom for both, the private copy, a journal rewrite and a UCI commit.
  if not room(ctx.run, #original * 4 + 131072) or not room("/var/run/rpcd", #original * 4 + 131072)
    or not room("/etc/config", #original * 2 + 65536) then return nil, "storage" end
  local doc = collect(ctx)
  local plan, why = W.plan(doc, a, "lookout_" .. id:sub(1,12))
  if not plan or not doc.can_manage then return nil, why or "unsupported" end
  local target = find(doc, a.id)
  local segment = a.action == "add" and a.network or a.action == "enable" and target.network or nil
  local bridge = segment and W.bridge(segment)
  if segment and (not bridge or not doc[segment]) then return nil, "unsupported" end
  if (a.action == "disable" or a.action == "remove") and not can_disconnect(target, args.caller) then return nil, "connected" end
  local s = sys.rpc("session", "create", { timeout=TIMEOUT+60 })
  local sid = s and s.ubus_rpc_session
  if type(sid) ~= "string" or #sid ~= 32 or not sid:match("^%x+$") then return nil, "unsupported" end
  local staged = stage(sid, plan, a.action == "add")
  if not staged then destroy(sid); return nil, "apply_failed" end
  if digest(wireless) ~= before then destroy(sid); return nil, "conflict" end
  now = uptime()
  if not now then destroy(sid); return nil, "unsupported" end
  local band
  for _, r in ipairs(doc.radios) do if r.id == plan.radio then band = r.band end end
  t = { id=id, sid=sid, before=before, start=now, deadline=now+TIMEOUT, radio=plan.radio,
    segment=segment, bridge=bridge, watch=a.action == "password" or a.action == "options",
    oldif=target and target.up and target.ifname or nil,
    target=plan.id, action=a.action, ssid=a.ssid or a.expected_ssid, band=band,
    want=expected(doc, a, plan), off=(a.action == "disable" or a.action == "remove") and plan.id or nil }
  if not sys.writef_private(backup(ctx), original) or digest(backup(ctx)) ~= before or not save(ctx,t) then
    finish(ctx,t); return nil, "storage"
  end
  if t.watch and not Live.watch(ctx, marker(ctx,t), target.ifname) then finish(ctx,t); return nil, "unsupported" end
  if not clean(true) or digest(wireless) ~= before then finish(ctx,t); return nil, "conflict" end
  if math.abs(sys.time() - req.ts) > 20 then finish(ctx,t); return nil, "expired" end
  invalidate(ctx)
  local applied = session(sid, "apply", { rollback=true, timeout=TIMEOUT })
  local armed = not t.watch or (applied and sys.writef_private(marker(ctx,t), "armed"))
  t.after = digest(wireless)
  local intact = digest(snapshot) == before
  -- An interrupted or rejected apply may coincide with another admin's edits.
  -- Only a positively identified post-image is eligible for file recovery.
  t.verified = applied and t.after ~= nil and same(staged, settings()) and digest(wireless) == t.after or false
  if applied and not t.verified and t.after and t.after ~= before then
    -- rpcd blocks competing rpcd commits for the trial. Never adopt a
    -- simultaneous out-of-band file edit as our recoverable post-image.
    t.conflict = true
  end
  if applied and not intact then
    -- Only repair the snapshot immediately after OUR acknowledged apply.
    -- Keep the independent recovery file even if rpcd loses its copy.
    if digest(backup(ctx)) ~= before or not sys.writef_private(snapshot, original) or digest(snapshot) ~= before then
      -- Never let rpcd copy a known truncated snapshot onto flash. Without
      -- the bad file its rollback will only clear the timer. Use our verified
      -- private copy below, retaining the journal on any recovery failure.
      if sys.stat(snapshot) then sys.remove(snapshot) end
      if not sys.stat(snapshot) then session(sid, "rollback") end
      if not undo(ctx,t) then save(ctx,t); return nil, "rollback_failed" end
      return nil, "apply_failed"
    end
  end
  -- Persist recovery evidence even on the failure path, before asking
  -- rpcd to consume its snapshot. Its copy-back may fail independently.
  local recorded = save(ctx,t)
  if t.conflict then return nil, "conflict" end
  if not t.verified or not intact or not armed or not recorded then
    local ok = undo(ctx, t)
    return nil, ok and "apply_failed" or "rollback_failed"
  end
  return { ok=true, pending_change=pending(t, uptime(), false) }
end
M.KINDS = { wireless_change=W.validate }
M.COMMANDS = { network_change={ queue=true, args={ change="wireless_change", caller="mac?" } } }
function M.handlers(ctx)
  return { network_change=function(args, req)
    local ok, result, err = pcall(change, ctx, args, req)
    if not ok then return nil, "apply_failed" end -- never surface a backend exception with secret input
    return result, err
  end }
end
return M
