-- aplink: a private link to a stock OpenWrt access point, over SSH. This router runs dropbear's
-- client (dbclient); the box runs its own dropbear. No password, session or token crosses the LAN:
-- the router signs in with a key of its own, and the box proves it is the box the owner set up.
--
-- The box, after the owner pastes the setup command there (as root, once):
--   user lookoutap      no password (`*` in /etc/shadow), home /etc/lookout-ap, owned by root
--   authorized_keys     only this router's key, with a forced command (the report below) and no
--                       pty, port, agent or X11 forwarding: whatever the router asks, the box runs
--                       the report and nothing else
--   /etc/lookout-ap/report   a shell script that reads ubus and prints one line per answer (below)
--   /usr/share/acl.d/lookout-ap.json   ubusd's own access list for that user: the read calls the
--                       report makes and hostapd's notifications, nothing that changes anything
--   /etc/lookout-ap/proof    sha256(secret .. " " .. host key) for each of the box's host keys
-- The secret is 128 random bits made here (<pass_dir>/ap-<id>.pair, root's alone) and pasted with
-- the command. The router's first connection accepts whatever host key it is shown (dbclient -y,
-- a throwaway known_hosts), then keeps that key only when the box's hello carries
-- sha256(secret .. " " .. that key): a device that answers in its place does not know the secret.
-- The key is pinned in <pass_dir>/ap-<id>.hostkey and the secret is deleted; every later
-- connection refuses any other key (StrictHostKeyChecking=yes).
--
-- The report, by mode (dbclient's command, read by the box from SSH_ORIGINAL_COMMAND):
--   H <v> <proof>...          first, always: the report's format and the proofs
--   poll:   S <kind> <ifname|-> <json>   one `ubus -S call` answer per line:
--             sysinfo, board, netdev (network.device status), and for each AP interface (one with
--             phy80211 whose hostapd object answers get_status): status, clients, info, assoc
--           B <bridge> <hex>             the bridge's forwarding table (/sys/class/net/<br>/brforward)
--           P <bridge> <port_no> <member>   its ports
--           END
--   feed <since> <boot|-> [dash]   (a box that runs lookout as a feeder: `lookout _feed`, cli.lua)
--           F <json>                     what op=feed answers over HTTP (feeder.answer), or
--                                        {"error":"collector"}; X old: its lookout cannot answer yet
--           END
--   events: I <ifname>                   an AP interface it listens on
--           E <ifname> <json>            one hostapd notification (probes dropped on the box)
--           T <uptime>                   every 30 s. The session ends (everything it started is
--                                        killed) when the router stops reading, or when hostapd's
--                                        objects change (a Wi-Fi reload makes new ones, and
--                                        `ubus subscribe` keeps listening to the old): the router
--                                        then opens it again
-- Everything the box says is untrusted: lines and fields are checked here and in aps.lua.
--
-- Public:
--   USER HOME REPORT ACL_PATH V KEY
--   pubkey_ok(s) secret_ok(s) key_ok(s)          "ssh-ed25519 AAAA..." / 32 hex / "<type> <blob>"
--   client_ok(text) -> bool                      `dbclient -V`'s output: new enough for the link
--   setup_command({ pub, secret }) -> text | nil  removal_command() -> text   setup_lines(o) (feedc.lua)
--   report_script() -> text                      ACL
--   args(o) -> argv                              dbclient's arguments (o = { key, port, addr, mode, pair })
--   parse(text) -> report | nil, why             the poll's lines
--   classify(code, err, report) -> state, why    what a finished session means (state nil: fine)
--   proof(secret, blob) -> hex                   proof_ok(secret, blob, proofs) -> bool
--   known_host(text) -> "<type> <blob>" | nil    the key dbclient -y wrote
--   ports(report, gwmac) -> ports | nil          the wired ports (feeder.ports_of)
--   event(line) -> { k = "E", ifn, type, data } | { k = "I", ifn } | { k = "T", up } | { k = "H", v } | nil
local A = require "lookout.aps"

local M = {}
M.USER = "lookoutap"
M.HOME = "/etc/lookout-ap"
M.REPORT = M.HOME .. "/report"
M.PROOF = M.HOME .. "/proof"
M.ACL_PATH = "/usr/share/acl.d/lookout-ap.json"
M.V = 1                       -- the report's format this router reads; any other: invalid
M.KEY = "ap_ed25519"          -- this router's key, in pass_dir (dropbear's format)
M.DBCLIENT = "/usr/bin/dbclient"
M.KEYGEN = "/usr/bin/dropbearkey"
M.MAX_OUT = A.MAX_ANSWER * 2  -- a poll's whole output
M.MAX_ERR = 16384
M.MAX_LINE = A.MAX_ANSWER     -- one line
M.MAX_IFACES = A.MAX_SSIDS
M.MAX_BRIDGES = 4
M.MAX_PORTS = 32
M.NOT_HERE = "lookout: this is not an OpenWrt access point with dropbear; nothing was changed"
M.NO_KEY = "lookout: this box has no SSH host key yet; nothing was changed"

-- this router's dropbear client, from `dbclient -V` ("Dropbear v2024.86"): the link needs 2024.86 or
-- newer. Older ones (2022.82, OpenWrt 22.03 and 23.05) write no known_hosts with -y, so no key could
-- be pinned, and ignore BatchMode and StrictHostKeyChecking; such a router keeps the HTTP way.
function M.client_ok(text)
  local y, r = tostring(text or ""):match("Dropbear v(%d%d%d%d)%.(%d+)")
  y, r = tonumber(y), tonumber(r)
  return y ~= nil and (y > 2024 or (y == 2024 and r >= 86))
end

local function ifname_ok(s) return A.ifname_ok(s) end
function M.secret_ok(s) return type(s) == "string" and #s == 32 and s:match("^%x+$") ~= nil end
function M.pubkey_ok(s) return type(s) == "string" and s:match("^ssh%-ed25519 AAAA[%w%+/]+=*$") ~= nil and #s <= 120 end
-- a host key: its type and its base64 blob (ed25519, ecdsa or rsa)
function M.key_ok(s)
  return type(s) == "string" and #s <= 1200 and s:match("^[a-z][%w%-]+ AAAA[%w%+/]+=*$") ~= nil
end

------------------------------------------------------------------ what the box runs
-- ubusd's access list (it loads /usr/share/acl.d/*.json only from root-owned files that nobody
-- else can write)
M.ACL = table.concat({
  '{ "user": "' .. M.USER .. '",',
  '  "access": {',
  '    "system": { "methods": [ "board", "info" ] },',
  '    "iwinfo": { "methods": [ "devices", "info", "assoclist" ] },',
  '    "hostapd.*": { "methods": [ "get_clients", "get_status" ] },',
  '    "network.device": { "methods": [ "status" ] }',
  '  },',
  '  "subscribe": [ "hostapd.*" ] }' }, "\n")

local REPORT = {
  "#!/bin/sh",
  "# lookout: what this access point tells the main router. Read-only; run by SSH for one key only",
  "# (" .. M.HOME .. "/.ssh/authorized_keys). Remove with the command from the router's dashboard.",
  "d=" .. M.HOME .. "; n=/sys/class/net",
  "u() { ubus -S -t 5 call \"$@\" 2>/dev/null; }",
  "ok() { case $1 in ''|*[!A-Za-z0-9._-]*) return 1;; esac; }",
  "s() { k=$1; shift; o=$(u \"$@\") && [ -n \"$o\" ] && echo \"S $k $o\"; }",
  "echo \"H " .. M.V .. " $(tr '\\n' ' ' < $d/proof 2>/dev/null)\"",
  "case \"$SSH_ORIGINAL_COMMAND\" in",
  "poll)",
  "  s 'sysinfo -' system info; s 'board -' system board; s 'netdev -' network.device status",
  "  for p in $n/*/phy80211; do",
  "    i=${p%/phy80211}; i=${i##*/}; ok \"$i\" || continue",
  "    s \"status $i\" hostapd.$i get_status || continue",
  "    s \"clients $i\" hostapd.$i get_clients",
  "    s \"info $i\" iwinfo info \"{\\\"device\\\":\\\"$i\\\"}\"",
  "    s \"assoc $i\" iwinfo assoclist \"{\\\"device\\\":\\\"$i\\\"}\"",
  "  done",
  "  for b in $n/*/bridge; do",
  "    b=${b%/bridge}; b=${b##*/}; ok \"$b\" || continue",
  "    echo \"B $b $(hexdump -ve '1/1 \"%02x\"' $n/$b/brforward 2>/dev/null)\"",
  "    for p in $n/$b/brif/*; do",
  "      m=${p##*/}; ok \"$m\" && echo \"P $b $(cat $p/port_no 2>/dev/null) $m\"",
  "    done",
  "  done",
  "  echo END ;;",
  "events)",
  "  trap '' PIPE",
  "  g() { for p in $n/*/phy80211; do i=${p%/phy80211}; i=${i##*/}; ok \"$i\" && ubus -v list hostapd.$i 2>/dev/null; done; }",
  "  w=$(g)",
  "  for p in $n/*/phy80211; do",
  "    i=${p%/phy80211}; i=${i##*/}; ok \"$i\" || continue",
  "    u hostapd.$i get_status >/dev/null || continue",
  "    echo \"I $i\"",
  "    while :; do ubus -S subscribe hostapd.$i 2>/dev/null; sleep 5; done |",
  "      awk -v i=\"$i\" '$0 !~ /^[{] *\"probe\"/ { print \"E \" i \" \" $0; fflush() }' &",
  "  done",
  "  while echo \"T $(cut -d' ' -f1 /proc/uptime)\"; do sleep 30; [ \"$(g)\" = \"$w\" ] || break; done",
  "  kill 0 ;;",
  "feed|feed\\ *)",
  "  set -f; set -- $SSH_ORIGINAL_COMMAND",
  "  s=${2:-0}; b=${3:-}; d=${4:-}; case $s in *[!0-9]*) s=0;; esac; case $b in *[!0-9a-f]*) b=;; esac; case $d in *[!0-9]*) d=;; esac",
  "  L=; for p in /usr/bin/lookout /opt/lookout/lookout; do [ -x $p ] && { L=$p; break; }; done",
  "  o=; [ -n \"$L\" ] && o=$(\"$L\" _feed \"$s\" \"$b\" \"$d\" 2>/dev/null </dev/null) || :",
  "  case $o in '{'*) echo \"F $o\";; *) echo 'X old';; esac",
  "  echo END ;;",
  "*) echo 'X unknown request'; exit 2 ;;",
  "esac",
}
function M.report_script() return table.concat(REPORT, "\n") end

-- What the owner pastes on the access point (aps.lua's way: a script on short lines handed to
-- `sh -e` in a here-document, so a paste cut short runs nothing). It checks that this is OpenWrt
-- with dropbear and ubus, makes the user (a free id from 900), writes the key, the report, the
-- proof and ubusd's access list, keeps them across firmware upgrades, and takes the older
-- password sign-in off (rpcd's `lookout` login and its access list) if there was one.
-- setup_lines(o): the same without the first check and the last line (feedc.lua adds them to a
-- feeder's pairing command)
function M.setup_lines(o)
  o = o or {}
  if not M.pubkey_ok(o.pub) or not M.secret_ok(o.secret) then return nil end
  local K, H, U = "/etc/sysupgrade.conf", M.HOME, M.USER
  return {
    "S=" .. o.secret,
    "if ! grep -q '^" .. U .. ":' /etc/passwd; then",
    "  u=900; while grep -q \"^[^:]*:[^:]*:$u:\" /etc/passwd /etc/group; do u=$((u+1)); done",
    "  echo \"" .. U .. ":x:$u:$u:lookout:" .. H .. ":/bin/ash\" >> /etc/passwd",
    "fi",
    "g=$(awk -F: '$1==\"" .. U .. "\"{print $4}' /etc/passwd)",
    "grep -q '^" .. U .. ":' /etc/group || echo \"" .. U .. ":x:$g:\" >> /etc/group",
    "grep -q '^" .. U .. ":' /etc/shadow || echo '" .. U .. ":*:0:0:99999:7:::' >> /etc/shadow",
    "umask 022; mkdir -p " .. H .. "/.ssh; chown root:root " .. H .. " " .. H .. "/.ssh; chmod 755 " .. H .. " " .. H .. "/.ssh",
    "o='command=\"" .. M.REPORT .. "\",no-pty,no-port-forwarding,no-agent-forwarding,no-X11-forwarding'",
    "echo \"$o " .. o.pub .. " lookout\" > " .. H .. "/.ssh/authorized_keys",
    "cat > " .. M.REPORT .. " <<'REPORT'",
    M.report_script(),
    "REPORT",
    "chmod 755 " .. M.REPORT,
    ": > " .. M.PROOF,
    "for k in /etc/dropbear/dropbear_*_host_key; do",
    "  b=$(dropbearkey -y -f \"$k\" 2>/dev/null | sed -n 's/^[a-z][-a-z0-9]* \\(AAAA[^ ]*\\).*/\\1/p')",
    "  [ -z \"$b\" ] || printf '%s %s' \"$S\" \"$b\" | sha256sum | cut -c1-64 >> " .. M.PROOF,
    "done",
    "[ -s " .. M.PROOF .. " ] || { echo '" .. M.NO_KEY .. "' >&2; exit 1; }",
    "mkdir -p /usr/share/acl.d",
    "cat > " .. M.ACL_PATH .. " <<'ACL'",
    M.ACL,
    "ACL",
    "killall -HUP ubusd",
    "[ ! -s " .. K .. " ] || [ -z \"$(tail -c 1 " .. K .. ")\" ] || echo >> " .. K,
    "for f in " .. H .. "/ " .. M.ACL_PATH .. "; do grep -qxF \"$f\" " .. K .. " 2>/dev/null || echo \"$f\" >> " .. K .. "; done",
    "if uci -q get rpcd.lookout >/dev/null; then uci delete rpcd.lookout; uci commit rpcd; /etc/init.d/rpcd reload; fi",
    "rm -f " .. A.ACL_PATH,
    "sed -i '\\#^/usr/share/rpcd/acl\\.d/lookout-read\\.json$#d' " .. K .. " 2>/dev/null || :",
  }
end
M.CHECK = "[ -f /etc/openwrt_release ] && [ -x /bin/ubus ] && command -v dropbearkey >/dev/null || { echo '" .. M.NOT_HERE .. "' >&2; exit 1; }"
function M.setup_command(o)
  local lines = M.setup_lines(o)
  if not lines then return nil end
  table.insert(lines, 1, M.CHECK)
  lines[#lines + 1] = "echo 'lookout: access point ready'"
  return A.script(lines)
end

-- takes everything off: the user, its files, the access list; and the older password sign-in
function M.removal_command()
  local K, H, U = "/etc/sysupgrade.conf", M.HOME, M.USER
  return A.script({
    "rm -rf " .. H .. "; rm -f " .. M.ACL_PATH,
    "sed -i '/^" .. U .. ":/d' /etc/passwd /etc/group /etc/shadow",
    "killall -HUP ubusd 2>/dev/null || :",
    "sed -i '\\#^/etc/lookout-ap/$#d; \\#^/usr/share/acl\\.d/lookout-ap\\.json$#d' " .. K .. " 2>/dev/null || :",
    "if uci -q get rpcd.lookout >/dev/null; then uci delete rpcd.lookout; uci commit rpcd; /etc/init.d/rpcd reload; fi",
    "rm -f " .. A.ACL_PATH,
    "sed -i '\\#^/usr/share/rpcd/acl\\.d/lookout-read\\.json$#d' " .. K .. " 2>/dev/null || :",
    "echo 'lookout: access removed'",
  })
end

------------------------------------------------------------------ this router's side
-- dbclient's arguments: o = { key (path), port, addr, mode = "poll" | "events", pair = true (accept
-- the key shown: the first connection, checked against the proof afterwards) }
-- mode "feed": since (a number) and boot (hex) from the cursor, dash (this router's dashboard port,
-- for the box's own page)
function M.args(o)
  local a = { "-T", "-i", o.key, "-p", tostring(o.port or 22), "-o", "BatchMode=yes", "-o", "PasswordAuthentication=no" }
  if o.pair then a[#a + 1] = "-y" else a[#a + 1] = "-o"; a[#a + 1] = "StrictHostKeyChecking=yes" end
  if o.mode == "events" then a[#a + 1] = "-K"; a[#a + 1] = "30" end
  a[#a + 1] = M.USER .. "@" .. o.addr
  if o.mode == "feed" then
    local since = tonumber(o.since) and o.since >= 0 and math.floor(o.since) or 0
    local boot = type(o.boot) == "string" and o.boot:match("^%x+$") and #o.boot <= 16 and o.boot:lower() or nil
    local dash = tonumber(o.dash) and o.dash >= 1 and o.dash <= 65535 and math.floor(o.dash) or nil
    a[#a + 1] = "feed " .. string.format("%d", since) .. " " .. (boot or "-") .. (dash and (" " .. dash) or "")
  else
    a[#a + 1] = o.mode == "events" and "events" or "poll"
  end
  return a
end

-- the hello line: "H <v> <proof> ..."
local function hello(line)
  local v, rest = line:match("^H (%d+)%s*(.*)$")
  if not v then return nil end
  local proofs = {}
  for p in rest:gmatch("%S+") do
    if #proofs >= 8 then break end
    if #p == 64 and p:match("^%x+$") then proofs[#proofs + 1] = p:lower() end
  end
  return { v = tonumber(v), proofs = proofs }
end

local KINDS = { sysinfo = "sys", board = "sys", netdev = "sys", status = "if", clients = "if", info = "if", assoc = "if" }

-- a poll's output -> { v, proofs, sysinfo, board, netdev, ifaces = { [ifn] = { status, clients, info, assoc } },
--                      order = { ifn }, bridges = { [br] = { fdb = bytes, ports = { [no] = name } } }, done }
-- Values are decoded JSON (aps.decode: size and table count checked), not yet checked field by field.
function M.parse(text)
  if type(text) ~= "string" then return nil, "no answer" end
  if #text > M.MAX_OUT then return nil, "answer too large" end
  local r = { ifaces = {}, order = {}, bridges = {}, nbr = 0 }
  local first = true
  for line in text:gmatch("[^\n]+") do
    if #line > M.MAX_LINE then return nil, "line too long" end
    if first then
      first = false
      local h = hello(line)
      if not h then return nil, "not lookout's report" end
      r.v, r.proofs = h.v, h.proofs
    elseif line == "END" then
      r.done = true
    else
      local tag = line:sub(1, 2)
      if tag == "S " then
        local kind, ifn, body = line:match("^S (%a+) (%S+) (.+)$")
        local where = KINDS[kind]
        if where == "sys" and ifn == "-" then
          local v = A.decode(body)
          if type(v) == "table" then r[kind] = v end
        elseif where == "if" and ifname_ok(ifn) then
          local e = r.ifaces[ifn]
          if not e and #r.order < M.MAX_IFACES then e = {}; r.ifaces[ifn] = e; r.order[#r.order + 1] = ifn end
          if e then
            local v = A.decode(body)
            if type(v) == "table" then e[kind] = v end
          end
        end
      elseif tag == "B " then
        local br, hex = line:match("^B (%S+) ?(%x*)$")
        if br and ifname_ok(br) and #hex % 2 == 0 and (r.bridges[br] or r.nbr < M.MAX_BRIDGES) then
          if not r.bridges[br] then r.nbr = r.nbr + 1; r.bridges[br] = { ports = {}, n = 0 } end
          r.bridges[br].fdb = hex:gsub("%x%x", function(h) return string.char(tonumber(h, 16)) end)
        end
      elseif tag == "F " then
        r.feed = line:sub(3)
      elseif line == "X old" then
        r.old = true
      elseif tag == "P " then
        local br, no, name = line:match("^P (%S+) (%S+) (%S+)$")
        local b = br and r.bridges[br]
        local n = no and tonumber(no:match("^0x(%x+)$") or "", 16) or tonumber(no or "")
        if b and n and ifname_ok(name) and b.n < M.MAX_PORTS then b.ports[n] = name; b.n = b.n + 1 end
      end
    end
  end
  if first then return nil, "no answer" end
  table.sort(r.order)
  return r
end

-- what a finished session means. code = dbclient's exit status (nil: it was stopped at the
-- deadline), err = what it wrote on stderr, rep = parse()'s result. -> nil (fine) | state, why
-- (what dbclient says before the box's key is checked is not trusted to tell more than "down")
function M.classify(code, err, rep, perr)
  err = type(err) == "string" and err or ""
  if err:find("host key mismatch", 1, true) or err:find("Not accepted automatically", 1, true) then
    return "wrong_key", "the box answered with another key than the one it was set up with"
  end
  if err:find("No auth methods could be used", 1, true) then
    return "auth", "the box did not accept this router's key"
  end
  if code == nil then return "down", "no answer in time" end
  if err:find("Connect failed", 1, true) or err:find("No route", 1, true) or err:find("timed out", 1, true)
     or err:find("Connection lost", 1, true) or err:find("Connection reset", 1, true) then
    return "down", "no answer from its SSH server"
  end
  if code == 127 or (err:find("not found", 1, true) and not rep) then
    return "auth", "the box has no report to run (run the setup command again)"
  end
  if not rep then return "invalid", perr or "answer not understood" end
  if rep.v ~= M.V then return "invalid", "the box runs another report format (run the setup command again)" end
  if not rep.done then return "invalid", "the answer was cut short" end
  return nil
end

function M.proof(secret, blob) return require("lookout.sync.sha256").hex(secret .. " " .. blob) end
function M.proof_ok(secret, blob, proofs)
  if not M.secret_ok(secret) or type(blob) ~= "string" or type(proofs) ~= "table" then return false end
  local want = M.proof(secret, blob)
  local eq = require("lookout.sync.sha256").equal
  local ok = false
  for _, p in ipairs(proofs) do if eq(p, want) then ok = true end end
  return ok
end

-- the key `dbclient -y` recorded: "<host> <type> <blob>" -> "<type> <blob>"
function M.known_host(text)
  for line in (text or ""):gmatch("[^\n]+") do
    local k = line:match("^%S+ (%S+ %S+)")
    if M.key_ok(k) then return k end
  end
  return nil
end

-- the wired ports from a poll's report: the bridges' tables, their members and
-- `network.device status`; gwmac = this router's MAC (which port leads to it)
function M.ports(rep, gwmac)
  if type(rep) ~= "table" or not next(rep.bridges or {}) then return nil end
  local FDB, F = require "lookout.probes.hosts_fdb", require "lookout.feeder"
  local devs = type(rep.netdev) == "table" and rep.netdev or {}
  local map, meta = {}, { bridges = {}, wifi = {} }
  local brs = {}
  for br in pairs(rep.bridges) do brs[#brs + 1] = br end
  table.sort(brs)
  for _, br in ipairs(brs) do
    local b = rep.bridges[br]
    meta.bridges[#meta.bridges + 1] = br
    for _, name in pairs(b.ports) do
      if FDB.is_wifi(name, devs[name]) then meta.wifi[name] = true end
    end
    for mac, no in pairs(FDB.parse_brforward(b.fdb or "")) do
      local name = b.ports[no]
      if name then map[mac] = name end
    end
    -- (members the table has no MAC behind still count as ports: the link and its speed)
    if type(devs[br]) ~= "table" then devs[br] = {} end
    if type(devs[br]["bridge-members"]) ~= "table" then
      local l = {}
      for _, name in pairs(b.ports) do l[#l + 1] = name end
      table.sort(l)
      devs[br]["bridge-members"] = l
    end
  end
  return F.ports_of(map, meta, devs, gwmac)
end

-- one line of an events session
function M.event(line)
  if type(line) ~= "string" or #line > 65536 then return nil end
  local k = line:sub(1, 2)
  if k == "E " then
    local ifn, body = line:match("^E (%S+) (.+)$")
    if not ifname_ok(ifn) then return nil end
    local v = A.decode(body)
    if type(v) ~= "table" then return nil end
    local ty, data = next(v)
    if type(ty) ~= "string" or next(v, ty) ~= nil or type(data) ~= "table" then return nil end
    return { k = "E", ifn = ifn, type = ty, data = data }
  elseif k == "I " then
    local ifn = line:match("^I (%S+)$")
    return ifname_ok(ifn) and { k = "I", ifn = ifn } or nil
  elseif k == "T " then
    local up = tonumber(line:match("^T ([%d%.]+)$") or "")
    return up and { k = "T", up = up } or nil
  elseif k == "H " then
    local h = hello(line)
    return h and { k = "H", v = h.v } or nil
  end
  return nil
end

return M
