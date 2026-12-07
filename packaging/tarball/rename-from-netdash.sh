#!/bin/sh
# One-time move of the Airtel install from the old name (netdash) to lookout (plan section 12.2).
# Run once, by hand, after the owner's approval, with a second SSH session open.
#
#   rename-from-netdash.sh --check  <bundle.tgz | dir>   preconditions only; changes nothing
#   rename-from-netdash.sh          <bundle.tgz | dir>   migrate (rolls back by itself if a check fails)
#   rename-from-netdash.sh --rollback                    undo a migration, from any point
#
# Pauses the dashboard and data collection for about 10 seconds. It never restarts or
# reconfigures the network, dnsmasq, Wi-Fi, the firewall service, SSH or cloudflared: every step
# is a rename (same filesystem), a file copy, or the clean stop/start lookout always uses.
#
# Test hooks (tests/unit/rename_test.lua): ROOT (a fake filesystem root prefixed to every path),
# RENAME_HTTP_CHECK (a shell command standing in for the HTTP check), RENAME_WAIT (seconds the
# health checks may take, default 20). Stubs for iptables, pidof, ... come first on PATH.
set -u
ROOT=${ROOT:-}
APP=$ROOT/tmp/app
OLD=$APP/netdash; NEW=$APP/lookout; STAGE=$APP/lookout.new
ORUN=$ROOT/tmp/netdash; NRUN=$ROOT/tmp/lookout
RCL=$ROOT/etc/rc.local; RCBAK=$APP/rc.local.pre-lookout
CFD=$ROOT/etc/cf-dns.sh; CFPID=$ROOT/var/run/cf-dns.pid; DNSCONF=$ROOT/var/fyi/sys/dnsmasq.conf
TCP=$ROOT/proc/net/tcp
LAN=192.168.1.1
WAIT=${RENAME_WAIT:-20}
LOG=$APP/rename-from-netdash.log
# with a fake root, the DNS watcher must work inside it too
if [ -n "$ROOT" ]; then export CF_DNS_CONF="$DNSCONF" CF_DNS_PIDF="$CFPID" LOOKOUT_RUN="$NRUN"; fi
MODE=migrate
case "${1:-}" in --check) MODE=check; shift ;; --rollback) MODE=rollback; shift ;; esac
BUNDLE=${1:-}

# The Airtel busybox lacks `command`, dirname, du and sort, and may lack md5sum and cmp
# (tests/lib/minpath.lua): programs are found by walking PATH, checksums fall back to openssl,
# then to Lua.
have() { IFS_=$IFS; IFS=:; for d in $PATH; do [ -x "$d/$1" ] && { IFS=$IFS_; return 0; }; done; IFS=$IFS_; return 1; }
# (--check writes nothing to flash: no log lines, and scratch files go to RAM)
say() { echo "rename: $*"; [ -d "$APP" ] && [ "$MODE" != check ] && echo "$(date +%s) $*" >> "$LOG"; }
die() { echo "rename: STOP: $*" >&2; [ -d "$APP" ] && [ "$MODE" != check ] && echo "$(date +%s) STOP: $*" >> "$LOG"; exit 1; }
cks() {
  if have md5sum; then md5sum < "$1" | cut -c1-32
  elif have openssl; then openssl dgst -sha256 -r < "$1" | cut -d' ' -f1
  else F=$1 lua -e 'local f = io.open(os.getenv("F"), "rb"); if not f then print("none") return end
    local a, b, h = 1, 0, 0
    while true do local s = f:read(65536); if not s then break end
      for i = 1, #s do local c = s:byte(i); a = (a + c) % 65521; b = (b + a) % 65521; h = (h * 31 + c) % 2147483647 end end
    f:close(); print(a .. "-" .. b .. "-" .. h)'; fi
}
same() { [ "$(cks "$1")" = "$(cks "$2")" ]; }
# the cloudflared block of an rc.local (markers included), for checksums
cfblock() { sed -n '/^# BEGIN_CLOUDFLARED/,/^# END_CLOUDFLARED/p' "$1"; }
cfsum() { cfblock "$1" > "$ROOT/tmp/rename-cfb.$$"; cks "$ROOT/tmp/rename-cfb.$$"; rm -f "$ROOT/tmp/rename-cfb.$$"; }
lastline() { sed -e '/^[[:space:]]*$/d' "$1" | tail -n 1; }
alive() { [ -f "$1" ] && kill -0 "$(cat "$1" 2>/dev/null)" 2>/dev/null; }
pid1() { pidof "$1" 2>/dev/null | cut -d' ' -f1; }
ssh_up() { grep -qE '^ *[0-9]+: [0-9A-F]+:0016 [0-9A-F]+:[0-9A-F]+ 0A ' "$TCP" "$ROOT/proc/net/tcp6" 2>/dev/null; }
# (lua -e cannot take arguments, so they go through the environment)
devices() { F=$1 lua -e 'local f = io.open(os.getenv("F")); local j = f and require("luci.jsonc").parse(f:read("*a"))
  print(type(j) == "table" and type(j.devices) == "table" and #j.devices or -1)' 2>/dev/null || echo -1; }
age() { F=$1 lua -e 'local st = require("nixio.fs").stat(os.getenv("F")); print(st and os.time() - st.mtime or 99999)' 2>/dev/null || echo 99999; }
http_ok() {
  if [ -n "${RENAME_HTTP_CHECK:-}" ]; then sh -c "$RENAME_HTTP_CHECK"; return; fi
  H=$LAN K=$(tr -d ' \n' < "$NEW/data/key") lua -e '
    local nixio = require "nixio"
    local s = nixio.socket("inet", "stream"); if not s then os.exit(1) end
    s:setopt("socket", "rcvtimeo", 5); s:setopt("socket", "sndtimeo", 5)
    if not s:connect(os.getenv("H"), 8080) then os.exit(1) end
    s:send("GET /api/x?op=state HTTP/1.0\r\nCookie: lookout_key=" .. os.getenv("K") .. "\r\n\r\n")
    local r = s:recv(64) or ""; s:close()
    os.exit(r:match("^HTTP/1%.%d 200") and 0 or 1)'
}
# clean stop of whichever install runs from run dir $1: collector saves, then the web server goes
clean_stop() {
  R=$1
  if alive "$R/collector.pid"; then
    touch "$R/stop"; i=0
    while [ $i -lt 8 ] && alive "$R/collector.pid"; do sleep 1; i=$((i + 1)); done   # busybox sleep: whole seconds
    alive "$R/collector.pid" && return 1
  fi
  rm -f "$R/stop" "$R/collector.pid"
  if alive "$R/httpd.pid"; then kill "$(cat "$R/httpd.pid")" 2>/dev/null; sleep 1; fi
  alive "$R/httpd.pid" && return 1
  rm -f "$R/httpd.pid"; return 0
}
stop_watcher() { if alive "$CFPID"; then kill "$(cat "$CFPID")" 2>/dev/null; fi; rm -f "$CFPID"; }
start_watcher() { [ -x "$CFD" ] && "$CFD" </dev/null >/dev/null 2>&1 & }
chain_exists() { iptables -S "$1" >/dev/null 2>&1; }

# the new rc.local block, exactly what install.sh writes
NEWBLOCK='# BEGIN_LOOKOUT
(sleep 20; [ -x /tmp/app/lookout/start.sh ] && /tmp/app/lookout/start.sh) </dev/null >/dev/null 2>&1 &
# END_LOOKOUT'

########################################################################## rollback
rollback() {
  say "rolling back"
  # stop whatever runs (new first, then a half-started old one)
  clean_stop "$NRUN" || say "warning: the new collector did not stop cleanly"
  [ -L "$ORUN" ] || clean_stop "$ORUN" || true
  # run dir back
  if [ -L "$ORUN" ]; then rm -f "$ORUN"; fi
  if [ -d "$NRUN" ] && [ ! -e "$ORUN" ]; then mv "$NRUN" "$ORUN"; fi
  # firewall chain back (rules and the FORWARD jump move with it)
  if chain_exists LOOKOUT_BLOCK && ! chain_exists NETDASH_BLOCK; then iptables -E LOOKOUT_BLOCK NETDASH_BLOCK; fi
  if ip6tables -S LOOKOUT_BLOCK >/dev/null 2>&1 && ! ip6tables -S NETDASH_BLOCK >/dev/null 2>&1; then ip6tables -E LOOKOUT_BLOCK NETDASH_BLOCK; fi
  # code back: drop the new code, restore .old-code, move the folder back (data goes with it)
  if [ -d "$NEW/.old-code" ]; then
    # .moved: every old file was moved aside, so whatever else is here is new code
    if [ -f "$NEW/.old-code/.moved" ]; then
      for f in "$NEW"/* "$NEW"/.[!.]*; do
        [ -e "$f" ] || continue
        case "${f##*/}" in data|.old-code) ;; *) rm -rf "$f" ;; esac
      done
    fi
    for f in "$NEW"/.old-code/* "$NEW"/.old-code/.[!.]*; do
      [ -e "$f" ] || continue
      case "${f##*/}" in etc-cf-dns.sh|.moved) ;; *) mv "$f" "$NEW/" ;; esac
    done
    rm -f "$NEW/.old-code/.moved"
  fi
  if [ -d "$NEW" ] && [ ! -e "$OLD" ]; then mv "$NEW" "$OLD"; fi
  rm -rf "$STAGE"
  # boot hook back
  if [ -f "$RCBAK" ] && ! same "$RCBAK" "$RCL"; then
    cp "$RCBAK" "$RCL.lookout.tmp" && chmod 755 "$RCL.lookout.tmp" && mv -f "$RCL.lookout.tmp" "$RCL"
  fi
  # DNS watcher back
  OC=$OLD/.old-code/etc-cf-dns.sh
  if [ -f "$OC" ]; then
    stop_watcher; cp "$OC" "$CFD"; chmod 755 "$CFD"; rm -f "$OC"
    [ -f "$CFD.pre-lookout" ] && [ ! -e "$CFD.pre-netdash" ] && mv "$CFD.pre-lookout" "$CFD.pre-netdash"
  fi
  # no rmdir on the Airtel busybox: Lua os.remove() removes an empty directory
  lua -e "os.remove([[$OLD/.old-code]])" 2>/dev/null
  alive "$CFPID" || start_watcher
  # old version back on
  if [ -x "$OLD/start.sh" ]; then "$OLD/start.sh" </dev/null >/dev/null 2>&1; fi
  say "rollback done: the old install runs from $OLD"
}
if [ "$MODE" = rollback ]; then
  [ -d "$NEW" ] || [ -L "$ORUN" ] || [ -d "$STAGE" ] || die "nothing to roll back ($NEW does not exist)"
  rollback; exit 0
fi

########################################################################## 0. preconditions
fail=0
pre() { if eval "$2"; then echo "  ok    $1"; else echo "  FAIL  $1"; fail=1; fi; }
echo "rename: preconditions"
pre "old install present ($OLD/data)" '[ -d "$OLD/data" ]'
pre "new install absent ($NEW, $NRUN)" '[ ! -e "$NEW" ] && [ ! -e "$NRUN" ] && [ ! -e "$STAGE" ]'
pre "old run dir is a directory ($ORUN)" '[ -d "$ORUN" ] && [ ! -L "$ORUN" ]'
# peak use: the unpacked bundle in $STAGE plus its copy in $NEW (about 6 MB each) until step 4 ends
pre "16 MB free in $APP" '[ "$(df -k "$APP" | tail -n 1 | awk "{print \$(NF-2)}")" -ge 16384 ] 2>/dev/null'
pre "bundle given and readable" '[ -n "$BUNDLE" ] && [ -r "$BUNDLE" ]'
pre "rc.local has one BEGIN_NETDASH..END_NETDASH block" '[ "$(grep -c "^# BEGIN_NETDASH" "$RCL")" = 1 ] && [ "$(grep -c "^# END_NETDASH" "$RCL")" = 1 ]'
pre "rc.local ends with exit 0" '[ "$(lastline "$RCL")" = "exit 0" ]'
pre "SSH (port 22) is listening" 'ssh_up'
# every program this script and the new start.sh run (shell builtins aside)
TOOLS="lua tar df awk sed grep cut tr wc tail head cp mv ln chmod rm mkdir touch sleep date pidof iptables ip6tables nice tcpsvd"
missing=; for t in $TOOLS; do have "$t" || missing="$missing $t"; done
pre "programs present (${missing:+missing:}${missing:-all})" '[ -z "$missing" ]'
CFB_BEFORE=$(cfsum "$RCL")
pre "cloudflared block found in rc.local" '[ -n "$(cfblock "$RCL")" ]'
echo "  note  keep a second SSH session open until this finishes"
[ $fail = 0 ] || die "a precondition failed; nothing was changed"
[ "$MODE" = check ] && { echo "rename: --check passed; nothing was changed"; exit 0; }

DNSMASQ_PID=$(pid1 dnsmasq); CFL_PID=$(pid1 cloudflared)
DEV_BEFORE=$(devices "$ORUN/state.json")
DNSLOG_SIZE=$(wc -c < "$ORUN/dns.log" 2>/dev/null || echo 0)
cp "$RCL" "$RCBAK"
say "start: dnsmasq pid ${DNSMASQ_PID:-none}, cloudflared pid ${CFL_PID:-none}, $DEV_BEFORE devices, rc.local copied to $RCBAK"
trap 'say "interrupted"; rollback; exit 1' INT TERM
abort() { say "check failed: $*"; rollback; die "$* (rolled back)"; }

########################################################################## 1. unpack (code only)
mkdir -p "$STAGE"
if [ -d "$BUNDLE" ]; then cp -R "$BUNDLE"/. "$STAGE"/; else tar xzf "$BUNDLE" -C "$STAGE" || abort "could not unpack $BUNDLE"; fi
rm -rf "$STAGE/data"
[ -f "$STAGE/lookoutd.lua" ] && [ -f "$STAGE/start.sh" ] || abort "the bundle has no lookoutd.lua/start.sh"
say "1 unpacked to $STAGE"

########################################################################## 2. clean stop
clean_stop "$ORUN" || abort "the old collector or web server did not stop"
[ -f "$OLD/data/hist.json" ] && HIST=$(cks "$OLD/data/hist.json") || HIST=none
say "2 stopped; hist.json $HIST"

########################################################################## 3. move the install (a rename: same filesystem)
mv "$OLD" "$NEW" || abort "mv $OLD $NEW failed"
[ "$HIST" = none ] || [ "$(cks "$NEW/data/hist.json")" = "$HIST" ] || abort "hist.json changed during the move"
say "3 moved $OLD -> $NEW"

########################################################################## 4. new code in, old code kept
mkdir -p "$NEW/.old-code"
for f in "$NEW"/* "$NEW"/.[!.]*; do
  [ -e "$f" ] || continue
  case "${f##*/}" in data|.old-code) ;; *) mv "$f" "$NEW/.old-code/" || abort "could not move $f aside" ;; esac
done
touch "$NEW/.old-code/.moved"
cp -R "$STAGE"/. "$NEW"/ || abort "copying the new code failed"
rm -rf "$STAGE"
chmod 755 "$NEW"/*.sh "$NEW"/*.lua 2>/dev/null
say "4 new code in $NEW, old code in $NEW/.old-code"

########################################################################## 5. run dir (dnsmasq keeps its open log file)
stop_watcher   # the old watcher would recreate $ORUN as a directory
mv "$ORUN" "$NRUN" || abort "mv $ORUN $NRUN failed"
ln -s "$NRUN" "$ORUN" || abort "could not link $ORUN"
[ -d "$ORUN/" ] || abort "$ORUN does not lead to $NRUN"
say "5 run dir moved, $ORUN -> $NRUN"

########################################################################## 6. firewall chain renamed in place
for t in iptables ip6tables; do
  if $t -S NETDASH_BLOCK >/dev/null 2>&1; then
    $t -E NETDASH_BLOCK LOOKOUT_BLOCK || abort "$t -E failed"
    $t -S LOOKOUT_BLOCK >/dev/null 2>&1 || abort "$t chain LOOKOUT_BLOCK missing after the rename"
  fi
done
say "6 chain NETDASH_BLOCK renamed to LOOKOUT_BLOCK"

########################################################################## 7. boot hook, rewritten where it stands
TMP=$RCL.lookout.tmp
printf '%s\n' "$NEWBLOCK" > "$TMP.blk"
awk 'NR == FNR { nb = nb $0 "\n"; next }
  /^# BEGIN_NETDASH/ { printf "%s", nb; skip = 1; next }
  skip && /^# END_NETDASH/ { skip = 0; next }
  !skip { print }' "$TMP.blk" "$RCL" > "$TMP" || abort "could not write $TMP"
rm -f "$TMP.blk"
[ "$(cfsum "$TMP")" = "$CFB_BEFORE" ] || abort "the cloudflared block would change"
[ "$(lastline "$TMP")" = "exit 0" ] || abort "exit 0 would not be the last line"
nb=$(grep -n '^# END_LOOKOUT' "$TMP" | cut -d: -f1); ex=$(grep -n '^exit 0' "$TMP" | tail -n 1 | cut -d: -f1)
[ -n "$nb" ] && [ "$nb" -lt "$ex" ] || abort "the new block is not above exit 0"
! grep -qE 'NETDASH|/tmp/app/netdash' "$TMP" || abort "the old block is still there"
sh -n "$TMP" || abort "the new rc.local does not parse"
chmod 755 "$TMP"; mv -f "$TMP" "$RCL"
say "7 rc.local rewritten; cloudflared block unchanged, exit 0 last"

########################################################################## 8. DNS watcher (dnsmasq itself is left alone)
[ -f "$CFD" ] && cp "$CFD" "$NEW/.old-code/etc-cf-dns.sh"
cp "$NEW/lib/lookout/vendor/airtel/cf-dns.sh" "$CFD" && chmod 755 "$CFD" || abort "could not install the new cf-dns.sh"
[ -f "$CFD.pre-netdash" ] && mv "$CFD.pre-netdash" "$CFD.pre-lookout"
start_watcher; sleep 1
[ "$(pid1 dnsmasq)" = "$DNSMASQ_PID" ] || abort "dnsmasq pid changed"
say "8 new DNS watcher running; dnsmasq untouched"

########################################################################## 9. start and verify
"$NEW/start.sh" </dev/null >/dev/null 2>&1
i=0; ok=
while [ $i -lt "$WAIT" ]; do
  # lookoutd writes state.json only while someone watches (the API touches <run>/viewer on
  # every poll); with nobody on the dashboard it would never be fresh, so act as a viewer
  touch "$NRUN/viewer"
  sleep 1; i=$((i + 1))
  alive "$NRUN/collector.pid" || continue
  [ "$(age "$NRUN/state.json")" -le 15 ] || continue
  ok=1; break
done
[ -n "$ok" ] || abort "the collector is not running or state.json is not fresh"
http_ok || abort "the dashboard did not answer on $LAN:8080 with the key"
DEV_AFTER=$(devices "$NRUN/state.json")
d=$((DEV_AFTER - DEV_BEFORE)); [ $d -lt 0 ] && d=$((0 - d))
[ "$DEV_BEFORE" -lt 0 ] || [ $d -le 2 ] || abort "device count $DEV_AFTER, was $DEV_BEFORE"
ssh_up || abort "nothing listens on port 22"
[ "$(pid1 cloudflared)" = "$CFL_PID" ] || abort "cloudflared pid changed"
[ "$(pid1 dnsmasq)" = "$DNSMASQ_PID" ] || abort "dnsmasq pid changed"
[ "$(wc -c < "$NRUN/dns.log" 2>/dev/null || echo 0)" -gt "$DNSLOG_SIZE" ] || say "note: dns.log has not grown yet (quiet network?)"
trap - INT TERM

########################################################################## 10. report
say "10 done: lookout runs from $NEW, run dir $NRUN ($DEV_AFTER devices)"
echo "rename: rollback material kept: $NEW/.old-code, $RCBAK, $CFD.pre-lookout; undo with: cp $NEW/rename-from-netdash.sh /tmp/ && sh /tmp/rename-from-netdash.sh --rollback"
